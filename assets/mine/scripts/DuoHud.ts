import { _decorator, Camera, Component, director, EventKeyboard, Graphics, input, Input, KeyCode, Label, Node, UITransform, Vec3 } from 'cc';
import { DuoMatch } from './DuoMatch';
import { AutoQuality } from './AutoQuality';
import { CORAL, CREAM, DIAL_X, DIAL_Y, MINT, ORANGE, paintBox, paintDial, paintRing, paintSpeedLines, PANEL, setSize, setText, WHITE } from './HudPaint';
import type { RoomLink } from './net/RoomLink';
import { platform } from './Platform';
import { Cart, clamp, MODE_TEXT, Role } from './sim/Cart';
import { TUNE } from './sim/Tuning';
const { ccclass, property } = _decorator;

/** 幾毫秒沒有伺服器的消息就提醒連線不穩 */
const SILENT = 1500;
/** 倒數結束後「出發！」停留幾秒 */
const GO_TIME = 0.8;

/** 雙人場介面：每個畫面一個速度表與提示、隊友名牌與求救標記，中央顯示互動訊息與拉扯進度。H 可以全部隱藏。用手指操作時換一套排法，讓出兩個下角給搖桿與按鈕。 */
@ccclass('DuoHud')
export class DuoHud extends Component {
    @property(DuoMatch)
    match: DuoMatch = null!;
    @property(Node)
    content: Node = null!;
    @property(Graphics)
    panels: Graphics = null!;
    @property({ type: [Label], tooltip: '左、右畫面的時速數字' })
    speeds: Label[] = [];
    @property({ type: [Label], tooltip: '左、右畫面的行車狀態' })
    modes: Label[] = [];
    @property({ type: [Label], tooltip: '左、右畫面的警示與提示' })
    notes: Label[] = [];
    @property({ type: [Label], tooltip: '左、右畫面裡隊友頭上的名牌；求救時換成倒數' })
    marks: Label[] = [];
    @property({ type: Label, tooltip: '互動訊息' })
    toast: Label = null!;
    @property({ type: Label, tooltip: '開始前的倒數' })
    count: Label = null!;
    @property({ type: Label, tooltip: '滑鼠還沒交給鏡頭時的提醒' })
    mouse: Label = null!;
    @property({ type: Label, tooltip: '操作說明；連線與單機的內容不同' })
    help: Label = null!;
    @property(Label)
    status: Label = null!;
    @property(Label)
    stats: Label = null!;

    @property({ tooltip: '斷口近側的 Z 座標' })
    gapZ = -33.7;
    @property({ tooltip: '離斷口多遠開始預警 m；企劃建議 18～22' })
    gapWarning = 20;
    @property({ tooltip: '安全橋中心的 X 座標；對準橋就不警告' })
    bridgeX = 6.9;

    /** 連線時由房間介面指定，單機是 null */
    link: RoomLink | null = null;
    /** 房間介面打開時整個收起來 */
    covered = false;
    /** 對話框開著時按什麼都沒用，提示與警告先收起來 */
    idle = false;

    private hidden = false;
    private wait = 0;
    private go = 0;
    private soloHelp = '';
    private readonly at = new Vec3();

    onLoad() {
        this.soloHelp = this.help.string;
    }

    onEnable() {
        input.on(Input.EventType.KEY_DOWN, this.down, this);
    }

    onDisable() {
        input.off(Input.EventType.KEY_DOWN, this.down, this);
    }

    private down(e: EventKeyboard) {
        if (e.keyCode === KeyCode.KEY_H && !this.covered) this.hidden = !this.hidden;
    }

