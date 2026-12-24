import { _decorator, Component, EventKeyboard, EventMouse, input, Input, KeyCode, Node, Vec3 } from 'cc';
import { CartController, Seat } from './CartController';
import { CouplerVisual } from './CouplerVisual';
import { HitBurst } from './HitBurst';
import { MineStage } from './MineStage';
import { platform } from './Platform';
import { Practice } from './net/Practice';
import type { Session, Shown } from './net/Session';
import { PunchGloves } from './PunchGloves';
import { RescueVisual } from './RescueVisual';
import { Drive, IDLE, Role } from './sim/Cart';
import { Fx, GameEvent, RESET_ALL, RESET_ASKED, RESET_PAIR } from './sim/Events';
import { TUNE } from './sim/Tuning';
import { SplitView } from './SplitView';
const { ccclass, property } = _decorator;

const P2_KEYS = new Set([KeyCode.ARROW_UP, KeyCode.ARROW_DOWN, KeyCode.ARROW_LEFT, KeyCode.ARROW_RIGHT, KeyCode.SHIFT_RIGHT, KeyCode.KEY_N, KeyCode.KEY_M, KeyCode.ENTER, KeyCode.NUM_ENTER]);
/** 這麼多秒以前發生的事就不演了，例如切到別的分頁之後回來 */
const STALE = 1;
const kmh = (speed: number) => (speed * 3.6).toFixed(0);
/** 單機練習的項目，選單上的按鈕依這個順序 */
const DRILLS = [KeyCode.KEY_G, KeyCode.KEY_T, KeyCode.KEY_B, KeyCode.KEY_Y, KeyCode.KEY_U];

/**
 * 把一場雙人遊戲接到畫面上：讀這台電腦的操作交給 Session，再把算好的位置與發生的事演出來。
 * Session 可以是單機練習，也可以是連線；這裡不判定碰撞，也不知道網路怎麼傳。
 */
@ccclass('DuoMatch')
export class DuoMatch extends Component {
    @property(MineStage)
    stage: MineStage = null!;
    @property(SplitView)
    screens: SplitView = null!;
    @property({ type: [CartController], tooltip: 'P1、P2，順序要和 MineStage 的 visuals、chases 相同' })
    carts: CartController[] = [];
    @property([PunchGloves])
    gloves: PunchGloves[] = [];
    @property({ type: [Node], tooltip: '兩台車的 Parts 節點，車鉤夾在上面' })
    bodies: Node[] = [];
    @property(CouplerVisual)
    coupler: CouplerVisual = null!;
    @property(HitBurst)
    burst: HitBurst = null!;
    @property(RescueVisual)
    crew: RescueVisual = null!;

    readonly practice = new Practice();
    session: Session = this.practice;
    /** 連線時這台電腦坐第幾位；單機是 -1 */
    me = -1;
    /** 每位玩家的稱呼；連線時是暱稱 */
    names = ['P1', 'P2'];
    message = '';
    /** 最近一次互動的數據，調校用 */
    lastEvent = '尚無互動';

    private menu = false;
    private messageLeft = 0;
    /** 左邊那台車是第幾位；沒有合車是 -1，null 是還沒擺好 */
    private linked: number | null = null;
    /** 手指推著的方向與煞車，由 TouchPad 寫入 */
    readonly pad = { x: 0, y: 0, brake: false };
    /** 按下但規則還沒讀到的動作 */
    private readonly pressed = [{ ...IDLE }, { ...IDLE }];

    get online() {
        return this.me >= 0;
    }

    /** 目前這一場的規則狀態；只讀 */
    get rules() {
        return this.session.match;
    }

    /** 第幾個畫面是誰的；連線時第一個畫面永遠是自己。 */
    who(pane: number) {
        return this.online ? this.me : pane;
    }

    /** 這位玩家是不是在這台電腦前面。 */
    private here(i: number) {
        return this.online ? i === this.me : i === 0 || !this.practice.botOn;
    }

    onLoad() {
        for (const c of this.carts) c.managed = true;
    }

