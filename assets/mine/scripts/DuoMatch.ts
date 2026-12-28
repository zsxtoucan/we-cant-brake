import { _decorator, Component, EventKeyboard, EventMouse, input, Input, KeyCode, Node, Vec3 } from 'cc';
import { CartController, Seat, setGround } from './CartController';
import { Coat } from './Carpenter';
import { CouplerVisual } from './CouplerVisual';
import { offFocusLost, onFocusLost } from './FocusLost';
import { GateView } from './GateView';
import { HazardView } from './HazardView';
import { HitBurst } from './HitBurst';
import { follow, home } from './Home';
import { HookShot } from './HookShot';
import { chaser, gapAhead } from './Lookout';
import { MineStage } from './MineStage';
import { narrate } from './Narrator';
import { platform } from './Platform';
import { Practice } from './net/Practice';
import type { Session, Shown } from './net/Session';
import { RescueVisual } from './RescueVisual';
import { RoadView } from './RoadView';
import { RopeSound } from './RopeSound';
import { Scenery } from './Scenery';
import { clamp, Drive, IDLE, Role } from './sim/Cart';
import { Fx, GameEvent } from './sim/Events';
import { Pull } from './sim/Grapple';
import { Match, SEATS } from './sim/Match';
import { TUNE } from './sim/Tuning';
import { Dive } from './sim/Well';
import { Speaker } from './Speaker';
import { SplitView } from './SplitView';
const { ccclass, property } = _decorator;

/** 每個座位的角色；沒有暱稱時拿來稱呼 */
export const NICKS = ['倉鼠', '鴨子', '小雞', '青蛙', '企鵝', '水豚'];
/** 這麼多秒以前發生的事就不演了，例如切到別的分頁之後回來 */
const STALE = 1;
/** 前後多遠的車才顯示 m；再遠的路還沒搭，或在霧裡 */
const FRONT = 165, REAR = 105;
/** 隊友離「鏡頭到自己的球」這條線幾公尺以內算擋住、離自己的球多近就不算、幾秒縮起來 */
const BLOCK = 1.5, BESIDE = 2.5, SHRINK = 0.15;
/** 還差幾秒才能再敲的時候就按了，先記著 */
const EAGER = 0.27;
/** 兩台車的中心離多近算擦在一起 m：規則是 2.2，畫面上的位置會差一點點 */
const GRAZE = 2.32;
/** 頭上每多疊一個人：鏡頭多退幾公尺、多抬幾公尺、注視點抬高幾公尺；全隊落難時鏡頭多退幾公尺 */
const TALL = 0.75, TALL_RISE = 0.28, TALL_LOOK = 0.62, DOOM = 1.5;
/** 頭上有橫樑時鏡頭最多抬到樑的下面：平常的鏡頭離路面多高（含留給樑的空隙）、每多疊一個人因為退得更遠而高多少、要看車後幾公尺 */
const EYE = 4.15, EYE_MORE = 0.22, TRAIL = 10;
/** 前五項練習的快速鍵；和超載撞在一起時讓給超載 */
/** 繩子每繃緊一段，車身往繩子那邊歪幾度 */
const LEAN = 5;
const DRILL_KEYS = [KeyCode.KEY_G, KeyCode.KEY_T, KeyCode.KEY_B, KeyCode.KEY_Y, KeyCode.KEY_U];

/**
 * 把一場 2～6 人的遊戲接到畫面上：讀這台電腦的操作交給 Session，再把算好的位置與發生的事演出來。
 * Session 可以是單機練習，也可以是連線；這裡不判定碰撞，也不知道網路怎麼傳。
 */
@ccclass('DuoMatch')
export class DuoMatch extends Component {
    @property(MineStage)
    stage: MineStage = null!;
    @property(SplitView)
    screens: SplitView = null!;
    @property({ type: [CartController], tooltip: '每個座位一台，順序要和 MineStage 的 visuals 相同' })
    carts: CartController[] = [];
    @property({ type: [HookShot], tooltip: '每台車的鉤子與繩子，順序和 carts 相同' })
    shots: HookShot[] = [];
    @property({ type: [Node], tooltip: '每台車的 Parts 節點，車鉤夾在上面' })
    bodies: Node[] = [];
    @property({ type: [CouplerVisual], tooltip: '每一對雙人車一組，順序和規則的 bonds 相同' })
    couplers: CouplerVisual[] = [];
    @property(HitBurst)
    burst: HitBurst = null!;
    @property(RescueVisual)
    crew: RescueVisual = null!;
    @property(RoadView)
    road: RoadView = null!;
    @property(HazardView)
    hazards: HazardView = null!;
    @property(GateView)
    gates: GateView = null!;
    @property(Scenery)
    scenery: Scenery = null!;