    lateUpdate(dt: number) {
        this.content.active = !this.hidden && !this.covered;
        if (!this.content.active) return;
        const { match, panels: g } = this, { mode } = match.screens, t = this.content.getComponent(UITransform)!, w = t.width, h = t.height;
        g.clear();
        for (let pane = 0; pane < 2; pane++) {
            const shown = mode === 0 || mode === pane + 1;
            for (const list of [this.speeds, this.modes, this.notes, this.marks]) list[pane].node.active = shown;
            if (shown) this.player(pane, mode === 0 && pane === 1 ? 0 : -w / 2, mode === 0 && pane === 0 ? 0 : w / 2, h);
        }
        if (mode === 0) { g.fillColor = CREAM; g.rect(-2, -h / 2, 4, h); g.fill(); }
        this.center(dt);
        paintBox(g, this.status);
        paintBox(g, this.stats);
        this.wait -= dt;
        if (this.wait > 0) return;
        this.wait = 0.25;
        this.corners(mode);
    }

    /** 畫面中央：倒數、互動訊息、重來提議、連線不穩、滑鼠提醒。 */
    private center(dt: number) {
        if (this.idle) {
            for (const label of [this.count, this.toast, this.mouse]) setText(label, '');
            return;
        }
        const { match, link, panels: g } = this, now = performance.now(), left = link?.predictor?.countdown(now) ?? 0, unsure = !!link?.predictor && !link.predictor.clock.ready, silent = !!link?.predictor?.running && link.predictor.silence(now) > SILENT;
        if (left > 0) this.go = GO_TIME;
        else this.go = unsure ? 0 : Math.max(0, this.go - dt); // 剛接上、還沒對好時間時不知道是不是在倒數
        setText(this.count, left > 0 ? `${Math.ceil(left)}` : this.go > 0 ? '出發！' : '');
        setText(this.toast, silent ? '連線不穩，等伺服器回應……' : match.message || this.retryNote());
        paintBox(g, this.toast, silent ? CORAL : PANEL);
        setText(this.mouse, match.stage.chases[0].mouseFree ? '點一下畫面，用滑鼠轉鏡頭' : '');
        paintBox(g, this.mouse);
    }

    /** 連線時重來要兩個人都同意。 */
    private retryNote() {
        const { match } = this;
        if (!match.online) return '';
        const mine = match.rules.carts[match.me].retry, i = match.rules.carts.findIndex((c, j) => j !== match.me && c.retry > 0);
        return i >= 0 ? `${match.names[i]} 想回存點重來${platform.touch ? '' : '，按 R 同意'}　${Math.ceil(match.rules.carts[i].retry)}` : mine > 0 ? `已提議重來，等隊友同意　${Math.ceil(mine)}` : '';
    }

    private get quality() {
        return this.match.getComponent(AutoQuality)!;
    }

    private corners(mode: number) {
        const { match, link } = this, { stage } = match, info = link?.info, predictor = link?.predictor, pace = `${Math.round(stage.fps)} FPS　畫質 ${Math.round(this.quality.scale * 100)}%`, load = `${pace}　CPU ${stage.cpu.toFixed(1)} ms　繪製 ${director.root!.device.numDrawCalls}`;
        this.help.string = platform.touch ? '' : info ? 'WASD 或方向鍵 駕駛　Shift 煞車　空白鍵 救人／搭車／跳車　滑鼠左右鍵（或 Z X）撥人\n滑鼠／Q E 轉鏡頭　C 回正　R 提議回存點　H 隱藏　Esc 放開滑鼠' : this.soloHelp;
        if (!info || !predictor) {
            if (platform.touch) {
                this.status.string = `單機練習\n${pace}`;
                this.stats.string = '';
                return;
            }
            this.status.string = `P2　${match.practice.botOn ? '陪練車（按方向鍵換真人）' : '真人（按 P 換陪練車）'}\n畫面　${['左右分割', 'P1 視角', 'P2 視角'][mode]}\n單機練習`;
            this.stats.string = `${load}\n${match.lastEvent}`;
            return;
        }
        const seats = info.seats.map((s, i) => (s && i !== match.me ? `隊友　${s.name}　${s.away ? '切到別的畫面' : `${s.ping} ms`}` : '')).filter(Boolean);
        this.status.string = `房號　${info.code}\n${seats.join('\n')}${platform.touch ? `\n${pace}\n延遲 ${Math.round(predictor.clock.rtt)} ms` : ''}`;
        this.stats.string = platform.touch ? '' : `${load}\n延遲 ${Math.round(predictor.clock.rtt)} ms　校正 ${predictor.stats.fixes} 次　最大 ${predictor.stats.worst.toFixed(2)} m\n${match.lastEvent}`;
    }

