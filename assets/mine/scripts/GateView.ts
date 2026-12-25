import { _decorator, Component, instantiate, Material, Mesh, MeshRenderer, Node, Vec3 } from 'cc';
import { Carpenter, Line, ROPE, ROW, spot, UNDER, Vec } from './Carpenter';
import { erect } from './MeshKit';
import { RopeLine } from './RopeLine';
import { Role } from './sim/Cart';
import { FENCE } from './sim/Course';
import type { Match } from './sim/Match';
import { Point, Spot } from './sim/Path';
import { Job, Task } from './sim/Layout';
import { TUNE } from './sim/Tuning';
import { Phase } from './sim/Work';
const { ccclass, property } = _decorator;

/** 離機關這麼近才顯示 m */
const AHEAD = 175, BEHIND = 115;
/** 吊橋收起來時翹幾度；橋板半寬 */
const RAISED = 64, LEAF = 4.5;
/** 絞盤在工作位前面幾公尺、捲筒中心多高；滑輪在支架上的位置 */
const WINCH = 2.9, DRUM = 1.15, PULLEY = [4.3, 6.75];
/** 渡台的半長、吊鉤離台面多高、支架上的纜繩多高 */
const HALF = 7, HOOK = 7.2, CABLE = 7.95;
/** 渡台上的器材在每個人前面幾公尺；配重左右各能滑多遠 */
const GEAR = 2.45, TRAVEL = 1.6;
/** 失衡時台面傾斜的幅度，要和 Work.carry 相同 */
const LEAN = 0.12;
/** 渡台前後的柵門幾秒升起來 */
const RISE = 0.5;
const DEG = 180 / Math.PI;

/** 一道機關：node 是固定不動的部分，board 是會動的橋板或台面。 */
interface Place { task: Task; job: Job; node: Node; board: Node; down: number; front: Node | null; back: Node | null; doors: number[]; ropes: RopeLine[]; ends: Point[] }
/** 一個人的工作位；渡台的工作位掛在台面底下，跟著台面走。 */
interface Station { node: Node; ring: MeshRenderer; drum: Node | null; pull: Node | null; weight: Node | null; block: Node | null; frame: Node | null; ropes: RopeLine[] }
interface Digger { node: Node; drills: Node[]; lamp: Node; turn: number }
interface Pad { node: Node; cap: Node; down: number }

export interface GateScene {
    /** 每個畫面看著的里程 */
    viewers: number[];
    /** 坐在這台電腦前面的是哪幾位，箭頭指著他們的工作位 */
    mine: number[];
    /** 畫面比規則的最新一步晚幾秒，會動的東西才能和補間過的車對齊 */
    late: number;
    /** 渡台上的車，畫面位置和規則位置差多少；台面要差得一樣多，車子才不會在台上抖 */
    ride: Readonly<Vec3>;
}

/** 平的一塊木板台，從 z = near 往前鋪到 z = far，左右各 half 公尺，兩側有護欄。 */
function flat(work: Carpenter, near: number, far: number, half: number, soft: boolean) {
    const long = near - far, line = (t: number): Line => ({ at: [0, 0, near - long * t], f: [0, 0, -1], r: [1, 0, 0], u: [0, 1, 0] }), rows = Math.round(long / ROW), spans = Math.round(long / 4);
    for (let i = 0; i < rows; i++) work.row(line(i / rows), line((i + 1) / rows), -half, half, -half, half, true, 0.07);
    for (let i = 0; i <= spans; i++) {
        const a = line(i / spans), b = line((i + 1) / spans);
        work.bar(work.frame.wood, spot(a, -half, -0.62), spot(a, half, -0.62), 0.34, 0.3, { up: a.f, col: UNDER });
        for (const d of [-half + FENCE / 2, half - FENCE / 2]) {
            work.post(spot(a, d), a.u, 1.12, a.f);
            if (soft) work.pole(a, d);
            if (i === spans) continue;
            work.bar(work.floor.wood, spot(a, d, -0.37), spot(b, d, -0.37), 0.3, 0.52, { caps: i === 0 || i === spans - 1, col: UNDER });
            work.rail(a, d, b, d, soft, i);
        }
    }
    return line;
}

/**
 * 全員合作的機關與礦坑裡會動的東西：吊橋與絞盤、纜車一樣的渡台、拉繩柱與配重、採礦機、踏板。
 * 全部照規則的狀態擺，不判定任何事。
 */