    readonly practice = new Practice();
    session: Session = this.practice;
    /** 連線時這台電腦坐第幾位；單機是 -1 */
    me = -1;
    /** 坐在這台電腦前面的是哪幾位 */
    mine = [0];
    /** 每位玩家的稱呼；連線時是暱稱 */
    names = [...NICKS];
    message = '';
    /** 最近一次互動的數據，調校用 */
    lastEvent = '尚無互動';
    /** 每個畫面的那位玩家，後面追上來的東西離多遠 */
    readonly behind = [Infinity, Infinity];
    /** 手指推著的方向、煞車、超載與按著機關，由 TouchPad 寫入 */
    readonly pad = { x: 0, y: 0, brake: false, hold: false, turbo: false };

    /** 路、機關與天空現在接著哪一場；換了路線就要重接 */
    private bound: Match | null = null;
    private menu = false;
    private messageLeft = 0;
    private messageWeight = 0;
    /** 每個畫面跟著誰 */
    private panes = [0, 1];
    /** 每個座位的左、右鍵現在鉤得到第幾位；鉤不到是 -1。只算這台電腦前面的人 */
    readonly aims = Array.from({ length: SEATS }, () => [-1, -1]);
    /** 每組車鉤現在扣著哪兩台、每台車哪一側的鉤子收起來；null 是還沒擺好 */
    private readonly tucked: (number | null)[] = [];
    /** 按下但規則還沒讀到的動作 */
    private readonly pressed = Array.from({ length: SEATS }, () => ({ ...IDLE }));
    private readonly actionsDown = new Set<KeyCode>();
    /** 每個座位正按住哪一邊的鍵：-1 左、1 右；先按住的那一邊放開之前，另一邊不會搶 */
    private readonly grips = Array.from({ length: SEATS }, () => 0);
    /** 這一下是敲頭時先記著的；回到車上就作廢，不會變成丟鉤子 */
    private readonly eager = Array.from({ length: SEATS }, () => false);
    private readonly ride = new Vec3();
    private readonly focus = new Vec3();
    /** 每台車顯示的大小；擋住鏡頭時縮到看不見 */
    private readonly sizes = Array.from({ length: SEATS }, () => 1);
    /** 聲音的出口，和連接繩的聲音 */
    readonly speaker = new Speaker();
    private readonly ropes = new RopeSound(this.speaker);
    private readonly unlisten = platform.onGesture(() => this.speaker.wake());

    get online() {
        return this.me >= 0;
    }

    /** 目前這一場的規則狀態；只讀 */
    get rules() {
        return this.session.match;
    }

    /** 第幾個畫面是誰的；連線時第一個畫面永遠是自己。 */
    who(pane: number) {
        return this.panes[pane];
    }

    /** 這位玩家是不是在這台電腦前面。 */
    private here(i: number) {
        return this.mine.indexOf(i) >= 0;
    }

    onLoad() {
        this.speaker.muted = platform.muted;
        this.carts.forEach((c, i) => {
            c.managed = true;
            this.stage.visuals[i].mountBall(i, this.road.materials[Coat.PAINT]);
            if (this.stage.dust[i]) this.stage.dust[i].rider = this.stage.visuals[i];
        });
        for (const clamp of this.couplers) clamp.link(null, null);
        home.x = home.z = 0;
        setGround((x, y, z, distance, near) => this.gates.floor(x + home.x, y, z + home.z, distance) ?? this.rules.course.ground(x + home.x, y, z + home.z, distance, near));
    }

    onDestroy() {
        this.unlisten();
        this.speaker.close();
        setGround(null);
    }

    start() {
        this.stage.extras.push({ present: (dt) => this.crew.present(this, dt) }, ...this.shots, ...this.couplers, this.burst, ...this.crew.debris);
        this.open(this.practice, -1);
    }

