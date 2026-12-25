import { _decorator, Component, Material, MeshRenderer, Node, Vec3 } from 'cc';
import { BOARDS, Carpenter, Coat, Dice, Floor, Line, ROPE, spot, Vec } from './Carpenter';
import { door, frameOff, gantry, pairSign, ribbon } from './Mason';
import { Stock } from './MeshKit';
import { Actor, Nearby, Rig, stand, Step } from './Nearby';
import { lineAt } from './RoadPlan';
import { RopeLine } from './RopeLine';
import { Role } from './sim/Cart';
import { FENCE, Look } from './sim/Course';
import { Job, Leash, Pass, Task } from './sim/Layout';
import type { Match } from './sim/Match';
import { Spot } from './sim/Path';
import { TUNE } from './sim/Tuning';
import { Phase } from './sim/Work';
import { Theme, themeAt, THEMES } from './Themes';
const { ccclass, property } = _decorator;

/** 吊橋收起來時翹幾度；滑輪在支架上多高 */
const RAISED = 64, PULLEY = 6.75;
/** 絞盤在工作位前面幾公尺、捲筒中心多高 */
const WINCH = 2.9, DRUM = 1.15;
/** 渡台的半長、吊鉤離台面多高、支架上的纜繩多高 */
const HALF = 7, HOOK = 7.2, CABLE = 7.95;
/** 渡台上的器材在每個人前面幾公尺；配重左右各能滑多遠 */
const GEAR = 2.45, TRAVEL = 1.6;
/** 失衡時台面傾斜的幅度，要和 Work.carry 相同 */
const LEAN = 0.12;
/** 渡台前後的柵門幾秒升起來 */
const RISE = 0.5;
/** 報路：外側車道的中心離中心線多遠、壓碎機平常掛多高、壓下去之後幾秒收回 */
const LANE = 5.7, PRESS = 5.2, SLAM = 1.1;
/** 短繩的門：誰離門這麼近、又過得去，門就打開 m；終點的綠條多寬 */
const NEARBY = 8, RELEASE = 7;
/** 磚塊的寬、高；牆垮掉之後碎塊飛幾秒 */
const BRICK = [1.94, 0.94], FLYING = 1.8;
const DEG = 180 / Math.PI;

export interface GateScene {
    /** 每個畫面看著的里程 */
    viewers: number[];
    /** 坐在這台電腦前面的是哪幾位，箭頭指著他們的工作位 */
    mine: number[];
    /** 渡台上的車，畫面位置和規則位置差多少；台面要差得一樣多，車子才不會在台上抖 */
    ride: Readonly<Vec3>;
}

/** 平的一塊木板台，從 z = near 往前鋪到 z = far，左右各 half 公尺，兩側有護欄。 */
function flat(work: Carpenter, near: number, far: number, half: number, soft: boolean, style: Floor) {
    const long = near - far, line = (t: number): Line => ({ at: [0, 0, near - long * t], f: [0, 0, -1], r: [1, 0, 0], u: [0, 1, 0] }), rows = Math.round(long / style.row), spans = Math.round(long / 4);
    for (let i = 0; i < rows; i++) work.row(line(i / rows), line((i + 1) / rows), -half, half, -half, half, style);
    for (let i = 0; i <= spans; i++) {
        const a = line(i / spans), b = line((i + 1) / spans);
        work.bar(work.frame.wood, spot(a, -half, -0.62), spot(a, half, -0.62), 0.34, 0.3, { up: a.f, col: work.under });
        for (const d of [-half + FENCE / 2, half - FENCE / 2]) {
            work.post(spot(a, d), a.u, 1.12, a.f);
            if (soft) work.pole(a, d);
            if (i === spans) continue;
            work.bar(work.floor.wood, spot(a, d, -0.37), spot(b, d, -0.37), 0.3, 0.52, { caps: i === 0 || i === spans - 1, col: work.under });
            work.rail(a, d, b, d, soft, i);
        }
    }
    return line;
}

/**
 * 全員合作的機關：絞盤與吊橋、渡台、接力通道、報路壓碎機、共用安全繩、要合力撞垮的牆，兩人短繩的停車區，以及指著自己工作位的箭頭。
 * 全部照規則的狀態擺，不判定任何事。
 */
@ccclass('GateView')
export class GateView extends Component {
    @property({ type: [Material], tooltip: '順序和 Carpenter 的 Coat 相同' })
    materials: Material[] = [];
    @property({ type: Node, tooltip: '現成模型的樣板，和 RoadView 共用' })
    templates: Node = null!;
    @property({ type: Material, tooltip: '工作位的光圈與燈：還沒做好' })
    waiting: Material = null!;
    @property({ type: Material, tooltip: '工作位的光圈與燈：做好了' })
    good: Material = null!;
    @property({ type: Material, tooltip: '燈：危險' })
    danger: Material = null!;
    @property({ type: Material, tooltip: '燈：沒亮' })
    dark: Material = null!;

