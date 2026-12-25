import { _decorator, Camera, Color, Component, director, EventKeyboard, Graphics, input, Input, KeyCode, Label, Node, UITransform, Vec3 } from 'cc';
import { DuoMatch } from './DuoMatch';
import { AutoQuality } from './AutoQuality';
import { Duty, GateNote, gateNote, WAYS, Words } from './GateNote';
import { Cards, km } from './Guide';
import { AREAS, CHIPS, CORAL, CREAM, DIAL_X, DIAL_Y, DIM, GREEN, MINT, ORANGE, paintBox, paintDial, paintDread, paintHeat, paintHook, paintRing, paintSpeedLines, PANEL, setSize, setText, WHITE } from './HudPaint';
import { areaAt, gathering, leashNote, plateNote, segmentAt } from './Lookout';
import type { RoomLink } from './net/RoomLink';
import { platform } from './Platform';
import { Cart, clamp, MODE_TEXT, Role } from './sim/Cart';
import { Job } from './sim/Layout';
import type { Match } from './sim/Match';
import { haste, rush, TUNE } from './sim/Tuning';
import { TIGHT } from './sim/Work';
const { ccclass, property } = _decorator;

/** 幾毫秒沒有伺服器的消息就提醒連線不穩 */
const SILENT = 1500;
/** 倒數結束後「出發！」停留幾秒 */
const GO_TIME = 0.8;
/** 每個畫面最多幾張名牌：除了自己以外的每個人；名牌低於畫面高度的幾成時，車子已經在畫面外，不顯示才不會蓋住提示 */
const TAGS = 5, LOWEST = 0.24;
/** 頭上坐著人的，名牌往右移幾公尺 */
const BESIDE = 1.25;
/** 機關指示的語氣換成底色：平常、要動手、警告、做得好 */
const TONES = [PANEL, ORANGE, CORAL, GREEN];
/** 拉繩、配重的橫條半長 */
const BAR = 130;
/** 雷達條往後、往前各看幾公尺 */
const BACK = 100, FRONT = 160;
/** 操作說明一開始停留幾秒；之後停著不動這麼久才再出現 */
const HELP_TIME = 40, HELP_STILL = 5;
/** 從後面追來的東西離多遠開始提醒 m */
const NEAR = 45;
/** 翻車之後，原因停留幾秒 */
const WHY = 2.6;
/** 大字卡滑進來的秒數 */
const SLIDE = 0.22;
/** 拉扯的箭頭：隊友在車頭方向的幾度以外才畫（前面的看得到），離車子左右、上下各多遠 */
const HIDDEN = 100 * Math.PI / 180, ROUND = [190, 140], ARROW = [[1.7, 0], [-0.9, 1], [-0.35, 0], [-0.9, -1]];

interface Note { text: string; color: Color; /** 比機關的指示還急 */ first?: boolean }

/** 操作說明。key 是超載鍵。 */
const HELP = {
    online: (key: string) => `WASD 或方向鍵 駕駛　Shift 煞車（點放比較短）　${key} 按住超載　空白鍵 救人／上車／鉤住／拉緊　滑鼠左右鍵（或 Z X）撥人、敲頭\n鉤著後車時 A D＋空白鍵 甩開　滑鼠／Q F 轉鏡頭　C 回正　R 提議回存點　H 隱藏　Esc 放開滑鼠`,
    solo: (key: string) => `WASD 或方向鍵 駕駛　Shift 煞車（點放比較短）　${key} 按住超載　空白鍵 救人／上車／鉤住／拉緊　滑鼠左右鍵（或 Z X）撥人、敲頭\n鉤著後車時 A D＋空白鍵 甩開　滑鼠／Q F 轉鏡頭　C 回正　R 回存點　P 第二位玩家　H 隱藏　Esc 選單與練習`,
    shared: (key: string) => `P1　WASD 駕駛　左 Shift 煞車　${key} 超載　空白鍵 救人／上車／拉緊　滑鼠左右鍵（或 Z X）撥人、敲頭　滑鼠／Q F 轉鏡頭　C 回正\nP2　方向鍵　右 Shift 煞車　／ 超載　Enter 救人／上車／拉緊　N M 撥人、敲頭　J L 轉鏡頭　O 回正　｜　0 1 2 切畫面　P 換成電腦　R 回存點`,
};

