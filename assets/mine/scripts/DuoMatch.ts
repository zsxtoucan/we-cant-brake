import { _decorator, Component, EventKeyboard, EventMouse, input, Input, KeyCode, Node, Vec3 } from 'cc';
import { CartController, Seat, setGround } from './CartController';
import { CouplerVisual } from './CouplerVisual';
import { GateView } from './GateView';
import { HitBurst } from './HitBurst';
import { Ahead, lookAhead } from './Lookout';
import { MineStage } from './MineStage';
import { platform } from './Platform';
import { Practice } from './net/Practice';
import type { Session, Shown } from './net/Session';
import { PunchGloves } from './PunchGloves';
import { RescueVisual } from './RescueVisual';
import { RoadView } from './RoadView';
import { clamp, Drive, IDLE, Role } from './sim/Cart';
import { Fx, GameEvent, RESET_ALL, RESET_ASKED, RESET_PAIR } from './sim/Events';
import { SEATS } from './sim/Match';
import { TUNE } from './sim/Tuning';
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
/** 單機練習在這幾處擺場面：平直沒有障礙的一段、左半邊斷掉的地方；練機關時從哪個存點開始 */
const FLAT = 40, GAP = 720, GATES = [4, 9];
const kmh = (speed: number) => (speed * 3.6).toFixed(0);
/** 前五項練習的快速鍵 */
const DRILLS = [KeyCode.KEY_G, KeyCode.KEY_T, KeyCode.KEY_B, KeyCode.KEY_Y, KeyCode.KEY_U];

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
    @property(GateView)
    gates: GateView = null!;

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
    /** 每個畫面的那位玩家前面有什麼要小心的 */
    readonly ahead: (Ahead | null)[] = [null, null];
    /** 手指推著的方向、煞車與按著機關，由 TouchPad 寫入 */
    readonly pad = { x: 0, y: 0, brake: false, hold: false };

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
        setGround((x, y, z, distance, near) => this.gates.floor(x, y, z, distance) ?? this.rules.course.ground(x, y, z, distance, near));
    }

    onDestroy() {
        setGround(null);
    }

    start() {
        this.stage.extras.push({ present: () => this.crew.present(this) }, ...this.gloves, ...this.couplers, this.burst, ...this.crew.debris);
        this.open(this.practice, -1);
    }

    onEnable() {
        input.on(Input.EventType.KEY_DOWN, this.down, this);
        input.on(Input.EventType.MOUSE_DOWN, this.click, this);
    }

    onDisable() {
        input.off(Input.EventType.KEY_DOWN, this.down, this);
        input.off(Input.EventType.MOUSE_DOWN, this.click, this);
    }

    /** 換一場。me 是連線時這台電腦的座位，單機傳 -1（人數與出發點先寫在 practice 裡）。 */
    open(session: Session, me: number, names: readonly string[] = NICKS) {
        const { course } = session.match;
        this.session = session;
        this.me = me;
        this.names = [...names];
        session.take();
        this.carts.forEach((c, i) => { c.state = session.view.carts[i]; });
        this.road.open(course);
        this.gates.open(session.match);
        for (const c of this.stage.chases) c.trail = { course, outer: (s) => this.road.plan.outer(s) };
        this.assign();
        this.lastEvent = '尚無互動';
        this.say('', 0);
        if (!this.online) this.practice.start();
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
        const drive = this.carts[i].read(), { punch, act, retry } = this.pressed[i], { pad } = this;
        Object.assign(this.pressed[i], IDLE);
        if (i === this.who(0)) {
            if (pad.x || pad.y) { drive.x = pad.x; drive.y = pad.y; }
            drive.brake ||= pad.brake;
            drive.hold ||= pad.hold;
        }
        return this.menu ? { ...IDLE, yaw: drive.yaw } : { ...drive, punch, act, retry };
    };

    update(dt: number) {
        this.messageLeft -= dt;
        if (this.messageLeft <= 0) this.message = '';
        const { session, screens } = this;
        session.frame(performance.now(), dt, this.hand);
        const { view, match } = session, panes = this.panes.filter((_, pane) => screens.mode === 0 || screens.mode === pane + 1), viewers = panes.map((i) => view.carts[i].at);
        for (const { node, state } of this.carts) {
            node.setWorldPosition(state.x, state.y, state.z);
            node.active = state.here && viewers.some((s) => state.at < s + FRONT && state.at > s - REAR);
        }
        for (const s of session.take()) this.show(s);
        this.couple();
        this.frame();
        this.unblock(dt);
        this.road.present(viewers, this.carts[panes[0]].node.worldPosition, dt);
        const own = view.carts[panes[0]].role === Role.RIDE ? match.crew.men[panes[0]].host : panes[0], shown = view.carts[own], real = match.carts[own];
        this.gates.present({ viewers, mine: this.mine, late: view.late, ride: this.ride.set(shown.x - real.x, shown.y - real.y, shown.z - real.z) }, dt);
    }

    // ---------- 演出 ----------

    private show({ event, age, play, sure }: Shown) {
        if (age > STALE) return;
        if (play) this.perform(event, age);
        if (sure) this.tell(event);
    }

    private perform({ type, a, b, p, q, x, y, z, power }: GameEvent, age: number) {
        const { visuals } = this.stage, cart = this.carts[a];
        if (cart?.node.active) {
            const { vx, vy, vz, at } = cart.state;
            if (type === Fx.SWING) this.gloves[a].punch({ dir: p, fx: Math.sin(q), fz: -Math.cos(q), origin: visuals[a].node, target: b < 0 ? null : visuals[b].node, wind: this.rules.pace.wind }, age);
            else if (type === Fx.WRECK) this.crew.debris[a].play(visuals[a].node, new Vec3(vx, vy, vz), 4.2, at);
            else if (type === Fx.DROP) this.crew.debris[a].play(visuals[a].node, Vec3.ZERO, 1.6, at);
        }
        if (power >= 0) this.burst.play(x, y, z, power);
    }

    /** 車鉤與內側拳套跟著狀態走，不跟著事件；連線校正之後才不會對不起來。 */
    private couple() {
        const { carts, bodies } = this, sides = carts.map(() => 0);
        this.rules.bonds.forEach(({ locked, left, right }, k) => {
            const on = locked && carts[left].node.active && carts[right].node.active, pair = on ? left * SEATS + right : -1;
            if (on) { sides[left] = 1; sides[right] = -1; }
            if (pair === this.linked[k]) return;
            this.linked[k] = pair;
            this.couplers[k].link(on ? bodies[left] : null, on ? bodies[right] : null);
        });
        sides.forEach((side, i) => { if (side !== this.tucked[i]) this.gloves[i].tuck(this.tucked[i] = side); });
    }

    private tell({ type, a, b, p, q }: GameEvent) {
        const alone = this.mine.length === 1, name = (i: number) => (alone && this.here(i) ? '你' : this.names[i]), mine = this.here(a), hit = this.here(b), either = mine || hit;
        const note = (text: string) => { this.lastEvent = text; };
        switch (type) {
            case Fx.MISS: if (mine) this.say('揮空！靠近前面那台車', 0.7, 0); break;
            case Fx.COUPLED: if (mine) this.say('已合車！反向拉開再撥', 0.9); break;
            case Fx.PEACE: if (mine) this.say('這裡要一起合作，先別動手', 0.9); break;
            case Fx.HIT:
                note(`撥人　側向 ${kmh(q)} km/h`);
                if (either) this.say(mine ? p < 0 ? '← 借過！左前撥開' : '右前撥開！借過 →' : `${name(a)} 把你撥開了！`, 1);
                break;
            case Fx.CRASH: case Fx.SWIPE:
                note(`${type === Fx.CRASH ? '追撞' : '側撞'}　靠近 ${kmh(p)} km/h　前車 ${kmh(q)} km/h`);
                if (either) this.say(p > 9 ? '誰把我撞飛了！' : type === Fx.CRASH ? '借過一下！' : '別擠！', 1);
                break;
            case Fx.BOWL: if (either) this.say('哎唷！看路啊', 0.9); break;
            case Fx.JOIN:
                note(p ? `迎頭合車　靠近 ${kmh(q)} km/h` : '合車');
                if (either) this.say(p ? '煞不住啦！撞成雙人車！' : '撞成雙人車！各往外拉就會彈開', 1.8);
                break;
            case Fx.SNAP: note(`拉扯分離　${TUNE.tugTime} 秒`); if (either) this.say('啪！各走各的', 1.1); break;
            case Fx.HANG:
                note(`掛在崖邊　${name(a)}`);
                this.say(alone && mine ? '你掛在崖邊！抓緊等隊友來拉' : `${name(a)} 掛在崖邊！快去拉`, 1.4, 2);
                break;
            case Fx.GRAB: if (either) this.say(mine ? '拉住了！踩煞車頂住' : `${name(a)} 拉住你了！`, 0.9, 2); break;
            case Fx.SLACK: if (either) this.say('繩子脫手了！再拉一次', 1, 2); break;
            case Fx.SAVED: case Fx.FISHED:
                note(`救援　${name(a)} ${type === Fx.SAVED ? '拉起' : '撈起'} ${name(b)}　剩 ${q.toFixed(1)} 秒`);
                this.say(!either ? `${name(a)} 救回了 ${name(b)}！` : type === Fx.SAVED ? '拉上來了！' : '撈起來了！先搭隊友的車', 1.3, either ? 2 : 0);
                break;
            case Fx.SLIP: note(`手滑　${name(a)} 搭 ${name(b)} 的車`); this.say(mine ? '手滑了！安全繩送上隊友的車' : `${name(a)} 手滑了，搭上 ${name(b)} 的車`, 1.3); break;
            case Fx.ROPED: note(`安全繩　${name(a)} 搭 ${name(b)} 的車`); if (either) this.say(mine ? '安全繩把你送上隊友的車' : `${name(a)} 搭上你的車`, 1.3); break;
            case Fx.BOARD: if (either) this.say(mine ? '搭便車！' : `${name(a)} 上車了！`, 1.3); break;
            case Fx.SCOOP: if (either) this.say(mine ? `${name(b)} 上車了！` : '上車！', 1.3); break;
            case Fx.JUMP: if (mine) this.say('跳車！', 0.7); break;
            case Fx.PUSH: if (either) this.say('嘿咻！助推', 0.6, 0); break;
            case Fx.WRECK:
                note(`翻車解體　起煞 ${kmh(q)} km/h`);
                this.say(alone && mine ? '你的車解體了！快搭隊友的車' : `${name(a)} 的車解體了！載他一程`, 1.6);
                break;
            case Fx.SPARE: note(p ? '存點圈領新車' : '自動補車'); this.say(`${name(a)}領到新車！`, 1.2, mine ? 1 : 0); break;
            case Fx.FAR: if (mine) this.say('再靠近崖邊一點才拉得到', 0.8); break;
            case Fx.STRANDED: this.say('大家都沒車了……', 1.4, 2); break;
            case Fx.RESET: this.say(p === RESET_ASKED ? this.online ? '全隊重來，回共同存點' : '' : p === RESET_PAIR ? '整台雙人車掉下去了！' : p === RESET_ALL ? '全隊重生，回共同存點' : '掉下去了！回共同存點', 1.6, 2); break;
            case Fx.SWEPT: note(`採礦機　${name(a)}`); this.say(mine ? '被採礦機掃飛了！' : `${name(a)} 被採礦機掃飛了！`, 1.1, mine ? 1 : 0); break;
            case Fx.HALT: this.say(mine ? '採礦機停住了！踩著別走，讓隊友先過' : `${name(a)} 踩住踏板，採礦機停了！快過`, 1.5); break;
            case Fx.RAILS: this.say('橋的護欄升起來了！', 1.3); break;
            case Fx.CALL: this.say(mine ? '安全繩送你追上隊伍！' : `${name(a)} 搭安全繩追上來了`, 1.3, mine ? 1 : 0); break;
            case Fx.TIGHT: this.say('全部拉緊了！撐住兩秒', 1.6, 2); break;
            case Fx.LOOSE: this.say(mine ? '你鬆手了！再按住' : `${name(a)} 鬆手了！`, 1.3, 2); break;
            case Fx.BRIDGE: this.say('橋放下來了，衝！', 1.8, 2); break;
            case Fx.SAIL: this.say('全員到齊，出發！', 1.6, 2); break;
            case Fx.SHIFT: this.say(p < 0 ? '換邊！配重推到左邊' : '換邊！配重推到右邊', 1.5, 2); break;
            case Fx.SLIDE: this.say('失衡了！台子退回去，再來一次', 1.8, 2); break;
            case Fx.DOCK: this.say('靠岸了！大家都過關', 1.8, 2); break;
            case Fx.ENTER: this.say(mine ? '你加入了！先搭隊友的車，到存點圈領車' : `${name(a)} 加入了！`, 2, 2); break;
            case Fx.LEAVE: this.say(`${name(a)} 離開了`, 1.6); break;
        }
    }

    /** 看看前面有什麼，並依現在的情況把鏡頭拉遠或抬高。 */
    private frame() {
        const { carts, screens, stage, rules } = this, { crew, work } = rules, split = screens.mode === 0;
        stage.chases.forEach((c, pane) => {
            const i = this.who(pane), { state, node } = carts[i], { role } = state, p = node.worldPosition;
            if (!c.node.active || !state.here) { this.ahead[pane] = null; return; }
            const near = crew.men.some((m, j) => m.hang > 0 && (j === i || Vec3.distance(carts[j].node.worldPosition, p) < 13)), riding = role === Role.RIDE || crew.riders(i).length > 0, gate = work.carrying || work.busy(i) ? 2 : work.calm(state) ? 1 : 0;
            const ahead = this.ahead[pane] = lookAhead(rules, i);
            c.pit = ahead?.gap ? clamp(1 - (ahead.far - 4) / 16, 0, 1) : 0;
            c.extraDistance = (split ? 0.9 : 0) + (gate ? gate * 1.7 : rules.pair(i) ? 1.1 : role === Role.FOOT ? -1.4 : role === Role.RIDE ? 0.7 : 0);
            c.extraFov = split ? 7 : 0;
            c.extraRise = near ? 2.4 : gate ? gate * 1.3 : riding ? 1.3 : 0; // 看得到崖下的隊友、看得到乘客前面的駕駛、看得到大家的工作位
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
        const { practice } = this, [, second] = this.pressed, drill = DRILLS.indexOf(k);
        if (drill >= 0) this.exercise(drill);
        else if (k === KeyCode.KEY_P) this.setBot(!practice.botOn);
        else if (k === KeyCode.DIGIT_0 || k === KeyCode.DIGIT_1 || k === KeyCode.DIGIT_2) this.screens.show(k - KeyCode.DIGIT_0);
        else if (practice.botOn) return;
        else if (k === KeyCode.KEY_N || k === KeyCode.KEY_M) second.punch = k === KeyCode.KEY_N ? -1 : 1;
        else if (k === KeyCode.ENTER || k === KeyCode.NUM_ENTER) second.act = true;
    }

    /** 開始第幾項練習：撥人、追撞、合車、搭便車、救援、開橋、渡台。 */
    exercise(n: number) {
        if (this.online) return;
        const { practice } = this, { touch } = platform, at = (s: number, d = 0) => ({ s, d });
        this.pressed.forEach((p) => Object.assign(p, IDLE)); // 同一幀先按了 R 的話，重來會把剛擺好的位置蓋掉
        if (n === 0) practice.drill([at(FLAT), at(FLAT + 3.8)], FLAT - 12, 0);
        else if (n === 1) practice.drill([at(FLAT), at(FLAT + 11.4)], FLAT - 12, 0);
        else if (n === 2) practice.drill([at(FLAT, -1.3), at(FLAT, 1.3)], FLAT - 12, 0);
        else if (n === 3) practice.drill([at(FLAT), at(FLAT + 5.2)], FLAT - 12, 0, ({ carts, crew }) => { // 你沒有車，隊友停在前面等：跑過去抓上車
            Object.assign(carts[0], { hasCart: false, role: Role.FOOT });
            crew.reset();
        });
        else if (n === 4) practice.drill([at(GAP - 10, -3), at(GAP + 1.5, -3)], GAP - 22, 2, ({ crew, course }) => { // 隊友衝出斷口掛在崖邊：開過去拉他
            const p = course.path.place(GAP - 1, -3, 0);
            Object.assign(crew.men[1], { safeX: p.x, safeY: p.y, safeZ: p.z });
        });
        else practice.start(practice.players, GATES[n - 5]);
        this.say([
            touch ? '撥人練習：按箭頭把前車撥開' : '撥人練習：左鍵 ↖　撥開前車　↗ 右鍵',
            '追撞練習：前車停住了，直接撞上去',
            '合車練習：往右慢慢靠過去',
            `搭便車練習：跑到車旁按${touch ? '「上車」' : '空白鍵'}`,
            `救援練習：開到崖邊按${touch ? '「拉他」' : '空白鍵拉人'}`,
            `開橋練習：每個人開進自己的光圈，一起按住${touch ? '「拉緊」' : '空白鍵'}`,
            '渡台練習：全員開上台子，左邊的人拉繩，右邊的人推配重',
        ][n], 3, 3);
    }

    /** 第二台車換成電腦開，或給第二位玩家。 */
    setBot(on: boolean) {
        this.practice.botOn = on;
        this.assign();
        this.say(on ? '第二台車交給電腦' : 'P2 加入：方向鍵、右 Shift、Enter、N／M 撥人', 2);
    }
}
