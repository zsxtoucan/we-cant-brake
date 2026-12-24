import { _decorator, Component, math, Node, Quat, Vec3 } from 'cc';
import { groundBelow } from './CartController';
const { ccclass, property } = _decorator;

const LIFE = 2.4, FADE = 0.4;

/** 礦車解體：車輪與車斗碎片四散、彈幾下、縮小消失。只有外觀，數量固定。 */
@ccclass('WreckDebris')
export class WreckDebris extends Component {
    @property({ type: [Node], tooltip: '碎片；場景裡擺的位置就是它在車上的位置' })
    pieces: Node[] = [];

    private readonly homes: Vec3[] = [];
    private readonly homeTurns: Quat[] = [];
    private readonly moves: { v: Vec3; axis: Vec3; spin: number }[] = [];
    private readonly at = new Vec3();
    private readonly turn = new Quat();
    private age = LIFE;
    private near = 0;

    onLoad() {
        for (const p of this.pieces) {
            this.homes.push(p.position.clone());
            this.homeTurns.push(p.rotation.clone());
            this.moves.push({ v: new Vec3(), axis: new Vec3(), spin: 0 });
        }
        this.node.active = false;
    }

    /** origin 是解體瞬間的車身，force 是往外炸開的速度 m/s，near 是大概的里程。 */
    play(origin: Node, velocity: Readonly<Vec3>, force: number, near = 0) {
        this.node.active = true;
        this.age = 0;
        this.near = near;
        this.pieces.forEach((p, i) => {
            const m = this.moves[i], h = this.homes[i];
            Vec3.transformMat4(this.at, h, origin.worldMatrix);
            p.setWorldPosition(this.at);
            p.setWorldRotation(Quat.multiply(this.turn, origin.worldRotation, this.homeTurns[i]));
            Vec3.transformQuat(m.v, Vec3.set(m.v, h.x, 0, h.z), origin.worldRotation);
            m.v.normalize().multiplyScalar(force * math.randomRange(0.7, 1.2));
            m.v.set(velocity.x * 0.55 + m.v.x, force * math.randomRange(0.7, 1.5), velocity.z * 0.55 + m.v.z);
            m.axis.set(math.randomRange(-1, 1), math.randomRange(-1, 1), math.randomRange(-1, 1)).normalize();
            m.spin = math.randomRange(4, 11);
        });
    }

    /** 由 MineStage 在車身更新之後呼叫。 */
    present(dt: number) {
        if (this.age >= LIFE) return;
        dt = math.clamp(dt, 0.001, 0.05);
        this.age += dt;
        const size = math.clamp01((LIFE - this.age) / FADE);
        this.pieces.forEach((p, i) => {
            const m = this.moves[i], at = Vec3.scaleAndAdd(this.at, p.worldPosition, m.v, dt);
            m.v.y -= 20 * dt;
            const y = m.v.y < 0 ? groundBelow(at.x, at.y + 0.4, at.z, 0.7, this.near) : null;
            if (y !== null) {
                at.y = y + 0.3;
                m.v.set(m.v.x * 0.62, -m.v.y * 0.42, m.v.z * 0.62);
                m.spin *= 0.6;
            }
            p.setWorldPosition(at);
            Quat.fromAxisAngle(this.turn, m.axis, m.spin * dt);
            p.setWorldRotation(Quat.multiply(this.turn, this.turn, p.worldRotation));
            p.setScale(size, size, size);
        });
        if (this.age >= LIFE) this.node.active = false;
    }
}
