import { _decorator, Color, Component, director, Director, EventKeyboard, input, Input, KeyCode, MeshRenderer, Quat, RigidBody, Vec3 } from 'cc';
const { ccclass, property } = _decorator;

const LINE_WIDTH = 0.6; // 太細的話，兩球擠在一起時會整條埋進球裡
const LINE_RELAXED = new Color(255, 225, 90);
const LINE_TENSE = new Color(230, 30, 25);
const BOX_IDLE = new Color(150, 95, 50);
const BOX_HELD = new Color(255, 150, 50);
const BOX_LOCKED = new Vec3(0, 1, 0); // 只能上下掉，推不動
const GRAB_RANGE = 0.6; // 球半徑 0.5，加一點容許距離
const CONTACT = 1.02; // 兩球球心距離小於這個值就算碰到

@ccclass('SlimePair')
export class SlimePair extends Component {
    @property(RigidBody) a: RigidBody | null = null;
    @property(RigidBody) b: RigidBody | null = null;
    @property(MeshRenderer) line: MeshRenderer | null = null;
    @property(RigidBody) box: RigidBody | null = null;
    @property speed = 4;
    @property reach = 2;
    @property rest = 1.25;
    @property pull = 6;
    @property haulSpeed = 2.5;
    @property bumpSpeed = 3.5;
    @property immuneTime = 1;

    finished = false;

    private held = new Set<KeyCode>();
    private linked = false;
    private holding = false;
    private approach = new Vec3();
    private immune = 0;
    private boxHome = new Vec3();
    private offsetA = new Vec3();
    private offsetB = new Vec3();
    private wishA = new Vec3();
    private wishB = new Vec3();
    private velocity = new Vec3();
    private lineDir = new Vec3();
    private linePos = new Vec3();
    private lineRot = new Quat();
    private lineColor = new Color();

    onEnable() {
        input.on(Input.EventType.KEY_DOWN, this.down, this);
        input.on(Input.EventType.KEY_UP, this.up, this);
        // 物理在 update 之後才移動球，所以等到繪圖前再對齊連接線。
        director.on(Director.EVENT_BEFORE_DRAW, this.drawLine, this);
    }

    start() {
        if (!this.box) return;
        this.boxHome.set(this.box.node.worldPosition);
        this.setHolding(false);
    }

    onDisable() {
        input.off(Input.EventType.KEY_DOWN, this.down, this);
        input.off(Input.EventType.KEY_UP, this.up, this);
        director.off(Director.EVENT_BEFORE_DRAW, this.drawLine, this);
        this.held.clear();
        if (this.line?.isValid) this.line.enabled = false;
    }

    private down(e: EventKeyboard) {
        const k = e.keyCode;
        if (this.held.has(k)) return;
        this.held.add(k);
        if (!this.a || !this.b) return;
        if (k === KeyCode.KEY_R) this.resetRound();
        if (k === KeyCode.KEY_E) this.toggleLink(this.a, this.b);
    }

    private up(e: EventKeyboard) { this.held.delete(e.keyCode); }

    private toggleLink(a: RigidBody, b: RigidBody) {
        // 已連接時不論拉多遠都能解除；未連接時要在 reach 以內才黏得住。
        if (this.linked) {
            this.linked = false;
            this.immune = this.immuneTime;
            console.log('已分開');
        } else if (Vec3.distance(a.node.worldPosition, b.node.worldPosition) <= this.reach) {
            this.linked = true;
            console.log('已黏住');
        } else {
            console.log('未連接，請靠近');
        }
    }

    private axis(positive: KeyCode, negative: KeyCode) {
        return Number(this.held.has(positive)) - Number(this.held.has(negative));
    }

    private readWish(out: Vec3, right: KeyCode, left: KeyCode, down: KeyCode, up: KeyCode) {
        out.set(this.axis(right, left), 0, this.axis(down, up));
        if (out.lengthSqr() > 1) out.normalize(); // 斜走不會比較快
    }

    private setFlatVelocity(body: RigidBody, x: number, z: number) {
        body.getLinearVelocity(this.velocity);
        this.velocity.x = x;
        this.velocity.z = z;
        body.setLinearVelocity(this.velocity);
    }

    private resetRound() {
        this.finished = false;
        this.resetPair();
        this.resetBox();
    }

    private resetBox() {
        if (!this.box) return;
        this.setHolding(false);
        this.box.node.setWorldPosition(this.boxHome);
        this.box.setLinearVelocity(Vec3.ZERO);
    }

    private resetPair() {
        if (!this.a || !this.b) return;
        this.linked = false;
        this.approach.set(Vec3.ZERO);
        this.immune = 0;
        this.setHolding(false);
        this.a.node.setWorldPosition(-0.8, 0.6, 4);
        this.b.node.setWorldPosition(0.8, 0.6, 4);
        this.a.setLinearVelocity(Vec3.ZERO);
        this.b.setLinearVelocity(Vec3.ZERO);
    }

    private setHolding(on: boolean) {
        if (!this.box) return;
        this.holding = on;
        this.box.linearFactor = on ? Vec3.ONE : BOX_LOCKED;
        if (!on) this.setFlatVelocity(this.box, 0, 0);
        this.box.getComponent(MeshRenderer)?.getMaterialInstance(0)?.setProperty('mainColor', on ? BOX_HELD : BOX_IDLE);
    }

    private touchesBox(p: Readonly<Vec3>) {
        const c = this.box!.node.worldPosition, s = this.box!.node.worldScale;
        const gapX = Math.max(0, Math.abs(p.x - c.x) - s.x / 2);
        const gapZ = Math.max(0, Math.abs(p.z - c.z) - s.z / 2);
        return Math.hypot(gapX, gapZ) <= GRAB_RANGE;
    }

