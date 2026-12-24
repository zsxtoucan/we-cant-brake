import { _decorator, Camera, Color, Component, director, EventKeyboard, Graphics, input, Input, KeyCode, Label, Node, UITransform, Vec3 } from 'cc';
import { DuoMatch } from './DuoMatch';
import { AutoQuality } from './AutoQuality';
import { Duty, GateNote, gateNote } from './GateNote';
import { CHIPS, CORAL, CREAM, DIAL_X, DIAL_Y, DIM, GREEN, MINT, ORANGE, paintBox, paintDial, paintRing, paintSpeedLines, PANEL, setSize, setText, WHITE } from './HudPaint';
import { plateNote, segmentAt } from './Lookout';
import type { RoomLink } from './net/RoomLink';
import { platform } from './Platform';
import { Cart, clamp, MODE_TEXT, Role } from './sim/Cart';
import { TUNE } from './sim/Tuning';
import { TIGHT } from './sim/Work';
const { ccclass, property } = _decorator;

/** 幾毫秒沒有伺服器的消息就提醒連線不穩 */
const SILENT = 1500;
/** 倒數結束後「出發！」停留幾秒 */
const GO_TIME = 0.8;
/** 每個畫面最多幾張名牌：除了自己以外的每個人 */
const TAGS = 5;
/** 機關指示的語氣換成底色：平常、要動手、警告、做得好 */
const TONES = [PANEL, ORANGE, CORAL, GREEN];
/** 拉繩、配重的橫條半長 */
const BAR = 130;

interface Note { text: string; color: Color; /** 比機關的指示還急 */ first?: boolean }

const HELP = {
    online: 'WASD 或方向鍵 駕駛　Shift 煞車　空白鍵 救人／搭車／拉緊　滑鼠左右鍵（或 Z X）撥人\n滑鼠／Q E 轉鏡頭　C 回正　R 提議回存點　H 隱藏　Esc 放開滑鼠',
    solo: 'WASD 或方向鍵 駕駛　Shift 煞車　空白鍵 救人／搭車／拉緊　滑鼠左右鍵（或 Z X）撥人　滑鼠／Q E 轉鏡頭　C 回正\n練習　G 撥人　T 追撞　B 合車　Y 搭便車　U 救援　｜　P 第二位玩家　R 回存點　H 隱藏　Esc 放開滑鼠',
    shared: 'P1　WASD 駕駛　左 Shift 煞車　空白鍵 救人／搭車／拉緊　滑鼠左右鍵（或 Z X）撥人　滑鼠／Q E 轉鏡頭　C 回正\nP2　方向鍵　右 Shift 煞車　Enter 救人／搭車／拉緊　N M 撥人　J L 轉鏡頭　O 回正　｜　0 1 2 切畫面　P 換成電腦　R 回存點',
};