    onEnable() {
        input.on(Input.EventType.KEY_DOWN, this.down, this);
        input.on(Input.EventType.KEY_UP, this.up, this);
        input.on(Input.EventType.MOUSE_DOWN, this.click, this);
        input.on(Input.EventType.MOUSE_UP, this.unclick, this);
        onFocusLost(this.drop, this);
    }

    onDisable() {
        input.off(Input.EventType.KEY_DOWN, this.down, this);
        input.off(Input.EventType.KEY_UP, this.up, this);
        input.off(Input.EventType.MOUSE_DOWN, this.click, this);
        input.off(Input.EventType.MOUSE_UP, this.unclick, this);
        offFocusLost(this.drop, this);
    }

    /** 換一場。me 是連線時這台電腦的座位，單機傳 -1（人數與出發點先寫在 practice 裡）。 */
    open(session: Session, me: number, names: readonly string[] = NICKS) {
        this.session = session;
        this.me = me;
        this.names = [...names];
        if (!this.online) this.practice.start();
        session.take();
        this.bind();
        this.assign();
        this.lastEvent = '尚無互動';
        this.say('', 0);
    }

    /** 把車、路、機關與天空接到現在這一場。 */
    private bind() {
        const { match, view } = this.session, { course } = match;
        this.bound = match;
        this.carts.forEach((c, i) => { c.state = view.carts[i]; });
        this.road.open(match);
        this.hazards.open(match);
        this.gates.open(match);
        this.scenery.open(match.route);
        for (const c of this.stage.chases) c.trail = { course, outer: (s) => this.road.plan.outer(s) };
    }

    /** 誰用哪一組按鍵、每個畫面跟著誰。 */
    private assign() {
        const { chases } = this.stage, shared = !this.online && !this.practice.botOn;
        this.panes = this.online ? [this.me, this.me ? 0 : 1] : [0, 1];
        this.mine = shared ? [0, 1] : [this.panes[0]];
        this.carts.forEach((c, i) => {
            c.view = chases[0].node;
            c.seat = i === this.panes[0] ? shared ? Seat.P1 : Seat.SOLO : shared && i === 1 ? Seat.P2 : Seat.NONE;
        });
        this.panes.forEach((i, pane) => {
            this.carts[i].view = chases[pane].node;
            chases[pane].follow(this.carts[i]);
        });
        this.screens.show(shared ? 0 : 1);
    }

    /** 開著選單時不讀駕駛按鍵，點畫面也不接管滑鼠。 */
    setMenu(on: boolean) {
        if (this.menu === on) return;
        this.menu = on;
        const chase = this.stage.chases[0];
        chase.hold = on;
        this.drop();
        if (on) chase.freeMouse();
        else chase.grabMouse();
    }

    get menuOn() {
        return this.menu;
    }

    /** 畫面中央的訊息。人多時事情也多，weight 比較小的不會蓋掉還在顯示的重要訊息。 */
    say(text: string, seconds: number, weight = 1) {
        if (text && this.messageLeft > 0 && weight < this.messageWeight) return;
        this.message = text;
        this.messageLeft = seconds;
        this.messageWeight = weight;
    }

    // ---------- 操作 ----------

    /** 觸控或選單的按鈕按下的動作，和按鍵走同一條路。 */
    press(action: Partial<Pick<Drive, 'act' | 'retry'>>) {
        if (!this.menu) Object.assign(this.pressed[this.who(0)], action);
    }

    /** 按下左（-1）或右（1）鍵：丟鉤子、鬆鉤或敲頭；按著不放就一直連著。 */
    grab(dir: number, i = this.who(0)) {
        if (this.menu) return;
        this.pressed[i].punch = dir;
        this.eager[i] = false;
        if (!this.grips[i]) this.grips[i] = dir;
    }

    /** 放開那一邊的鍵：繩子平順解開。 */
    letGo(dir: number, i = this.who(0)) {
        if (this.grips[i] === dir) this.grips[i] = 0;
    }

    /** 打開選單、切到別的視窗：按著的全部放開。 */
    private drop() {
        this.pressed.forEach((p) => Object.assign(p, IDLE));
        this.grips.fill(0);
        this.actionsDown.clear();
    }

