import { Material, Mesh, Node } from 'cc';
import type { Carpenter } from './Carpenter';
import { erect, Stock } from './MeshKit';
import type { Path } from './sim/Path';
import { Spot } from './sim/Path';

/** 靠近多少公尺才搭、開過去多遠就收 */
const AHEAD = 150, BEHIND = 70;
/** 每一幀最多花幾毫秒搭；離玩家這麼近還沒搭好的，不管時間先搭完 */
const BUDGET = 1.5, URGENT = 60;
const DEG = 180 / Math.PI, HERE = new Spot();

/** 把節點放在路上某個地方，-Z 朝著前進的方向；lie 是順著坡度躺平。 */
export function stand(node: Node, path: Path, s: number, d: number, h = 0, lie = false) {
    const { yaw, grade } = path.at(s, HERE), p = path.place(s, d, h);
    node.setPosition(p.x, p.y, p.z);
    node.setRotationFromEuler(lie ? Math.atan(grade) * DEG : 0, -yaw * DEG, 0);
}

/** 一組會動的東西：從樣板拿來的零件，加上自己搭的木工；不要時一次收掉。 */
export class Rig {
    readonly node: Node;
    private readonly pieces: Node[] = [];
    private readonly meshes: Mesh[] = [];

    constructor(private readonly stock: Stock, private readonly materials: Material[], parent: Node) {
        this.node = new Node('Rig');
        this.node.layer = parent.layer;
        this.node.active = false;
        this.node.setParent(parent);
    }

    /** 拿一個現成的模型。 */
    add(name: string, parent = this.node, x = 0, y = 0, z = 0) {
        const node = this.stock.take(name, parent, x, y, z);
        this.pieces.push(node);
        return node;
    }

    group(parent = this.node, x = 0, y = 0, z = 0) {
        const node = new Node('Group');
        node.layer = this.node.layer;
        node.setParent(parent);
        node.setPosition(x, y, z);
        return node;
    }

    /** 把木工搭好的放進來。 */
    build(work: Carpenter, parent = this.node) {
        return erect(parent, work, this.materials, this.meshes);
    }

    free() {
        for (const p of this.pieces) this.stock.give(p);
        this.node.destroy();
        for (const m of this.meshes) m.destroy();
    }
}

/** 每一幀照規則的狀態擺一次。 */
export type Step = (dt: number) => void;

/** 路上的一樣東西：從哪個里程到哪個里程、怎麼搭。make 每搭好一部分就交還一次，最後回傳每一幀要做的事。 */
export interface Actor { s0: number; s1: number; make: (rig: Rig) => Generator<void, Step> }

interface Slot { actor: Actor; rig: Rig | null; work: Generator<void, Step> | null; step: Step | null }

/** 沿路的東西：玩家靠近才搭，開過去之後就收，零件留著給下一樣用。 */
export class Nearby {
    private readonly slots: Slot[];

    constructor(actors: readonly Actor[], private readonly stock: Stock, private readonly materials: Material[], private readonly parent: Node) {
        this.slots = actors.map((actor) => ({ actor, rig: null, work: null, step: null }));
    }

    /** viewers 是每個畫面看著的里程。 */
    present(viewers: readonly number[], dt: number) {
        const from = performance.now();
        for (const slot of this.slots) {
            const { s0, s1 } = slot.actor;
            let on = false, close = false;
            for (const s of viewers) {
                on ||= s0 < s + AHEAD && s1 > s - BEHIND;
                close ||= s0 < s + URGENT && s1 > s - URGENT;
            }
            if (!on) { if (slot.rig) this.drop(slot); continue; }
            if (!slot.step) {
                slot.rig ??= new Rig(this.stock, this.materials, this.parent);
                slot.work ??= slot.actor.make(slot.rig);
                while (!slot.step && (close || performance.now() - from < BUDGET)) {
                    const { done, value } = slot.work.next();
                    if (done) slot.step = value as Step;
                }
                if (!slot.step) continue;
                slot.rig.node.active = true;
            }
            slot.step(dt);
        }
    }

    private drop(slot: Slot) {
        slot.rig!.free();
        slot.rig = slot.work = slot.step = null;
    }

    /** 全部收掉。 */
    clear() {
        for (const slot of this.slots) if (slot.rig) this.drop(slot);
    }
}
