import { _decorator, Component, instantiate, math, Node, Vec3 } from 'cc';
import { CartController } from './CartController';
import { Role } from './sim/Cart';
const { ccclass, property } = _decorator;

const COUNT = 26;

/** 後輪揚塵：一團團奶油色小雲，先膨脹再縮掉。只有外觀，數量固定、不透明，所以很便宜。 */
@ccclass('DustPuffs')
export class DustPuffs extends Component {
    @property(CartController)
    cart: CartController = null!;
    @property({ type: [Node], tooltip: '會揚塵的輪子（左後、右後）' })
    wheels: Node[] = [];
    @property({ type: Node, tooltip: '塵團樣板，執行時複製' })
    template: Node = null!;

    private readonly puffs: { node: Node; age: number; life: number; size: number; v: Vec3 }[] = [];
    private readonly at = new Vec3();
    private next = 0;
    private debt = 0;
    private wasGrounded = true;

    start() {
        for (let i = 0; i < COUNT; i++) {
            const node = instantiate(this.template);
            node.setParent(this.node);
            node.active = false;
            this.puffs.push({ node, age: 1, life: 0, size: 1, v: new Vec3() });
        }
    }

    /** 由 MineStage 在車身外觀更新之後呼叫。 */
    present(dt: number) {
        dt = math.clamp(dt, 0.001, 0.05);
        const cart = this.cart.state;
        if (cart.role !== Role.DRIVE || !this.cart.node.active) this.debt = 0;
        else if (cart.grounded && cart.speed > 2.5) this.debt += dt * (cart.braking || cart.flip > 0 ? 34 : 5 + cart.speed * 0.9);
        if (cart.role === Role.DRIVE && cart.grounded && !this.wasGrounded && cart.speed > 1) this.debt += 8;
        this.wasGrounded = cart.grounded;
        for (; this.debt >= 1; this.debt--) this.emit();
        for (const p of this.puffs) {
            if (p.age >= p.life) continue;
            p.age += dt;
            const t = p.age / p.life;
            p.node.active = t < 1;
            if (t >= 1) continue;
            Vec3.scaleAndAdd(this.at, p.node.worldPosition, p.v, dt);
            p.v.multiplyScalar(Math.exp(-3 * dt));
            p.node.setWorldPosition(this.at);
            const s = p.size * (t < 0.3 ? 0.45 + t / 0.3 * 0.55 : 1 - ((t - 0.3) / 0.7) ** 2);
            p.node.setScale(s, s, s);
        }
    }

    private emit() {
        const p = this.puffs[this.next], { vx, vz, speed: fast } = this.cart.state;
        this.next = (this.next + 1) % COUNT;
        Vec3.copy(this.at, this.wheels[Math.random() < 0.5 ? 0 : 1].worldPosition);
        const speed = Math.max(1, fast), bx = -vx / speed, bz = -vz / speed;
        p.node.setWorldPosition(this.at.x + bx * 0.35 + math.randomRange(-0.12, 0.12), this.cart.node.worldPosition.y + 0.14, this.at.z + bz * 0.35 + math.randomRange(-0.12, 0.12));
        p.node.setRotationFromEuler(math.randomRange(-40, 40), math.randomRange(0, 360), 0);
        p.v.set(vx * 0.25 + math.randomRange(-0.7, 0.7), math.randomRange(0.5, 1.5), vz * 0.25 + math.randomRange(-0.7, 0.7));
        p.age = 0;
        p.life = math.randomRange(0.4, 0.75);
        p.size = math.randomRange(0.9, 1.9);
        p.node.active = true;
    }
}