    private down(e: EventKeyboard) {
        if (this.menu) return;
        const k = e.keyCode;
        if (k === KeyCode.SPACE || k === KeyCode.ENTER || k === KeyCode.NUM_ENTER) {
            if (this.actionsDown.has(k)) return;
            this.actionsDown.add(k);
        }
        if (k === platform.turboKey) return; // 超載是按住的，由 CartController 讀
        if (k === KeyCode.KEY_Z || k === KeyCode.KEY_X) this.grab(k === KeyCode.KEY_Z ? -1 : 1);
        else if (k === KeyCode.SPACE) this.press({ act: true });
        else if (k === KeyCode.KEY_R) this.press({ retry: true });
        else if (!this.online) this.practiceKey(k);
    }

    private up(e: EventKeyboard) {
        const k = e.keyCode;
        this.actionsDown.delete(k);
        if (k === KeyCode.KEY_Z || k === KeyCode.KEY_X) this.letGo(k === KeyCode.KEY_Z ? -1 : 1);
        else if (k === KeyCode.KEY_N || k === KeyCode.KEY_M) this.letGo(k === KeyCode.KEY_N ? -1 : 1, 1);
    }

    private click(e: EventMouse) {
        const b = e.getButton(), left = b === EventMouse.BUTTON_LEFT;
        if ((left || b === EventMouse.BUTTON_RIGHT) && this.stage.chases[0].mouseReady) this.grab(left ? -1 : 1);
    }

    private unclick(e: EventMouse) {
        const b = e.getButton();
        if (b === EventMouse.BUTTON_LEFT || b === EventMouse.BUTTON_RIGHT) this.letGo(b === EventMouse.BUTTON_LEFT ? -1 : 1);
    }

    /** 規則要推進新的一步時才會呼叫；按下的動作只交出去一次。 */
    private readonly hand = (i: number): Drive => {
        const drive = this.carts[i].read(), { act, retry } = this.pressed[i], { pad } = this, { role, cooldown } = this.rules.carts[i], atop = role === Role.RIDE, punch = this.eager[i] && !atop ? 0 : this.pressed[i].punch;
        Object.assign(this.pressed[i], IDLE);
        this.eager[i] = atop && !!punch && cooldown > 0 && cooldown < EAGER;
        if (this.eager[i]) this.pressed[i].punch = punch; // 左右連敲按得太快：手一收回來就接著敲，不會白按
        if (i === this.who(0)) {
            if (pad.x || pad.y) {
                drive.x = pad.x;
                const far = Math.hypot(pad.x, pad.y);
                drive.y = role !== Role.DRIVE || this.rules.pair(i) ? pad.y : pad.y < -0.35 * far ? -far : far; // 開車時搖桿往旁邊推是邊踩油門邊打方向，往後才是煞車、倒車
            }
            drive.brake ||= pad.brake;
            drive.hold ||= pad.hold;
            drive.turbo ||= pad.turbo;
        }
        return this.menu ? { ...IDLE, yaw: drive.yaw } : { ...drive, punch, act, retry, pull: this.grips[i] !== 0 };
    };

    update(dt: number) {
        this.messageLeft -= dt;
        if (this.messageLeft <= 0) this.message = '';
        const { session, screens } = this;
        session.frame(performance.now(), dt, this.hand);
        if (session.match !== this.bound) this.bind(); // 練習項目都在完整路線上，從試玩路線點進去就會換
        const { view, match } = session, panes = this.panes.filter((_, pane) => screens.mode === 0 || screens.mode === pane + 1), viewers = panes.map((i) => view.carts[i].at);
        const { lineup } = this.stage;
        if (lineup) viewers[0] = lineup.at;
        const main = lineup ? match.course.path.place(lineup.at, 0, 0) : view.carts[panes[0]];
        this.settle(main.x, main.z);
        this.carts.forEach(({ node, state }, i) => {
            node.setWorldPosition(state.x - home.x, state.y, state.z - home.z);
            node.active = lineup ? lineup.occupied(i) : state.here && viewers.some((s) => state.at < s + FRONT && state.at > s - REAR);
        });
        for (const s of session.take()) this.show(s);
        this.couple();
        this.rub(dt);
        this.reel();
        this.ropes.present(this, dt);
        this.frame();
        if (!lineup) this.unblock(dt);
        this.road.present(viewers, this.focus.set(main.x, main.y, main.z), view.late, dt);
        this.hazards.present(viewers, view.late, dt);
        this.scenery.present(viewers[0]);
        const own = view.carts[panes[0]].role === Role.RIDE ? match.crew.men[panes[0]].host : panes[0], shown = view.carts[own], real = match.carts[own];
        this.gates.present({ viewers, mine: this.mine, ride: this.ride.set(shown.x - real.x, shown.y - real.y, shown.z - real.z) }, dt);
    }