    /** 一個畫面的速度表、速度線、拳套冷卻、提示與拉扯進度；x0～x1 是它的範圍。 */
    private player(pane: number, x0: number, x1: number, h: number) {
        const { match, panels: g } = this, { rules } = match, { bond, crew } = rules, i = match.who(pane), cart = match.carts[i].state, ratio = cart.speed / TUNE.maxSpeed, red = TUNE.flipSpeed / TUNE.maxSpeed;
        const split = match.screens.mode === 0, { touch } = platform, driving = cart.role === Role.DRIVE; // 分割時畫面窄：儀表抬高讓開說明文字，提示往左讓開儀表
        const cx = x1 - DIAL_X, cy = -h / 2 + (touch ? DIAL_Y : split ? 158 : 96), low = touch ? 62 : 108, mid = split ? x0 + 218 : (x0 + x1) / 2, note = this.notes[pane], speed = this.speeds[pane], mode = this.modes[pane];
        paintSpeedLines(g, x0, x1, h, ratio);
        paintDial(g, cx, cy, ratio, red, touch && driving && match.pad.brake ? CORAL : PANEL);
        // 內圈細環：拳套冷卻，轉滿變薄荷綠就能再撥；用手指操作時畫在撥人按鈕上
        const ready = 1 - cart.cooldown / TUNE.punchCooldown;
        if (cart.hasCart && !touch) paintRing(g, cx, cy, 66, ready, ready >= 1 ? MINT : ORANGE);
        setSize(speed, touch ? 46 : 54);
        setSize(mode, touch && driving ? 27 : 17);
        speed.node.setPosition(cx, cy + (touch ? 22 : 14));
        speed.string = `${Math.round(cart.speed * 3.6)}`;
        speed.color = ratio > red ? CREAM : WHITE;
        mode.node.setPosition(cx, cy - 28);
        mode.string = touch && driving ? '煞車' : `km/h\n${bond.on ? '合車・' : ''}${MODE_TEXT[cart.mode]}`;

        const ahead = cart.z - this.gapZ, gap = driving && ahead > 0 && ahead < this.gapWarning && cart.vz < -3 && Math.abs(cart.x - this.bridgeX) > 1.6;
        const danger = driving && cart.speed > TUNE.flipSpeed && cart.bounced <= 0, aim = driving && !bond.on && cart.cooldown <= 0 && rules.aim(i) >= 0, help = this.crewNote(pane, i, cart);
        const keys = pane ? ['N', 'M'] : match.stage.chases[0].mouseReady ? ['左鍵', '右鍵'] : ['Z', 'X'];
        note.node.setPosition(mid, -h / 2 + low);
        setSize(note, split ? 21 : 26);
        setText(note, this.idle ? '' : cart.flip > 0 ? '▲ 翻車！' : help ? help.text : aim ? touch ? '把前面那台車撥開！' : `${keys[0]} ↖　撥開　↗ ${keys[1]}` : gap ? '▲ 前方斷口！靠右走橋，或直接衝過去' : danger ? '▲ 紅區！急煞會翻車' : '');
        paintBox(g, note, cart.flip > 0 ? CORAL : help ? help.color : aim ? ORANGE : CORAL);
        this.mark(pane, i, x0, x1, h);

        const pull = bond.on ? bond.tug / TUNE.tugTime : crew.tow.on ? crew.tow.t : 0;
        if (pull > 0.05) { // 拉扯、拉人的進度
            const y = -h / 2 + low + 60, half = 130;
            g.fillColor = PANEL;
            g.roundRect(mid - half - 8, y - 17, half * 2 + 16, 34, 17);
            g.fill();
            g.fillColor = pull > 0.7 ? CORAL : ORANGE;
            g.roundRect(mid - half * pull, y - 9, half * 2 * pull, 18, 9);
            g.fill();
        }
    }