    // 兩人黏住、又同時碰到箱子時，箱子才會跟著黏上；按 E 分開就放下。
    private updateHolding(p: Readonly<Vec3>, q: Readonly<Vec3>) {
        const c = this.box!.node.worldPosition;
        const level = Math.max(Math.abs(p.y - c.y), Math.abs(q.y - c.y)) < 0.6; // 有人或箱子掉下去就鬆手
        const canHold = this.linked && !this.finished && level;
        if (this.holding && !canHold) {
            this.setHolding(false);
        } else if (!this.holding && canHold && this.touchesBox(p) && this.touchesBox(q)) {
            Vec3.subtract(this.offsetA, p, c);
            Vec3.subtract(this.offsetB, q, c);
            this.setHolding(true);
            console.log('搬起箱子');
        }
    }

    // 兩球和箱子維持抓住時的相對位置一起走。方向取兩人平均：只有一人出力是半速，方向相反就卡住。
    private haul(a: RigidBody, b: RigidBody, box: RigidBody) {
        const vx = (this.wishA.x + this.wishB.x) / 2 * this.haulSpeed;
        const vz = (this.wishA.z + this.wishB.z) / 2 * this.haulSpeed;
        const p = a.node.worldPosition, q = b.node.worldPosition, c = box.node.worldPosition;
        const ax = c.x + this.offsetA.x - p.x, az = c.z + this.offsetA.z - p.z;
        const bx = c.x + this.offsetB.x - q.x, bz = c.z + this.offsetB.z - q.z;
        const stiffness = 10; // 有人被牆擋住時，位置誤差會把另外兩個拉停
        this.setFlatVelocity(a, vx + ax * stiffness, vz + az * stiffness);
        this.setFlatVelocity(b, vx + bx * stiffness, vz + bz * stiffness);
        this.setFlatVelocity(box, vx - (ax + bx) / 2 * stiffness, vz - (az + bz) / 2 * stiffness);
    }

    // 朝對方接近得夠快、撞上的那一刻自動黏住；擦肩而過的接近速度低，不會黏。
    private checkBump(a: RigidBody, b: RigidBody, dt: number) {
        this.immune = Math.max(0, this.immune - dt);
        const p = a.node.worldPosition, q = b.node.worldPosition;
        const d = Vec3.distance(p, q);
        if (d > CONTACT) {
            // 碰到之後物理會把速度抵銷，所以要先記下碰到前 A 相對 B 的速度。
            a.getLinearVelocity(this.approach);
            b.getLinearVelocity(this.velocity);
            this.approach.subtract(this.velocity);
            return;
        }
        // 用碰到當下的方向算，擦肩時才不會因為差一幀而誤黏。
        const closing = (this.approach.x * (q.x - p.x) + this.approach.z * (q.z - p.z)) / Math.max(d, 0.001);
        this.approach.set(Vec3.ZERO); // 一次碰撞只判定一次，要先離開再撞才算下一次
        if (!this.linked && this.immune === 0 && closing >= this.bumpSpeed) {
            this.linked = true;
            console.log('撞上，黏住了');
        }
    }

    private tension(distance: number) {
        return this.linked && !this.holding ? Math.min(8, Math.max(0, distance - this.rest) * this.pull) : 0;
    }

    private drawLine() {
        if (!this.line) return;
        this.line.enabled = this.linked && !!this.a && !!this.b;
        if (!this.line.enabled) return;
        const p = this.a.node.worldPosition;
        const q = this.b.node.worldPosition;
        const length = Math.max(Vec3.distance(p, q), 0.001);
        Vec3.subtract(this.lineDir, q, p).multiplyScalar(1 / length);
        Vec3.lerp(this.linePos, p, q, 0.5);
        Quat.rotationTo(this.lineRot, Vec3.UP, this.lineDir);
        const node = this.line.node;
        node.setWorldPosition(this.linePos);
        node.setWorldRotation(this.lineRot);
        node.setWorldScale(LINE_WIDTH, length / 2, LINE_WIDTH); // 內建圓柱高度是 2

        // 兩人反向全力拉時，張力剛好等於移動速度，這時顯示最紅。
        const strain = Math.min(1, this.tension(Math.hypot(q.x - p.x, q.z - p.z)) / this.speed);
        Color.lerp(this.lineColor, LINE_RELAXED, LINE_TENSE, strain);
        this.line.getMaterialInstance(0)?.setProperty('mainColor', this.lineColor);
    }

    update(dt: number) {
        if (!this.a || !this.b) return;
        const p = this.a.node.worldPosition;
        const q = this.b.node.worldPosition;
        if (Math.min(p.y, q.y) < -3) { this.resetPair(); return; }
        this.readWish(this.wishA, KeyCode.KEY_D, KeyCode.KEY_A, KeyCode.KEY_S, KeyCode.KEY_W);
        this.readWish(this.wishB, KeyCode.ARROW_RIGHT, KeyCode.ARROW_LEFT, KeyCode.ARROW_DOWN, KeyCode.ARROW_UP);
        this.checkBump(this.a, this.b, dt);
        if (this.box) {
            if (this.box.node.worldPosition.y < -3) this.resetBox();
            this.updateHolding(p, q);
            if (this.holding) { this.haul(this.a, this.b, this.box); return; }
        }
        const dx = q.x - p.x, dz = q.z - p.z;
        const d = Math.hypot(dx, dz);
        const t = this.tension(d) / Math.max(d, 0.001);
        this.setFlatVelocity(this.a, this.wishA.x * this.speed + dx * t, this.wishA.z * this.speed + dz * t);
        this.setFlatVelocity(this.b, this.wishB.x * this.speed - dx * t, this.wishB.z * this.speed - dz * t);
    }
}