    /** 玩家開遠了就把畫面的原點搬過來。搭好的路、機關與飛在空中的碎片跟著挪，其他東西每一幀都會重新擺。 */
    private settle(x: number, z: number) {
        const { x: x0, z: z0 } = home;
        if (!follow(x, z)) return;
        for (const { node } of [this.road, this.hazards, this.gates, this.burst, ...this.stage.dust, ...this.crew.debris]) node.setPosition(-home.x, 0, -home.z);
        for (const { node } of this.stage.chases) { const p = node.worldPosition; node.setWorldPosition(p.x + x0 - home.x, p.y, p.z + z0 - home.z); }
    }

    // ---------- 演出 ----------

    /** 敲鑼：左右鑼大小不同，金屬泛音分別衰減。 */
    private ring(dir: number) {
        const audio = this.speaker.live;
        if (!audio) return;
        const t = audio.currentTime, base = dir < 0 ? 208 : 277, { input: out } = this.speaker.spot(Math.SQRT2, 0); // 放在正中間時，左右耳各分到 0.7 倍
        for (const [ratio, gain, length] of [[1, 0.09, 1.2], [1.52, 0.06, 0.8], [2.36, 0.055, 0.56], [4.14, 0.04, 0.25], [7.73, 0.02, 0.09]]) {
            const wave = audio.createOscillator(), level = audio.createGain();
            wave.frequency.setValueAtTime(base * ratio * 1.08, t);
            wave.frequency.exponentialRampToValueAtTime(base * ratio, t + 0.065);
            level.gain.setValueAtTime(0, t);
            level.gain.linearRampToValueAtTime(gain, t + 0.004);
            level.gain.exponentialRampToValueAtTime(0.0001, t + length);
            wave.connect(level).connect(out);
            wave.start(t);
            wave.stop(t + length);
        }
    }

    private show({ event, age, play, sure }: Shown) {
        if (age > STALE) return;
        if (play) {
            this.perform(event, age);
            this.ropes.play(this, event);
        }
        if (sure && event.type === Fx.GONG) for (const dir of event.p ? [event.p] : [-1, 1]) this.ring(dir); // 門打開時兩面一起響
        if (sure) narrate(this, event);
    }

    private perform({ type, a, b, p, q, x, y, z, power }: GameEvent, age: number) {
        const { visuals } = this.stage, cart = this.carts[a], struck = this.carts[b];
        if (cart?.node.active && type === Fx.REJOIN) visuals[a].settle();
        if (type === Fx.REJOIN) this.stage.chases.forEach((chase, pane) => { if (this.who(pane) === a && chase.askew) chase.center(); }); // 坐在頭上時路已經轉了好幾個彎：回到自己的球上，先看得到車頭朝哪裡
        if (type === Fx.KNOCK && struck.node.active) { // 敲頭：越敲越腫，星星一次比一次大
            const head = visuals[b].head.worldPosition;
            visuals[b].knocked(p, q);
            this.burst.pop(head.x, head.y + 0.75, head.z, 0.2 + q * 0.05);
        }
        if (type === Fx.WRONG) this.gates.crush(p, x, z);
        if (type === Fx.YANK) this.crew.twang(this, a, b, p);
        if (power >= 0) this.burst.play(x - home.x, y, z - home.z, power);
    }

