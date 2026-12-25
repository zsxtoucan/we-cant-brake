import { _decorator, Component, DirectionalLight, Material, Mesh, MeshRenderer, Node, Quat, SphereLight, Vec3 } from 'cc';
import { Carpenter, Coat } from './Carpenter';
import { SUN } from './Decor';
import { home } from './Home';
import { erect, Stock } from './MeshKit';
import { CHUNK, Motion, Moving, RoadPlan } from './RoadPlan';
import type { Match } from './sim/Match';
const { ccclass, property } = _decorator;

/** 前後各搭多遠 m；再遠的都在霧裡 */
const AHEAD = 170, BEHIND = 100;
/** 每一幀最多花幾毫秒搭路；離玩家這麼近還沒搭好的，不管時間先搭完 */
const BUDGET = 2, URGENT = 70;
/** 護欄沉在橋面下多深、幾秒升起來；通電才伸出來的橋收在下面多深 */
const SUNK = 1.6, RISE = 0.6, TUCKED = 4;
/** 斷電前幾秒開始抖；崩落的路在塌下去之前幾秒開始抖、塌下去之後幾秒收起來 */
const WARN = 1.1, SHAKE = 0.9, GONE = 2.2;
/** 補光燈在燈籠往路中央、往下幾公尺，避免緊貼的木頭過亮 */
const INWARD = 1.2, BELOW = 1.3;
/** 排練的東西縮到這麼小，看不見但顯示卡照樣會準備；排練幾幀 */
const TINY = 1e-4, TAKES = 3;
const DEG = 180 / Math.PI;

/** up 是升起或伸出多少 0～1 */
interface Mover { moving: Moving; node: Node; ahead: Vec3; side: Vec3; up: number }
interface Section { node: Node; meshes: Mesh[]; pieces: Node[]; movers: Mover[]; lanterns: Vec3[] }

/**
 * 看得到的路：依 RoadPlan 的藍圖，只搭玩家附近的幾段，開過去之後拆掉。
 * 一次搭一小部分，分散在好幾幀；岩石、水晶、燈籠等模型由樣板複製，拆下來的留著給下一段用。
 */
@ccclass('RoadView')
export class RoadView extends Component {
    @property({ type: [Material], tooltip: '順序和 Carpenter 的 Coat 相同：木頭、鋼、烤漆、石頭、冰，以及各種會流動的' })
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
    private match: Match = null!;
    private stock: Stock = null!;
    private readonly sections = new Map<number, Section>();
    private job: { k: number; work: Generator<void> } | null = null;
    private bright: number[] = [];
    private clock = 0;
    /** 正在排練的東西，以及排練時的光影設定 */
    private trial: { node: Node; pieces: Node[]; meshes: Mesh[]; left: number } | null = null;
    private look = '';
    private readonly turn = new Quat();

    onLoad() {
        this.bright = this.lamps.map((l) => l.luminance);
        this.stock = new Stock(this.templates);
    }

    /** 換一場：同一條路線只要讓會動的部分改看新的一場；換了路線就全部拆掉重搭。 */
    open(match: Match) {
        this.match = match;
        if (this.plan?.route === match.route) return;
        this.sections.forEach((_, k) => this.clear(k));
        this.plan = new RoadPlan(match.course, match.route);
        this.missing = 0;
    }

    /** viewers 是每個畫面看著的里程，focus 是主要那台車的位置（規則的座標）；late 是畫面比規則晚幾秒。 */
    present(viewers: number[], focus: Readonly<Vec3>, late: number, dt: number) {
        this.clock += dt;
        this.grow(viewers);
        this.sun.setRotationFromEuler(-45, SUN - 180 - this.match.course.path.at(viewers[0]).yaw * DEG, 0);
        for (const section of this.sections.values()) for (const m of section.movers) this.move(m, late, dt);
        this.light(focus);
        this.rehearse(focus);
    }

