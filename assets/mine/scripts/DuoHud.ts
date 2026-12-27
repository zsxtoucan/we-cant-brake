import { _decorator, Camera, Color, Component, director, EventKeyboard, Graphics, input, Input, KeyCode, Label, Node, UITransform, Vec3 } from 'cc';
import { DuoMatch } from './DuoMatch';
import { AutoQuality } from './AutoQuality';
import { Duty, GateNote, gateNote } from './GateNote';
import { km, Titles } from './Guide';
import { home } from './Home';
import { AREAS, CHIPS, CORAL, CREAM, DIAL_X, DIAL_Y, DIM, MINT, ORANGE, paintAct, paintAlarm, paintBox, paintChase, paintClick, paintDial, paintDread, paintDrive, paintHeat, paintHook, paintMouse, paintRing, paintSpeedLines, PANEL, setSize, setText, WHITE, YELLOW } from './HudPaint';
import { areaAt, gathering, segmentAt } from './Lookout';
import type { RoomLink } from './net/RoomLink';
import { platform } from './Platform';
import { Cart, clamp, Role } from './sim/Cart';
import { Pull } from './sim/Grapple';
import { Job } from './sim/Layout';
import type { Match } from './sim/Match';
import { haste, rush, TUNE } from './sim/Tuning';
import { TIGHT } from './sim/Work';
const { ccclass, property } = _decorator;

/** 幾毫秒沒有伺服器的消息就提醒連線不穩 */
const SILENT = 1500;
/** 隊友的延遲超過幾毫秒就把名字列出來 */
const SLOW = 250;
/** 倒數結束後「出發！」停留幾秒 */
const GO_TIME = 0.8;
/** 每個畫面最多幾張名牌：除了自己以外的每個人；名牌低於畫面高度的幾成時，車子已經在畫面外，不顯示 */
const TAGS = 5, LOWEST = 0.24;
/** 頭上坐著人的，名牌往右移幾公尺 */
const BESIDE = 1.25;
/** 拉繩、配重的橫條半長 */
const BAR = 130;
/** 雷達條往後、往前各看幾公尺 */
const BACK = 100, FRONT = 160;
/** 一次都沒有推過方向的人，停著幾秒之後畫出踩球的鍵 */
const LOST = 4;
/** 從後面追來的東西離多遠開始提醒 m */
const NEAR = 45;
/** 連接繩每一段的顏色：垂著、拉直、繃緊、快斷 */
const PULLS = [MINT, YELLOW, ORANGE, CORAL];
/** 拉扯的箭頭：隊友在車頭方向的幾度以外才畫（前面的看得到），離車子左右、上下各多遠 */
const HIDDEN = 100 * Math.PI / 180, ROUND = [190, 140], ARROW = [[1.7, 0], [-0.9, 1], [-0.35, 0], [-0.9, -1]];

/** 操作說明，打開選單才看得到。key 是超載鍵。 */
const HELP = {
    online: (key: string) => `WASD 或方向鍵 踩球　Shift 煞車（點放比較短）　${key} 按住超載　空白鍵 跳躍／救人／拉緊　按住滑鼠左右鍵（或 Z X）丟鉤子拉住左前、右前的隊友，放開就解開\n被鉤住時空白鍵 解開，牽著隊友時加 A D 是甩開　滑鼠／Q F 轉鏡頭　C 回正　R 提議回存點　H 收起畫面上的東西`,
    solo: (key: string) => `WASD 或方向鍵 踩球　Shift 煞車（點放比較短）　${key} 按住超載　空白鍵 跳躍／救人／拉緊　按住滑鼠左右鍵（或 Z X）丟鉤子拉住左前、右前的隊友，放開就解開\n被鉤住時空白鍵 解開，牽著隊友時加 A D 是甩開　滑鼠／Q F 轉鏡頭　C 回正　R 回存點　P 第二位玩家　H 收起畫面上的東西`,
    shared: (key: string) => `P1　WASD 踩球　左 Shift 煞車　${key} 超載　空白鍵 跳躍／救人／拉緊　按住滑鼠左右鍵（或 Z X）丟鉤子拉住左前、右前的隊友，放開就解開　滑鼠／Q F 轉鏡頭　C 回正\nP2　方向鍵　右 Shift 煞車　／ 超載　Enter 跳躍／救人／拉緊　N M 丟鉤子　J L 轉鏡頭　O 回正　｜　0 1 2 切畫面　P 換成電腦　R 回存點`,
    touch: () => '左邊拖曳 踩球　右邊滑動 轉鏡頭　右下角 跳躍、煞車、超載、丟鉤子、敲頭與拉緊',
};