    /** 車鉤與內側的鉤子跟著狀態走，不跟著事件；連線校正之後才不會對不起來。 */
    private couple() {
        const { carts } = this, { visuals, lineup } = this.stage, sides = carts.map(() => 0);
        for (const v of visuals) { v.partner = null; v.sideOnBall = v.spread = 0; }
        this.rules.bonds.forEach(({ locked, left, right, free, yaw, tug }, k) => {
            const on = !lineup && locked && carts[left].node.active && carts[right].node.active;
            if (on) {
                sides[left] = 1;
                sides[right] = -1;
                for (const i of [left, right]) {
                    const v = visuals[i];
                    v.partner = visuals[i === left ? right : left];
                    v.sideOnBall = -sides[i];
                    v.ballYaw = yaw;
                    v.spread = 0.24 * clamp(tug / TUNE.tugTime, 0, 1);
                }
            }
            const open = on && free > 0, c = this.couplers[k];
            if (open && !c.open) this.burst.pop((carts[left].node.worldPosition.x + carts[right].node.worldPosition.x) / 2, carts[left].node.worldPosition.y + 1.7, (carts[left].node.worldPosition.z + carts[right].node.worldPosition.z) / 2, 0.5); // 按了鬆鉤：鉤子張開、亮一下
            c.open = open;
        });
        sides.forEach((side, i) => { if (side !== this.tucked[i]) this.shots[i].tuck(this.tucked[i] = side); });
    }

    /** 兩台車擦在一起：接觸的地方噴火花，兩個人一起晃。只看畫面上的位置，不影響規則。 */
    private rub(dt: number) {
        const { carts, rules } = this, { visuals, dust } = this.stage;
        for (let i = 0; i < SEATS; i++) for (let j = i + 1; j < SEATS; j++) {
            const a = carts[i], b = carts[j], p = a.node.worldPosition, q = b.node.worldPosition, dx = q.x - p.x, dz = q.z - p.z;
            if (!a.node.active || !b.node.active || dx * dx + dz * dz > GRAZE * GRAZE || Math.abs(q.y - p.y) > 0.8) continue;
            if (a.state.role !== Role.DRIVE || b.state.role !== Role.DRIVE || Math.min(a.state.speed, b.state.speed) < 4 || a.state.bounced > 0 || b.state.bounced > 0 || rules.pair(i) || rules.pair(j)) continue;
            const side = Math.sign(dx * Math.cos(a.state.heading) + dz * Math.sin(a.state.heading)) || 1;
            dust[i]?.graze((p.x + q.x) / 2, (p.y + q.y) / 2 + 0.3, (p.z + q.z) / 2, dt);
            visuals[i].graze(side);
            visuals[j].graze(-side);
        }
    }