    start() {
        this.stage.extras.push({ present: () => this.crew.present(this) }, ...this.gloves, this.coupler, this.burst, ...this.crew.debris);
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

    /** 換一場。me 是連線時這台電腦的座位，單機傳 -1。 */
    open(session: Session, me: number, names = ['P1', 'P2']) {
        this.session = session;
        this.me = me;
        this.names = names;
        session.take();
        const first = Math.max(0, me), { chases } = this.stage;
        this.carts.forEach((c, i) => {
            c.state = session.view.carts[i];
            c.seat = me < 0 ? i ? Seat.P2 : Seat.P1 : i === me ? Seat.SOLO : Seat.NONE;
        });
        [first, 1 - first].forEach((i, pane) => {
            this.carts[i].view = chases[pane].node;
            chases[pane].follow(this.carts[i]);
        });
        this.screens.show(this.online || this.practice.botOn ? 1 : 0);
        this.lastEvent = '尚無互動';
        this.say('', 0);
        if (!this.online) this.practice.start();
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

    say(text: string, seconds: number) {
        this.message = text;
        this.messageLeft = seconds;
    }

    // ---------- 操作 ----------

    /** 觸控或選單的按鈕按下的動作，和按鍵走同一條路。 */
    press(action: Partial<Pick<Drive, 'punch' | 'act' | 'retry'>>) {
        if (!this.menu) Object.assign(this.pressed[this.who(0)], action);
    }

    /** 開始第幾項練習：撥人、追撞、合車、搭便車、救援。 */
    exercise(n: number) {
        if (!this.online) this.practiceKey(DRILLS[n]);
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
        const drive = this.carts[i].read(), { punch, act, retry } = this.pressed[i];
        Object.assign(this.pressed[i], IDLE);
        if (i === this.who(0)) {
            if (this.pad.x || this.pad.y) { drive.x = this.pad.x; drive.y = this.pad.y; }
            drive.brake ||= this.pad.brake;
        }
        return this.menu ? { ...IDLE, yaw: drive.yaw } : { ...drive, punch, act, retry };
    };

    update(dt: number) {
        this.messageLeft -= dt;
        if (this.messageLeft <= 0) this.message = '';
        this.session.frame(performance.now(), dt, this.hand);
        for (const { node, state } of this.carts) node.setWorldPosition(state.x, state.y, state.z);
        for (const s of this.session.take()) this.show(s);
        this.couple();
        this.frame();
    }

    // ---------- 演出 ----------

    private show({ event, age, play, sure }: Shown) {
        if (age > STALE) return;
        if (play) this.perform(event, age);
        if (sure) this.tell(event);
    }

    private perform({ type, a, b, p, q, x, y, z, power }: GameEvent, age: number) {
        const { visuals } = this.stage;
        if (type === Fx.SWING) this.gloves[a].punch({ dir: p, fx: Math.sin(q), fz: -Math.cos(q), origin: visuals[a].node, target: b < 0 ? null : visuals[b].node, wind: this.rules.pace.wind }, age);
        else if (type === Fx.WRECK) { const { vx, vy, vz } = this.carts[a].state; this.crew.debris[a].play(visuals[a].node, new Vec3(vx, vy, vz), 4.2); }
        else if (type === Fx.DROP) this.crew.debris[a].play(visuals[a].node, Vec3.ZERO, 1.6);
        if (power >= 0) this.burst.play(x, y, z, power);
    }

    /** 車鉤與內側拳套跟著狀態走，不跟著事件；連線校正之後才不會對不起來。 */
    private couple() {
        const { bond } = this.rules, left = bond.locked ? bond.left : -1;
        if (left === this.linked) return;
        this.linked = left;
        this.coupler.link(left < 0 ? null : this.bodies[left], left < 0 ? null : this.bodies[1 - left]);
        this.gloves.forEach((g, i) => g.tuck(left < 0 ? 0 : i === left ? 1 : -1));
    }

    private tell({ type, a, b, p, q }: GameEvent) {
        const name = (i: number) => (this.online && i === this.me ? '你' : this.names[i]), mine = this.here(a);
        const note = (text: string) => { this.lastEvent = text; };
        switch (type) {
            case Fx.MISS: if (mine) this.say('揮空！靠近前面那台車', 0.7); break;
            case Fx.COUPLED: if (mine) this.say('已合車！反向拉開再撥', 0.9); break;
            case Fx.HIT:
                note(`撥人　側向 ${kmh(q)} km/h`);
                this.say(this.online && !mine ? `${name(a)} 把你撥開了！` : p < 0 ? '← 借過！左前撥開' : '右前撥開！借過 →', 1);
                break;
            case Fx.CRASH: case Fx.SWIPE:
                note(`${type === Fx.CRASH ? '追撞' : '側撞'}　靠近 ${kmh(p)} km/h　前車 ${kmh(q)} km/h`);
                this.say(p > 9 ? '誰把我撞飛了！' : type === Fx.CRASH ? '借過一下！' : '別擠！', 1);
                break;
            case Fx.BOWL: this.say('哎唷！看路啊', 0.9); break;
            case Fx.JOIN:
                note(p ? `迎頭合車　靠近 ${kmh(q)} km/h` : '合車');
                this.say(p ? '煞不住啦！撞成雙人車！' : '撞成雙人車！各往外拉就會彈開', 1.8);
                break;
            case Fx.SNAP: note(`拉扯分離　${TUNE.tugTime} 秒`); this.say('啪！各走各的', 1.1); break;
            case Fx.HANG:
                note(`掛在崖邊　${name(a)}`);
                this.say(this.online && mine ? '你掛在崖邊！抓緊等隊友來拉' : `${name(a)} 掛在崖邊！快去拉`, 1.4);
                break;
            case Fx.GRAB: this.say(this.online && !mine ? `${name(a)} 拉住你了！` : '拉住了！踩煞車頂住', 0.9); break;
            case Fx.SLACK: this.say('繩子脫手了！再拉一次', 1); break;
            case Fx.SAVED: note(`救援　${name(a)} 拉起 ${name(b)}　剩 ${q.toFixed(1)} 秒`); this.say('拉上來了！', 1.2); break;
            case Fx.FISHED: note(`救援　${name(a)} 撈起 ${name(b)}　剩 ${q.toFixed(1)} 秒`); this.say('撈起來了！先搭隊友的車', 1.3); break;
            case Fx.SLIP: note(`手滑　${name(a)} 搭 ${name(b)} 的車`); this.say('手滑了！安全繩送上隊友的車', 1.3); break;
            case Fx.ROPED: note(`安全繩　${name(a)} 搭 ${name(b)} 的車`); this.say('安全繩把你送上隊友的車', 1.3); break;
            case Fx.BOARD: this.say('搭便車！', 1.3); break;
            case Fx.SCOOP: this.say('上車！', 1.3); break;
            case Fx.JUMP: this.say('跳車！', 0.7); break;
            case Fx.PUSH: this.say('嘿咻！助推', 0.6); break;
            case Fx.WRECK:
                note(`翻車解體　起煞 ${kmh(q)} km/h`);
                this.say(this.online && mine ? '你的車解體了！快搭隊友的車' : this.online ? `${name(a)} 的車解體了！載他一程` : `${name(a)} 的車解體了！快搭隊友的車`, 1.6);
                break;
            case Fx.SPARE: note(p ? '存點圈領新車' : '自動補車'); this.say(`${name(a)} 領到新車！`, 1.2); break;
            case Fx.FAR: if (mine) this.say('再靠近崖邊一點才拉得到', 0.8); break;
            case Fx.STRANDED: this.say('大家都沒車了……', 1.4); break;
            case Fx.RESET: this.say(p === RESET_ASKED ? this.online ? '全隊重來，回共同存點' : '' : p === RESET_PAIR ? '整台雙人車掉下去了！' : p === RESET_ALL ? '全隊重生，回共同存點' : '掉下去了！回共同存點', 1.6); break;
        }
    }

    /** 依現在的情況把鏡頭拉遠或抬高。 */
    private frame() {
        const { carts, screens, stage } = this, { crew, bond } = this.rules, split = screens.mode === 0;
        stage.chases.forEach((c, pane) => {
            const i = pane ? 1 - this.who(0) : this.who(0), { role } = carts[i].state, p = carts[i].node.worldPosition;
            const near = crew.men.some((m, j) => m.hang > 0 && (j === i || Vec3.distance(carts[j].node.worldPosition, p) < 13)), riding = carts.some((r, j) => r.state.role === Role.RIDE && (j === i || crew.men[j].host === i));
            c.extraDistance = (split ? 0.9 : 0) + (bond.on ? 1.1 : role === Role.FOOT ? -1.4 : role === Role.RIDE ? 0.7 : 0);
            c.extraFov = split ? 7 : 0;
            c.extraRise = near ? 2.4 : riding ? 1.3 : 0; // 看得到崖下的隊友、看得到乘客前面的駕駛
        });
    }

    // ---------- 單機練習 ----------

    private practiceKey(k: KeyCode) {
        const { practice } = this;
        if (P2_KEYS.has(k) && practice.botOn) this.setBot(false);
        if (k === KeyCode.KEY_N || k === KeyCode.KEY_M) this.pressed[1].punch = k === KeyCode.KEY_N ? -1 : 1;
        else if (k === KeyCode.ENTER || k === KeyCode.NUM_ENTER) this.pressed[1].act = true;
        else if (k === KeyCode.KEY_P) this.setBot(!practice.botOn);
        else if (k === KeyCode.DIGIT_0 || k === KeyCode.DIGIT_1 || k === KeyCode.DIGIT_2) this.screens.show(k - KeyCode.DIGIT_0);
        else if (k === KeyCode.KEY_G) this.drill([0, 0, -6], [0, 0, -9.8], platform.touch ? '撥人練習：按箭頭把前車撥開' : '撥人練習：左鍵 ↖　撥開前車　↗ 右鍵');
        else if (k === KeyCode.KEY_T) this.drill([0, 0, -2], [0, 0, -13.4], '追撞練習：前車停住了，直接撞上去');
        else if (k === KeyCode.KEY_B) this.drill([-1.3, 0, -5], [1.3, 0, -5], '合車練習：往右慢慢靠過去');
        else if (k === KeyCode.KEY_Y) { // P1 沒有車，隊友停在前面等：跑過去抓上車
            this.drill([0, 0, -17.2], [0, 0.6, -22], `搭便車練習：跑到車旁按${platform.touch ? '「上車」' : '空白鍵'}`, 1);
            Object.assign(practice.match.carts[0], { hasCart: false, role: Role.FOOT });
            practice.match.crew.reset();
        } else if (k === KeyCode.KEY_U) { // 隊友衝出斷口掛在崖邊：開過去拉他
            this.drill([-3, 0.9, -24], [-3, 0, -35.2], `救援練習：開到崖邊按${platform.touch ? '「拉他」' : '空白鍵拉人'}`, 1);
            Object.assign(practice.match.crew.men[1], { safeX: -3, safeY: 1.2, safeZ: -33 });
        }
    }

    private drill(first: number[], second: number[], text: string, checkpoint = 0) {
        this.pressed.forEach((p) => Object.assign(p, IDLE)); // 同一幀先按了 R 的話，重來會把剛擺好的位置蓋掉
        this.practice.match.place(first, second, checkpoint);
        this.practice.bot.reset(true);
        this.practice.refresh();
        this.say(text, 2.4);
    }

    private setBot(on: boolean) {
        this.practice.botOn = on;
        this.practice.bot.reset();
        this.screens.show(on ? 1 : 0);
        this.say(on ? 'P2 交給陪練車' : 'P2 真人加入：方向鍵、右 Shift、N／M 撥人', 2);
    }
}