    private match: Match = null!;
    private near: Nearby | null = null;
    private stock: Stock | null = null;
    private arrows: Node[] = [];
    private scene: GateScene = null!;
    private clock = 0;
    /** 報路：剛才哪一道機關、哪一排、哪條車道壓下來，過了幾秒 */
    private slam = { task: -1, row: 0, lane: 0, t: 0 };
    /** 正在移動的台面：中心、方向與傾斜 */
    private raft: { x: number; y: number; z: number; fx: number; fz: number; lean: number } | null = null;
    private readonly spot = new Spot();
    private readonly a = new Vec3();
    private readonly b = new Vec3();

    /** 換一場。 */
    open(match: Match) {
        const { route } = match, same = this.match?.route === route;
        this.match = match;
        this.near?.clear(); // 機關做到哪裡，每一場都不一樣
        if (same) return;
        const stock = this.stock ??= new Stock(this.templates), makers = { [Job.WINCH]: this.bridge, [Job.FERRY]: this.ferry, [Job.RELAY]: this.relay, [Job.SCOUT]: this.scout, [Job.ROPE]: this.rope, [Job.RAM]: this.wall };
        this.near = new Nearby([
            ...route.tasks.map((task, k): Actor => ({ s0: task.from, s1: Math.max(task.to, task.end, task.far) + 20, make: (rig) => makers[task.job].call(this, rig, task, k) })),
            ...route.leashes.map((q, k): Actor => ({ s0: q.from, s1: q.end + 8, make: (rig) => this.leash(rig, q, k) })),
        ], stock, this.materials, this.node);
        if (!this.arrows.length) this.arrows = [0, 1].map(() => stock.take('PostArrow', this.node));
    }

    /** 由 DuoMatch 在擺好車子之後、更新車身之前呼叫。 */
    present(scene: GateScene, dt: number) {
        this.clock += dt;
        this.slam.t += dt;
        this.scene = scene;
        this.raft = null;
        this.near!.present(scene.viewers, dt);
        this.arrows.forEach((arrow, i) => this.point(arrow, scene.mine[i]));
    }

    /** 報路時走錯了：在 (x, z) 被壓到，那裡的壓碎機壓下來。 */
    crush(task: number, x: number, z: number) {
        const { route, course, work } = this.match, { rows, start } = route.tasks[task], { s, d } = course.path.find(x, z, start + 30, this.spot);
        this.slam = { task, row: rows.reduce((best, r, i) => (Math.abs(r - s) < Math.abs(rows[best] - s) ? i : best), 0), lane: work.lane(d), t: 0 };
    }

    /** 台面在移動時，(x, z) 下方的台面高度；不在台上就是 null。 */
    floor(x: number, y: number, z: number, distance: number) {
        const { raft } = this;
        if (!raft) return null;
        const dx = x - raft.x, dz = z - raft.z, s = dx * raft.fx + dz * raft.fz, d = dz * raft.fx - dx * raft.fz, top = raft.y - d * raft.lean * LEAN;
        return Math.abs(s) <= HALF && Math.abs(d) <= HALF && top <= y && top >= y - distance ? top : null;
    }

    onDestroy() {
        this.near?.clear();
    }

    // ---------- 共用的 ----------

    private world(node: Node, out: Vec3, x: number, y: number, z: number) {
        return Vec3.transformMat4(out, Vec3.set(out, x, y, z), node.worldMatrix);
    }

    private paint(node: Node, m: Material) {
        const view = node.getComponent(MeshRenderer)!;
        if (view.sharedMaterials[0] !== m) view.setSharedMaterial(m, 0);
    }

    private theme(task: Task): Theme {
        return THEMES[themeAt(this.match.route.areas.map((a) => a.s), task.from)];
    }

    /** 一條繩子，分成幾節。 */
    private line(rig: Rig, links: number) {
        const node = rig.group(), rope = node.addComponent(RopeLine);
        rope.links = Array.from({ length: links }, () => rig.add('Rope', node));
        return rope;
    }

    /** 每個座位一個工作位；人數變了就重新擺。 */
    private stations(rig: Rig, seat: (node: Node) => void) {
        const nodes = this.match.carts.map(() => { const node = rig.group(); seat(node); return node; });
        let key = '';
        return (place: (node: Node, i: number) => void) => {
            const { roster } = this.match, now = roster.join();
            if (now === key) return nodes;
            key = now;
            nodes.forEach((node, i) => { node.active = roster.indexOf(i) >= 0; if (node.active) place(node, i); });
            return nodes;
        };
    }