/** 遊戲中的介面：每個畫面一個速度表與提示、隊友名牌與求救標記；上方是全程進度、前後的隊友與機關的進度，中央顯示大字卡與互動訊息。H 可以全部隱藏。用手指操作時換一套排法，讓出兩個下角給搖桿與按鈕。 */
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
    @property({ type: [Label], tooltip: '左、右畫面：從後面追上來的東西' })
    rears: Label[] = [];
    @property({ type: [Label], tooltip: '隊友頭上的名牌，左畫面五張、右畫面五張；求救時換成倒數' })
    marks: Label[] = [];
    @property({ type: Label, tooltip: '走了幾公里、現在在哪一段' })
    route: Label = null!;
    @property({ type: Label, tooltip: '全員合作的機關叫什麼' })
    gate: Label = null!;
    @property({ type: Label, tooltip: '大字卡的標題：新的礦區、新的一段、里程碑' })
    card: Label = null!;
    @property({ type: Label, tooltip: '大字卡的說明' })
    cardText: Label = null!;
    @property({ type: Label, tooltip: '互動訊息' })
    toast: Label = null!;
    @property({ type: Label, tooltip: '開始前與崩落橋前的倒數' })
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
    /** 崩落橋前的倒數剛結束，「衝！」還要停幾秒 */
    private dash = 0;
    private clock = 0;
    /** 這一場玩了幾秒、停著不動幾秒；換場重算 */
    private rules: Match | null = null;
    private played = 0;
    private still = 0;
    private readonly cards = new Cards();
    /** 每一課已經提示過幾秒；做過或看夠了就不再出現 */
    private readonly taught: Record<string, number> = {};
    /** 每個畫面剛翻過車，原因還要停幾秒 */
    private readonly why = [0, 0];
    private readonly at = new Vec3();
    private readonly tint = new Color();
    /** 每個畫面被前後兩段安全繩扯得多緊 0～1，鬆了慢慢淡掉 */
    private readonly pulls = [0, 0, 0, 0];
    /** 每張名牌為了不和別人的疊在一起，往上移了多少 */
    private readonly lifts = Array.from({ length: TAGS * 2 }, () => 0);
    /** 上方的進度、機關說明與大字卡用到哪個高度；名牌不能疊上去 */
    private head = 0;

    onEnable() {
        input.on(Input.EventType.KEY_DOWN, this.down, this);
    }

    onDisable() {
        input.off(Input.EventType.KEY_DOWN, this.down, this);
    }

    private down(e: EventKeyboard) {
        if (e.keyCode === KeyCode.KEY_H && !this.covered && !this.idle) this.hidden = !this.hidden;
    }

    /** 這個畫面的操作鍵怎麼說。 */
    private words(pane: number): Words {
        const { touch } = platform, { work } = this.match.rules, name = work.task?.job === Job.SCOUT ? '報路' : work.task?.job === Job.RELAY ? '按住' : '拉緊';
        return touch ? { act: `按住「${name}」`, sides: '搖桿左右', point: '按住「報路」推搖桿' } : pane ? { act: '按住 Enter', sides: '左右方向鍵', point: '按住 Enter 加 ← ↑ →' } : { act: '按住空白鍵', sides: ' A／D ', point: '按住空白鍵加 A W D ' };
    }

    lateUpdate(dt: number) {
        this.content.active = !this.hidden && !this.covered;
        if (!this.content.active) return;
        const { match, panels: g } = this, { rules } = match, { mode } = match.screens, t = this.content.getComponent(UITransform)!, w = t.width, h = t.height, own = match.carts[match.who(0)].state;
        this.clock += dt;
        if (rules !== this.rules || rules.team.time < 0.5) { this.rules = rules; this.played = 0; }
        this.played += dt;
        this.still = own.speed > 0.5 ? 0 : this.still + dt;
        g.clear();
        let gate: GateNote | null = null;
        for (let pane = 0; pane < 2; pane++) {
            const shown = mode === 0 || mode === pane + 1;
            for (const list of [this.speeds, this.modes, this.notes, this.rears]) list[pane].node.active = shown;
            for (let k = 0; k < TAGS; k++) this.marks[pane * TAGS + k].node.active = shown;
            if (!shown) continue;
            const note = gateNote(rules, match.who(pane), match.names, this.words(pane));
            gate ??= note;
            this.player(pane, mode === 0 && pane === 1 ? 0 : -w / 2, mode === 0 && pane === 0 ? 0 : w / 2, h, note, dt);
        }
        if (mode === 0) { g.fillColor = CREAM; g.rect(-2, -h / 2, 4, h - 90); g.fill(); }
        this.progress(w, h);
        this.head = this.titles(this.teamwork(gate, h / 2 - 92), gate, dt);
        this.center(dt, this.head);
        paintBox(g, this.status);
        paintBox(g, this.stats);
        this.wait -= dt;
        if (this.wait > 0) return;
        this.wait = 0.25;
        this.corners(mode);
    }

    // ---------- 上方 ----------

    /** 上面一條是整條路的八個礦區，亮的是全隊都通過、不會再退回去的部分；下面一條放大自己的前後，看得到隊友、存點、機關，以及從後面追來的東西。 */
    private progress(w: number, h: number) {
        const { match, panels: g } = this, { rules } = match, { areas, segments, stops } = rules.route, own = match.who(0), me = match.carts[own].state.at, total = stops[stops.length - 1].s, wide = Math.min(440, w - 560), x0 = -wide / 2, y = h / 2 - 34, top = y + 11, low = y - 8;
        g.fillColor = PANEL;
        g.roundRect(x0 - 16, y - 22, wide + 32, 44, 18);
        g.fill();
        const strip = (a: number, b: number, at: number, half: number, color: Color, alpha = 255) => {
            if (b - a < 1) return;
            g.fillColor = alpha < 255 ? this.tint.set(color.r, color.g, color.b, alpha) : color;
            g.roundRect(a, at - half, b - a, half * 2, Math.min(half, (b - a) / 2));
            g.fill();
        };
        const x = (s: number) => x0 + clamp(s / total, 0, 1) * wide, safe = stops[rules.shared].s;
        areas.forEach(({ s }, k) => {
            const a = x(s) + 1, b = x(areas[k + 1]?.s ?? total) - 1;
            strip(a, b, top, 3.5, AREAS[k], 90);
            strip(a, clamp(x(safe), a, b), top, 3.5, AREAS[k]);
        });
        g.fillColor = CREAM;
        g.circle(x(me), top, 5.5);
        g.fill();

        const from = me - BACK, near = (s: number) => x0 + clamp((s - from) / (BACK + FRONT), 0, 1) * wide, { task } = rules.work, chaser = match.behind[0];
        strip(x0, x0 + wide, low, 3.5, CREAM, 60);
        strip(x0, near(safe), low, 3.5, MINT);
        if (task) strip(near(task.from), near(task.to), low, 3.5, ORANGE);
        if (chaser) strip(x0, near(me - chaser.far), low, 5.5, CORAL);
        g.fillColor = WHITE;
        for (const q of stops) if (q.s > from && q.s < me + FRONT) { g.rect(near(q.s) - 1.5, low - 8, 3, 16); g.fill(); }
        for (const i of [...rules.roster].sort((a, b) => Number(a === own) - Number(b === own))) { // 自己畫在最上面
            const big = i === own, { at } = match.carts[i].state, c = CHIPS[i], out = at < from || at > me + FRONT;
            g.fillColor = this.tint.set(CREAM.r, CREAM.g, CREAM.b, out ? 130 : 255);
            g.circle(near(at), low, big ? 9.5 : 7.5);
            g.fill();
            g.fillColor = this.tint.set(c.r, c.g, c.b, out ? 130 : 255);
            g.circle(near(at), low, big ? 7 : 5.5);
            g.fill();
        }
        const { index, name } = segmentAt(rules, me);
        setText(this.route, `${km(me)}／${km(total, 1)} km　${areas[areaAt(rules, me)].name}　${index}／${segments.length} ${name}`);
        this.route.node.setPosition(0, y - 37);
    }

    /** 全員合作的機關：名稱、每個人做到哪裡、整體進度。回傳下面還空著的高度。 */
    private teamwork(gate: GateNote | null, top: number) {
        const { match, panels: g } = this, show = gate && !this.idle ? gate : null;
        setText(this.gate, show?.title ?? '');
        if (!show) return top - 4;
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
        return top - tall - 14;
    }

    /** 大字卡：到了新的礦區、新的一段、里程碑。機關的說明開著時先讓位。回傳下面還空著的高度。 */
    private titles(top: number, gate: GateNote | null, dt: number) {
        const { match, panels: g, card, cardText } = this, show = this.cards.step(match.rules, match.carts[match.who(0)].state.at, dt, this.idle || !!gate);
        setText(card, show?.title ?? '');
        setText(cardText, show?.text ?? '');
        if (!show) return top;
        const wide = Math.max(card.getComponent(UITransform)!.width, cardText.getComponent(UITransform)!.width) + 64, tall = show.text ? 84 : 56, slide = 26 * Math.max(0, 1 - Math.min(show.stay - this.cards.left, this.cards.left) / SLIDE) ** 2, y = top + slide;
        g.fillColor = PANEL;
        g.roundRect(-wide / 2, y - tall, wide, tall, 18);
        g.fill();
        g.fillColor = show.area < 0 ? ORANGE : AREAS[show.area];
        g.roundRect(-wide / 2 + 14, y - tall + 15, 6, tall - 30, 3);
        g.fill();
        card.node.setPosition(6, y - 28);
        cardText.node.setPosition(6, y - 60);
        return top - tall - 14;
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

    /** 畫面中央：倒數、互動訊息、重來提議、連線不穩、滑鼠提醒。top 是上面用到哪裡。 */
    private center(dt: number, top: number) {
        if (this.idle) {
            for (const label of [this.count, this.toast, this.mouse]) setText(label, '');
            return;
        }
        const { match, link, panels: g } = this, now = performance.now(), left = link?.predictor?.countdown(now) ?? 0, unsure = !!link?.predictor && !link.predictor.clock.ready, silent = !!link?.predictor?.running && link.predictor.silence(now) > SILENT, door = gathering(match.rules, match.who(0));
        if (left > 0) this.go = GO_TIME;
        else this.go = unsure ? 0 : Math.max(0, this.go - dt); // 剛接上、還沒對好時間時不知道是不是在倒數
        const rush = !door && this.dash > 0; // 門開了，倒數就結束；有人走出去重新等的話，門前的狀態還在
        this.dash = door ? (door.left > 0 ? GO_TIME : 0) : Math.max(0, this.dash - dt);
        setText(this.count, left > 0 ? `${Math.ceil(left)}` : this.go > 0 ? '出發！' : door && door.left > 0 ? `${Math.ceil(door.left)}` : rush ? '衝！' : '');
        setText(this.toast, silent ? '連線不穩，等伺服器回應……' : match.message || this.retryNote());
        this.toast.node.setPosition(0, top - 28);
        paintBox(g, this.toast, silent ? CORAL : PANEL);
        setText(this.mouse, match.stage.chases[0].mouseFree ? '點一下畫面，用滑鼠轉鏡頭' : '');
        this.mouse.node.setPosition(0, top - 86);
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
        const kind = info ? 'online' : match.practice.botOn ? 'solo' : 'shared', help = !platform.touch && !this.idle && (this.played < HELP_TIME || this.still > HELP_STILL);
        this.help.string = help ? HELP[kind](platform.turboName) : '';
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

    // ---------- 每個畫面 ----------

    /** 一個畫面的速度表、速度線、拳套冷卻、提示與手上的工作；x0～x1 是它的範圍。 */
    private player(pane: number, x0: number, x1: number, h: number, gate: GateNote | null, dt: number) {
        const { match, panels: g } = this, { rules } = match, i = match.who(pane), cart = match.carts[i].state, over = rush(cart.speed), hot = cart.surge > 0 || cart.stall > 0;
        const split = match.screens.mode === 0, { touch } = platform, driving = cart.role === Role.DRIVE; // 分割時畫面窄：儀表抬高讓開說明文字，提示往左讓開儀表
        const cx = x1 - DIAL_X, cy = -h / 2 + (touch ? DIAL_Y : split ? 172 : 116), low = touch ? 62 : 108, mid = split ? x0 + 218 : (x0 + x1) / 2, note = this.notes[pane], rear = this.rears[pane], speed = this.speeds[pane], mode = this.modes[pane], chaser = this.idle ? null : match.behind[pane];
        if (chaser && chaser.far < NEAR) paintDread(g, x0, x1, h, (1 - chaser.far / NEAR) * (0.75 + 0.25 * Math.sin(this.clock * 9)));
        paintSpeedLines(g, x0, x1, h, Math.max(driving ? clamp((haste(cart.speed) - 0.75) * 4, 0, 1) * 0.3 + over * 1.2 : over, driving && cart.speed > 8 ? cart.draft * 0.5 : 0)); // 快到極速就開始有，超載、尾流、下坡時最濃
        paintDial(g, cx, cy, cart.speed / TUNE.powerLimit, TUNE.maxSpeed / TUNE.powerLimit, touch && driving && match.pad.brake || cart.surge > 0 ? CORAL : PANEL);
        if (cart.hasCart) paintHeat(g, cx, cy, cart.heat, cart.stall > 0 ? CREAM : cart.heat > 0.7 && Math.sin(this.clock * 22) > -0.3 ? CORAL : ORANGE);
        // 內圈細環：拳套冷卻，轉滿變薄荷綠就能再撥；用手指操作時畫在撥人按鈕上
        const ready = 1 - cart.cooldown / TUNE.punchCooldown;
        if (cart.hasCart && !touch) paintRing(g, cx, cy, 66, ready, ready >= 1 ? MINT : ORANGE);
        setSize(speed, touch ? 46 : 54);
        setSize(mode, touch && (driving || cart.role === Role.RIDE) ? 27 : 17);
        speed.node.setPosition(cx, cy + (touch ? 22 : 14));
        speed.string = `${Math.round(cart.speed * 3.6)}`;
        speed.color = over > 0 ? CREAM : WHITE;
        mode.node.setPosition(cx, cy - 28);
        mode.string = touch && driving && !hot ? '煞車' : touch && cart.role === Role.RIDE ? '抱緊' : `km/h\n${this.modeText(i, cart)}`;

        this.why[pane] = cart.flip > 0 ? WHY : Math.max(0, this.why[pane] - dt);
        const said = this.idle ? null : this.advice(pane, i, cart, gate, dt);
        note.node.setPosition(mid, -h / 2 + low);
        setSize(note, split ? 21 : 26);
        setText(note, said?.text ?? '');
        if (said) paintBox(g, note, said.color);
        this.tags(pane, i, x0, x1, h, dt);
        this.tug(pane, i, x0, x1, dt);
        if (!this.idle) this.labour(i, cart, mid, -h / 2 + low + 60, x0);
        setText(rear, chaser && chaser.far < NEAR ? `▼ ${chaser.name}！後面 ${Math.round(chaser.far)} 公尺` : '');
        rear.node.setPosition(mid, -h / 2 + low + 116);
        paintBox(g, rear, CORAL);
    }

    /** 速度表下方的行車狀態。 */
    private modeText(i: number, cart: Cart) {
        const { rules } = this.match, drive = cart.role === Role.DRIVE && cart.grounded && cart.flip <= 0 && cart.bounced <= 0;
        if (cart.surge > 0) return '暴衝！';
        if (cart.stall > 0) return '熄火……';
        if (cart.turbo) return '超載';
        if (drive && cart.draft > 0.5 && cart.speed > 8) return '尾流';
        if (drive && !cart.braking && Math.hypot(cart.stickX, cart.stickY) < 0.05 && cart.rest <= 0 && rules.rolls(i)) return '自動滑行';
        return `${rules.pair(i) ? '合車・' : ''}${MODE_TEXT[cart.mode]}`;
    }

    /** 現在最該讓這位玩家知道的一件事，越急的排越前面。 */
    private advice(pane: number, i: number, cart: Cart, gate: GateNote | null, dt: number): Note | null {
        const { match } = this, { rules } = match, { touch } = platform, driving = cart.role === Role.DRIVE, turbo = touch ? '「超載」' : pane ? '／' : platform.turboName;
        if (driving && (cart.risk > TUNE.flipWarn || cart.tip > 0)) return { text: '▲ 要翻了！放開煞車', color: CORAL };
        if (this.why[pane] > 0) return { text: '▲ 翻車！急轉彎時不能一直踩著煞車', color: CORAL };
        if (cart.surge > 0) return { text: '▲ 過熱暴衝！抓好方向', color: CORAL };
        const crew = this.crewNote(pane, i, cart, dt);
        if (crew?.first) return crew;
        if (cart.stall > 0) return { text: '過熱熄火，等一下才有動力', color: PANEL };
        if (cart.turbo && cart.heat > 0.72) return { text: `▲ 快過熱了！放開 ${turbo}`, color: CORAL };
        if (gate && !gate.soft) return { text: gate.text, color: TONES[gate.tone] };
        if (crew) return crew;
        const leash = leashNote(rules, i, match.names);
        if (leash) return { text: leash.text, color: leash.tied ? GREEN : PANEL };
        const ahead = match.ahead[pane];
        if (ahead && !ahead.calm) return { text: ahead.text, color: CORAL };
        if (gate) return { text: gate.text, color: TONES[gate.tone] };
        const door = gathering(rules, i);
        if (door) return { text: door.left > 0 ? door.held ? '等他落地，馬上繼續倒數' : '全員到齊！倒數完一起衝' : door.away.indexOf(i) >= 0 ? '前面的橋會崩！到門前集合' : `等 ${door.away.length > 2 ? `${door.away.length} 個人` : door.away.map((j) => match.names[j]).join('、')} 到門前集合`, color: door.left > 0 ? ORANGE : PANEL };
        if (ahead) return { text: ahead.text, color: PANEL };
        const plate = driving ? plateNote(rules, i) : '';
        if (plate) return { text: plate, color: PANEL };
        if (rules.crew.option(i)?.kind === 'call') return { text: `${touch ? '按「追上」' : pane ? 'Enter' : '空白鍵'}　安全繩帶你追上隊伍`, color: PANEL };
        return driving ? this.lesson(pane, i, cart, turbo, dt) : null;
    }

    /** 一課提示：總共顯示 seconds 秒，看夠了就不再出現。 */
    private teach(name: string, seconds: number, dt: number, text: string, color = PANEL): Note | null {
        const seen = this.taught[name] ?? 0;
        if (seen >= seconds) return null;
        this.taught[name] = seen + dt;
        return { text, color };
    }

    /** 滑鼠還沒交給鏡頭時，左右手改用 Z、X。 */
    private hands(pane: number) {
        return pane ? ['N', 'M'] : this.match.stage.chases[0].mouseReady ? ['左鍵', '右鍵'] : ['Z', 'X'];
    }

    /** 新手提示：用得到的時候才出現，看夠了或做過了就不再說。 */
    private lesson(pane: number, i: number, cart: Cart, turbo: string, dt: number): Note | null {
        const { match, taught } = this, { rules } = match, { hooks } = rules, { touch } = platform, key = pane ? 'Enter' : '空白鍵', option = rules.crew.option(i), hooked = hooks.front(i) >= 0, pulling = hooks.rear(i) >= 0;
        const teach = (name: string, seconds: number, text: string, color = PANEL) => this.teach(name, seconds, dt, text, color);
        if (cart.turbo) taught.turbo = Infinity;
        if (cart.punches > 4) taught.punch = Infinity;
        if (hooked) taught.hook = Infinity;
        const [left, right] = this.hands(pane), free = cart.cooldown <= 0 && !rules.pair(i), side = free ? [-1, 1].find((dir) => rules.beside(i, dir) >= 0) : undefined;
        let note: Note | null = null;
        if (side) note = teach('ram', 8, touch ? '並排了！按箭頭把他頂開' : `並排了！按${side < 0 ? left : right}把他頂開`, ORANGE);
        if (!note && free && rules.aim(i) >= 0) note = teach('punch', 20, touch ? '把前面那台車撥開！' : `${left} ↖　撥開　↗ ${right}`, ORANGE);
        if (!note && option?.kind === 'hook') note = teach('hook', 10, `${touch ? '按「鉤住」鉤住' : `${key}　鉤住`}${match.names[option.target]}，繃緊時放手會被甩出去`);
        if (!note && pulling) note = teach('fling', 10, touch ? '後面拖著一台車：搖桿推左右再按「甩開」，把他甩出去' : `後面拖著一台車：按住${pane ? '左右方向鍵' : ' A 或 D '}再按${key}，把他甩出去`);
        if (!note && (hooked || pulling)) note = teach('unhook', 8, touch ? '按「解開」平順放開車鉤' : `${key}　平順解開車鉤`);
        if (!note && cart.draft > 0.6) note = teach('draft', 6, '尾流！跟在隊友正後方會越開越快');
        if (!note && rules.rolls(i) && !cart.stickX && !cart.stickY && cart.speed > 3) note = teach('cruise', 6, '不按前進也會自己往前滑；要停就往後拉或踩煞車');
        if (!note && cart.at > 320 && cart.speed > 11 && cart.heat === 0) note = teach('turbo', 8, touch ? '按住「超載」可以衝更快，兩秒會過熱' : `按住 ${turbo} 可以超載衝刺，兩秒會過熱`);
        return note;
    }

    /** 救援與坐在頭上時的提示；沒有就回傳 null，讓位給其他提示。等復活時不倒數：看帽燈多亮、空車追到哪裡就知道。 */
    private crewNote(pane: number, i: number, cart: Cart, dt: number): Note | null {
        const { crew } = this.match.rules, man = crew.men[i], { touch } = platform, key = touch ? '' : pane ? 'Enter　' : '空白鍵　', option = crew.option(i), [left, right] = this.hands(pane);
        const { tie } = this.match.rules, held = crew.holding(i);
        if (held >= 0) return { text: tie.line(i).indexOf(held) >= 0 ? this.towed(pane, i, cart, held) : '拉住！踩煞車頂住', color: this.match.crew.slipping[i] ? CORAL : ORANGE, first: true };
        if (cart.role === Role.HANG) return { text: tie.knots[i].loose ? '飛出去了！抓緊繩子' : man.puller >= 0 ? '抓緊，要上去了！' : crew.net(i) ? man.hang > TUNE.netBack ? `掉到護網上了！等隊友來拉，或 ${Math.ceil(man.hang)} 秒後彈回去` : '護網要把你彈回去了！' : man.hang <= 0 ? '手滑了……' : `抓緊！還能撐 ${Math.max(0, man.hang).toFixed(1)} 秒`, color: CORAL, first: true };
        if (option?.kind === 'rescue') return { text: `${key}拉${this.match.names[option.target]}上來！`, color: ORANGE, first: true };
        if (option?.kind === 'board') return { text: `${key}坐到${this.match.names[option.target]}頭上`, color: ORANGE };
        if (option?.kind === 'scoop') return { text: `${key}載${this.match.names[option.target]}一程`, color: ORANGE };
        if (cart.role === Role.RIDE) return this.teach('stack', 14, dt, touch ? '按「敲」敲下面的頭　搖桿往前推 助推　左右推 壓重心' : `${left}${right.length > 1 ? '、' : ' '}${right} 敲下面的頭　${pane ? '↑' : 'W'} 助推　${pane ? '← →' : 'A D'} 壓重心`) ?? (man.guest ? { text: `${key}下車`, color: PANEL } : null);
        if (cart.role === Role.FOOT && man.rope > 0 && crew.driver(i) >= 0) return { text: '快跑去隊友的車旁邊！等一下安全繩也會來接', color: PANEL };
        if (cart.role === Role.FOOT) return { text: '跑去找隊友，或到存點圈領車', color: PANEL };
        return null;
    }

    /** 安全繩繃緊了，那一頭的隊友卻在鏡頭後面：在車子周圍畫一個箭頭，指著正被往哪邊扯；越緊越大。 */
    private tug(pane: number, i: number, x0: number, x1: number, dt: number) {
        const { match, panels: g } = this, { tie } = match.rules, line = tie.line(i), at = line.indexOf(i), own = match.carts[i].state, yaw = match.stage.chases[pane].yaw * Math.PI / 180;
        [line[at - 1], line[at + 1]].forEach((j, n) => {
            const k = pane * 2 + n, mate = j === undefined ? null : match.carts[j].state, dx = mate ? mate.x - own.x : 0, dz = mate ? mate.z - own.z : 0, over = mate && mate.role !== Role.HANG && own.role !== Role.HANG ? Math.hypot(dx, mate.y - own.y, dz) - tie.long(i) : -1;
            const turn = Math.atan2(dx * Math.cos(yaw) + dz * Math.sin(yaw), dx * Math.sin(yaw) - dz * Math.cos(yaw)), pull = this.pulls[k] = Math.max(0, this.pulls[k] - dt * 2.5, over > 0 && Math.abs(turn) > HIDDEN ? clamp(0.35 + over * 0.6, 0, 1) : 0);
            if (!mate || pull <= 0) return;
            const ux = Math.sin(turn), uy = Math.cos(turn), x = (x0 + x1) / 2 + ux * Math.min(ROUND[0], (x1 - x0) * 0.19), y = uy * ROUND[1] - 40, r = 13 + 11 * pull; // 分割畫面窄，靠近一點才不會蓋到速度表
            ARROW.forEach(([tip, side], c) => { // 尾巴有缺口，斜著擺也看得出指哪邊
                const px = x + (ux * tip - uy * side) * r, py = y + (uy * tip + ux * side) * r;
                if (c) g.lineTo(px, py);
                else g.moveTo(px, py);
            });
            g.close();
            g.lineWidth = 12;
            g.strokeColor = PANEL;
            g.stroke();
            g.fillColor = pull > 0.8 ? CORAL : ORANGE;
            g.fill();
        });
    }

    /** 串著安全繩，隊友掛在外面：照這個畫面看到的方向，說我正被往哪邊拖、要按哪個鍵。 */
    private towed(pane: number, i: number, cart: Cart, held: number) {
        const { rules, stage, names } = this.match, key = platform.touch ? '按住「煞車」' : pane ? '按住右 Shift 煞車' : '按住 Shift 煞車';
        if (rules.tie.slack(held, i)) return `${names[held]}飛出去了！${key}`; // 繩子還沒拉直，現在踩還來得及
        if (cart.wantBrake) return `頂住了！正在把${names[held]}拉上來`;
        const yaw = stage.chases[pane].yaw * Math.PI / 180, dx = rules.carts[held].x - cart.x, dz = rules.carts[held].z - cart.z, side = dx * Math.cos(yaw) + dz * Math.sin(yaw), ahead = dx * Math.sin(yaw) - dz * Math.cos(yaw);
        if (Math.abs(side) < Math.abs(ahead) * 0.5) return `被往${ahead > 0 ? '前' : '後'}拖！${key}`;
        return side < 0 ? `◀ 被往左拖！${key}` : `被往右拖！${key} ▶`;
    }

    /** 手上正在做的事：拉扯與拉人的進度、鋼索繃得多緊、配重在哪裡、報路的燈號圖。 */
    private labour(i: number, cart: Cart, x: number, y: number, x0: number) {
        const { panels: g } = this, { rules } = this.match, { crew, work } = rules, bond = rules.pair(i), held = crew.holding(i), hand = work.hands[i], rope = rules.hooks.ropes[i];
        const back = () => { g.fillColor = PANEL; g.roundRect(x - BAR - 10, y - 18, BAR * 2 + 20, 36, 18); g.fill(); };
        if (work.task?.job === Job.SCOUT && this.scout(i, x, y, x0)) return;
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
        if (bond && bond.tug <= 0.05) { // 合著：畫一對車鉤，有人按了就張開變亮
            g.fillColor = PANEL;
            g.roundRect(x - 44, y - 20, 88, 40, 20);
            g.fill();
            paintHook(g, x, y, 26, bond.free ? MINT : CREAM, bond.free > 0);
        }
        const pull = bond ? bond.tug / TUNE.tugTime : held >= 0 ? crew.men[held].pull : cart.role === Role.HANG ? crew.men[i].pull : rope.on ? rope.strain : 0;
        if (pull <= 0.05) return;
        back();
        g.fillColor = pull > 0.7 ? CORAL : ORANGE;
        g.roundRect(x - BAR * pull, y - 9, BAR * 2 * pull, 18, 9);
        g.fill();
    }

    /** 報路：觀察台上的人看得到每一排哪條車道安全，以及隊友走到哪裡；要過去的人看到隊友報的是哪一條。回傳有沒有畫。 */
    private scout(i: number, x: number, y: number, x0: number) {
        const { panels: g } = this, { match } = this, { work, spots, roster } = match.rules, task = work.task!, { rows } = task;
        const cell = (cx: number, cy: number, w: number, h: number, color: Color, alpha = 255) => { g.fillColor = this.tint.set(color.r, color.g, color.b, alpha); g.roundRect(cx - w / 2, cy - h / 2, w, h, 7); g.fill(); };
        if (work.holds(i)) {
            if (!work.ready(i)) return false;
            const wide = 56, tall = 30, cx = x0 + 150, bottom = 20 - (rows.length - 1) * tall / 2, dot = (s: number) => { // 里程換成圖上的高度：照前後兩排的比例
                let k = 0;
                while (k < rows.length && rows[k] < s) k++;
                const a = k ? rows[k - 1] : task.start, b = k < rows.length ? rows[k] : task.end;
                return bottom + (k - 1 + clamp((s - a) / (b - a), 0, 1)) * tall;
            };
            g.fillColor = PANEL;
            g.roundRect(cx - wide * 1.5 - 14, bottom - tall * 1.5 - 8, wide * 3 + 28, (rows.length + 2) * tall + 16, 16);
            g.fill();
            rows.forEach((_, k) => { for (const lane of [-1, 0, 1]) { const safe = work.safe(task, k) === lane; cell(cx + lane * wide, bottom + k * tall, wide - 6, tall - 7, safe ? MINT : CORAL, safe ? 255 : 90); } });
            for (const j of roster) if (!work.holds(j) && spots[j].s > task.start - 6 && spots[j].s < task.end + 6) { // 隊友在圖上的位置
                const px = cx + clamp(spots[j].d / 5.7, -1.2, 1.2) * wide, py = clamp(dot(spots[j].s), bottom - tall, bottom + rows.length * tall);
                g.fillColor = CREAM;
                g.circle(px, py, 9);
                g.fill();
                g.fillColor = CHIPS[j];
                g.circle(px, py, 6.5);
                g.fill();
            }
        } else if (!work.open || spots[i].s > task.end) return false;
        const { signal } = work;
        for (const lane of [-1, 0, 1]) {
            const on = signal === lane, cx = x + lane * 74;
            cell(cx, y + 4, 68, 44, on ? MINT : PANEL, on ? 255 : 200);
            g.lineWidth = 5; // 往左、往前、往右的箭頭
            g.strokeColor = on ? PANEL : DIM;
            const dx = lane, dy = lane ? 0 : 1, cy = y + 4;
            g.moveTo(cx - dx * 13, cy - dy * 13);
            g.lineTo(cx + dx * 13, cy + dy * 13);
            g.moveTo(cx + dx * 13 - (dx + dy) * 9, cy + dy * 13 - (dx + dy) * 9);
            g.lineTo(cx + dx * 13, cy + dy * 13);
            g.lineTo(cx + dx * 13 - (dx - dy) * 9, cy + dy * 13 + (dx - dy) * 9);
            g.stroke();
        }
        return true;
    }

    /** 隊友頭上的名牌；頭上有人坐著的，名牌移到旁邊；掛在崖邊時換成求救倒數，看不到也會貼在畫面邊緣。疊在一起時，遠的往上讓。 */
    private tags(pane: number, i: number, x0: number, x1: number, h: number, dt: number) {
        const { match, panels: g } = this, { crew } = match.rules, camera = (match.screens.cameras[pane] as Camera).camera, list: { label: Label; slot: number; j: number; help: boolean; x: number; y: number; far: number }[] = [];
        match.carts.filter((_, j) => j !== i).forEach(({ node, state }, k) => {
            const slot = pane * TAGS + k, label = this.marks[slot], j = k < i ? k : k + 1, { hang } = crew.men[j], help = state.here && hang > 0 && !(hang <= TUNE.netBack && crew.net(j)), me = match.stage.visuals[j], under = state.here && !help && (state.role === Role.RIDE ? !me.topmost : crew.riders(j).length > 0);
            if (!state.here || !node.active && !help) { setText(label, ''); return; }
            const onHead = under || state.role === Role.RIDE, p = onHead ? me.head.worldPosition : node.worldPosition, yaw = match.stage.chases[pane].yaw * Math.PI / 180, aside = under ? BESIDE : 0;
            const at = camera.worldToScreen(this.at, Vec3.set(this.at, p.x + Math.cos(yaw) * aside, p.y + (help ? 2.3 : under ? 0.55 : onHead ? 1.35 : 2.75), p.z + Math.sin(yaw) * aside)), behind = at.z > 1;
            const u = behind ? 1 - at.x / camera.width : at.x / camera.width, v = behind ? 0 : at.y / camera.height, seen = !behind && u > 0.02 && u < 0.98 && v > LOWEST && v < 0.97;
            const x = x0 + u * (x1 - x0), y = -h / 2 + v * h, room = (Math.abs(x) < 250 ? this.head : h / 2 - 96) - 34;
            setSize(label, help ? 22 : 17);
            setText(label, help ? `救命！${hang.toFixed(1)}` : seen && y < room ? match.names[j] : '');
            if (!label.string) { this.lifts[slot] = 0; return; }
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
