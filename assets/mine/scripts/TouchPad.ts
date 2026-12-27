import { _decorator, Component, EventTouch, Graphics, input, Input, Label, screen, UITransform, Vec2 } from 'cc';
import { DuoMatch } from './DuoMatch';
import { offFocusLost, onFocusLost } from './FocusLost';
import { CORAL, DIAL_R, DIAL_X, DIAL_Y, DIM, GREEN, MINT, ORANGE, paintArrow, paintClaw, paintHook, paintRing, paintRound, paintStick, PLUM, setText, WHITE } from './HudPaint';
import { platform } from './Platform';
import { clamp, Role } from './sim/Cart';
import { Pull } from './sim/Grapple';
import { Job as Kind } from './sim/Layout';
import type { Option } from './sim/Rescue';
import { TUNE } from './sim/Tuning';
const { ccclass, property } = _decorator;

/** 一根手指在做什麼：按下時決定，放開之前不會變 */
enum Job { STICK, LOOK, BRAKE, LEFT, RIGHT, ACT, CENTER, TURBO }
interface Finger { job: Job; x: number; y: number }
interface Spot { job: Job; x: number; y: number; r: number }

/** 搖桿推到底的距離、沒人用時停在離左下角多遠、中間多少比例不算有推 */
const REACH = 92, REST = 186, DEAD = 0.14;
/** 左邊多少寬度是搖桿的範圍；最上面這麼高是狀態與選單，不算 */
const STICK_SIDE = 0.45, TOP = 110;
/** 按鈕半徑佔畫面高度的比例、最小與最大（螢幕上的 px，不受畫面縮放影響） */
const SIZE = 0.056, SMALLEST = 33, BIGGEST = 46;
/** 按鈕外面多出來也算按到的比例 */
const SLACK = 1.2;
const ACTS: Record<Option['kind'], string> = { rescue: '拉他', board: '上球', scoop: '載他', jump: '下球', call: '追上', shed: '', unhook: '解開', hop: '跳一下', fling: '甩開', lever: '拉桿', leap: '跳' };
const at = new Vec2();

/**
 * 觸控操作：左邊拖曳是搖桿、右邊滑動轉鏡頭，右下角的速度表按住是煞車，正上方的大按鈕按住是超載（放手就停），旁邊是左右兩個鉤子（按住連著、放開解開）與情境按鈕。
 * 坐在隊友頭上時位置不變：速度表變成抱緊，鉤子變成敲頭，沒有超載。
 * 只在用手指操作時出現；按下的動作和鍵盤走同一條路，規則與連線不必知道是哪一種。
 */
@ccclass('TouchPad')
export class TouchPad extends Component {
    @property(DuoMatch)
    match: DuoMatch = null!;
    @property(Graphics)
    paint: Graphics = null!;
    @property({ type: Label, tooltip: '左邊的鉤子；坐在頭上時是左手敲' })
    left: Label = null!;
    @property({ type: Label, tooltip: '右邊的鉤子；坐在頭上時是右手敲' })
    right: Label = null!;
    @property({ type: Label, tooltip: '拉人、上車、載人、跳車，或按住拉緊繩子；做得到時才出現' })
    act: Label = null!;
    @property({ type: Label, tooltip: '鏡頭轉到旁邊時才出現' })
    center: Label = null!;
    @property({ type: Label, tooltip: '按住超載' })
    turbo: Label = null!;

    private readonly fingers = new Map<number, Finger>();
    /** 搖桿底座的位置 */
    private baseX = 0;
    private baseY = 0;
    private spots: Spot[] = [];
    private width = 0;
    private height = 0;
    private pulse = 0;

    onEnable() {
        input.on(Input.EventType.TOUCH_START, this.down, this);
        input.on(Input.EventType.TOUCH_MOVE, this.move, this);
        input.on(Input.EventType.TOUCH_END, this.up, this);
        input.on(Input.EventType.TOUCH_CANCEL, this.up, this);
        onFocusLost(this.letGo, this);
    }

    onDisable() {
        input.off(Input.EventType.TOUCH_START, this.down, this);
        input.off(Input.EventType.TOUCH_MOVE, this.move, this);
        input.off(Input.EventType.TOUCH_END, this.up, this);
        input.off(Input.EventType.TOUCH_CANCEL, this.up, this);
        offFocusLost(this.letGo, this);
        this.letGo();
    }

    /** 可以操作：用手指在玩，而且沒有開著選單。 */
    private get live() {
        return platform.touch && !this.match.menuOn;
    }

    private letGo() {
        this.fingers.clear();
        for (const dir of [-1, 1]) this.match.letGo(dir);
        this.push();
    }