    /** 救援與搭車的提示；沒有就回傳 null，讓位給撥人與紅區提示。 */
    private crewNote(pane: number, i: number, cart: Cart) {
        const { crew } = this.match.rules, { tow } = crew, man = crew.men[i], { touch } = platform, key = touch ? '' : pane ? 'Enter　' : '空白鍵　', option = crew.option(i), wait = `新車 ${Math.max(0, Math.ceil(TUNE.newCartTime - man.cartless))} 秒`;
        if (tow.on && tow.by === i) return { text: '拉住！踩煞車頂住', color: ORANGE };
        if (cart.role === Role.HANG) return { text: tow.on ? '抓緊，要上去了！' : man.hang <= 0 ? '手滑了……' : `抓緊！還能撐 ${Math.max(0, man.hang).toFixed(1)} 秒`, color: CORAL };
        if (option?.kind === 'rescue') return { text: `${key}拉他上來！`, color: ORANGE };
        if (option?.kind === 'board') return { text: `${key}抓上隊友的車`, color: ORANGE };
        if (option?.kind === 'scoop') return { text: `${key}載他一程`, color: ORANGE };
        if (cart.role === Role.RIDE) return { text: touch ? `搖桿往前推可以助推　${wait}` : `${pane ? '↑' : 'W'} 助推　${key.trim()} 跳車　${wait}`, color: PANEL };
        if (cart.role === Role.FOOT && man.rope > 0 && crew.driver(i) >= 0) return { text: `快抓上隊友的車　安全繩 ${Math.ceil(man.rope)} 秒後來接`, color: PANEL };
        if (cart.role === Role.FOOT) return { text: `跑去搭車或到存點圈　${wait}`, color: PANEL };
        return null;
    }

    /** 隊友頭上的名牌；掛在崖邊時換成求救倒數，看不到也會貼在畫面邊緣。 */
    private mark(pane: number, i: number, x0: number, x1: number, h: number) {
        const { match, panels: g } = this, label = this.marks[pane], j = 1 - i, { hang } = match.rules.crew.men[j], help = hang > 0;
        const camera = (match.screens.cameras[pane] as Camera).camera, p = match.carts[j].node.worldPosition, at = camera.worldToScreen(this.at, Vec3.set(this.at, p.x, p.y + (help ? 2.3 : 2.75), p.z)), behind = at.z > 1;
        const u = behind ? 1 - at.x / camera.width : at.x / camera.width, v = behind ? 0 : at.y / camera.height, seen = !behind && u > 0.02 && u < 0.98 && v > 0.05 && v < 0.97;
        setSize(label, help ? 22 : 17);
        setText(label, help ? `救命！${hang.toFixed(1)}` : match.online && seen ? match.names[j] : '');
        if (!label.string) return;
        const x = x0 + u * (x1 - x0), y = -h / 2 + v * h;
        if (help) label.node.setPosition(clamp(x, x0 + 90, x1 - 90), clamp(y, -h / 2 + 200, h / 2 - 130));
        else label.node.setPosition(x, y);
        const { x: cx, y: cy } = label.node.position, tip = help ? 40 : 30;
        paintBox(g, label, help ? CORAL : PANEL);
        g.moveTo(cx - 11, cy - tip + 16);
        g.lineTo(cx + 11, cy - tip + 16);
        g.lineTo(cx, cy - tip);
        g.close();
        g.fill();
    }
}