    /** 兩片往左右滑開的門，k 是打開多少 0～1。 */
    private *doors(rig: Rig, s: number, half: number, tall: number, steel: boolean): Generator<void, (k: number) => void> {
        const node = rig.group(), leaves: Node[] = [];
        stand(node, this.match.course.path, s, 0);
        for (const side of [-1, 1]) {
            const leaf = rig.group(node), work = new Carpenter(9600 + side);
            leaf.setRotationFromEuler(0, side < 0 ? 0 : 180, 0);
            door(work, half - 0.04, tall, steel);
            yield* rig.build(work, leaf);
            leaves.push(leaf);
        }
        return (k) => leaves.forEach((leaf, i) => leaf.setPosition((i ? 1 : -1) * half * (1 + 0.94 * k), 0, 0));
    }

    /** 浮在自己該去的地方上面的箭頭；到位之後就收起來。 */
    private point(arrow: Node, i: number | undefined) {
        const { match } = this, { work, carts } = match, { task, state } = work;
        arrow.active = i !== undefined && !!task && carts[i].here && carts[i].role !== Role.RIDE && !work.carrying && !work.tied && !work.ready(i) && carts[i].at > task.from - 70;
        if (!arrow.active) return;
        const t = task!, slot = t.job === Job.FERRY ? work.slot(i!) : null, crossing = (t.job === Job.RELAY || t.job === Job.SCOUT) && state.leg > 0 && !work.holds(i!);
        const to = slot ? { s: t.start + slot.s, d: slot.d } : t.job === Job.ROPE ? { s: t.start - t.long / 2, d: 0 } : t.job === Job.RAM ? { s: t.end - 2, d: 0 } : crossing ? { s: t.end + 5, d: 0 } : work.post(i!, t), p = match.course.path.place(to.s, to.d, (t.job === Job.RAM ? 6.2 : 2.7) + Math.sin(this.clock * 5) * 0.22);
        arrow.setPosition(p.x, p.y, p.z);
        arrow.setRotationFromEuler(0, this.clock * 110 % 360, 0);
    }

    // ---------- 絞盤與吊橋 ----------

    /** 吊橋：鉸鏈在對岸，近端吊在這一頭的支架上。rig 的原點在鉸鏈。 */
    private *bridge(rig: Rig, task: Task, k: number): Generator<void, Step> {
        const { path } = this.match.course, slab = this.match.route.slabs.find((b) => b.after === k && b.look === Look.LEAF)!, long = slab.s1 - slab.s0, half = slab.r0, out = half - 0.2, theme = this.theme(task), leaf = new Carpenter(9000 + k, theme.wood), tower = new Carpenter(9100 + k, theme.wood), base = rig.group(), board = rig.group(base);
        stand(base, path, slab.s1, 0);
        const line = flat(leaf, long, 0, half, false, theme.bridge ?? BOARDS), tip = line(0.27 / long);
        leaf.stripes(spot(tip, -half + 0.05, 0.015), spot(tip, half - 0.05, 0.015), 0.5, 0.06, tip.u, leaf.frame);
        yield* rig.build(leaf, board);
        for (const at of tower.arch({ ...tip, at: [0, 0, long + 0.9] }, -half - 1.5, half + 1.5, 3)) rig.add('Lantern', base, ...at);
        yield* rig.build(tower, base);
        for (const side of [-1, 1]) rig.add('Pulley', base, side * out, PULLEY, long + 0.3);
        const hoist = [this.line(rig, 1), this.line(rig, 1)], rings: Node[] = [], drums: Node[] = [], pulls: RopeLine[] = [];
        yield;
        const posts = this.stations(rig, (node) => {
            const winch = rig.group(node, 0, 0, -WINCH);
            winch.setRotationFromEuler(0, 90, 0); // 捲筒的軸橫著，繩子往前拉
            rings.push(rig.add('PostRing', node, 0, 0.012, 0));
            rig.add('WinchBase', winch);
            drums.push(rig.add('WinchDrum', winch, 0, DRUM, 0));
            pulls.push(this.line(rig, 4));
        });
        let down = -1;
        return (dt) => {
            const { match, clock } = this, { mine, work, roster, carts } = match, live = k === mine.done, done = k < mine.done, goal = done ? 1 : live ? work.state.drop : 0, nodes = posts((node, i) => { const at = work.post(i, task); stand(node, path, at.s, at.d); });
            down = down < 0 || goal > down ? goal : down + (goal - down) * (1 - Math.exp(-8 * dt)); // 放下時照規則走，收回去時慢慢升
            board.setRotationFromEuler(-RAISED * (1 - down), 0, 0);
            hoist.forEach((rope, i) => { const side = i ? 1 : -1; rope.stretch(this.world(base, this.a, side * out, PULLEY + 0.3, long), this.world(board, this.b, side * (half - 0.2), 0.4, long - 0.3), 0); });
            nodes.forEach((node, i) => {
                if (roster.indexOf(i) < 0) { pulls[i].hide(); return; }
                const h = work.hands[i], tense = live ? h.tense : 0;
                this.paint(rings[i], done || live && (work.tight(i) || h.post && !carts[i].grip && Math.sin(clock * 9) > 0) ? this.good : this.waiting);
                drums[i].setRotationFromEuler(0, 0, -(tense * 50 + down * 620));
                pulls[i].stretch(this.world(node, this.a, 0, DRUM + 0.42, -WINCH - 0.1), this.world(base, this.b, work.group(i).side * out, PULLEY - 0.1, long + 0.4), (1 - tense) * 1.5, tense > 0.5 ? 0.05 : 0);
            });
        };
    }