    /** 連接繩：每一條都照規則現在的狀態擺，不跟著事件，連線校正之後才不會對不起來。
     *  自己鉤得到人的時候，那一側的鉤子會探頭、對方車尾會用到的鉤環會亮。 */
    private reel() {
        const { rules, shots, carts, aims } = this, { visuals } = this.stage, { grapple } = rules;
        shots.forEach((h, i) => { h.lit = h.hint = 0; visuals[i].tugX = visuals[i].tugZ = visuals[i].swung = visuals[i].nose = 0; });
        for (const w of rules.wells) for (const i of rules.roster) { // 吊在橋下的人順著繩子歪；繩子勾在車尾，車頭朝下
            const { mode, x, deep } = w.dips[i];
            if (mode === Dive.ROPED) Object.assign(visuals[i], { swung: Math.atan2(x, Math.max(0, deep) + 2.5), nose: grapple.front(i) >= 0 ? 0.5 : -0.5 });
        }
        shots.forEach((h, i) => {
            const l = grapple.lines[i], busy = grapple.busy(i), j = l.to - 1, { x, y, z } = rules.carts[i];
            h.dir = busy ? l.dir : 0;
            for (const n of [0, 1]) aims[i][n] = this.here(i) && !this.menu ? grapple.aim(i, n * 2 - 1) : -1;
            if (busy) {
                const far = grapple.length(i), p = l.post ? grapple.ring(l.post) : null;
                h.target = j >= 0 && carts[j].node.active ? visuals[j].seat : null;
                h.slot = l.slot || (j >= 0 ? grapple.socket(i, j) : 0);
                h.reach = l.on ? 1 : 1 - l.fly / l.span;
                h.level = grapple.pull(i);
                h.loose = far ? TUNE.lineLength - far.far : 0;
                h.over = false;
                const well = l.lock ? rules.wells.find((w) => (w.dips[i].mode === Dive.ROPED) !== (w.dips[j].mode === Dive.ROPED)) : undefined;
                if (well) { // 一頭在橋上、一頭吊在井裡：繩子跨過井口的滾筒。橋上的人正被拖向井口就變紅
                    const { shaft, brink } = well, up = well.dips[i].mode ? j : i, d = clamp(rules.spots[up].d * 0.4 + well.dips[up === i ? j : i].x * 0.6, 0.4 - shaft.half, shaft.half - 0.4), q = rules.course.path.place(shaft.lip, d, 0), { vx, vz } = rules.carts[up], { fx, fz } = rules.spots[up];
                    h.brink.set(q.x - home.x, brink + 0.08, q.z - home.z);
                    h.over = true;
                    h.loose = 0;
                    h.level = vx * fx + vz * fz > 0.6 ? Pull.LIMIT : Pull.TAUT;
                    return;
                }
                if (p) h.spot.set(p.x - home.x, p.y, p.z - home.z);
                else if (j >= 0) h.spot.set(carts[j].node.worldPosition);
                else h.spot.set(x + Math.sin(l.yaw) * TUNE.throwRange - home.x, y + 0.9, z - Math.cos(l.yaw) * TUNE.throwRange - home.z);
                if (h.level >= Pull.TIGHT && far) for (const [k, side] of [[i, 1], [j, -1]]) if (k >= 0) { // 繃緊了：兩台車都往繩子那邊歪
                    visuals[k].tugX += far.x / far.far * side * LEAN * (h.level - 1);
                    visuals[k].tugZ += far.z / far.far * side * LEAN * (h.level - 1);
                }
                return;
            }
            const sides = aims[i].map((k, n) => k >= 0 || this.here(i) && !this.menu && grapple.grip(i, n * 2 - 1) > 0);
            h.hint = sides[0] ? sides[1] ? 2 : -1 : sides[1] ? 1 : 0;
            for (const k of aims[i]) if (k >= 0) shots[k].lit |= 1 << grapple.socket(i, k) - 1;
        });
    }

    /** 看看前面有沒有斷口、後面有沒有東西追上來，並依現在的情況把鏡頭拉遠或抬高。 */
    private frame() {
        const { carts, screens, stage, rules } = this, { crew, work } = rules, split = screens.mode === 0;
        stage.chases.forEach((c, pane) => {
            const i = this.who(pane), { state, node } = carts[i], { role } = state, p = node.worldPosition;
            this.behind[pane] = Infinity;
            if (!c.node.active || !state.here) return;
            const near = crew.men.some((m, j) => m.hang > 0 && (j === i || Vec3.distance(carts[j].node.worldPosition, p) < 13)), gate = work.carrying || work.busy(i) ? 2 : work.calm(state) ? 1 : 0;
            const tall = crew.riders(role === Role.RIDE ? crew.men[i].host : i).length, doomed = rules.team.doom > 0 && !platform.steady;
            const gap = gapAhead(rules, i);
            this.behind[pane] = chaser(rules, i);
            c.pit = gap ? clamp(1 - (gap - 4) / 16, 0, 1) : 0;
            c.extraDistance = (split ? 0.9 : 0) + (gate ? gate * 1.7 : rules.pair(i) ? 1.1 : role === Role.FOOT ? -1.4 : 0) + tall * TALL + (doomed ? DOOM : 0);
            c.extraFov = split ? 7 : 0;
            const diver = role === Role.RIDE ? crew.men[i].host : i, well = rules.wells.find((w) => w.dips[diver].mode), holding = !well && rules.grapple.mates(i).some((j) => carts[j].state.role === Role.DIP);
            c.roof = well ? well.brink : null;
            c.extraRise = Math.max(near ? 2.4 : holding ? 1.3 : gate * 1.3, tall && clamp(this.road.plan.headroom(state.at - TRAIL, TRAIL + 3 + state.speed * 0.35) - EYE - tall * EYE_MORE, 0, 0.7 + tall * TALL_RISE)); // 看得到崖下的隊友、看得到大家的工作位、從整疊人的上面看得到路
            const lift = role === Role.DRIVE ? (rules.pair(i)?.locked ? 1.8 : 0.87) : 0;
            c.extraRise += lift;
            c.extraDistance += lift;
            c.extraLook = tall * TALL_LOOK + lift * 0.92;
        });
    }