    private has(job: Job) {
        for (const f of this.fingers.values()) if (f.job === job) return true;
        return false;
    }

    /** 換算成以畫面中心為原點的介面座標。 */
    private place(e: EventTouch) {
        e.getUILocation(at);
        at.x -= this.width / 2;
        at.y -= this.height / 2;
        return at;
    }

    private down(e: EventTouch) {
        if (!this.live) return;
        const { x, y } = this.place(e), hit = this.spots.filter((s) => Math.hypot(x - s.x, y - s.y) < s.r * SLACK).sort((a, b) => Math.hypot(x - a.x, y - a.y) / a.r - Math.hypot(x - b.x, y - b.y) / b.r)[0];
        const steer = x < this.width * (STICK_SIDE - 0.5) && y < this.height / 2 - TOP && !this.has(Job.STICK), job = hit ? hit.job : steer ? Job.STICK : Job.LOOK;
        this.fingers.set(e.getID()!, { job, x, y });
        if (job === Job.STICK) { this.baseX = x; this.baseY = y; }
        else if (job === Job.LEFT || job === Job.RIGHT) this.match.grab(job === Job.LEFT ? -1 : 1);
        else if (job === Job.ACT) this.match.press({ act: true });
        else if (job === Job.CENTER) this.match.stage.chases[0].center();
        this.push();
    }

    private move(e: EventTouch) {
        const f = this.fingers.get(e.getID()!);
        if (!f) return;
        const { x, y } = this.place(e);
        if (f.job === Job.LOOK) this.match.stage.chases[0].swipe((x - f.x) / this.height, (y - f.y) / this.height);
        f.x = x;
        f.y = y;
        this.push();
    }

    private up(e: EventTouch) {
        const job = this.fingers.get(e.getID()!)?.job;
        if (job === undefined) return;
        this.fingers.delete(e.getID()!);
        if ((job === Job.LEFT || job === Job.RIGHT) && !this.has(job)) this.match.letGo(job === Job.LEFT ? -1 : 1);
        this.push();
    }

    /** 把手指換算成方向與煞車，交給 DuoMatch。 */
    private push() {
        const { pad } = this.match;
        pad.x = pad.y = 0;
        pad.brake = this.has(Job.BRAKE);
        pad.hold = this.has(Job.ACT);
        pad.turbo = this.has(Job.TURBO);
        for (const f of this.fingers.values()) {
            if (f.job !== Job.STICK) continue;
            let dx = f.x - this.baseX, dy = f.y - this.baseY;
            const far = Math.hypot(dx, dy);
            if (far > REACH) { // 底座跟著手指走，反方向一推就有反應
                this.baseX += dx * (1 - REACH / far);
                this.baseY += dy * (1 - REACH / far);
                dx *= REACH / far;
                dy *= REACH / far;
            }
            const m = Math.min(1, far / REACH), k = m <= DEAD ? 0 : Math.min(1, (m - DEAD) / (0.9 - DEAD));
            if (m > 0) { pad.x = dx / (m * REACH) * k; pad.y = dy / (m * REACH) * k; }
        }
    }