    // ---------- 渡台 ----------

    /** 渡台：吊在纜繩上的木台，兩側是軟護欄，前後各有一道會降下去的柵門。台面的原點在中心。 */
    private *ferry(rig: Rig, task: Task, k: number): Generator<void, Step> {
        const { course } = this.match, theme = this.theme(task), board = rig.group(), work = new Carpenter(9200 + k, theme.wood), half = task.wide / 2, line = flat(work, HALF, -HALF, half, true, theme.bridge ?? BOARDS), top: Vec = [0, HOOK, 0];
        for (const t of [0, 1]) for (const d of [-half + 0.15, half - 0.15]) work.bar(work.frame.paint, spot(line(t), d, 3.3), top, 0.1, 0.1, { col: ROPE, round: 0.03, caps: false });
        work.bar(work.frame.steel, [0, HOOK - 0.3, 0], [0, HOOK + 0.35, 0], 0.5, 0.34, { up: [0, 0, 1] });
        yield* rig.build(work, board);
        rig.add('Pulley', board, 0, HOOK + 0.45, 0);
        const gates: Node[] = [], shown: number[] = [];
        for (const t of [1, 0]) { // 前、後的柵門
            const at = line(t), gate = rig.group(board, 0, 0, at.at[2] + (t ? 0.2 : -0.2)), w = new Carpenter(9300 + k, theme.wood), side = (i: number): Line => ({ ...at, at: spot({ ...at, at: [0, 0, 0] }, (half - 0.4) * (i / 2 - 1)) });
            for (let i = 0; i <= 4; i++) {
                w.post(side(i).at, at.u, 1.0, at.f);
                if (i) w.rail(side(i - 1), 0, side(i), 0, false, i);
            }
            yield* rig.build(w, gate);
            gates.push(gate);
        }
        const ends: Vec3[] = [];
        for (const [s, off] of [[task.start, -HALF - 0.65], [task.end, HALF + 0.65]]) { // 兩岸的支架，纜繩拉在中間
            const tower = rig.group(), w = new Carpenter(9400 + k, theme.wood), p = course.path.place(s + off, 0, CABLE);
            stand(tower, course.path, s + off, 0);
            for (const at of w.arch({ at: [0, 0, 0], f: [0, 0, -1], r: [1, 0, 0], u: [0, 1, 0] }, -half - 0.75, half + 0.75, 3)) rig.add('Lantern', tower, ...at);
            yield* rig.build(w, tower);
            ends.push(new Vec3(p.x, p.y, p.z));
        }
        const cables = [this.line(rig, 1), this.line(rig, 1)], rings: Node[] = [], pulls: Node[] = [], weights: Node[] = [], blocks: Node[] = [], frames: Node[] = [], ropes: RopeLine[] = [], hangers: RopeLine[] = [];
        yield;
        const posts = this.stations(rig, (node) => {
            const weight = rig.group(node, 0, 0, -GEAR);
            node.setParent(board);
            rings.push(rig.add('PostRing', node, 0, 0.012, 0));
            pulls.push(rig.add('RopePost', node, 0, 0, -GEAR));
            weights.push(weight);
            rig.add('WeightRail', weight);
            blocks.push(rig.add('WeightBlock', weight, 0, 1.5, 0));
            frames.push(rig.add('WeightFrame', weight, 0, 1.5, 0));
            ropes.push(this.line(rig, 3));
            hangers.push(this.line(rig, 1));
        });
        return (dt) => {
            const { match, spot: at, clock, scene: { ride } } = this, { mine, work, roster, carts } = match, live = k === mine.done, done = k < mine.done, sailing = live && work.carrying, lean = sailing ? work.state.lean : 0;
            if (live) work.deck(task, at);
            else course.path.at(done ? task.end : task.start, at);
            const { yaw, fx, fz, y } = at, c = course.path.place(at.s, 0, 0), k0 = sailing ? 1 : 0;
            board.setPosition(c.x + ride.x * k0, y + ride.y * k0, c.z + ride.z * k0);
            board.setRotationFromEuler(0, -yaw * DEG, -Math.atan(lean * LEAN) * DEG);
            if (sailing) this.raft = { x: c.x + ride.x, y: y + ride.y, z: c.z + ride.z, fx, fz, lean };
            [!done, done || sailing].forEach((up, i) => {
                const now = shown[i] ?? (up ? 1 : 0), next = shown[i] = Math.max(0, Math.min(1, now + (up ? dt : -dt) / RISE));
                gates[i].active = next > 0.02;
                if (gates[i].active) gates[i].setScale(1, next, 1);
            });
            const hook = this.world(board, this.a, 0, HOOK + 0.5, 0);
            cables.forEach((rope, i) => rope.stretch(hook, this.world(rig.node, this.b, ends[i].x, ends[i].y, ends[i].z), 0));
            const nodes = posts((node, i) => {
                const p = work.slot(i), left = work.group(i).side < 0 !== task.swap;
                node.setPosition(p.d, 0, -p.s);
                pulls[i].active = left;
                weights[i].active = !left;
            }), waiting = work.state.phase === Phase.WAIT;
            nodes.forEach((node, i) => {
                if (roster.indexOf(i) < 0) { ropes[i].hide(); hangers[i].hide(); return; }
                const h = work.hands[i], tense = live ? h.tense : 0, left = pulls[i].active;
                this.paint(rings[i], done || live && (waiting ? work.ready(i) : left ? work.tight(i) : work.framed(i)) ? this.good : this.waiting);
                if (left) {
                    ropes[i].stretch(this.world(node, this.a, 0, 2.62, -GEAR + 0.72), this.world(node, this.b, 0, carts[i].hasCart ? 0.95 : 1.1, -1.25), (1 - tense) * 0.5, tense > 0.5 ? 0.02 : 0);
                    hangers[i].stretch(this.world(node, this.a, 0, 2.9, -GEAR + 0.2), this.world(board, this.b, 0, HOOK - 0.2, 0), 0);
                    return;
                }
                const turning = work.warning >= 0 && Math.sin(clock * 16) > 0.2;
                blocks[i].setPosition(live ? h.weight * TRAVEL : 0, 1.5, 0);
                blocks[i].setRotationFromEuler(0, 0, live ? h.drift * -7 : 0);
                frames[i].setPosition(work.side * TUNE.frameAt * TRAVEL, 1.5, 0.02);
                frames[i].setScale(work.half * 2 * TRAVEL, 1, 1);
                frames[i].active = !turning;
                this.paint(frames[i], live && work.framed(i) ? this.good : this.waiting);
            });
        };
    }