@ccclass('GateView')
export class GateView extends Component {
    @property({ type: [Material], tooltip: '木頭、鋼、烤漆' })
    materials: Material[] = [];
    @property({ type: Node, tooltip: '現成模型的樣板，和 RoadView 共用' })
    templates: Node = null!;
    @property({ type: Material, tooltip: '工作位的光圈與亮框：還沒做好' })
    waiting: Material = null!;
    @property({ type: Material, tooltip: '工作位的光圈與亮框：做好了' })
    good: Material = null!;

    private match: Match = null!;
    private readonly meshes: Mesh[] = [];
    private places: Place[] = [];
    /** 兩種機關各一組工作位，每個座位一個 */
    private stations: Station[][] = [];
    /** 每一組現在擺給哪一道機關、哪些人 */
    private readonly set = ['', ''];
    private diggers: Digger[] = [];
    private pads: Pad[] = [];
    private arrows: Node[] = [];
    private clock = 0;
    /** 正在移動的台面：中心、方向與傾斜 */
    private raft: { x: number; y: number; z: number; fx: number; fz: number; lean: number } | null = null;
    private readonly spot = new Spot();
    private readonly a = new Vec3();
    private readonly b = new Vec3();

    /** 換一場。 */
    open(match: Match) {
        this.match = match;
        this.set.fill('');
        for (const p of this.places) { p.down = -1; p.doors = []; }
        if (!this.places.length) this.build();
    }

    // ---------- 搭建 ----------

    private copy(name: string, parent: Node, x = 0, y = 0, z = 0) {
        const template = this.templates.getChildByName(name);
        if (!template) throw new Error(`Templates 底下沒有「${name}」`);
        const node = instantiate(template);
        node.setParent(parent);
        node.setPosition(x, y, z);
        return node;
    }

    private group(name: string, parent = this.node) {
        const node = new Node(name);
        node.layer = this.node.layer;
        node.setParent(parent);
        return node;
    }

    /** 一條繩子，分成幾節。 */
    private rope(links: number) {
        const node = this.group('Rope'), line = node.addComponent(RopeLine);
        line.links = Array.from({ length: links }, () => this.copy('Rope', node));
        return line;
    }

    private make(work: Carpenter, parent: Node) {
        for (const _ of erect(parent, work, this.materials, this.meshes));
    }

    /** 把節點放在路上某個地方，-Z 朝著前進的方向。 */
    private stand(node: Node, s: number, d: number, h = 0) {
        const { path } = this.match.course, { yaw } = path.at(s, this.spot), p = path.place(s, d, h);
        node.setPosition(p.x, p.y, p.z);
        node.setRotationFromEuler(0, -yaw * DEG, 0);
    }

    private build() {
        const { route } = this.match;
        this.places = route.tasks.map((task, k) => (task.job === Job.WINCH ? this.buildBridge(task, k) : this.buildRaft(task, k)));
        this.stations = [Job.WINCH, Job.FERRY].map((job) => this.match.carts.map(() => this.buildStation(job)));
        this.diggers = route.sweepers.map(() => {
            const node = this.copy('Sweeper', this.node);
            return { node, drills: ['DrillL', 'DrillR'].map((n) => node.getChildByName(n)!), lamp: node.getChildByName('Lamp')!, turn: 0 };
        });
        this.pads = route.plates.map((p) => {
            const node = this.group('Plate');
            this.stand(node, p.s, p.d);
            this.copy('PlateBase', node);
            return { node, cap: this.copy('PlateCap', node), down: 0 };
        });
        this.arrows = [0, 1].map(() => this.copy('PostArrow', this.node));
    }

    /** 吊橋：鉸鏈在對岸，近端吊在這一頭的支架上。原點在鉸鏈。 */
    private buildBridge(task: Task, k: number): Place {
        const slab = this.match.route.slabs.find((b) => b.after === k && b.s0 === task.to)!, long = slab.s1 - slab.s0, node = this.group('Bridge'), board = this.group('Leaf', node), leaf = new Carpenter(9000 + k), tower = new Carpenter(9100 + k);
        this.stand(node, slab.s1, 0);
        const line = flat(leaf, long, 0, LEAF, false), tip = line(0.27 / long);
        leaf.stripes(spot(tip, -LEAF + 0.05, 0.015), spot(tip, LEAF - 0.05, 0.015), 0.5, 0.06, tip.u, leaf.frame);
        this.make(leaf, board);
        for (const at of tower.arch({ ...tip, at: [0, 0, long + 0.9] }, -LEAF - 1.5, LEAF + 1.5, 3)) this.copy('Lantern', node, ...at);
        this.make(tower, node);
        for (const side of [-1, 1]) this.copy('Pulley', node, side * PULLEY[0], PULLEY[1], long + 0.3);
        return { task, job: Job.WINCH, node, board, down: -1, front: null, back: null, doors: [], ropes: [this.rope(1), this.rope(1)], ends: [] };
    }

