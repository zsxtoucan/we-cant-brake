import { _decorator, Component, instantiate, math, Node, Vec3 } from 'cc';
import { CartController } from './CartController';
import type { CartVisual } from './CartVisual';
import { Role } from './sim/Cart';
import { haste, TUNE } from './sim/Tuning';
const { ccclass, property } = _decorator;

const COUNT = 26, SPARKS = 8;
/** 火花往下掉多快 m/s² */
const FALL = 14;
/** 轉向的側向加速度超過幾 m/s² 算在甩尾：後輪冒煙 */
const SLIDE = 7;

interface Bit { node: Node; age: number; life: number; size: number; v: Vec3 }

/** 後輪揚塵：一團團奶油色小雲，先膨脹再縮掉；輪子鎖死拖滑、拉著隊友被往外拖時最濃。超載、過熱暴衝與剛吸滿尾流時噴火花。只有外觀，數量固定、不透明，所以很便宜。 */
@ccclass('DustPuffs')
export class DustPuffs extends Component {
    @property(CartController)
    cart: CartController = null!;
    @property({ type: [Node], tooltip: '會揚塵的輪子（左後、右後）' })
    wheels: Node[] = [];
    @property({ type: Node, tooltip: '塵團樣板，執行時複製' })
    template: Node = null!;
    @property({ type: Node, tooltip: '火花樣板；沒有超載的場景留空' })
    spark: Node | null = null;

    private readonly puffs: Bit[] = [];
    private readonly sparks: Bit[] = [];
    private readonly at = new Vec3();
    private next = 0;
    private debt = 0;
    private nextSpark = 0;
    private owed = 0;
    private rubbed = 0;
    private wasFull = false;
    private wasGrounded = true;
    rider: CartVisual | null = null;

    private contact() {
        if (!this.rider) return this.at.set(this.wheels[Math.random() < 0.5 ? 0 : 1].worldPosition);
        const p = this.rider.node.worldPosition;
        return this.at.set(p.x + math.randomRange(-0.19, 0.19), p.y, p.z + math.randomRange(-0.19, 0.19));
    }

    start() {
        const fill = (list: Bit[], from: Node, count: number) => {
            for (let i = 0; i < count; i++) {
                const node = instantiate(from);
                node.setParent(this.node);
                node.active = false;
                list.push({ node, age: 1, life: 0, size: 1, v: new Vec3() });
            }
        };
        fill(this.puffs, this.template, COUNT);
        if (this.spark) fill(this.sparks, this.spark, SPARKS);
    }

    /** 由 MineStage 在車身外觀更新之後呼叫。 */
    present(dt: number) {
        dt = math.clamp(dt, 0.001, 0.05);
        const cart = this.cart.state;
        if (cart.role !== Role.DRIVE || !this.cart.node.active || this.rider?.sideOnBall === 1) this.debt = 0;
        else if (cart.grounded && cart.speed > (cart.braced ? 0.4 : 2.5)) this.debt += dt * (cart.braced || cart.hold > TUNE.tapTime || cart.flip > 0 ? 40 : cart.braking || cart.turbo || cart.surge > 0 || Math.abs(cart.lean) > SLIDE && cart.speed > TUNE.nimble ? 22 : 5 + cart.speed * 0.8);
        if (cart.role === Role.DRIVE && cart.grounded && !this.wasGrounded && cart.speed > 1 && this.rider?.sideOnBall !== 1) this.debt += 8;
        this.wasGrounded = cart.grounded;
        for (; this.debt >= 1; this.debt--) this.emit();
        if (this.sparks.length) this.flash(dt);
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

    /** 兩台車擦在一起：在世界座標的這一點噴火花。擦著的時候每一幀都會呼叫。 */
    graze(x: number, y: number, z: number, dt: number) {
        if (this.sparks.length) for (this.rubbed += dt * 34; this.rubbed >= 1; this.rubbed--) this.fling(x, y, z);
    }

    private fling(x: number, y: number, z: number) {
        const p = this.sparks[this.nextSpark], { vx, vz } = this.cart.state;
        this.nextSpark = (this.nextSpark + 1) % SPARKS;
        p.node.setWorldPosition(x, y, z);
        p.v.set(vx * 0.45 + math.randomRange(-2.2, 2.2), math.randomRange(2, 4.4), vz * 0.45 + math.randomRange(-2.2, 2.2));
        p.age = 0;
        p.life = math.randomRange(0.2, 0.36);
        p.size = math.randomRange(0.16, 0.3);
        p.node.active = true;
    }

    /** 火花：高速甩尾和超載時斷斷續續，暴衝時一直噴，剛吸滿尾流時閃一下。 */
    private flash(dt: number) {
        const { draft, turbo, surge, role, grounded, speed, lean } = this.cart.state, on = role === Role.DRIVE && grounded && this.cart.node.active, full = draft >= 1;
        this.owed = on ? this.owed + dt * (surge > 0 ? 45 : turbo ? 16 : haste(speed) > 0.75 && Math.abs(lean) > SLIDE ? 14 : 0) + (full && !this.wasFull ? 5 : 0) : 0;
        this.wasFull = full;
        for (; this.owed >= 1; this.owed--) {
            this.contact();
            this.fling(this.at.x, this.cart.node.worldPosition.y + 0.12, this.at.z);
        }
        for (const p of this.sparks) {
            if (p.age >= p.life) continue;
            p.age += dt;
            p.node.active = p.age < p.life;
            p.v.y -= FALL * dt;
            Vec3.scaleAndAdd(this.at, p.node.worldPosition, p.v, dt);
            p.node.setWorldPosition(this.at);
            const s = p.size * (1 - (p.age / p.life) ** 2);
            p.node.setScale(s, s, s);
            p.node.setRotationFromEuler(0, p.age * 900, p.age * 1300);
        }
    }

    private emit() {
        const p = this.puffs[this.next], { vx, vz, speed: fast } = this.cart.state;
        this.next = (this.next + 1) % COUNT;
        this.contact();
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