    // ---------- 接力通道 ----------

    /**
     * 接力：一組人按住，通道才開。通道裡平常淹著岩漿、急流或電，打開時退到地板下；快關上時會先漲起來。
     * 兩頭是流下來的簾子，或往兩側滑開的門。
     */
    private *relay(rig: Rig, task: Task, k: number): Generator<void, Step> {
        const { path } = this.match.course, { pass, start, end } = task, half = task.wide / 2, theme = this.theme(task), wet = pass === Pass.LAVA || pass === Pass.WATER, o = path.place(start, 0, 0), origin: Vec = [o.x, o.y, o.z], frame = rig.group(rig.node, ...origin), film = rig.group(rig.node, ...origin), work = new Carpenter(9700 + k, theme.wood), pool = new Carpenter(9720 + k);
        for (const s of [start - 0.5, end + 0.5]) gantry(work, lineAt(path, s, 0, 0, origin), -half - 0.8, half + 0.8, 4, theme.stone, 5.6);
        yield* rig.build(work, frame);
        const shut: ((open: number) => void)[] = [], bumps: Node[] = [];
        if (wet) for (const s of [start - 0.5, end + 0.5]) { // 從支架上流下來的簾子
            const n = Math.ceil(half * 2 / 2.5), falls = Array.from({ length: n }, (_, i) => { const node = rig.add(pass === Pass.LAVA ? 'LavaFall' : 'Fall'); stand(node, path, s, half * ((i + 0.5) / n * 2 - 1), 5.7); return node; });
            shut.push((open) => { for (const node of falls) { node.active = open < 0.98; node.setScale(half * 2 / n / 2.6, 0.5 * (1 - open), 0.3); } });
        } else for (const s of [start - 0.5, end + 0.5]) shut.push(yield* this.doors(rig, s, half, 3.2, pass === Pass.POWER));
        yield;
        if (pass === Pass.SPRING) for (let s = start + 3, i = 0; s < end - 1; s += 3.4, i++) for (const d of i % 2 ? [-half * 0.5, half * 0.5] : [-half * 0.8, 0, half * 0.8]) { const node = rig.add('Bumper'); stand(node, path, s, d); bumps.push(node); }
        else {
            const n = Math.ceil((end - start) / 1.5), lines = Array.from({ length: n + 1 }, (_, i) => lineAt(path, start + (end - start) * i / n, 0, 0, origin));
            ribbon(pool.floor.of(pass === Pass.LAVA ? Coat.LAVA : pass === Pass.WATER ? Coat.STREAM : Coat.MAGNET), lines, () => [[-half + 0.2, 1], [half - 0.2, 1]], 0, (i, d) => [d / 5.5, -i * 1.5 / 5]);
            yield* rig.build(pool, film);
        }
        const rings: Node[] = [], turns: Node[] = [], valve = wet || pass === Pass.SPRING, low = bumps.map((n) => n.position.y), posts = this.stations(rig, (node) => {
            rings.push(rig.add('PostRing', node, 0, 0.012, 0));
            rig.add(valve ? 'Valve' : 'SensorPost', node, 0, 0, -2.5);
            turns.push(valve ? rig.add('ValveWheel', node, 0, 1.2, -1.95) : rig.add('Bulb', node, 0, 2.5, -2.5));
        });
        return () => {
            const { match, clock } = this, { mine, work, roster } = match, live = k === mine.done, done = k < mine.done, drop = done ? 1 : live ? work.state.drop : 0, open = Math.min(1, drop * 2), nodes = posts((node, i) => { const at = work.post(i, task); stand(node, path, at.s, at.d); });
            for (const move of shut) move(open);
            const level = 0.42 - 1.0 * drop + (drop < 0.9 && drop > 0.05 ? Math.sin(clock * 11) * 0.02 : 0); // 打開到一半剛好退到地板下
            film.active = !done && level > -0.3;
            film.setPosition(origin[0], origin[1] + level, origin[2]);
            bumps.forEach((node, i) => { const { x, z } = node.position; node.active = open < 0.98; node.setPosition(x, low[i] - 2.7 * open, z); });
            nodes.forEach((_, i) => {
                if (roster.indexOf(i) < 0) return;
                const tense = live ? work.hands[i].tense : 0, ready = done || live && work.tight(i);
                this.paint(rings[i], ready ? this.good : this.waiting);
                if (valve) turns[i].setRotationFromEuler(0, 0, tense * 300 + (ready && !done ? Math.sin(clock * 30) * 2 : 0));
                else this.paint(turns[i], ready ? this.good : this.waiting);
            });
        };
    }

