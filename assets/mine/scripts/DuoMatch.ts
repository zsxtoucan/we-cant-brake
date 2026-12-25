import { _decorator, Component, EventKeyboard, EventMouse, input, Input, KeyCode, Node, Vec3 } from 'cc';
import { CartController, Seat, setGround } from './CartController';
import { CouplerVisual } from './CouplerVisual';
import { GateView } from './GateView';
import { HazardView } from './HazardView';
import { HitBurst } from './HitBurst';
import { follow, home } from './Home';
import { chaser, gapAhead } from './Lookout';
import { MineStage } from './MineStage';
import { narrate } from './Narrator';
import { platform } from './Platform';
import { Practice } from './net/Practice';
import type { Session, Shown } from './net/Session';
import { PunchGloves } from './PunchGloves';
import { RescueVisual } from './RescueVisual';
import { RoadView } from './RoadView';
import { Scenery } from './Scenery';
import { clamp, Drive, IDLE, Role } from './sim/Cart';
import { Fx, GameEvent } from './sim/Events';
import { Match, SEATS } from './sim/Match';
import { SplitView } from './SplitView';
const { ccclass, property } = _decorator;

/** 每個座位的角色；沒有暱稱時拿來稱呼 */
export const NICKS = ['倉鼠', '鴨子', '小雞', '青蛙', '企鵝', '水豚'];
/** 這麼多秒以前發生的事就不演了，例如切到別的分頁之後回來 */
const STALE = 1;
/** 前後多遠的車才顯示 m；再遠的路還沒搭，或在霧裡 */
const FRONT = 165, REAR = 105;
/** 隊友離「鏡頭到自己的車」這條線幾公尺以內算擋住、離自己的車多近就不算、幾秒縮起來 */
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
    @property([PunchGloves])
    gloves: PunchGloves[] = [];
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
    /** 每組車鉤現在扣著哪兩台、每台車哪一側的拳套收起來；null 是還沒擺好 */
    private readonly linked: (number | null)[] = [];
    private readonly tucked: (number | null)[] = [];
    /** 按下但規則還沒讀到的動作 */
    private readonly pressed = Array.from({ length: SEATS }, () => ({ ...IDLE }));
    private readonly ride = new Vec3();
    private readonly focus = new Vec3();
    /** 每台車顯示的大小；擋住鏡頭時縮到看不見 */
    private readonly sizes = Array.from({ length: SEATS }, () => 1);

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
        for (const c of this.carts) c.managed = true;
        home.x = home.z = 0;
        setGround((x, y, z, distance, near) => this.gates.floor(x + home.x, y, z + home.z, distance) ?? this.rules.course.ground(x + home.x, y, z + home.z, distance, near));
    }

    onDestroy() {
        this.gongAudio?.close().catch(() => {});
        setGround(null);
    }

    start() {
        this.stage.extras.push({ present: (dt) => this.crew.present(this, dt) }, ...this.gloves, ...this.couplers, this.burst, ...this.crew.debris);
        this.open(this.practice, -1);
    }

    onEnable() {
        input.on(Input.EventType.KEY_DOWN, this.wakeGong, this);
        input.on(Input.EventType.MOUSE_DOWN, this.wakeGong, this);
        input.on(Input.EventType.TOUCH_END, this.wakeGong, this);
        input.on(Input.EventType.KEY_DOWN, this.down, this);
        input.on(Input.EventType.MOUSE_DOWN, this.click, this);
    }

    onDisable() {
        input.off(Input.EventType.KEY_DOWN, this.wakeGong, this);
        input.off(Input.EventType.MOUSE_DOWN, this.wakeGong, this);
        input.off(Input.EventType.TOUCH_END, this.wakeGong, this);
        input.off(Input.EventType.KEY_DOWN, this.down, this);
        input.off(Input.EventType.MOUSE_DOWN, this.click, this);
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
        this.pressed.forEach((p) => Object.assign(p, IDLE));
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
    press(action: Partial<Pick<Drive, 'punch' | 'act' | 'retry'>>) {
        if (!this.menu) Object.assign(this.pressed[this.who(0)], action);
    }

    private down(e: EventKeyboard) {
        if (this.menu) return;
        const k = e.keyCode;
        if (k === platform.turboKey) return; // 超載是按住的，由 CartController 讀
        if (k === KeyCode.KEY_Z || k === KeyCode.KEY_X) this.press({ punch: k === KeyCode.KEY_Z ? -1 : 1 });
        else if (k === KeyCode.SPACE) this.press({ act: true });
        else if (k === KeyCode.KEY_R) this.press({ retry: true });
        else if (!this.online) this.practiceKey(k);
    }

    private click(e: EventMouse) {
        const b = e.getButton(), left = b === EventMouse.BUTTON_LEFT;
        if ((left || b === EventMouse.BUTTON_RIGHT) && this.stage.chases[0].mouseReady) this.press({ punch: left ? -1 : 1 });
    }

    /** 規則要推進新的一步時才會呼叫；按下的動作只交出去一次。 */
    private readonly hand = (i: number): Drive => {
        const drive = this.carts[i].read(), { punch, act, retry } = this.pressed[i], { pad } = this, { role, cooldown } = this.rules.carts[i];
        Object.assign(this.pressed[i], IDLE);
        if (role === Role.RIDE && cooldown > 0 && cooldown < EAGER) this.pressed[i].punch = punch; // 左右連敲按得太快：手一收回來就接著敲，不會白按
        if (i === this.who(0)) {
            if (pad.x || pad.y) { drive.x = pad.x; drive.y = pad.y; }
            drive.brake ||= pad.brake;
            drive.hold ||= pad.hold;
            drive.turbo ||= pad.turbo;
        }
        return this.menu ? { ...IDLE, yaw: drive.yaw } : { ...drive, punch, act, retry };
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
        this.poise();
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

    /** Web 版在第一次輸入時啟用音效。左右鑼大小不同，金屬泛音分別衰減。 */
    private gongAudio: AudioContext | null = null;
    private wakeGong() {
        if (!this.bound?.gongs.length || typeof AudioContext === 'undefined' || this.gongAudio?.state === 'running') return;
        try {
            const audio = this.gongAudio ??= new AudioContext();
            if (audio.state === 'suspended') audio.resume().catch(() => {});
        } catch { /* 瀏覽器不提供音效時，仍有鑼面和光帶提示。 */ }
    }

    private ring(dir: number) {
        const audio = this.gongAudio;
        if (!audio || audio.state !== 'running') return;
        const t = audio.currentTime, base = dir < 0 ? 208 : 277;
        for (const [ratio, gain, length] of [[1, 0.09, 1.2], [1.52, 0.06, 0.8], [2.36, 0.055, 0.56], [4.14, 0.04, 0.25], [7.73, 0.02, 0.09]]) {
            const wave = audio.createOscillator(), level = audio.createGain();
            wave.frequency.setValueAtTime(base * ratio * 1.08, t);
            wave.frequency.exponentialRampToValueAtTime(base * ratio, t + 0.065);
            level.gain.setValueAtTime(0, t);
            level.gain.linearRampToValueAtTime(gain, t + 0.004);
            level.gain.exponentialRampToValueAtTime(0.0001, t + length);
            wave.connect(level).connect(audio.destination);
            wave.start(t);
            wave.stop(t + length);
        }
    }

    private show({ event, age, play, sure }: Shown) {
        if (age > STALE) return;
        if (play) this.perform(event, age);
        if (sure && event.type === Fx.GONG) this.ring(event.p);
        if (sure) narrate(this, event);
    }

    private perform({ type, a, b, p, q, x, y, z, power }: GameEvent, age: number) {
        const { visuals } = this.stage, cart = this.carts[a], struck = this.carts[b];
        if (cart?.node.active) {
            const { vx, vy, vz, at } = cart.state;
            if (type === Fx.SWING) this.gloves[a].punch({ dir: p, fx: Math.sin(q), fz: -Math.cos(q), origin: visuals[a].node, target: b < 0 ? null : visuals[b].node, wind: this.rules.pace.wind }, age);
            else if (type === Fx.WRECK) this.crew.debris[a].play(visuals[a].node, new Vec3(vx, vy, vz), 4.2, at);
            else if (type === Fx.DROP) this.crew.debris[a].play(visuals[a].node, Vec3.ZERO, 1.6, at);
            else if (type === Fx.REJOIN) visuals[a].settle();
        }
        if (type === Fx.KNOCK && struck.node.active) { // 敲頭：越敲越腫，星星一次比一次大
            const head = visuals[b].head.worldPosition;
            visuals[b].knocked(p, q);
            this.burst.pop(head.x, head.y + 0.75, head.z, 0.2 + q * 0.05);
        }
        if (type === Fx.WRONG) this.gates.crush(p, x, z);
        if (type === Fx.YANK) this.crew.twang(this, a, b, p);
        if (power >= 0) this.burst.play(x - home.x, y, z - home.z, power);
    }

    /** 車鉤與內側拳套跟著狀態走，不跟著事件；連線校正之後才不會對不起來。 */
    private couple() {
        const { carts, bodies } = this, sides = carts.map(() => 0);
        this.rules.bonds.forEach(({ locked, left, right, free }, k) => {
            const on = locked && carts[left].node.active && carts[right].node.active, pair = on ? left * SEATS + right : -1;
            if (on) { sides[left] = 1; sides[right] = -1; }
            const open = on && free > 0, c = this.couplers[k];
            if (open && !c.open) this.burst.pop((carts[left].node.worldPosition.x + carts[right].node.worldPosition.x) / 2, carts[left].node.worldPosition.y + 1.7, (carts[left].node.worldPosition.z + carts[right].node.worldPosition.z) / 2, 0.5); // 按了鬆鉤：鉤子張開、亮一下
            c.open = open;
            if (pair === this.linked[k]) return;
            this.linked[k] = pair;
            this.couplers[k].link(on ? bodies[left] : null, on ? bodies[right] : null);
        });
        sides.forEach((side, i) => { if (side !== this.tucked[i]) this.gloves[i].tuck(this.tucked[i] = side); });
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

    /** 自己的拳套：打得到人的那一側會動，提醒現在可以出手。 */
    private poise() {
        const { rules } = this;
        this.gloves.forEach((g, i) => {
            const c = rules.carts[i], free = this.here(i) && !this.menu && c.role === Role.DRIVE && c.cooldown <= 0 && c.flip <= 0 && !rules.pair(i) && !rules.work.calm(c);
            g.hint = !free ? 0 : rules.beside(i, -1) >= 0 ? -1 : rules.beside(i, 1) >= 0 ? 1 : rules.aim(i) >= 0 ? 2 : 0;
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
            c.extraRise = Math.max(near ? 2.4 : gate * 1.3, tall && clamp(this.road.plan.headroom(state.at - TRAIL, TRAIL + 3 + state.speed * 0.35) - EYE - tall * EYE_MORE, 0, 0.7 + tall * TALL_RISE)); // 看得到崖下的隊友、看得到大家的工作位、從整疊人的上面看得到路
            c.extraLook = tall * TALL_LOOK;
        });
    }

    /** 隊友剛好夾在鏡頭和自己的車中間時先縮起來，不擋視線；名牌與地上的影子還在。分割畫面有兩個鏡頭，不處理。 */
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
        else if (k === KeyCode.KEY_N || k === KeyCode.KEY_M) second.punch = k === KeyCode.KEY_N ? -1 : 1;
        else if (k === KeyCode.ENTER || k === KeyCode.NUM_ENTER) second.act = true;
    }

    /** 開始第幾項練習，順序和 net/Practice 的 DRILLS 相同。 */
    exercise(n: number) {
        if (this.online) return;
        const { touch } = platform, hold = (name: string) => (touch ? `「${name}」` : '空白鍵');
        this.pressed.forEach((p) => Object.assign(p, IDLE)); // 同一幀先按了 R 的話，重來會把剛擺好的位置蓋掉
        this.practice.exercise(n);
        this.say([
            touch ? '撥人練習：按箭頭把前車撥開' : '撥人練習：左鍵 ↖　撥開前車　↗ 右鍵',
            '追撞練習：前車停住了，直接撞上去',
            '合車練習：往右貼上去',
            touch ? '復活練習：車沒了，先坐在隊友頭上。按「敲」敲他的頭，8 秒後自己的車會追上來' : '復活練習：車沒了，先坐在隊友頭上。左右鍵敲他的頭，8 秒後自己的車會追上來',
            touch ? '救援練習：開到崖邊按「拉他」' : '救援練習：開到崖邊按空白鍵拉人',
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