/**
 * 遊戲中的介面。踩球時以畫面為主：不寫任何說明，只有時速、上方的進度，以及非知道不可的事，一律用圖案表示——誰快掉下去了、什麼東西追上來了、現在按互動鍵有用、機關還差誰。
 * 操作說明、里程、連線與效能的數字收在選單裡，按 Esc 才看得到。H 可以連這些都收起來。用手指操作時換一套排法，讓出兩個下角給搖桿與按鈕。
 */
@ccclass('DuoHud')
export class DuoHud extends Component {
    @property(DuoMatch)
    match: DuoMatch = null!;
    @property(Node)
    content: Node = null!;
    @property({ type: Node, tooltip: '打開選單才看的資料，疊在選單的暗底上面' })
    facts: Node = null!;
    @property(Graphics)
    panels: Graphics = null!;
    @property({ type: [Label], tooltip: '左、右畫面的時速數字' })
    speeds: Label[] = [];
    @property({ type: [Label], tooltip: '左、右畫面速度表下面的單位；用手指操作時是煞車鍵的字' })
    modes: Label[] = [];
    @property({ type: [Label], tooltip: '連線時隊友頭上的名牌，左畫面五張、右畫面五張' })
    marks: Label[] = [];
    @property({ type: Label, tooltip: '選單裡：走了幾公里、現在在哪一段' })
    route: Label = null!;
    @property({ type: Label, tooltip: '進到新的礦區時浮出來的名字' })
    card: Label = null!;
    @property({ type: Label, tooltip: '連線不穩、提議重來、隊友進出' })
    toast: Label = null!;
    @property({ type: Label, tooltip: '開始前與崩落橋前的倒數' })
    count: Label = null!;
    @property({ type: Label, tooltip: '選單裡的操作說明；連線與單機的內容不同' })
    help: Label = null!;
    @property(Label)
    status: Label = null!;
    @property(Label)
    stats: Label = null!;

    /** 連線時由房間介面指定，單機是 null */
    link: RoomLink | null = null;
    /** 房間介面打開時整個收起來 */
    covered = false;
    /** 對話框開著時按什麼都沒用，圖案先收起來 */
    idle = false;
    /** 開著選單：操作說明、里程、連線與效能的數字都在這時候看 */
    asked = false;

    private hidden = false;
    private wait = 0;
    private go = 0;
    /** 崩落橋前的倒數剛結束，「衝！」還要停幾秒 */
    private dash = 0;
    private clock = 0;
    /** 推過方向了沒有、還沒推過的人停了幾秒 */
    private drove = false;
    private lost = 0;
    private readonly titles = new Titles();
    private readonly at = new Vec3();
    private readonly tint = new Color();
    /** 每個畫面被前後兩段安全繩扯得多緊 0～1，鬆了慢慢淡掉 */
    private readonly pulls = [0, 0, 0, 0, 0, 0];
    private readonly spot = new Vec3();
    /** 每張名牌為了不和別人的疊在一起，往上移了多少 */
    private readonly lifts = Array.from({ length: TAGS * 2 }, () => 0);
    /** 上方的進度、機關的圓點與礦區名稱用到哪個高度；名牌不能疊上去 */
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

    lateUpdate(dt: number) {
        this.content.active = this.facts.active = !this.hidden && !this.covered;
        if (!this.content.active) return;
        const { match, panels: g } = this, { mode } = match.screens, t = this.content.getComponent(UITransform)!, w = t.width, h = t.height;
        this.clock += dt;
        g.clear();
        let gate: GateNote | null = null;
        for (let pane = 0; pane < 2; pane++) {
            const shown = mode === 0 || mode === pane + 1;
            for (const list of [this.speeds, this.modes]) list[pane].node.active = shown;
            for (let k = 0; k < TAGS; k++) this.marks[pane * TAGS + k].node.active = shown;
            if (!shown) continue;
            if (!this.idle) gate ??= this.duties(match.who(pane));
            this.player(pane, mode === 0 && pane === 1 ? 0 : -w / 2, mode === 0 && pane === 0 ? 0 : w / 2, h, dt);
        }
        if (mode === 0) { g.fillColor = CREAM; g.rect(-2, -h / 2, 4, h - 72); g.fill(); }
        this.progress(w, h);
        this.head = this.title(this.teamwork(gate, h / 2 - 66), !!gate, dt);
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

        const from = me - BACK, near = (s: number) => x0 + clamp((s - from) / (BACK + FRONT), 0, 1) * wide, { task } = rules.work, far = match.behind[0];
        strip(x0, x0 + wide, low, 3.5, CREAM, 60);
        strip(x0, near(safe), low, 3.5, MINT);
        if (task) strip(near(task.from), near(task.to), low, 3.5, ORANGE);
        if (far < Infinity) strip(x0, near(me - far), low, 5.5, CORAL);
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
        setText(this.route, this.asked ? `${km(me)}／${km(total, 1)} km　${areas[areaAt(rules, me)].name}　${index}／${segments.length} ${name}` : '');
        this.route.node.setPosition(0, y - 37);
    }