    // ---------- 報路 ----------

    /** 報路：每一排三台壓碎機、三盞燈。守著的人看得到哪條車道安全；走的人只看得到隊友打的信號，以及已經走過的那幾排。 */
    private *scout(rig: Rig, task: Task, k: number): Generator<void, Step> {
        const { path } = this.match.course, half = task.wide / 2, theme = this.theme(task), o = path.place(task.start, 0, 0), origin: Vec = [o.x, o.y, o.z], frame = rig.group(rig.node, ...origin), work = new Carpenter(9750 + k, theme.wood), rows: { heads: Node[]; lamps: Node[] }[] = [];
        for (const s of task.rows) {
            const row = { heads: [] as Node[], lamps: [] as Node[] };
            gantry(work, lineAt(path, s, 0, 0, origin), -half - 0.8, half + 0.8, 4, theme.stone, 7.6);
            for (const lane of [-1, 0, 1]) {
                const head = rig.add('Crusher'), lamp = rig.add('SignalLamp');
                frameOff(work, lineAt(path, s - 1.4, 0, 0, origin), lineAt(path, s + 1.4, 0, 0, origin), lane * LANE - 2.3, lane * LANE + 2.3);
                stand(head, path, s, lane * LANE, PRESS);
                head.setScale(2.2, 1, 1.3);
                stand(lamp, path, s - 1.1, lane * LANE, 8.1);
                lamp.setScale(1.7, 1.7, 1.7);
                row.heads.push(head);
                row.lamps.push(lamp);
            }
            rows.push(row);
            yield;
        }
        yield* rig.build(work, frame);
        const shut = [yield* this.doors(rig, task.start - 0.5, half, 2.6, true), yield* this.doors(rig, task.end + 0.5, half, 2.6, true)], base = rows.map(({ heads }) => heads[0].position.y - PRESS), rings: Node[] = [], bulbs: Node[] = [];
        const posts = this.stations(rig, (node) => {
            rings.push(rig.add('PostRing', node, 0, 0.012, 0));
            rig.add('SensorPost', node, 0, 0, -2.5);
            bulbs.push(rig.add('Bulb', node, 0, 2.5, -2.5));
        });
        return () => {
            const { match, clock, slam, scene: { mine: here } } = this, { mine, work, roster } = match, live = k === mine.done, done = k < mine.done, { state } = work, nodes = posts((node, i) => { const at = work.post(i, task); stand(node, path, at.s, at.d); }), knows = live && here.some((i) => work.holds(i)), signal = live ? work.signal : null, open = done ? 1 : live ? Math.min(1, state.drop * 2) : 0;
            for (const move of shut) move(open);
            rows.forEach(({ heads, lamps }, r) => [-1, 0, 1].forEach((lane, j) => {
                const passed = live && r < state.rows, safe = live && work.safe(task, r) === lane, called = live && r === state.rows && signal === lane, wink = Math.sin(clock * 12) > 0;
                this.paint(lamps[j], done || passed && safe ? this.good : called ? wink || !knows ? knows && !safe ? this.danger : this.good : this.dark : passed ? this.danger : knows ? safe ? this.good : this.danger : this.dark);
                const hit = slam.task === k && slam.row === r && slam.lane === lane && slam.t < SLAM ? slam.t < 0.35 ? 1 : 1 - (slam.t - 0.35) / (SLAM - 0.35) : 0, idle = done ? 0 : 0.5 + 0.5 * Math.sin(clock * 2.6 + r * 1.9 + j * 2.1), { x, z } = heads[j].position;
                heads[j].setPosition(x, base[r] + (PRESS - 0.8 * idle) * (1 - hit), z); // 平常三台都一樣晃，看不出哪條安全
            }));
            nodes.forEach((_, i) => {
                if (roster.indexOf(i) < 0) return;
                const ready = done || live && work.hands[i].post;
                this.paint(rings[i], ready ? this.good : this.waiting);
                this.paint(bulbs[i], ready ? this.good : this.waiting);
            });
        };
    }

