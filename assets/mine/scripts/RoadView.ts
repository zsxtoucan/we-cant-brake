import { _decorator, Component, instantiate, Material, Mesh, Node, Quat, SphereLight, Vec3 } from 'cc';
import { erect } from './MeshKit';
import { CHUNK, Moving, RoadPlan, SUN } from './RoadPlan';
import type { Course } from './sim/Course';
import { ROUTE } from './sim/Route';
const { ccclass, property } = _decorator;

/** 前後各搭多遠 m；再遠的都在霧裡 */
const AHEAD = 170, BEHIND = 110;
/** 每一幀最多花幾毫秒搭路；離玩家這麼近還沒搭好的，不管時間先搭完 */
const BUDGET = 2, URGENT = 70;
/** 護欄沉在橋面下多深、幾秒升起來 */
const SUNK = 1.6, RISE = 0.6;
/** 補光燈在燈籠往路中央、往下幾公尺，避免緊貼的木頭過亮 */
const INWARD = 1.2, BELOW = 1.3;
const DEG = 180 / Math.PI;

interface Mover { moving: Moving; node: Node; axis: Vec3; up: number; guard: boolean }
interface Section { node: Node; meshes: Mesh[]; pieces: Node[]; movers: Mover[]; lanterns: Vec3[]; done: boolean }

/**
 * 看得到的路：依 RoadPlan 的藍圖，只搭玩家附近的幾段，開過去之後拆掉。
 * 一次搭一小部分，分散在好幾幀；岩石、水晶、燈籠等模型由樣板複製，拆下來的留著給下一段用。
 */
@ccclass('RoadView')
export class RoadView extends Component {
    @property({ type: [Material], tooltip: '木頭、鋼、烤漆' })
    materials: Material[] = [];
    @property({ type: Node, tooltip: '現成模型的樣板，名稱對應 RoadPlan 裡的 Piece；要換外觀就改這些節點' })
    templates: Node = null!;
    @property({ type: Node, tooltip: '主光；跟著路的方向轉，光影和路的相對角度才會一直一樣' })
    sun: Node = null!;
    @property({ type: [SphereLight], tooltip: '補光燈，會移到最近的燈籠旁邊' })
    lamps: SphereLight[] = [];

    /** 離玩家最近、還沒搭好的路有多遠；都搭好了是 Infinity。驗收用 */
    missing = 0;
    plan: RoadPlan = null!;
    private course: Course = null!;
    private readonly sections = new Map<number, Section>();
    private readonly spare = new Map<string, Node[]>();
    private job: { k: number; work: Generator<void> } | null = null;
    private bright: number[] = [];
    private readonly turn = new Quat();
    private readonly at = new Vec3();

    onLoad() {
        this.bright = this.lamps.map((l) => l.luminance);
    }

    /** 換一場：路是同一條，會動的部分改看新的一場。 */
    open(course: Course) {
        this.course = course;
        this.plan ??= new RoadPlan(course, ROUTE);
    }

    /** viewers 是每個畫面看著的里程，focus 是主要的那台車。 */
    present(viewers: number[], focus: Readonly<Vec3>, dt: number) {
        this.grow(viewers);
        this.sun.setRotationFromEuler(-45, SUN - 180 - this.course.path.at(viewers[0]).yaw * DEG, 0);
        for (const section of this.sections.values()) for (const m of section.movers) this.move(m, dt);
        this.light(focus);
    }

    /** 拆掉太遠的，搭最近的。 */
    private grow(viewers: number[]) {
        const gap = (k: number) => Math.min(...viewers.map((s) => Math.max(0, k * CHUNK - s, s - (k + 1) * CHUNK))), keep = (k: number) => viewers.some((s) => k * CHUNK < s + AHEAD && (k + 1) * CHUNK > s - BEHIND);
        this.sections.forEach((_, k) => { if (!keep(k)) this.clear(k); }); // 不能寫成 [...keys()]：建置網頁版時會被轉成只有一項的陣列
        for (const from = performance.now();;) {
            if (!this.job) {
                let next = -1;
                for (let k = 0; k < this.plan.count; k++) if (keep(k) && !this.sections.has(k) && (next < 0 || gap(k) < gap(next))) next = k;
                this.missing = next < 0 ? Infinity : gap(next);
                if (next < 0) return;
                this.job = { k: next, work: this.construct(next) };
            }
            if (performance.now() - from > BUDGET && gap(this.job.k) > URGENT) return;
            if (this.job.work.next().done) this.job = null;
        }
    }