/** 遊戲中的介面：每個畫面一個速度表與提示、隊友名牌與求救標記；上方是全程進度與機關的進度，中央顯示互動訊息。H 可以全部隱藏。用手指操作時換一套排法，讓出兩個下角給搖桿與按鈕。 */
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
    @property({ type: [Label], tooltip: '隊友頭上的名牌，左畫面五張、右畫面五張；求救時換成倒數' })
    marks: Label[] = [];
    @property({ type: Label, tooltip: '走到第幾段' })
    route: Label = null!;
    @property({ type: Label, tooltip: '全員合作的機關叫什麼' })
    gate: Label = null!;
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

    /** 連線時由房間介面指定，單機是 null */
    link: RoomLink | null = null;
    /** 房間介面打開時整個收起來 */
    covered = false;
    /** 對話框開著時按什麼都沒用，提示與警告先收起來 */
    idle = false;

    private hidden = false;
    private wait = 0;
    private go = 0;
    private clock = 0;
    private readonly at = new Vec3();
    private readonly tint = new Color();
    /** 每張名牌為了不和別人的疊在一起，往上移了多少 */
    private readonly lifts = Array.from({ length: TAGS * 2 }, () => 0);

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
        const { match, panels: g } = this, { mode } = match.screens, t = this.content.getComponent(UITransform)!, w = t.width, h = t.height, { touch } = platform;
        this.clock += dt;
        g.clear();
        let gate: GateNote | null = null;
        for (let pane = 0; pane < 2; pane++) {
            const shown = mode === 0 || mode === pane + 1;
            for (const list of [this.speeds, this.modes, this.notes]) list[pane].node.active = shown;
            for (let k = 0; k < TAGS; k++) this.marks[pane * TAGS + k].node.active = shown;
            if (!shown) continue;
            const note = gateNote(match.rules, match.who(pane), match.names, touch ? '按住「拉緊」' : pane ? '按住 Enter' : '按住空白鍵', touch ? '搖桿左右' : pane ? '左右方向鍵' : ' A／D ');
            gate ??= note;
            this.player(pane, mode === 0 && pane === 1 ? 0 : -w / 2, mode === 0 && pane === 0 ? 0 : w / 2, h, note, dt);
        }
        if (mode === 0) { g.fillColor = CREAM; g.rect(-2, -h / 2, 4, h - 74); g.fill(); }
        this.progress(w, h);
        this.center(dt, this.teamwork(gate, h / 2 - 78));
        paintBox(g, this.status);
        paintBox(g, this.stats);
        this.wait -= dt;
        if (this.wait > 0) return;
        this.wait = 0.25;
        this.corners(mode);
    }

    /** 上方：整條路分成幾段，走到哪裡、大家在哪裡。 */
    private progress(w: number, h: number) {
        const { match, panels: g } = this, { rules } = match, { segments, stops } = rules.route, total = rules.course.path.length, wide = Math.min(440, w - 540), x0 = -wide / 2, y = h / 2 - 26, me = match.carts[match.who(0)].state, x = (s: number) => x0 + clamp(s / total, 0, 1) * wide, safe = stops[rules.shared].s;
        g.fillColor = PANEL;
        g.roundRect(x0 - 14, y - 15, wide + 28, 30, 15);
        g.fill();
        segments.forEach(({ s }, k) => {
            const a = x(s) + 1.5, b = x(segments[k + 1]?.s ?? total) - 1.5, done = clamp(x(safe), a, b); // 亮的是全隊都通過、不會再退回去的部分
            g.fillColor = DIM;
            g.roundRect(a, y - 4, b - a, 8, 4);
            g.fill();
            if (done - a < 1) return;
            g.fillColor = MINT;
            g.roundRect(a, y - 4, done - a, 8, 4);
            g.fill();
        });
        const own = match.who(0);
        for (const i of [...rules.roster].sort((a, b) => Number(a === own) - Number(b === own))) { // 自己畫在最上面
            const big = i === own;
            g.fillColor = CREAM;
            g.circle(x(match.carts[i].state.at), y, big ? 10 : 7.5);
            g.fill();
            g.fillColor = CHIPS[i];
            g.circle(x(match.carts[i].state.at), y, big ? 7.5 : 5.5);
            g.fill();
        }
        const { index, name } = segmentAt(rules, me.at);
        setText(this.route, `${index}／${segments.length}　${name}`);
        this.route.node.setPosition(0, y - 28);
    }

    /** 全員合作的機關：名稱、每個人做到哪裡、整體進度。回傳下面還空著的高度。 */
    private teamwork(gate: GateNote | null, top: number) {
        const { match, panels: g } = this, show = gate && !this.idle ? gate : null;
        setText(this.gate, show?.title ?? '');
        if (!show) return top - 22;
        const { roster } = match.rules, gap = 44, wide = Math.max(this.gate.getComponent(UITransform)!.width + 48, roster.length * gap + 36, 250), tall = show.progress < 0 ? 92 : 112, y = top - 62;
        g.fillColor = PANEL;
        g.roundRect(-wide / 2, top - tall, wide, tall, 18);
        g.fill();
        this.gate.node.setPosition(0, top - 21);
        roster.forEach((i, k) => {
            const x = (k - (roster.length - 1) / 2) * gap, duty = show.duties[k], c = CHIPS[i];
            g.fillColor = this.tint.set(c.r, c.g, c.b, duty === Duty.AWAY ? 120 : 255);
            g.circle(x, y, 14);
            g.fill();
            if (duty === Duty.AWAY || duty === Duty.SLIP && Math.sin(this.clock * 14) < 0) return;
            g.lineWidth = 4;
            g.strokeColor = duty === Duty.WORKING ? MINT : duty === Duty.SLIP ? CORAL : CREAM;
            g.circle(x, y, 17.5);
            g.stroke();
            if (duty !== Duty.WORKING) return;
            g.strokeColor = WHITE;
            g.moveTo(x - 6.5, y);
            g.lineTo(x - 1.5, y - 5.5);
            g.lineTo(x + 7, y + 5.5);
            g.stroke();
        });
        if (show.progress >= 0) this.bar(0, top - 97, wide / 2 - 22, 5, 0, show.progress, MINT);
        return top - tall - 34;
    }

    /** 一條橫桿：half 是半長，從左邊算起 from～to（0～1）塗上顏色。 */
    private bar(x: number, y: number, half: number, r: number, from: number, to: number, color: Color) {
        const g = this.panels;
        g.fillColor = DIM;
        g.roundRect(x - half, y - r, half * 2, r * 2, r);
        g.fill();
        if (to - from < 0.02) return;
        g.fillColor = color;
        g.roundRect(x - half + from * half * 2, y - r, (to - from) * half * 2, r * 2, r);
        g.fill();
    }

    /** 畫面中央：倒數、互動訊息、重來提議、連線不穩、滑鼠提醒。top 是訊息的高度，在機關的進度下面。 */
    private center(dt: number, top: number) {
        if (this.idle) {
            for (const label of [this.count, this.toast, this.mouse]) setText(label, '');
            return;
        }
        const { match, link, panels: g } = this, now = performance.now(), left = link?.predictor?.countdown(now) ?? 0, unsure = !!link?.predictor && !link.predictor.clock.ready, silent = !!link?.predictor?.running && link.predictor.silence(now) > SILENT;
        if (left > 0) this.go = GO_TIME;
        else this.go = unsure ? 0 : Math.max(0, this.go - dt); // 剛接上、還沒對好時間時不知道是不是在倒數
        setText(this.count, left > 0 ? `${Math.ceil(left)}` : this.go > 0 ? '出發！' : '');
        setText(this.toast, silent ? '連線不穩，等伺服器回應……' : match.message || this.retryNote());
        this.toast.node.setPosition(0, top);
        paintBox(g, this.toast, silent ? CORAL : PANEL);
        setText(this.mouse, match.stage.chases[0].mouseFree ? '點一下畫面，用滑鼠轉鏡頭' : '');
        this.mouse.node.setPosition(0, top - 58);
        paintBox(g, this.mouse);
    }

    /** 連線時重來要過半數的人同意。 */
    private retryNote() {
        const { match } = this, { carts, roster } = match.rules, votes = roster.filter((i) => carts[i].retry > 0);
        if (!match.online || !votes.length) return '';
        const need = Math.floor(roster.length / 2) + 1, tally = `${need > 2 ? `（${votes.length}／${need}）` : ''}　${Math.ceil(Math.max(...votes.map((i) => carts[i].retry)))}`;
        return votes.indexOf(match.me) >= 0 ? `已提議重來，等隊友同意${tally}` : `${votes.map((i) => match.names[i]).join('、')} 想回存點重來${platform.touch ? '' : '，按 R 同意'}${tally}`;
    }

    private get quality() {
        return this.match.getComponent(AutoQuality)!;
    }

    private corners(mode: number) {
        const { match, link } = this, { stage } = match, info = link?.info, predictor = link?.predictor, pace = `${Math.round(stage.fps)} FPS　畫質 ${Math.round(this.quality.scale * 100)}%`, load = `${pace}　CPU ${stage.cpu.toFixed(1)} ms　繪製 ${director.root!.device.numDrawCalls}`;
        this.help.string = platform.touch ? '' : info ? HELP.online : match.practice.botOn ? HELP.solo : HELP.shared;
        if (!info || !predictor) {
            const { players, botOn } = match.practice, bots = players - (botOn ? 1 : 2);
            this.status.string = `單機練習　${botOn ? 1 : 2} 位玩家${bots > 0 ? `、${bots} 位電腦` : ''}${platform.touch ? `\n${pace}` : botOn && mode === 1 ? '' : `\n畫面　${['左右分割', 'P1 視角', 'P2 視角'][mode]}`}`;
            this.stats.string = platform.touch ? '' : `${load}\n${match.lastEvent}`;
            return;
        }
        const mates = info.seats.map((s, i) => (s && i !== match.me && (!platform.touch || s.away || s.ping > 250) ? `${s.name}　${s.away ? '切到別的畫面' : `${s.ping} ms`}` : '')).filter(Boolean);
        this.status.string = [`房號　${info.code}`, ...mates, ...(platform.touch ? [pace, `延遲 ${Math.round(predictor.clock.rtt)} ms`] : [])].join('\n');
        this.stats.string = platform.touch ? '' : `${load}\n延遲 ${Math.round(predictor.clock.rtt)} ms　校正 ${predictor.stats.fixes} 次　最大 ${predictor.stats.worst.toFixed(2)} m\n${match.lastEvent}`;
    }

    /** 一個畫面的速度表、速度線、拳套冷卻、提示與手上的工作；x0～x1 是它的範圍。 */
    private player(pane: number, x0: number, x1: number, h: number, gate: GateNote | null, dt: number) {
        const { match, panels: g } = this, { rules } = match, i = match.who(pane), bond = rules.pair(i), cart = match.carts[i].state, ratio = cart.speed / TUNE.maxSpeed, red = TUNE.flipSpeed / TUNE.maxSpeed;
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
        mode.string = touch && driving ? '煞車' : `km/h\n${bond ? '合車・' : ''}${MODE_TEXT[cart.mode]}`;

        const said = this.idle ? null : this.advice(pane, i, cart, gate);
        note.node.setPosition(mid, -h / 2 + low);
        setSize(note, split ? 21 : 26);
        setText(note, said?.text ?? '');
        if (said) paintBox(g, note, said.color);
        this.tags(pane, i, x0, x1, h, dt);
        if (!this.idle) this.labour(i, cart, mid, -h / 2 + low + 60);
    }

    /** 現在最該讓這位玩家知道的一件事。 */
    private advice(pane: number, i: number, cart: Cart, gate: GateNote | null): Note | null {
        const { match } = this, { rules } = match, { touch } = platform, driving = cart.role === Role.DRIVE;
        if (cart.flip > 0) return { text: '▲ 翻車！', color: CORAL };
        const crew = this.crewNote(pane, i, cart);
        if (crew?.first) return crew;
        if (gate) return { text: gate.text, color: TONES[gate.tone] };
        if (crew) return crew;
        const ahead = match.ahead[pane];
        if (ahead) return { text: ahead.text, color: CORAL };
        if (driving && !rules.pair(i) && cart.cooldown <= 0 && rules.aim(i) >= 0) {
            const [left, right] = pane ? ['N', 'M'] : match.stage.chases[0].mouseReady ? ['左鍵', '右鍵'] : ['Z', 'X'];
            return { text: touch ? '把前面那台車撥開！' : `${left} ↖　撥開　↗ ${right}`, color: ORANGE };
        }
        if (driving && cart.speed > TUNE.flipSpeed && cart.bounced <= 0) return { text: '▲ 紅區！急煞會翻車', color: CORAL };
        const plate = driving ? plateNote(rules, i) : '';
        if (plate) return { text: plate, color: PANEL };
        return rules.crew.option(i)?.kind === 'call' ? { text: `${touch ? '按「追上」' : pane ? 'Enter' : '空白鍵'}　安全繩帶你追上隊伍`, color: PANEL } : null;
    }

    /** 救援與搭車的提示；沒有就回傳 null，讓位給其他提示。 */
    private crewNote(pane: number, i: number, cart: Cart): Note | null {
        const { crew } = this.match.rules, man = crew.men[i], { touch } = platform, key = touch ? '' : pane ? 'Enter　' : '空白鍵　', option = crew.option(i), wait = `新車 ${Math.max(0, Math.ceil(TUNE.newCartTime - man.cartless))} 秒`;
        if (crew.pulling(i) >= 0) return { text: '拉住！踩煞車頂住', color: ORANGE, first: true };
        if (cart.role === Role.HANG) return { text: man.puller >= 0 ? '抓緊，要上去了！' : man.hang <= 0 ? '手滑了……' : `抓緊！還能撐 ${Math.max(0, man.hang).toFixed(1)} 秒`, color: CORAL, first: true };
        if (option?.kind === 'rescue') return { text: `${key}拉${this.match.names[option.target]}上來！`, color: ORANGE, first: true };
        if (option?.kind === 'board') return { text: `${key}抓上${this.match.names[option.target]}的車`, color: ORANGE };
        if (option?.kind === 'scoop') return { text: `${key}載${this.match.names[option.target]}一程`, color: ORANGE };
        if (cart.role === Role.RIDE) return { text: touch ? `搖桿往前推可以助推　${wait}` : `${pane ? '↑' : 'W'} 助推　${key.trim()} 跳車　${wait}`, color: PANEL };
        if (cart.role === Role.FOOT && man.rope > 0 && crew.driver(i) >= 0) return { text: `快抓上隊友的車　安全繩 ${Math.ceil(man.rope)} 秒後來接`, color: PANEL };
        if (cart.role === Role.FOOT) return { text: `跑去搭車或到存點圈　${wait}`, color: PANEL };
        return null;
    }

    /** 手上正在做的事：拉扯與拉人的進度、鋼索繃得多緊、配重在哪裡。 */
    private labour(i: number, cart: Cart, x: number, y: number) {
        const { panels: g } = this, { rules } = this.match, { crew, work } = rules, bond = rules.pair(i), held = crew.pulling(i), hand = work.hands[i];
        const back = () => { g.fillColor = PANEL; g.roundRect(x - BAR - 10, y - 18, BAR * 2 + 20, 36, 18); g.fill(); };
        if (work.carrying && !work.pulls(i)) { // 配重：把亮點推進亮框；快換邊時另一邊的框先閃
            const at = (v: number) => x + v * (BAR - 14), half = work.half * (BAR - 14), box = (side: number, color: Color) => {
                g.lineWidth = 4;
                g.strokeColor = color;
                g.roundRect(at(side * TUNE.frameAt) - half, y - 13, half * 2, 26, 9);
                g.stroke();
            };
            back();
            this.bar(x, y, BAR - 4, 3, 0, 0, MINT);
            if (work.warning >= 0 && Math.sin(this.clock * 16) > 0) box(-work.side, ORANGE);
            box(work.side, work.framed(i) ? MINT : CREAM);
            g.fillColor = work.framed(i) ? MINT : ORANGE;
            g.circle(at(hand.weight), y, 10);
            g.fill();
            return;
        }
        if (work.carrying || work.busy(i)) { // 拉緊到白線就算數
            back();
            this.bar(x, y, BAR, 9, 0, hand.tense, work.tight(i) ? MINT : ORANGE);
            g.fillColor = WHITE;
            g.rect(x - BAR + TIGHT * BAR * 2 - 1.5, y - 13, 3, 26);
            g.fill();
            return;
        }
        const pull = bond ? bond.tug / TUNE.tugTime : held >= 0 ? crew.men[held].pull : cart.role === Role.HANG ? crew.men[i].pull : 0;
        if (pull <= 0.05) return;
        back();
        g.fillColor = pull > 0.7 ? CORAL : ORANGE;
        g.roundRect(x - BAR * pull, y - 9, BAR * 2 * pull, 18, 9);
        g.fill();
    }

    /** 隊友頭上的名牌；掛在崖邊時換成求救倒數，看不到也會貼在畫面邊緣。疊在一起時，遠的往上讓。 */
    private tags(pane: number, i: number, x0: number, x1: number, h: number, dt: number) {
        const { match, panels: g } = this, { crew } = match.rules, camera = (match.screens.cameras[pane] as Camera).camera, list: { label: Label; slot: number; j: number; help: boolean; x: number; y: number; far: number }[] = [];
        match.carts.filter((_, j) => j !== i).forEach(({ node, state }, k) => {
            const slot = pane * TAGS + k, label = this.marks[slot], j = k < i ? k : k + 1, { hang, seat } = crew.men[j], help = state.here && hang > 0;
            if (!state.here || !node.active && !help) { setText(label, ''); return; }
            const p = node.worldPosition, at = camera.worldToScreen(this.at, Vec3.set(this.at, p.x, p.y + (help ? 2.3 : state.role === Role.RIDE ? 3.2 + seat * 0.35 : 2.75), p.z)), behind = at.z > 1;
            const u = behind ? 1 - at.x / camera.width : at.x / camera.width, v = behind ? 0 : at.y / camera.height, seen = !behind && u > 0.02 && u < 0.98 && v > 0.05 && v < 0.97;
            setSize(label, help ? 22 : 17);
            setText(label, help ? `救命！${hang.toFixed(1)}` : seen ? match.names[j] : '');
            if (!label.string) { this.lifts[slot] = 0; return; }
            const x = x0 + u * (x1 - x0), y = -h / 2 + v * h;
            list.push({ label, slot, j, help, x: help ? clamp(x, x0 + 90, x1 - 90) : x, y: help ? clamp(y, -h / 2 + 200, h / 2 - 210) : y, far: at.z });
        });
        const put: { x: number; y: number; half: number; tall: number }[] = [];
        for (const { label, slot, j, help, x, y } of list.sort((a, b) => a.far - b.far)) {
            const wide = label.getComponent(UITransform)!.width, half = wide / 2 + 20, tall = help ? 44 : 28;
            let lift = 0;
            for (let hit; (hit = put.find((q) => Math.abs(q.x - x) < q.half + half && Math.abs(q.y - y - lift) < (q.tall + tall) / 2 + 4));) lift = hit.y + (hit.tall + tall) / 2 + 5 - y;
            put.push({ x, y: y + lift, half, tall });
            const up = this.lifts[slot] += (lift - this.lifts[slot]) * (1 - Math.exp(-14 * dt)), cy = y + up, low = cy - tall / 2;
            g.fillColor = help ? CORAL : PANEL;
            g.roundRect(x - half, low, half * 2, tall, tall / 2);
            g.fill();
            g.moveTo(x - 8, low);
            g.lineTo(x + 8, low);
            g.lineTo(x, y - tall / 2 - 10); // 尖端永遠指著那台車
            g.close();
            g.fill();
            label.node.setPosition(help ? x : x + 6, cy);
            if (help) continue;
            g.fillColor = CHIPS[j]; // 和車子同一個顏色，人多時才認得出是誰
            g.circle(x - wide / 2 - 5, cy, 5.5);
            g.fill();
        }
    }
}