    /** 渡台：吊在纜繩上的木台，兩側是軟護欄，前後各有一道會降下去的柵門。原點在台面中心。 */
    private buildRaft(task: Task, k: number): Place {
        const node = this.group('Ferry'), board = this.group('Raft', node), work = new Carpenter(9200 + k), half = task.wide / 2, line = flat(work, HALF, -HALF, half, true), top: Vec = [0, HOOK, 0];
        for (const t of [0, 1]) for (const d of [-half + 0.15, half - 0.15]) work.bar(work.frame.paint, spot(line(t), d, 3.3), top, 0.1, 0.1, { col: ROPE, round: 0.03, caps: false });
        work.bar(work.frame.steel, [0, HOOK - 0.3, 0], [0, HOOK + 0.35, 0], 0.5, 0.34, { up: [0, 0, 1] });
        this.make(work, board);
        this.copy('Pulley', board, 0, HOOK + 0.45, 0);
        const [front, back] = [1, 0].map((t) => {
            const door = this.group('Door', board), w = new Carpenter(9300 + k), at = line(t), side = (i: number): Line => ({ ...at, at: spot({ ...at, at: [0, 0, 0] }, (half - 0.4) * (i / 2 - 1)) });
            door.setPosition(0, 0, at.at[2] + (t ? 0.2 : -0.2));
            for (let i = 0; i <= 4; i++) {
                w.post(side(i).at, at.u, 1.0, at.f);
                if (i) w.rail(side(i - 1), 0, side(i), 0, false, i);
            }
            this.make(w, door);
            return door;
        });
        const ends = [[task.start, -HALF - 0.65], [task.end, HALF + 0.65]].map(([s, off]) => { // 兩岸的支架，纜繩拉在中間
            const tower = this.group('Tower', node), w = new Carpenter(9400 + k);
            this.stand(tower, s + off, 0);
            for (const at of w.arch({ at: [0, 0, 0], f: [0, 0, -1], r: [1, 0, 0], u: [0, 1, 0] }, -half - 0.75, half + 0.75, 3)) this.copy('Lantern', tower, ...at);
            this.make(w, tower);
            return this.match.course.path.place(s + off, 0, CABLE);
        });
        return { task, job: Job.FERRY, node, board, down: -1, front, back, doors: [], ropes: [this.rope(1), this.rope(1)], ends };
    }

    private buildStation(job: Job): Station {
        const node = this.group('Station'), ring = this.copy('PostRing', node, 0, 0.012, 0).getComponent(MeshRenderer)!, none = { drum: null, pull: null, weight: null, block: null, frame: null };
        if (job === Job.WINCH) {
            const winch = this.group('Winch', node);
            winch.setPosition(0, 0, -WINCH);
            winch.setRotationFromEuler(0, 90, 0); // 捲筒的軸橫著，繩子往前拉
            this.copy('WinchBase', winch);
            return { node, ring, ...none, drum: this.copy('WinchDrum', winch, 0, DRUM, 0), ropes: [this.rope(4)] };
        }
        const pull = this.copy('RopePost', node, 0, 0, -GEAR), weight = this.group('Weight', node);
        weight.setPosition(0, 0, -GEAR);
        this.copy('WeightRail', weight);
        return { node, ring, ...none, pull, weight, block: this.copy('WeightBlock', weight, 0, 1.5, 0), frame: this.copy('WeightFrame', weight, 0, 1.5, 0), ropes: [this.rope(3), this.rope(1)] };
    }

    // ---------- 每一幀 ----------