    // ---------- 共用安全繩 ----------

    /** 生命繩：全員停上台子，每到一個人亮一盞燈；都到了門才打開。人與人之間的繩子由 RescueVisual 畫。 */
    private *rope(rig: Rig, task: Task, k: number): Generator<void, Step> {
        const { match } = this, { path } = match.course, half = task.wide / 2, theme = this.theme(task), o = path.place(task.start, 0, 0), origin: Vec = [o.x, o.y, o.z], frame = rig.group(rig.node, ...origin), work = new Carpenter(9780 + k, theme.wood), bulbs: Node[] = [], strips: Node[] = [];
        gantry(work, lineAt(path, task.start, 0, 0, origin), -half - 0.8, half + 0.8, 4, theme.stone, 6);
        yield* rig.build(work, frame);
        const move = yield* this.doors(rig, task.start + 0.5, half, 2.4, false);
        for (let i = 0; i < match.carts.length; i++) bulbs.push(rig.add('Bulb'));
        for (const s of [task.start - task.long + 0.6, task.start - 1]) { const strip = rig.add('Bar'); stand(strip, path, s, 0, 0.03, true); strip.setScale(task.wide - 1, 1, 0.5); strips.push(strip); }
        for (const d of [-half + 1.2, half - 1.2]) for (const s of [task.start - 6, task.start - 16]) stand(rig.add('RopePost'), path, s, d);
        let open = -1, folded = 0;
        return (dt) => {
            const { mine, work: w, roster } = this.match, live = k === mine.done, goal = k < mine.done || live && w.tied ? 1 : 0;
            folded = open < 0 ? goal : Math.max(0, Math.min(1, folded + (goal ? dt / 1.4 : -1)));
            open = open < 0 ? goal : Math.max(0, Math.min(1, open + Math.sign(goal - open) * dt / 0.4));
            move(open);
            const size = Math.min(1, (1 - folded) * 3.5); // 門開了，綠燈亮一下就收起來：剛過門就停下來救人時，鏡頭正好和燈一樣高
            bulbs.forEach((bulb, i) => {
                const j = roster.indexOf(i);
                bulb.active = j >= 0 && size > 0;
                if (!bulb.active) return;
                stand(bulb, path, task.start - 0.8, (j - (roster.length - 1) / 2) * 1.7, 5.6);
                bulb.setScale(size, size, size);
                this.paint(bulb, goal || live && w.ready(i) ? this.good : this.waiting);
            });
            for (const strip of strips) this.paint(strip, goal ? this.good : this.waiting);
        };
    }

    // ---------- 兩人短繩 ----------