    /**
     * 每一種模型與塗料先縮到看不見、放在玩家旁邊畫幾幀：著色器在載入時就編譯好，第一次開到新的礦區才不會卡一下。
     * 陰影或補光燈的設定換了，著色器也會跟著換，要再來一次。
     */
    private rehearse(focus: Readonly<Vec3>) {
        const { trial, stock, materials } = this, sun = this.sun.getComponent(DirectionalLight)!, look = [sun.shadowEnabled, sun.csmLevel, ...this.lamps.map((l) => l.enabled)].join();
        if (trial && (look !== this.look || --trial.left <= 0)) {
            for (const piece of trial.pieces) stock.give(piece);
            for (const mesh of trial.meshes) mesh.destroy();
            trial.node.destroy();
            this.trial = null;
        }
        if (look === this.look) return;
        this.look = look;
        const node = new Node('Rehearsal'), work = new Carpenter(1), meshes: Mesh[] = [];
        node.layer = this.node.layer;
        node.setParent(this.node);
        node.setPosition(focus);
        node.setScale(TINY, TINY, TINY);
        materials.forEach((_, coat) => {
            const g = work.floor.of(coat), [a, b, c, d] = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, z]) => g.vert([x, 0, z], [0, 1, 0], x, z, [1, 1, 1]));
            g.quad(a, b, c, d);
        });
        for (const steps = erect(node, work, materials, meshes); !steps.next().done;);
        this.trial = { node, meshes, pieces: this.templates.children.map(({ name }) => stock.take(name, node)), left: TAKES };
    }

    /** 拆掉太遠的，搭最近的。 */
    private grow(viewers: number[]) {
        const gap = (k: number) => Math.min(...viewers.map((s) => Math.max(0, k * CHUNK - s, s - (k + 1) * CHUNK))), keep = (k: number) => viewers.some((s) => k * CHUNK < s + AHEAD && (k + 1) * CHUNK > s - BEHIND);
        this.sections.forEach((_, k) => { if (!keep(k)) this.clear(k); }); // 不能寫成 [...keys()]：建置網頁版時會被轉成只有一項的陣列
        for (const from = performance.now();;) {
            if (!this.job) {
                let next = -1;
                for (const s of viewers) for (let k = Math.max(0, Math.floor((s - BEHIND) / CHUNK)); k <= Math.min(this.plan.count - 1, Math.floor((s + AHEAD) / CHUNK)); k++) if (keep(k) && !this.sections.has(k) && (next < 0 || gap(k) < gap(next))) next = k;
                this.missing = next < 0 ? Infinity : gap(next);
                if (next < 0) return;
                this.job = { k: next, work: this.construct(next) };
            }
            if (performance.now() - from > BUDGET && gap(this.job.k) > URGENT) return;
            if (this.job.work.next().done) this.job = null;
        }
    }

    private *construct(k: number): Generator<void> {
        const section: Section = { node: new Node('Section'), meshes: [], pieces: [], movers: [], lanterns: [] }, { node, meshes } = section;
        this.sections.set(k, section);
        const chunk = yield* this.plan.build(k), [x, y, z] = chunk.origin;
        node.layer = this.node.layer;
        node.setPosition(x, y, z);
        node.setParent(this.node);
        yield* erect(node, chunk.work, this.materials, meshes);
        for (const moving of chunk.movers) {
            const part = new Node('Mover');
            part.layer = this.node.layer;
            part.setParent(node);
            const mover: Mover = { moving, node: part, ahead: new Vec3(...moving.line.f), side: new Vec3(...moving.line.r), up: moving.kind !== Motion.GUARD || this.risen(moving) ? 1 : 0 };
            this.move(mover, 0, 0);
            section.movers.push(mover);
            yield* erect(part, moving.work, this.materials, meshes);
        }
        for (const [i, { name, at, turn, size }] of chunk.pieces.entries()) {
            const piece = this.stock.take(name);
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
    }

    private clear(k: number) {
        const section = this.sections.get(k)!;
        if (this.job?.k === k) this.job = null;
        this.sections.delete(k);
        for (const piece of section.pieces) this.stock.give(piece);
        section.node.destroy();
        for (const mesh of section.meshes) mesh.destroy();
    }

    private risen({ group }: Moving) {
        return !!(this.match.course.raised >> group & 1);
    }

    /** 把自己會動的路面擺到現在的位置，全部照規則的狀態。 */
    private move(m: Mover, late: number, dt: number) {
        const { moving: { kind, slab, group, s, long, line: { at: [x, y, z] } }, node, side } = m, { match, clock } = this, { course } = match;
        if (kind === Motion.GUARD) {
            m.up = Math.max(0, Math.min(1, m.up + (this.risen(m.moving) ? dt : -dt) / RISE));
            node.active = m.up > 0;
            node.setPosition(x, y - SUNK * (1 - m.up) ** 2, z);
        } else if (kind === Motion.FLOE) {
            const d = course.shift(slab!, late);
            node.setPosition(x + side.x * d, y + side.y * d, z + side.z * d);
        } else if (kind === Motion.POWER) { // 線路通電的那一刻剛好伸到底；快斷電時會抖
            const { stop, halt } = match.gangs[group], up = Math.min(1, stop * 2), jolt = halt > 0 && halt < WARN ? Math.sin(clock * 90) * 0.05 : 0;
            node.active = up > 0.02;
            node.setPosition(x + side.x * jolt, y - TUCKED * (1 - up) ** 2, z + side.z * jolt);
        } else if (kind === Motion.FALL) this.collapse(m, s, long, dt);
        else if (kind === Motion.BOOST) {
            const view = node.getComponentInChildren(MeshRenderer), mat = this.materials[course.live[group] ? Coat.BOOST : Coat.IDLE];
            node.setPosition(x, y, z);
            if (view && view.sharedMaterials[0] !== mat) view.setSharedMaterial(mat, 0);
        } else {
            node.setPosition(x, y, z);
            node.setRotation(Quat.fromAxisAngle(this.turn, m.ahead, course.tilt(slab!)));
        }
    }

    /** 會崩落的一塊路：快輪到它時先抖，經過時近的那頭先塌，然後整塊翻下去；全部崩完之後從下面升回來。 */
    private collapse(m: Mover, s: number, long: number, dt: number) {
        const { moving: { group, line: { at: [x, y, z] } }, node, side, ahead } = m, { match, clock } = this, { course } = match, speed = match.sinking(group), t = course.begun[group] ? (course.fronts[group] - s) / speed : -Infinity, over = t - long / speed;
        if (over > GONE) {
            node.active = false;
            m.up = 0;
            return;
        }
        m.up = t > -SHAKE ? 1 : Math.min(1, m.up + dt / RISE);
        const dip = Math.max(0, Math.min(1, t * speed / long)), jolt = t > -SHAKE && over < 0 && match.slides[group].t > 0 ? Math.sin(clock * 70 + s) * 0.05 : 0, fall = over > 0 ? 9 * over * over : 0, lean = Math.sin(s * 5.3);
        node.active = true;
        node.setPosition(x + side.x * jolt, y + jolt * 0.6 - 0.32 * dip - fall - (1 - m.up) ** 2 * 5, z + side.z * jolt);
        Quat.fromAxisAngle(this.turn, side, Math.atan(0.32 * dip / long) + (over > 0 ? over * 0.5 : 0));
        if (over > 0) node.setRotation(Quat.rotateAround(this.turn, this.turn, ahead, over * lean * 0.9));
        else node.setRotation(this.turn);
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
            if (k > 0) lamp.node.setWorldPosition(lantern.at.x - home.x, lantern.at.y, lantern.at.z - home.z);
        });
    }

    onDestroy() {
        for (const { meshes } of this.sections.values()) for (const mesh of meshes) mesh.destroy();
        for (const mesh of this.trial?.meshes ?? []) mesh.destroy();
    }
}