    /** 由 DuoMatch 在擺好車子之後、更新車身之前呼叫。 */
    present({ viewers, mine, late, ride }: GateScene, dt: number) {
        const { match, places } = this, near = (from: number, to = from) => viewers.some((s) => from < s + AHEAD && to > s - BEHIND);
        this.clock += dt;
        this.raft = null;
        places.forEach((p, k) => {
            const on = near(p.task.from, p.task.to + 60);
            p.node.active = on;
            if (!on) { for (const r of p.ropes) r.hide(); return; }
            if (p.job === Job.WINCH) this.showBridge(p, k, dt);
            else this.showRaft(p, k, ride, dt);
        });
        for (const job of [Job.WINCH, Job.FERRY]) this.arrange(job, viewers[0], near);
        this.arrows.forEach((arrow, i) => this.point(arrow, mine[i]));
        match.route.sweepers.forEach((q, k) => {
            const { node, drills, lamp } = this.diggers[k], gang = match.gangs[q.group], digger = this.diggers[k];
            node.active = near(q.s);
            if (!node.active) return;
            const { d, v } = match.sweeper(k), rate = 1 - gang.stop, stopped = rate < 0.1;
            this.stand(node, q.s, d - v * late, Math.sin(this.clock * 47 + k) * 0.012 * rate);
            digger.turn += rate * dt * 620;
            drills.forEach((drill, i) => drill.setRotationFromEuler(digger.turn, i ? 0 : 180, 0));
            const size = stopped ? 1 : 0.8 + 0.5 * Math.max(0, Math.sin(this.clock * 11));
            lamp.setScale(size, 1, size);
            this.paint(lamp.getComponent(MeshRenderer)!, stopped);
        });
        match.route.plates.forEach((p, k) => {
            const pad = this.pads[k];
            pad.node.active = near(p.s);
            if (!pad.node.active) return;
            const down = p.guard >= 0 && match.mine.raised >> p.guard & 1 || match.roster.some((i) => { const c = match.carts[i], at = match.spots[i]; return c.role === Role.DRIVE && c.grounded && Math.hypot(at.s - p.s, at.d - p.d) < TUNE.plateRadius; });
            pad.down += ((down ? 1 : 0) - pad.down) * (1 - Math.exp(-14 * dt));
            pad.cap.setPosition(0, -0.11 * pad.down, 0);
        });
    }

    /** 台面在移動時，(x, z) 下方的台面高度；不在台上就是 null。 */
    floor(x: number, y: number, z: number, distance: number) {
        const { raft } = this;
        if (!raft) return null;
        const dx = x - raft.x, dz = z - raft.z, s = dx * raft.fx + dz * raft.fz, d = dz * raft.fx - dx * raft.fz, top = raft.y - d * raft.lean * LEAN;
        return Math.abs(s) <= HALF && Math.abs(d) <= HALF && top <= y && top >= y - distance ? top : null;
    }

    private world(node: Node, out: Vec3, x: number, y: number, z: number) {
        return Vec3.transformMat4(out, Vec3.set(out, x, y, z), node.worldMatrix);
    }

    private showBridge(p: Place, k: number, dt: number) {
        const { mine, work } = this.match, goal = k < mine.done ? 1 : k === mine.done ? work.state.drop : 0, long = 16;
        p.down = p.down < 0 || goal > p.down ? goal : p.down + (goal - p.down) * (1 - Math.exp(-8 * dt)); // 放下時照規則走，收回去時慢慢升
        p.board.setRotationFromEuler(-RAISED * (1 - p.down), 0, 0);
        p.ropes.forEach((rope, i) => {
            const side = i ? 1 : -1;
            rope.stretch(this.world(p.node, this.a, side * PULLEY[0], PULLEY[1] + 0.3, long), this.world(p.board, this.b, side * (LEAF - 0.2), 0.4, long - 0.3), 0);
        });
    }

    private showRaft(p: Place, k: number, ride: Readonly<Vec3>, dt: number) {
        const { match, spot: at } = this, { mine, work, course } = match, live = k === mine.done, sailing = live && work.carrying, lean = sailing ? work.state.lean : 0;
        if (live) work.deck(p.task, at);
        else course.path.at(k < mine.done ? p.task.end : p.task.start, at);
        const { yaw, fx, fz, y } = at, c = course.path.place(at.s, 0, 0), k0 = sailing ? 1 : 0;
        p.board.setWorldPosition(c.x + ride.x * k0, y + ride.y * k0, c.z + ride.z * k0);
        p.board.setRotationFromEuler(0, -yaw * DEG, -Math.atan(lean * LEAN) * DEG);
        if (sailing) this.raft = { x: c.x + ride.x, y: y + ride.y, z: c.z + ride.z, fx, fz, lean };
        [k >= mine.done, k < mine.done || sailing].forEach((up, i) => {
            const door = i ? p.back! : p.front!, now = p.doors[i] ?? (up ? 1 : 0), next = Math.max(0, Math.min(1, now + (up ? dt : -dt) / RISE));
            p.doors[i] = next;
            door.active = next > 0.02;
            if (door.active) door.setScale(1, next, 1);
        });
        const hook = this.world(p.board, this.a, 0, HOOK + 0.5, 0);
        p.ropes.forEach((rope, i) => rope.stretch(hook, Vec3.copy(this.b, p.ends[i] as Vec3), 0));
    }

