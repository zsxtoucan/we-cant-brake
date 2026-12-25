import { _decorator, Component, instantiate, math, Node, Quat, Vec3 } from 'cc';
const { ccclass, property } = _decorator;

const STARS = 6, PUFFS = 40, POP = 0.3;

/** 撞擊演出：漫畫星星彈一下，周圍噴一圈小雲。只有外觀，數量固定。 */
@ccclass('HitBurst')
export class HitBurst extends Component {
    @property({ type: Node, tooltip: '星星樣板，執行時複製' })
    star: Node = null!;
    @property({ type: Node, tooltip: '雲團樣板，執行時複製' })
    puff: Node = null!;
    @property({ type: Node, tooltip: '星星面向這個鏡頭' })
    view: Node = null!;

    private readonly stars: { node: Node; age: number; size: number; spin: number }[] = [];
    private readonly puffs: { node: Node; age: number; life: number; size: number; v: Vec3 }[] = [];
    private readonly at = new Vec3();
    private readonly turn = new Quat();
    private nextStar = 0;
    private nextPuff = 0;

    start() {
        const copy = (n: Node) => { const c = instantiate(n); c.setParent(this.node); c.active = false; return c; };
        for (let i = 0; i < STARS; i++) this.stars.push({ node: copy(this.star), age: POP, size: 1, spin: 0 });
        for (let i = 0; i < PUFFS; i++) this.puffs.push({ node: copy(this.puff), age: 1, life: 0, size: 1, v: new Vec3() });
    }

    /** 只有一顆星星彈一下，沒有雲。 */
    pop(x: number, y: number, z: number, size: number) {
        const s = this.stars[this.nextStar];
        this.nextStar = (this.nextStar + 1) % STARS;
        s.age = 0;
        s.size = size;
        s.spin = math.randomRange(-25, 25);
        s.node.setWorldPosition(x, y, z);
        s.node.active = true;
    }

    /** power 0～1，越大星星越大、雲越多。 */
    play(x: number, y: number, z: number, power: number) {
        this.pop(x, y, z, 0.7 + power * 0.9);
        const count = Math.round(5 + power * 7), first = Math.random() * Math.PI * 2;
        for (let i = 0; i < count; i++) {
            const p = this.puffs[this.nextPuff], a = first + i / count * Math.PI * 2, speed = math.randomRange(2.4, 4.2) * (0.7 + power * 0.6);
            this.nextPuff = (this.nextPuff + 1) % PUFFS;
            p.node.setWorldPosition(x, y - 0.3, z);
            p.v.set(Math.cos(a) * speed, math.randomRange(0.6, 2.4), Math.sin(a) * speed);
            p.age = 0;
            p.life = math.randomRange(0.35, 0.6);
            p.size = math.randomRange(1, 1.9);
            p.node.active = true;
        }
    }

    present(dt: number) {
        dt = math.clamp(dt, 0.001, 0.05);
        for (const s of this.stars) {
            if (s.age >= POP) continue;
            s.age += dt;
            const t = s.age / POP;
            s.node.active = t < 1;
            const k = s.size * (t < 0.25 ? t / 0.25 * 1.15 : t < 0.6 ? 1.15 - (t - 0.25) * 0.4 : Math.max(0, 1 - (t - 0.6) / 0.4));
            s.node.setWorldRotation(this.view.worldRotation);
            s.node.rotate(Quat.fromEuler(this.turn, 0, 0, s.spin));
            s.node.setScale(k, k, k);
        }
        for (const p of this.puffs) {
            if (p.age >= p.life) continue;
            p.age += dt;
            const t = p.age / p.life;
            p.node.active = t < 1;
            Vec3.scaleAndAdd(this.at, p.node.worldPosition, p.v, dt);
            p.v.multiplyScalar(Math.exp(-4 * dt));
            p.node.setWorldPosition(this.at);
            const k = p.size * Math.max(0, t < 0.25 ? 0.5 + t * 2 : 1 - ((t - 0.25) / 0.75) ** 2);
            p.node.setScale(k, k, k);
        }
    }
}