    /**
     * 短繩的停車區：開進去就和隊友扣上，不用停。門只為過得去的人打開，所以每台電腦看到的是自己的門；
     * 門上的燈是自己這一組：到了幾個人就亮幾盞，扣上就全綠。終點地上的綠條，開過去繩子就解開。
     */
    private *leash(rig: Rig, q: Leash, k: number): Generator<void, Step> {
        const { path } = this.match.course, half = q.wide / 2, theme = THEMES[themeAt(this.match.route.areas.map((a) => a.s), q.from)], o = path.place(q.start, 0, 0), origin: Vec = [o.x, o.y, o.z], frame = rig.group(rig.node, ...origin), work = new Carpenter(9800 + k, theme.wood), at = lineAt(path, q.start, 0, 0, origin);
        gantry(work, at, -half - 0.8, half + 0.8, 4, theme.stone, 6);
        pairSign(work, at, 8);
        yield* rig.build(work, frame);
        const move = yield* this.doors(rig, q.start + 0.5, half, 2.4, false), bulbs = [0, 1, 2].map(() => rig.add('Bulb')), strip = (s: number, wide: number) => { const bar = rig.add('Bar'); stand(bar, path, s, 0, 0.03, true); bar.setScale(wide, 1, 0.5); return bar; };
        const strips = [strip(q.from + 0.6, q.wide - 1), strip(q.start - 1.2, q.wide - 1)];
        this.paint(strip(q.end + 1, RELEASE), this.good);
        for (const d of [-half + 1, half - 1]) stand(rig.add('RopePost'), path, q.start - 2.4, d);
        let open = -1;
        return (dt) => {
            const { match: { tie, crew, carts, spots, roster }, scene: { mine } } = this, driver = (i: number) => (carts[i].role === Role.RIDE ? crew.men[i].host : i), pass = (i: number) => tie.through(i, k);
            const own = mine.map(driver).filter((i) => carts[i].here), goal = own.some(pass) || roster.some((i) => Math.abs(spots[i].s - q.start) < NEARBY && carts[i].role !== Role.RIDE && pass(i)) ? 1 : 0;
            open = open < 0 ? goal : Math.max(0, Math.min(1, open + Math.sign(goal - open) * dt / 0.35));
            move(open);
            const [me] = own, tied = me !== undefined && tie.knots[me].zone === k + 1, rest = tie.rest(k), n = me === undefined ? 0 : tied ? tie.line(me).length : Math.min(rest.length, rest.length === 3 ? 3 : 2), inside = rest.filter((i) => spots[i].s > q.from).length, passed = me !== undefined && spots[me].s > q.start - 0.5;
            bulbs.forEach((bulb, i) => {
                bulb.active = i < n && !passed;
                if (!bulb.active) return;
                stand(bulb, path, q.start - 0.8, (i - (n - 1) / 2) * 1.7, 5.6);
                this.paint(bulb, tied || i < inside ? this.good : this.waiting);
            });
            for (const bar of strips) this.paint(bar, tied || goal ? this.good : this.waiting);
        };
    }

    // ---------- 合力撞牆 ----------

    /** 一塊一塊疊起來的牆：每多一個人撞過就多掉幾塊，湊滿人數整面往前飛散。牆上的燈是還要幾個人。 */
    private *wall(rig: Rig, task: Task, k: number): Generator<void, Step> {
        const { match } = this, block = match.route.blocks.find((b) => b.until === k && b.tall === 5)!, cols = Math.round(block.wide * 2 / BRICK[0]), rows = Math.round(block.tall / BRICK[1]), wide = block.wide * 2 / cols, name = this.theme(task).rock === 3 ? 'IceBrick' : 'Brick', base = rig.group(), dice = new Dice(77 + k), bricks: { node: Node; x: number; y: number; loose: number; fly: Vec }[] = [], bulbs: Node[] = [];
        stand(base, match.course.path, block.s, block.d);
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols + (r % 2); c++) {
                const cut = r % 2 && (c === 0 || c === cols), x = -block.wide + wide * (r % 2 ? cut ? c ? cols - 0.25 : 0.25 : c : c + 0.5), node = rig.add(name, base);
                node.setScale(wide / BRICK[0] * (cut ? 0.5 : 1), 1, 1.05 + dice.next() * 0.12);
                bricks.push({ node, x, y: (r + 0.5) * BRICK[1], loose: dice.next(), fly: [dice.range(-5, 5) + x * 0.3, dice.range(1, 8), -dice.range(5, 15)] });
            }
            yield;
        }
        for (let i = 0; i < 4; i++) bulbs.push(rig.add('Bulb', base));
        let hits = 0, jolt = 0, broken = k < match.mine.done ? FLYING : 0;
        return (dt) => {
            const { mine, work } = this.match, live = k === mine.done, done = k < mine.done, count = live ? work.state.rows : 0, { need } = work;
            if (done) broken += dt;
            if (count !== hits) { hits = count; jolt = 0.35; }
            jolt = Math.max(0, jolt - dt);
            base.active = broken < FLYING;
            if (!base.active) return;
            for (const { node, x, y, loose, fly } of bricks) {
                const t = done ? broken : 0, gone = !done && loose < hits / need * 0.3, shake = jolt ? Math.sin(this.clock * 60 + x) * 0.06 * jolt / 0.35 : 0;
                node.active = !gone;
                node.setPosition(x + fly[0] * t + shake, y + fly[1] * t - 9 * t * t, fly[2] * t + shake);
                node.setRotationFromEuler(t * fly[2] * 24, 0, t * fly[0] * 40);
            }
            bulbs.forEach((bulb, i) => {
                bulb.active = !done && i < need;
                bulb.setPosition((i - (need - 1) / 2) * 1.6, block.tall + 1, 0);
                this.paint(bulb, i < hits ? this.good : this.waiting);
            });
        };
    }
}