    /** 換成亮的或暗的材質；沒變就不動。 */
    private paint(view: MeshRenderer, good: boolean) {
        const m = good ? this.good : this.waiting;
        if (view.sharedMaterials[0] !== m) view.setSharedMaterial(m, 0);
    }

    /** 把這種機關的工作位擺到離玩家最近的那一道；人數變了就重新分配。 */
    private arrange(job: Job, viewer: number, near: (from: number, to?: number) => boolean) {
        const { match, places } = this, { work, mine, roster } = match, list = this.stations[job];
        let k = -1;
        places.forEach((p, i) => { if (p.job === job && near(p.task.from, p.task.to + 60) && (k < 0 || Math.abs(p.task.s - viewer) < Math.abs(places[k].task.s - viewer))) k = i; });
        const key = k < 0 ? '' : `${k}/${roster.join()}`, { task, board } = places[k] ?? {};
        if (key !== this.set[job]) {
            this.set[job] = key;
            list.forEach((q, i) => {
                q.node.active = !!key && roster.indexOf(i) >= 0;
                for (const r of q.ropes) r.hide();
                if (!q.node.active) return;
                if (job === Job.WINCH) {
                    const at = work.post(i, task);
                    this.stand(q.node, at.s, at.d);
                    return;
                }
                const at = work.slot(i), pulls = work.group(i).side < 0 !== task.swap;
                q.node.setParent(board);
                q.node.setPosition(at.d, 0, -at.s);
                q.node.setRotationFromEuler(0, 0, 0);
                q.pull!.active = pulls;
                q.weight!.active = !pulls;
            });
        }
        if (k < 0) return;
        const live = k === mine.done, done = k < mine.done;
        for (const i of roster) {
            const q = list[i], h = work.hands[i], tense = live ? h.tense : 0;
            if (job === Job.WINCH) {
                this.paint(q.ring, done || live && (work.tight(i) || h.post && !match.carts[i].grip && Math.sin(this.clock * 9) > 0));
                q.drum!.setRotationFromEuler(0, 0, -(tense * 50 + places[k].down * 620));
                q.ropes[0].stretch(this.world(q.node, this.a, 0, DRUM + 0.42, -WINCH - 0.1), this.world(places[k].node, this.b, work.group(i).side * PULLEY[0], PULLEY[1] - 0.1, 16.4), (1 - tense) * 1.5, tense > 0.5 ? 0.05 : 0);
                continue;
            }
            const waiting = work.state.phase === Phase.WAIT, pulls = q.pull!.active;
            this.paint(q.ring, done || live && (waiting ? work.ready(i) : pulls ? work.tight(i) : work.framed(i)));
            if (pulls) {
                const post = this.world(q.node, this.a, 0, 2.62, -GEAR + 0.72), cart = match.carts[i];
                q.ropes[0].stretch(post, this.world(q.node, this.b, 0, cart.hasCart ? 0.95 : 1.1, -1.25), (1 - tense) * 0.5, tense > 0.5 ? 0.02 : 0);
                q.ropes[1].stretch(this.world(q.node, this.a, 0, 2.9, -GEAR + 0.2), this.world(board, this.b, 0, HOOK - 0.2, 0), 0);
            } else {
                const x = live ? h.weight * TRAVEL : 0, turning = work.warning >= 0 && Math.sin(this.clock * 16) > 0.2;
                q.block!.setPosition(x, 1.5, 0);
                q.block!.setRotationFromEuler(0, 0, live ? h.drift * -7 : 0);
                q.frame!.setPosition(work.side * TUNE.frameAt * TRAVEL, 1.5, 0.02);
                q.frame!.setScale(work.half * 2 * TRAVEL, 1, 1);
                q.frame!.active = !turning;
                this.paint(q.frame!.getComponent(MeshRenderer)!, live && work.framed(i));
            }
        }
    }

    /** 浮在自己工作位上方的箭頭；到位之後就收起來。 */
    private point(arrow: Node, i: number | undefined) {
        const { match } = this, { work, mine } = match, { task } = work;
        arrow.active = i !== undefined && !!task && this.set[task.job].indexOf(`${mine.done}/`) === 0 && match.carts[i].here && match.carts[i].role !== Role.RIDE && !work.carrying && !work.ready(i) && match.carts[i].at > task.from - 70;
        if (!arrow.active) return;
        const at = this.world(this.stations[task!.job][i!].node, this.a, 0, 2.7 + Math.sin(this.clock * 5) * 0.22, 0);
        arrow.setWorldPosition(at);
        arrow.setRotationFromEuler(0, this.clock * 110, 0);
    }

    onDestroy() {
        for (const mesh of this.meshes) mesh.destroy();
    }
}