    /** 隊友剛好夾在鏡頭和自己的球中間時先縮起來，不擋視線；名牌與地上的影子還在。分割畫面有兩個鏡頭，不處理。 */
    private unblock(dt: number) {
        const pane = this.screens.mode - 1, own = this.carts[this.who(Math.max(0, pane))].node.worldPosition, eye = this.stage.chases[Math.max(0, pane)].node.worldPosition, x = own.x - eye.x, z = own.z - eye.z, far = Math.hypot(x, z);
        this.carts.forEach(({ node }, i) => {
            const p = node.worldPosition, along = ((p.x - eye.x) * x + (p.z - eye.z) * z) / far, side = Math.abs((p.x - eye.x) * z - (p.z - eye.z) * x) / far, hide = pane >= 0 && along > -BLOCK && along < far - BESIDE && side < BLOCK;
            const size = this.sizes[i] = clamp(this.sizes[i] + (hide ? -dt : dt) / SHRINK, 0.01, 1);
            if (node.scale.x !== size) node.setScale(size, size, size);
        });
    }

    // ---------- 單機練習 ----------

    private practiceKey(k: KeyCode) {
        const { practice } = this, [, second] = this.pressed, drill = DRILL_KEYS.indexOf(k);
        if (drill >= 0) this.exercise(drill);
        else if (k === KeyCode.KEY_P) this.setBot(!practice.botOn);
        else if (k === KeyCode.DIGIT_0 || k === KeyCode.DIGIT_1 || k === KeyCode.DIGIT_2) this.screens.show(k - KeyCode.DIGIT_0);
        else if (practice.botOn) return;
        else if (k === KeyCode.KEY_N || k === KeyCode.KEY_M) this.grab(k === KeyCode.KEY_N ? -1 : 1, 1);
        else if (k === KeyCode.ENTER || k === KeyCode.NUM_ENTER) second.act = true;
    }

    /** 開始第幾項練習，順序和 net/Practice 的 DRILLS 相同。 */
    exercise(n: number) {
        if (this.online) return;
        const { touch } = platform, hold = (name: string) => (touch ? `「${name}」` : '空白鍵');
        this.pressed.forEach((p) => Object.assign(p, IDLE)); // 同一幀先按了 R 的話，重來會把剛擺好的位置蓋掉
        this.practice.exercise(n);
        this.say([
            touch ? '抓鉤練習：隊友在左前方，按住左邊的鉤子連著他，放開就解開' : '抓鉤練習：隊友在左前方，按住左鍵連著他，放開就解開；右前方換右鍵',
            '追撞練習：隊友停住了，直接撞上去',
            this.practice.botOn ? '往前踩，跟隊友合體！ 左邊管左轉，右邊管右轉' : '兩人向前靠攏合體！ 左邊管左轉，右邊管右轉',
            touch ? '復活練習：球沒了，先坐在隊友頭上。按「敲」敲他的頭，8 秒後自己的球會追上來' : '復活練習：球沒了，先坐在隊友頭上。左右鍵敲他的頭，8 秒後自己的球會追上來',
            '救援練習：繩子連著的隊友掉下去，你會把他拉住。沒連著就救不到',
            `開橋練習：每個人開進自己的光圈，一起按住${hold('拉緊')}`,
            '渡台練習：全員開上台子，左邊的人拉繩，右邊的人推配重',
            `接力練習：一組按住${hold('按住')}開門，另一組先過，再換手`,
            '報路練習：一組看燈號圖，另一組照著報的車道走',
            '安全繩練習：停上台子扣好再過橋。隊友被撞下去時，踩住煞車頂住',
            '撞牆練習：幾秒內一起全速撞上去',
            '崩落橋練習：全員在門前集合，倒數完一起衝過去',
        ][n], n === 3 ? 5 : 3, 3);
    }

    /** 第二台車換成電腦開，或給第二位玩家。 */
    setBot(on: boolean) {
        this.practice.botOn = on;
        this.assign();
    }
}