    lateUpdate(dt: number) {
        const { paint: g, match, live } = this, t = this.getComponent(UITransform)!;
        this.width = t.width;
        this.height = t.height;
        g.clear();
        for (const label of [this.left, this.right, this.act, this.center, this.turbo]) label.node.active = false;
        this.spots = [];
        if (!live) {
            if (this.fingers.size) this.letGo();
            return;
        }
        this.pulse += dt;
        const { width: w, height: h } = this, size = screen.windowSize, unit = w * screen.devicePixelRatio / size.width; // 螢幕上 1 px 是幾個介面單位
        const r = clamp(h / unit * SIZE, SMALLEST, BIGGEST) * unit, x = w / 2 - DIAL_X, y = -h / 2 + DIAL_Y, away = DIAL_R + r + 14;
        const i = match.who(0), { rules } = match, { work } = rules, cart = match.carts[i].state, atop = cart.role === Role.RIDE, ready = 1 - cart.cooldown / (atop ? TUNE.knockRest : TUNE.throwRest), beat = 1 + Math.sin(this.pulse * 9) * 0.05;

        // 搖桿：沒人用時停在左下角當提示
        const steering = this.has(Job.STICK), bx = steering ? this.baseX : REST - w / 2, by = steering ? this.baseY : REST - h / 2, { pad } = match;
        paintStick(g, bx, by, REACH, steering ? pad.x * REACH : 0, steering ? pad.y * REACH : 0, steering);

        const button = (job: Job, label: Label, angle: number, scale: number, color = PLUM, out = 0) => {
            const a = angle * Math.PI / 180, far = away + (scale - 1) * r + out, s: Spot = { job, x: x + Math.cos(a) * far, y: y + Math.sin(a) * far, r: r * scale };
            this.spots.push(s);
            paintRound(g, s.x, s.y, s.r, color, this.has(job));
            label.node.active = true;
            label.node.setPosition(s.x, s.y);
            return s;
        };
        this.spots.push({ job: Job.BRAKE, x, y, r: DIAL_R * 0.86 }); // 外觀就是速度表，由 DuoHud 畫
        if (atop || cart.role === Role.DRIVE && !work.calm(cart)) { // 一起操作機關的地方不能丟鉤子；敲頭只是好玩，隨時可以
            const bond = atop ? null : rules.pair(i), line = rules.grapple.lines[i], held = !atop && rules.grapple.busy(i) ? line.dir : 0, pull = rules.grapple.pull(i);
            for (const label of [this.left, this.right]) setText(label, atop ? '敲' : '');
            for (const [job, label, angle, side] of [[Job.LEFT, this.left, 180, -1], [Job.RIGHT, this.right, 143, 1]] as const) {
                const aim = !atop && !bond && !held && (match.aims[i][side < 0 ? 0 : 1] >= 0 || rules.grapple.grip(i, side) > 0), mine = held === side, s = button(job, label, angle, aim ? beat : 1, aim ? ORANGE : mine && line.on ? pull >= Pull.LIMIT ? CORAL : pull >= Pull.TIGHT ? ORANGE : GREEN : PLUM);
                if (bond) { paintHook(g, s.x, s.y, s.r * 0.62, bond.free ? MINT : WHITE, !bond.magnet); continue; } // 合著的時候，兩個按鈕都是鬆鉤；被磁力吸著鬆不開
                if (atop) paintArrow(g, s.x, s.y + s.r * 0.3, s.r * 0.36, side);
                else paintClaw(g, s.x, s.y, s.r * 0.46, side, held && !mine ? DIM : WHITE);
                paintRing(g, s.x, s.y, s.r + 5, held ? 1 : ready, held && !mine ? DIM : ready >= 1 ? MINT : ORANGE);
                label.node.setPosition(s.x, s.y - s.r * 0.36);
            }
        }
        if (cart.role === Role.DRIVE && !work.calm(cart)) {
            const { heat, surge, stall } = cart, over = surge > 0 || stall > 0, s = button(Job.TURBO, this.turbo, 101, surge > 0 ? 1.25 * beat : 1.25, over ? CORAL : this.has(Job.TURBO) ? ORANGE : PLUM);
            setText(this.turbo, surge > 0 ? '過熱！' : stall > 0 ? '熄火' : '超載');
            if (heat > 0.02) paintRing(g, s.x, s.y, s.r + 5, heat, heat > 0.7 ? CORAL : ORANGE);
        }
        const option = rules.crew.option(i), grip = work.carrying ? work.pulls(i) : work.busy(i), now = grip ? !cart.grip : option?.kind === 'rescue' || option?.kind === 'board' || option?.kind === 'scoop' || option?.kind === 'lever', hold = work.task?.job === Kind.SCOUT ? '報路' : work.task?.job === Kind.RELAY ? '按住' : '拉緊';
        const jumping = !grip && !option && cart.role === Role.DRIVE && cart.jumpWait > 0;
        if (grip || option || jumping || this.has(Job.ACT)) {
            if (grip || option || jumping) setText(this.act, grip ? hold : jumping ? '跳' : ACTS[option!.kind]);
            const s = button(Job.ACT, this.act, grip ? 128 : 126, (grip ? 1.5 : 1.16) * (now ? beat : 1), now ? ORANGE : grip ? GREEN : PLUM, grip ? 0 : r * 1.75); // 拉繩要一直按著，按鈕大一點，也離煞車遠一點；其他時候在外圈
            if (!grip && option?.kind === 'shed') paintHook(g, s.x, s.y, s.r * 0.6, WHITE, true); // 被人鉤住：按一下全部解開
            if (jumping) paintRing(g, s.x, s.y, s.r + 5, 1 - cart.jumpWait / TUNE.jumpCooldown, DIM);
        }
        if (match.stage.chases[0].askew) {
            const s: Spot = { job: Job.CENTER, x: w / 2 - 62, y: y + away + r * 2.9, r: r * 0.76 };
            this.spots.push(s);
            paintRound(g, s.x, s.y, s.r, PLUM, this.has(Job.CENTER));
            this.center.node.active = true;
            this.center.node.setPosition(s.x, s.y);
        }
    }
}