    private *construct(k: number): Generator<void> {
        const section: Section = { node: new Node('Section'), meshes: [], pieces: [], movers: [], lanterns: [], done: false }, { node, meshes } = section;
        this.sections.set(k, section);
        const chunk = yield* this.plan.build(k), [x, y, z] = chunk.origin;
        node.layer = this.node.layer;
        node.setPosition(x, y, z);
        node.setParent(this.node);
        yield* erect(node, chunk.work, this.materials, meshes);
        for (const list of [chunk.sways, chunk.guards]) for (const moving of list) {
            const part = new Node('Mover'), guard = list === chunk.guards;
            part.layer = this.node.layer;
            part.setParent(node);
            section.movers.push({ moving, node: part, axis: new Vec3(...moving.line.f), up: guard && this.up(moving) ? 1 : 0, guard });
            yield* erect(part, moving.work, this.materials, meshes);
        }
        for (const [i, { name, at, turn, size }] of chunk.pieces.entries()) {
            const piece = this.take(name);
            section.pieces.push(piece);
            piece.setPosition(...at);
            piece.setRotationFromEuler(...turn);
            piece.setScale(...size);
            piece.setParent(node);
            if (i % 2) yield;
        }
        chunk.lanterns.forEach((a, i) => { // 左右兩盞一組，往對面那盞的方向就是路中央
            const b = chunk.lanterns[i ^ 1], out = new Vec3(b[0] - a[0], 0, b[2] - a[2]).normalize().multiplyScalar(INWARD);
            section.lanterns.push(out.add3f(x + a[0], y + a[1] - BELOW, z + a[2]));
        });
        section.done = true;
    }

    private take(name: string) {
        const node = this.spare.get(name)?.pop();
        if (node) return node;
        const template = this.templates.getChildByName(name);
        if (!template) throw new Error(`Templates 底下沒有「${name}」`);
        return instantiate(template);
    }

    private clear(k: number) {
        const section = this.sections.get(k)!;
        if (this.job?.k === k) this.job = null;
        this.sections.delete(k);
        for (const piece of section.pieces) {
            piece.removeFromParent();
            const list = this.spare.get(piece.name) ?? [];
            list.push(piece);
            this.spare.set(piece.name, list);
        }
        section.node.destroy();
        for (const mesh of section.meshes) mesh.destroy();
    }

    private up({ slab }: Moving) {
        return !!(this.course.raised >> slab.guard & 1);
    }

    /** 左右搖的橋面；踩了踏板才升起的護欄。 */
    private move(m: Mover, dt: number) {
        const [x, y, z] = m.moving.line.at;
        if (m.guard) {
            m.up = Math.max(0, Math.min(1, m.up + (this.up(m.moving) ? dt : -dt) / RISE));
            m.node.active = m.up > 0;
            m.node.setPosition(x, y - SUNK * (1 - m.up) ** 2, z);
            return;
        }
        m.node.setPosition(x, y, z);
        m.node.setRotation(Quat.fromAxisAngle(this.turn, m.axis, this.course.tilt(m.moving.slab)));
    }

    /** 補光燈跟著最近的燈籠；換一盞之前先慢慢暗下來，看不出在搬。 */
    private light(focus: Readonly<Vec3>) {
        const lamps = this.lamps.filter((l) => l.enabled), list: { at: Vec3; d: number }[] = [];
        for (const { lanterns } of this.sections.values()) for (const at of lanterns) list.push({ at, d: Vec3.distance(at, focus) });
        list.sort((a, b) => a.d - b.d);
        const far = Math.min(42, list[lamps.length]?.d ?? 42);
        lamps.forEach((lamp, i) => {
            const lantern = list[i], k = lantern ? Math.max(0, Math.min(1, (far - lantern.d) / 7)) : 0;
            lamp.luminance = this.bright[this.lamps.indexOf(lamp)] * k;
            if (k > 0) lamp.node.setWorldPosition(this.at.set(lantern.at));
        });
    }

    onDestroy() {
        for (const { meshes } of this.sections.values()) for (const mesh of meshes) mesh.destroy();
    }
}