    /** 大家在做的事：全員合作的機關做到哪裡，或崩落橋的門前還差誰。 */
    private duties(i: number): GateNote | null {
        const { rules } = this.match, gate = gateNote(rules, i), door = gate ? null : gathering(rules, i);
        return gate ?? (door && { progress: -1, duties: rules.roster.map((j) => (door.away.indexOf(j) >= 0 ? Duty.AWAY : Duty.READY)) });
    }

    /** 每個人一顆圓點：暗的還沒到，有外圈的就位了，打勾的正在出力，閃的出錯了；下面是整體進度。回傳下面還空著的高度。 */
    private teamwork(gate: GateNote | null, top: number) {
        if (!gate) return top - 4;
        const { panels: g } = this, { roster } = this.match.rules, gap = 44, wide = Math.max(roster.length * gap + 30, 170), tall = gate.progress < 0 ? 50 : 68, y = top - 25;
        g.fillColor = PANEL;
        g.roundRect(-wide / 2, top - tall, wide, tall, 18);
        g.fill();
        roster.forEach((i, k) => {
            const x = (k - (roster.length - 1) / 2) * gap, duty = gate.duties[k], c = CHIPS[i];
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
        if (gate.progress >= 0) this.bar(0, top - 56, wide / 2 - 18, 4, 0, gate.progress, MINT);
        return top - tall - 10;
    }

    /** 進到新的礦區，浮出它的名字，底下一道這一區的顏色。回傳下面還空著的高度。 */
    private title(top: number, busy: boolean, dt: number) {
        const { match, panels: g, card, titles } = this;
        setSize(card, 46);
        setText(card, titles.step(match.rules, match.carts[match.who(0)].state.at, dt, this.idle || busy));
        if (titles.area < 0) return top;
        const { shown } = titles, wide = card.getComponent(UITransform)!.width * (0.5 + 0.5 * shown), c = AREAS[titles.area];
        card.color = this.tint.set(CREAM.r, CREAM.g, CREAM.b, 255 * shown);
        card.node.setPosition(0, top - 44);
        g.fillColor = this.tint.set(c.r, c.g, c.b, 255 * shown);
        g.roundRect(-wide / 2, top - 82, wide, 5, 2.5);
        g.fill();
        return top - 92;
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

    /** 畫面中央：倒數、連線不穩、重來提議、隊友進出；滑鼠還沒交給鏡頭時畫一隻滑鼠。top 是上面用到哪裡。 */
    private center(dt: number, top: number) {
        if (this.idle) {
            for (const label of [this.count, this.toast]) setText(label, '');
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
        if (match.stage.chases[0].mouseFree) { const { width: w, height: h } = this.content.getComponent(UITransform)!; paintMouse(g, w / 2 - 214, h / 2 - 160, this.clock); } // 選單按鈕旁邊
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

    /** 平常只有連線不順的隊友看得到名字；打開選單時，房號、延遲、效能與操作說明都在四個角落。 */
    private corners(mode: number) {
        const { match, link, asked } = this, { stage } = match, info = link?.info, predictor = link?.predictor, { touch } = platform;
        const mates = info ? info.seats.map((s, i) => (s && i !== match.me && (asked || !s.online || s.away || s.ping > SLOW) ? `${s.name}　${s.online ? s.away ? '切到別的畫面' : `${s.ping} ms` : '斷線'}` : '')).filter(Boolean) : [];
        if (!asked) {
            this.status.string = mates.join('\n');
            this.stats.string = this.help.string = '';
            return;
        }
        const { players, botOn } = match.practice, bots = players - (botOn ? 1 : 2), load = `${Math.round(stage.fps)} FPS　畫質 ${Math.round(this.quality.scale * 100)}%　CPU ${stage.cpu.toFixed(1)} ms　繪製 ${director.root!.device.numDrawCalls}`;
        this.help.string = HELP[touch ? 'touch' : info ? 'online' : botOn ? 'solo' : 'shared'](platform.turboName);
        this.status.string = info ? [`房號　${info.code}`, ...mates].join('\n') : `單機練習　${botOn ? 1 : 2} 位玩家${bots > 0 ? `、${bots} 位電腦` : ''}${botOn && mode === 1 ? '' : `\n畫面　${['左右分割', 'P1 視角', 'P2 視角'][mode]}`}`;
        this.stats.string = [load, predictor ? `延遲 ${Math.round(predictor.clock.rtt)} ms　校正 ${predictor.stats.fixes} 次　最大 ${predictor.stats.worst.toFixed(2)} m` : '', match.lastEvent].filter(Boolean).join('\n');
    }

    // ---------- 每個畫面 ----------

    /** 一個畫面的速度表、速度線、鉤子的冷卻與拉力、求救與手上的工作；x0～x1 是它的範圍。 */
    private player(pane: number, x0: number, x1: number, h: number, dt: number) {
        const { match, panels: g, clock } = this, { rules } = match, { crew, work } = rules, i = match.who(pane), cart = match.carts[i].state, over = rush(cart.speed);
        const split = match.screens.mode === 0, { touch } = platform, driving = cart.role === Role.DRIVE; // 分割時畫面窄：手上的工作往左讓開儀表
        const cx = x1 - DIAL_X, cy = -h / 2 + (touch ? DIAL_Y : 116), mid = split ? x0 + 218 : (x0 + x1) / 2, low = -h / 2 + (touch ? 62 : 78), speed = this.speeds[pane], mode = this.modes[pane], near = this.idle ? 0 : clamp(1 - match.behind[pane] / NEAR, 0, 1);
        if (near > 0) {
            paintDread(g, x0, x1, h, near * (0.75 + 0.25 * Math.sin(clock * 9)));
            paintChase(g, mid, -h / 2 + 32, near, clock);
        }
        paintSpeedLines(g, x0, x1, h, Math.max(driving ? clamp((haste(cart.speed) - 0.75) * 4, 0, 1) * 0.3 + over * 1.2 : over, driving && cart.speed > 8 ? cart.draft * 0.5 : 0)); // 快到極速就開始有，超載、尾流、下坡時最濃
        const tipping = driving && (cart.risk > TUNE.flipWarn || cart.tip > 0) && Math.sin(clock * 26) > -0.2; // 快翻車了：整個儀表閃紅
        paintDial(g, cx, cy, cart.speed / TUNE.powerLimit, TUNE.maxSpeed / TUNE.powerLimit, touch && driving && match.pad.brake || cart.surge > 0 || tipping ? CORAL : PANEL);
        if (cart.hasCart) paintHeat(g, cx, cy, cart.heat, cart.stall > 0 ? CREAM : cart.heat > 0.7 && Math.sin(clock * 22) > -0.3 ? CORAL : ORANGE);
        // 內圈細環：鉤子收回來多久了，轉滿變薄荷綠就能再丟；鉤著人的時候是繩子拉了多長、繃到哪一段。用手指操作時畫在鉤子按鈕上
        const { grapple } = rules, ready = 1 - cart.cooldown / TUNE.throwRest, held = grapple.lines[i].on, brake = touch && (driving || cart.role === Role.RIDE);
        if (cart.hasCart && !touch) paintRing(g, cx, cy, 66, held ? Math.min(1, grapple.length(i)!.far / TUNE.lineLimit) : ready, held ? PULLS[grapple.pull(i)] : ready >= 1 ? MINT : ORANGE);
        setSize(speed, touch ? 46 : 54);
        setSize(mode, brake ? 27 : 17);
        speed.node.setPosition(cx, cy + (touch ? 22 : 8));
        speed.string = `${Math.round(cart.speed * 3.6)}`;
        speed.color = over > 0 ? CREAM : WHITE;
        mode.node.setPosition(cx, cy - (brake ? 28 : 34));
        mode.string = brake ? driving ? '煞車' : '抱緊' : 'km/h';

        this.tags(pane, i, x0, x1, h, dt);
        this.tug(pane, i, x0, x1, dt);
        if (this.idle) return;
        const { hang } = crew.men[i], back = crew.net(i) && hang <= TUNE.netBack; // 自己掛著：還能撐多久；快被護網彈回去時是綠的
        if (cart.role === Role.HANG && hang > 0) paintAlarm(g, mid, low, 24, hang / TUNE.hangTime, back ? MINT : CORAL);
        this.labour(i, cart, mid, low + 62, x0);
        this.target(pane, i, x0, x1, h);
        if (touch) return; // 按鈕和搖桿自己看得到
        const grip = work.carrying ? work.pulls(i) : work.busy(i), kind = crew.option(i)?.kind;
        if (grip ? !cart.grip : kind === 'rescue' || kind === 'lever' || kind === 'board' || kind === 'scoop' || kind === 'call') return paintAct(g, mid, low, pane > 0, grip, clock);
        if (kind === 'shed' && driving) { // 被人鉤住：按一下空白鍵全部解開。繩子還鬆著就不出來，不擋路
            const pull = Math.max(...grapple.rears(i).map((k) => grapple.pull(k)));
            if (pull > Pull.SLACK) { paintAct(g, mid, low, pane > 0, false, clock); paintHook(g, mid, low + 46, 24, PULLS[pull], true); return; }
        }
        if (pane) return;
        this.drove ||= Math.hypot(cart.stickX, cart.stickY) > 0.3;
        this.lost += dt;
        if (!this.drove && driving && this.lost > LOST) paintDrive(g, mid, low, clock);
    }

    /** 左右鍵現在鉤得到誰：在會用到的鉤環（或雙鑼的拉環）旁邊畫一個小滑鼠，亮著的那一半就是要按的鍵。 */
    private target(pane: number, i: number, x0: number, x1: number, h: number) {
        const { match, clock, panels: g } = this, { rules, aims, shots } = match, { grapple } = rules, camera = (match.screens.cameras[pane] as Camera).camera;
        if (platform.touch || match.menuOn || match.mine.indexOf(i) < 0) return;
        const show = (left: boolean, right: boolean, p: Readonly<Vec3>) => {
            const at = camera.worldToScreen(this.at, p), u = at.x / camera.width, v = at.y / camera.height;
            if (at.z > 1 || u < 0.03 || u > 0.97 || v < 0.05 || v > 0.95) return;
            paintClick(g, x0 + u * (x1 - x0), -h / 2 + v * h + 44, left, right, clock);
        };
        const [l, r] = aims[i];
        [...new Set([l, r])].forEach((j) => { if (j >= 0) show(l === j, r === j, shots[j].rings[grapple.socket(i, j) - 1].worldPosition); });
        for (const dir of [-1, 1]) {
            const post = grapple.grip(i, dir), p = post ? grapple.ring(post) : null;
            if (p) show(dir < 0, dir > 0, this.spot.set(p.x - home.x, p.y + 0.5, p.z - home.z));
        }
    }

    /** 安全繩或連接繩繃緊了，那一頭的隊友卻在鏡頭後面：在車子周圍畫一個箭頭，指著正被往哪邊扯；越緊越大。 */
    private tug(pane: number, i: number, x0: number, x1: number, dt: number) {
        const { match, panels: g } = this, { tie, grapple } = match.rules, line = tie.line(i), at = line.indexOf(i), own = match.carts[i].state, yaw = match.stage.chases[pane].yaw * Math.PI / 180, roped = at >= 0, mates = roped ? [line[at - 1], line[at + 1]] : grapple.mates(i);
        [0, 1, 2].forEach((n) => {
            const k = pane * 3 + n, j: number | undefined = mates[n], mate = j === undefined ? null : match.carts[j].state, dx = mate ? mate.x - own.x : 0, dz = mate ? mate.z - own.z : 0, over = mate && mate.role !== Role.HANG && own.role !== Role.HANG && mate.role !== Role.DIP && own.role !== Role.DIP ? Math.hypot(dx, mate.y - own.y, dz) - (roped ? tie.long(i) : TUNE.lineLength + 2) : -1;
            const turn = Math.atan2(dx * Math.cos(yaw) + dz * Math.sin(yaw), dx * Math.sin(yaw) - dz * Math.cos(yaw)), pull = this.pulls[k] = Math.max(0, this.pulls[k] - dt * 2.5, over > 0 && Math.abs(turn) > HIDDEN ? clamp(0.35 + over * (roped ? 0.6 : 0.075), 0, 1) : 0);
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
        if (bond?.locked && bond.tug <= 0.05) {
            const side = i === bond.left ? -1 : 1;
            g.fillColor = PANEL;
            g.roundRect(x - 54, y - 21, 108, 42, 21);
            g.fill();
            for (const j of [bond.left, bond.right]) {
                g.fillColor = CHIPS[j];
                g.circle(x + (j === bond.left ? -12 : 12), y, i === j ? 11 : 7);
                g.fill();
            }
            g.fillColor = bond.free || cart.stickX * side > 0 ? MINT : CREAM;
            g.moveTo(x + side * 46, y);
            g.lineTo(x + side * 30, y + 12);
            g.lineTo(x + side * 30, y - 12);
            g.close();
            g.fill();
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

    /** 連線時隊友頭上的名牌，頭上有人坐著的移到旁邊；掛在崖邊的換成求救的驚嘆號，看不到也會貼在畫面邊緣。疊在一起時，遠的往上讓。 */
    private tags(pane: number, i: number, x0: number, x1: number, h: number, dt: number) {
        const { match, panels: g } = this, { crew } = match.rules, camera = (match.screens.cameras[pane] as Camera).camera, list: { label: Label; slot: number; j: number; help: boolean; x: number; y: number; far: number }[] = [];
        match.carts.filter((_, j) => j !== i).forEach(({ node, state }, k) => {
            const slot = pane * TAGS + k, label = this.marks[slot], j = k < i ? k : k + 1, { hang } = crew.men[j], help = state.here && hang > 0 && !(hang <= TUNE.netBack && crew.net(j)), me = match.stage.visuals[j], under = state.here && !help && (state.role === Role.RIDE ? !me.topmost : crew.riders(j).length > 0);
            if (!state.here || !node.active && !help) { setText(label, ''); return; }
            const onHead = under || state.role === Role.RIDE || state.role === Role.DRIVE && !help, p = onHead ? me.head.worldPosition : node.worldPosition, yaw = match.stage.chases[pane].yaw * Math.PI / 180, aside = under ? BESIDE : 0;
            const at = camera.worldToScreen(this.at, Vec3.set(this.at, p.x + Math.cos(yaw) * aside, p.y + (help ? 2.3 : under ? 0.55 : onHead ? 1.35 : 2.75), p.z + Math.sin(yaw) * aside)), behind = at.z > 1;
            const u = behind ? 1 - at.x / camera.width : at.x / camera.width, v = behind ? 0 : at.y / camera.height, seen = !behind && u > 0.02 && u < 0.98 && v > LOWEST && v < 0.97;
            const x = x0 + u * (x1 - x0), y = -h / 2 + v * h, room = (Math.abs(x) < 250 ? this.head : h / 2 - 96) - 34;
            setText(label, match.online && !help && seen && y < room ? match.names[j] : '');
            if (!label.string && !help) { this.lifts[slot] = 0; return; }
            list.push({ label, slot, j, help, x: help ? clamp(x, x0 + 60, x1 - 60) : x, y: help ? clamp(y, -h / 2 + 200, h / 2 - 170) : y, far: at.z });
        });
        const put: { x: number; y: number; half: number; tall: number }[] = [];
        for (const { label, slot, j, help, x, y } of list.sort((a, b) => a.far - b.far)) {
            const wide = label.getComponent(UITransform)!.width, half = help ? 30 : wide / 2 + 20, tall = help ? 60 : 28;
            let lift = 0;
            for (let hit; (hit = put.find((q) => Math.abs(q.x - x) < q.half + half && Math.abs(q.y - y - lift) < (q.tall + tall) / 2 + 4));) lift = hit.y + (hit.tall + tall) / 2 + 5 - y;
            put.push({ x, y: y + lift, half, tall });
            const up = this.lifts[slot] += (lift - this.lifts[slot]) * (1 - Math.exp(-14 * dt)), cy = y + up, low = cy - tall / 2;
            g.fillColor = help ? CORAL : PANEL;
            if (!help) { g.roundRect(x - half, low, half * 2, tall, tall / 2); g.fill(); }
            g.moveTo(x - 8, low);
            g.lineTo(x + 8, low);
            g.lineTo(x, y - tall / 2 - (help ? 16 : 10)); // 尖端永遠指著那台車
            g.close();
            g.fill();
            label.node.setPosition(x + 6, cy);
            if (help) { paintAlarm(g, x, cy, 22 + 2 * Math.sin(this.clock * 12), crew.men[j].hang / TUNE.hangTime, CORAL); continue; }
            g.fillColor = CHIPS[j]; // 和車子同一個顏色，人多時才認得出是誰
            g.circle(x - wide / 2 - 5, cy, 5.5);
            g.fill();
        }
    }
}
