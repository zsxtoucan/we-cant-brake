import { Carpenter, Dice, Line, ROW, spot, Vec } from './Carpenter';
import { Course, FENCE, Look, Prop, Rail, Slab } from './sim/Course';
import { Spot } from './sim/Path';
import { Job, Mark, Route } from './sim/Layout';

/** 一段路幾公尺；畫面一次搭一段 */
export const CHUNK = 24;

/** 擺一個現成的模型：位置相對於這一段路的原點，旋轉是角度。 */
export interface Piece { name: string; at: Vec; turn: Vec; size: Vec }

/** 自己會動的一組木工：左右搖的橋面、踩踏板才升起的護欄。原點在 at，順著 line 的前方。 */
export interface Moving { slab: Slab; line: Line; work: Carpenter }

export interface Chunk {
    index: number;
    /** 原點在世界中的位置 */
    origin: Vec;
    work: Carpenter;
    sways: Moving[];
    guards: Moving[];
    pieces: Piece[];
    /** 燈籠的位置，補光燈放在這附近 */
    lanterns: Vec[];
}

/** 一塊路面的一側。more 是後面接著同一條護欄，柱子由後面那段立。 */
interface Side { slab: Slab; side: -1 | 1; rail: Rail; guard: boolean; more: boolean }

/** 護欄柱子的間距、橋腳的間距與深度 */
const SPAN = 4, LEG = 8, DEEP = 14;
/** 第幾公尺開始換成下一幕的水晶 */
const ACTS = [1200, 2400];
export const CRYSTALS = ['Crystal', 'CrystalPink', 'CrystalGold'];
const ROCKS = ['RockA_Low', 'RockB_Low', 'RockC_Low'];
const SIGNS = { [Mark.RIGHT]: 'SignRight', [Mark.LEFT]: 'SignLeft', [Mark.SLOW]: 'SignSlow', [Mark.JUMP]: 'SignJump', [Mark.MERGE]: 'SignMerge' };
const DEG = 180 / Math.PI;
/** 路朝正前方（-Z）時光束的方向；主光也是這個角度轉半圈 */
export const SUN = 53.13;
/** 沿路每隔幾公尺記一次中心與寬度，找岩石能放的地方用 */
const STEP = 3;

/** 依節點的角度（先 X、再 Z、再 Y）轉一個方向；back 是轉回去。 */
const spin = (v: Vec, turn: Vec, back = false): Vec => {
    let [x, y, z] = v;
    const [cx, sx, cy, sy, cz, sz] = [turn[0], turn[1], turn[2]].reduce<number[]>((o, a) => o.concat(Math.cos(a / DEG), Math.sin(a / DEG) * (back ? -1 : 1)), []);
    const about = { x: () => { [y, z] = [y * cx - z * sx, y * sx + z * cx]; }, y: () => { [z, x] = [z * cy - x * sy, z * sy + x * cy]; }, z: () => { [x, y] = [x * cz - y * sz, x * sz + y * cz]; } };
    for (const axis of back ? (['y', 'z', 'x'] as const) : (['x', 'z', 'y'] as const)) about[axis]();
    return [x, y, z];
};

const lane = (b: Slab, s: number) => { const t = Math.max(0, Math.min(1, (s - b.s0) / (b.s1 - b.s0))); return { l: b.l0 + (b.l1 - b.l0) * t, r: b.r0 + (b.r1 - b.r0) * t, h: b.h0 + (b.h1 - b.h0) * t, slope: (b.h1 - b.h0) / (b.s1 - b.s0) }; };

/**
 * 整條路要怎麼搭：路面、護欄、橋腳、支架照碰撞用的同一份資料產生，所以看到的邊緣就是規則裡的邊緣；
 * 岩壁、水晶、支架的位置由種子決定，每台電腦看到的都一樣。不碰引擎。
 */
export class RoadPlan {
    readonly count: number;
    private readonly slabs: Slab[];
    private readonly sides: Side[] = [];
    private readonly arches: number[] = [];
    private readonly centers: { x: number; z: number; half: number }[] = [];
    private readonly spot = new Spot();

    constructor(private readonly course: Course, private readonly route: Route) {
        this.count = Math.ceil(course.path.length / CHUNK);
        this.slabs = route.slabs.filter((b) => b.look !== Look.LEAF && b.look !== Look.RAFT); // 斷橋與渡台由 GateView 搭
        for (const slab of this.slabs) for (const side of [-1, 1] as const) {
            const own = side < 0 ? slab.left : slab.right, guard = own === Rail.NONE && slab.guard >= 0, rail = guard ? Rail.LOW : own, end = side < 0 ? slab.l1 : slab.r1;
            const more = rail !== Rail.NONE && this.slabs.some((b) => Math.abs(b.s0 - slab.s1) < 0.01 && Math.abs(b.h0 - slab.h1) < 0.01 && Math.abs((side < 0 ? b.l0 : b.r0) - end) < 0.4 && (side < 0 ? b.left : b.right) !== Rail.NONE);
            this.sides.push({ slab, side, rail, guard, more });
        }
        for (let s = 0; s <= course.path.length; s += STEP) {
            const { x, z } = course.path.place(s, 0, 0), [l, r] = this.outer(s);
            this.centers.push({ x, z, half: Math.max(-l, r) });
        }
        const dice = new Dice(41), busy = route.tasks.map((t) => (t.job === Job.WINCH ? [t.to - 15, t.to + 20] : [t.start - 12, t.end + 10]));
        for (let s = 9; s < course.path.length - 20; s += dice.range(19, 27)) {
            const here = this.slabs.filter((b) => b.s0 < s + 3 && b.s1 > s - 3);
            if (here.length && here.every((b) => b.look === Look.DECK && b.s0 < s - 1 && b.s1 > s + 1) && !busy.some(([a, b]) => s > a && s < b) && !route.depots.some((d) => Math.abs(d.s - s) < 5)) this.arches.push(s);
        }
    }

    /** 里程 s 兩側最外面的邊緣；那裡是空隙就用附近的寬度。 */
    outer(s: number): [number, number] {
        let l = Infinity, r = -Infinity;
        for (let far = 0; l > r && far < 60; far += 4) for (const b of this.slabs) {
            if (b.s0 > s + far || b.s1 < s - far) continue;
            const at = lane(b, s);
            l = Math.min(l, at.l);
            r = Math.max(r, at.r);
        }
        return l > r ? [-8, 8] : [l, r];
    }

    /** 一直都在的路面有沒有蓋到這裡。 */
    private covered(s: number, d: number) {
        return this.slabs.some((b) => { if (s < b.s0 || s > b.s1) return false; const { l, r } = lane(b, s); return d >= l && d <= r; });
    }

    /** 里程 s、比路線高 h 的橫線；slope 是路面自己另外的坡度。origin 是原點。 */
    line(s: number, h: number, slope: number, origin: Vec): Line {
        const { path } = this.course, { fx, fz, grade } = path.at(s, this.spot), p = path.place(s, 0, h), g = grade + slope, q = 1 / Math.hypot(1, g);
        return { at: [p.x - origin[0], p.y - origin[1], p.z - origin[2]], f: [fx * q, g * q, fz * q], r: [-fz, 0, fx], u: [-fx * g * q, q, -fz * g * q] };
    }

    /** 路線方向換成節點的角度。 */
    private yaw(s: number) {
        return -this.course.path.at(s, this.spot).yaw * DEG;
    }

    /** 一塊石頭放在 (x, z) 會不會壓到附近的路。 */
    private free(x: number, z: number, s: number, radius: number) {
        const from = Math.max(0, Math.floor((s - 130) / STEP)), to = Math.min(this.centers.length - 1, Math.ceil((s + 130) / STEP));
        for (let i = from; i <= to; i++) { const c = this.centers[i], far = radius + c.half + 1; if ((c.x - x) ** 2 + (c.z - z) ** 2 < far * far) return false; }
        return true;
    }

    /** 搭第 k 段。每搭好一小部分就交還一次，讓畫面可以分好幾幀做完。 */
    *build(k: number): Generator<void, Chunk> {
        const from = k * CHUNK, to = from + CHUNK, start = this.course.path.place(from, 0, 0), origin: Vec = [start.x, start.y, start.z], inside = (s: number) => s >= from && s < to;
        const chunk: Chunk = { index: k, origin, work: new Carpenter(1000 + k), sways: [], guards: [], pieces: [], lanterns: [] }, near = this.slabs.filter((b) => b.s0 < to + 1 && b.s1 > from - 1);
        const moving = new Map<Slab, Moving>();
        for (const b of near) {
            if (b.sway) { // 會搖的橋自己一組，座標相對於這一小段的起點
                const s = Math.max(b.s0, from), line = this.line(s, lane(b, s).h, 0, origin), m: Moving = { slab: b, line, work: new Carpenter(3000 + k) };
                moving.set(b, m);
                chunk.sways.push(m);
            }
            const m = moving.get(b), work = m?.work ?? chunk.work, zero: Vec = m ? [origin[0] + m.line.at[0], origin[1] + m.line.at[1], origin[2] + m.line.at[2]] : origin;
            yield* this.deck(b, work, zero, inside, from);
        }
        for (const side of this.sides) if (near.indexOf(side.slab) >= 0) {
            const m = moving.get(side.slab), zero: Vec = m ? [origin[0] + m.line.at[0], origin[1] + m.line.at[1], origin[2] + m.line.at[2]] : origin;
            this.edge(side, chunk, m?.work ?? chunk.work, zero, inside);
        }
        yield;
        for (const s of this.arches) if (inside(s)) {
            const [l, r] = this.outer(s), line = this.line(s, 0, 0, origin);
            for (const at of chunk.work.arch({ ...line, u: [0, 1, 0] }, l - 0.62, r + 0.62, 3)) {
                chunk.lanterns.push(at);
                chunk.pieces.push({ name: 'Lantern', at, turn: [0, this.yaw(s), 0], size: [1, 1, 1] });
            }
        }
        yield;
        this.furniture(chunk, inside);
        yield;
        this.cave(chunk, from);
        return chunk;
    }

    // ---------- 路面 ----------

    private *deck(b: Slab, work: Carpenter, zero: Vec, inside: (s: number) => boolean, from: number) {
        const len = b.s1 - b.s0, n = Math.max(1, Math.round(len / ROW)), pitch = len / n, bridge = b.look === Look.BRIDGE, first = Math.max(0, Math.floor((from - b.s0) / pitch) - 1);
        let a: Line | null = null, count = 0;
        for (let i = first; i < n; i++) {
            const s = b.s0 + pitch * i;
            if (!inside(s + pitch / 2)) { if (s > from) break; continue; }
            const p = lane(b, s), q = lane(b, s + pitch);
            a ??= this.line(s, p.h, p.slope, zero);
            const next = this.line(s + pitch, q.h, q.slope, zero);
            work.row(a, next, p.l, p.r, q.l, q.r, bridge, bridge ? 0.07 : 0);
            if (b.look === Look.RAMP && b.h1 > b.h0 && b.h1 > 0.5 && i % 3 === 1) for (let d = p.l + 1.6; d < p.r - 1; d += 2.4) work.chevron(a, next, d, 0.8);
            a = next;
            if (++count % 6 === 0) yield;
        }
        for (const [s, back] of [[b.s0, 1], [b.s1, -1]]) { // 懸空的頭尾貼警示條
            const at = lane(b, s), mid = (at.l + at.r) / 2;
            if (!inside(s + back * 0.3) || at.r - at.l < 1 || s < 1 || s > this.course.path.length - 1 || this.covered(s - back * 0.4, mid)) continue;
            const line = this.line(s + back * 0.27, at.h, at.slope, zero);
            work.stripes(spot(line, at.l + 0.05, 0.015), spot(line, at.r - 0.05, 0.015), 0.5, 0.06, line.u);
        }
        for (let s = Math.ceil(Math.max(b.s0 + 1, from) / LEG) * LEG - LEG / 2; s < b.s1 - 0.6; s += LEG) {
            if (s < b.s0 + 0.6 || !inside(s)) continue;
            const at = lane(b, s);
            if (at.r - at.l < 3) continue;
            const line = this.line(s, at.h, 0, zero);
            if (!b.sway) { work.trestle(line, at.l, at.r, DEEP); continue; }
            for (const d of [at.l + 0.12, at.r - 0.12]) work.bar(work.frame.paint, spot(line, d, -0.4), [spot(line, d)[0], spot(line, d)[1] + 17, spot(line, d)[2]], 0.09, 0.09, { up: line.f, col: [1, 0.91, 0.72], round: 0.03, caps: false }); // 會搖的橋是吊著的
            work.bar(work.floor.wood, spot(line, at.l, -0.42), spot(line, at.r, -0.42), 0.36, 0.3, { up: line.f });
        }
    }

    /** 路面一側的護欄、邊條與底下的側樑。 */
    private edge({ slab: b, side, rail, guard, more }: Side, chunk: Chunk, work: Carpenter, zero: Vec, inside: (s: number) => boolean) {
        const len = b.s1 - b.s0, n = Math.max(1, Math.round(len / SPAN)), at = (s: number) => { const p = lane(b, s); return { line: this.line(s, p.h, p.slope, zero), d: (side < 0 ? p.l : p.r) - side * FENCE / 2, gap: p.r - p.l }; };
        for (let i = 0; i < n; i++) {
            const s0 = b.s0 + len * i / n, s1 = b.s0 + len * (i + 1) / n;
            if (!inside((s0 + s1) / 2)) continue;
            const p = at(s0), q = at(s1);
            if (p.gap < 0.3 && q.gap < 0.3) continue;
            work.bar(work.floor.wood, spot(p.line, p.d, -0.37), spot(q.line, q.d, -0.37), 0.3, 0.52, { caps: i === 0 || i === n - 1, col: [0.78, 0.61, 0.5] });
            if (rail === Rail.NONE) {
                const a = spot(p.line, p.d, 0.01), c = spot(q.line, q.d, 0.01);
                if (b.look === Look.BRIDGE) work.trim(a, c, p.line.u); else work.stripes(side < 0 ? c : a, side < 0 ? a : c, 0.34, 0.05, p.line.u);
                continue;
            }
            let target = work, a = p, c = q;
            if (guard) { // 先沉在橋面下，踩了踏板才升起來
                const base = this.line(s0, lane(b, s0).h, 0, chunk.origin), g: Moving = { slab: b, line: base, work: new Carpenter(5000 + i) }, move = (o: typeof p) => ({ ...o, line: { ...o.line, at: [o.line.at[0] - base.at[0], o.line.at[1] - base.at[1], o.line.at[2] - base.at[2]] as Vec } });
                chunk.guards.push(g);
                target = g.work;
                a = move(p);
                c = move(q);
            }
            target.post(spot(a.line, a.d), a.line.u, 1.12, a.line.f);
            if (i === n - 1 && !more) target.post(spot(c.line, c.d), c.line.u, 1.12, c.line.f);
            target.rail(a.line, a.d, c.line, c.d, rail === Rail.SOFT, i);
            if (rail === Rail.SOFT) target.pole(a.line, a.d);
        }
    }

    // ---------- 路上的東西 ----------

    private furniture(chunk: Chunk, inside: (s: number) => boolean) {
        const { course, route } = this, { path } = course, { origin, pieces, work } = chunk;
        const put = (name: string, s: number, d: number, h = 0, turn = 0, size: number | Vec = 1) => { const p = path.place(s, d, h); pieces.push({ name, at: [p.x - origin[0], p.y - origin[1], p.z - origin[2]], turn: [0, this.yaw(s) - turn, 0], size: typeof size === 'number' ? [size, size, size] : size }); };
        for (const b of route.blocks) {
            if (!inside(b.s)) continue;
            if (b.look === Prop.CRATE) put('Crate', b.s, b.d, b.h, b.turn, b.wide * 2);
            else if (b.look === Prop.BARRIER) work.barrier(this.line(b.s, 0, 0, origin), b.d - b.wide, b.d + b.wide);
            else if (b.look === Prop.PILLAR) {
                const k = b.wide * 1.32;
                put(ROCKS[Math.round(b.s) % 3], b.s, b.d, 1.2, b.turn, [k, 6.2, k]);
                put(CRYSTALS[this.act(b.s)], b.s + 0.2, b.d + b.wide * 0.55, 3.2, b.turn, 0.9);
            }
        }
        for (const [i, { s }] of route.stops.entries()) if (inside(s) && !route.tasks.some((t) => t.stop === i)) put('CheckRing', s, 0, 0.012);
        for (const { s, d, mark } of route.signs) if (inside(s)) put(SIGNS[mark], s, d, 0, Math.sign(d) * -10);
        for (const { s, d } of route.depots) if (inside(s)) {
            const side = Math.sign(d), edge = this.outer(s)[side < 0 ? 0 : 1];
            put('DepotRing', s, d, 0.012);
            put('Depot', s, edge + side * 1.5, 0, side * 90);
        }
        for (const q of route.sweepers) if (inside(q.s)) { // 採礦機的軌道與危險範圍
            const reach = q.reach + q.wide;
            for (const ds of [-0.62, 0.62]) { const line = this.line(q.s + ds, 0, 0, origin); work.bar(work.floor.steel, spot(line, -reach, 0.03), spot(line, reach, 0.03), 0.16, 0.1, { col: [0.44, 0.5, 0.62], round: 0.03 }); }
            for (const ds of [-q.long - 0.75, q.long + 0.75]) { const line = this.line(q.s + ds, 0, 0, origin); work.stripes(spot(line, -reach, 0.012), spot(line, reach, 0.012), 0.32, 0.04, line.u); }
        }
        for (const { from, to } of route.nets) {
            if (!inside(from)) continue;
            const [l, r] = this.outer(from), lines: Line[] = [];
            for (let s = from + 0.4; s < to; s += 1.4) lines.push(this.line(s, 0, 0, origin));
            work.net(lines, Math.max(-l, r) + 2.5, -3.1);
        }
        if (inside(0)) this.end(work, this.line(0.2, 0, 0, origin), 0.2);
        if (inside(path.length - 0.2)) this.end(work, this.line(path.length - 0.2, 0, 0, origin), path.length - 0.2);
        const goal = route.stops[route.stops.length - 1].s;
        if (inside(goal + 4)) put('Finish', goal + 4, 0);
    }

    /** 路的盡頭：橫一道護欄。 */
    private end(work: Carpenter, line: Line, s: number) {
        const [l, r] = this.outer(s), n = Math.round((r - l) / SPAN), at = (i: number) => l + 0.15 + (r - l - 0.3) * i / n, side = (i: number): Line => ({ ...line, at: spot(line, at(i)) });
        for (let i = 0; i <= n; i++) {
            work.post(side(i).at, line.u, 1.12, line.f);
            if (i) work.rail(side(i - 1), 0, side(i), 0, true, i);
        }
    }

    private act(s: number) {
        return ACTS.filter((a) => s >= a).length;
    }

    // ---------- 礦洞 ----------

    /** 兩側的岩壁、頭頂的岩頂、水晶與光束。每一塊都先確定不會壓到路。 */
    private cave(chunk: Chunk, from: number) {
        const { origin, pieces } = chunk, dice = new Dice(7000 + chunk.index * 13), { path } = this.course, crystal = CRYSTALS[this.act(from + CHUNK / 2)], last = path.length;
        const put = (name: string, s: number, d: number, h: number, size: Vec, turn: Vec, radius: number): Piece | null => {
            const p = path.place(s, d, h), piece: Piece = { name, at: [p.x - origin[0], p.y - origin[1], p.z - origin[2]], turn, size };
            if (radius && !this.free(p.x, p.z, s, radius)) return null;
            pieces.push(piece);
            return piece;
        };
        const rock = (s: number, d: number, h: number, size: Vec, radius = Math.max(size[0], size[2]) * 0.86) => put(ROCKS[Math.floor(dice.next() * 3)], s, d, h, size, [dice.range(-22, 22), dice.range(0, 360), dice.range(-22, 22)], radius);
        /** 從岩石表面長出一叢水晶：從岩石中心往（路的右方、上方、前方）的方向找表面，底部埋在石頭裡。 */
        const grow = (stone: Piece | null, s: number, right: number, up: number, ahead: number, k: number, low = true) => {
            if (!stone) return;
            const { fx, fz, rx, rz } = path.at(s, this.spot), far = Math.hypot(right, up, ahead), way: Vec = [(rx * right + fx * ahead) / far, up / far, (rz * right + fz * ahead) / far], w = spin(way, stone.turn, true), { size, at } = stone;
            const t = 0.58 / Math.hypot(w[0] / size[0], w[1] / size[1], w[2] / size[2]), out = spin([w[0] / size[0] ** 2, w[1] / size[1] ** 2, w[2] / size[2] ** 2], stone.turn), l = Math.hypot(out[0], out[1], out[2]), n: Vec = [out[0] / l, out[1] / l, out[2] / l], base: Vec = [at[0] + way[0] * t, at[1] + way[1] * t, at[2] + way[2] * t];
            if (low && !this.free(base[0] + n[0] * k * 2 + origin[0], base[2] + n[2] * k * 2 + origin[2], s, 0.4)) return; // 尖端不能伸到路上
            pieces.push({ name: crystal, at: base, turn: [0, Math.atan2(n[2], -n[0]) * DEG, Math.acos(Math.max(-1, Math.min(1, n[1]))) * DEG], size: [k, k, k] });
        };
        for (let i = 0; i < 3; i++) for (const side of [-1, 1]) {
            const s = from + (i + 0.5) * CHUNK / 3 + dice.range(-1.5, 1.5), edge = this.outer(s)[side < 0 ? 0 : 1], tall = side < 0 ? dice.range(9, 12.5) : dice.range(11, 16);
            const h = side < 0 ? dice.range(-3, 0) : dice.range(0, 3.5), wall = rock(s, edge + side * dice.range(9.3, 11.5), h, [dice.range(6, 8), tall, dice.range(6, 8)]);
            const stone = rock(s + dice.range(-2, 2), edge + side * dice.range(3.2, 4.4), dice.range(-3.4, -2.3), [dice.range(2.2, 3.2), dice.range(2.3, 3.3), dice.range(2.3, 3.2)]);
            if (dice.next() < 0.8) grow(stone, s, -side * dice.range(0.1, 0.6), 1, dice.range(-0.7, 0.7), dice.range(1.5, 2.3));
            if (dice.next() < 0.55) grow(wall, s, -side * 7, dice.range(2.6, 6.5) - h, dice.range(-3.5, 3.5), dice.range(2.7, 3.7));
        }
        for (let i = 0; i < 2; i++) if (dice.next() < 0.62) {
            const s = from + dice.range(0, CHUNK), roof = rock(s, dice.range(-9, 15), dice.range(17.5, 22), [dice.range(11, 15), dice.range(4.5, 6.5), dice.range(10, 13)], 0);
            if (dice.next() < 0.6) grow(roof, s, dice.range(-1.4, 1.4), -1, dice.range(-1.2, 1.2), dice.range(2.4, 3.4), false);
        }
        if (chunk.index % 2) for (const [dx, dz, w, len] of [[-20, 0, 7.5, 34], [-23, 10, 5, 32]]) { // 洞口的光束；主光跟著路轉，光束也要
            const s = from + CHUNK / 2 - dz, p = path.place(s, dx, 22);
            pieces.push({ name: 'Shaft', at: [p.x - origin[0], p.y - origin[1], p.z - origin[2]], turn: [54, SUN + this.yaw(s), 0], size: [w, len, w] });
        }
        if (chunk.index === 0) for (let i = -3; i <= 3; i++) { rock(-7 - dice.range(0, 3), i * 6, dice.range(-1, 2), [dice.range(4.5, 6), dice.range(8, 12), dice.range(4.5, 6)], 0); }
        if (from + CHUNK >= last) for (let i = -3; i <= 3; i++) if (i) rock(last + 8 + dice.range(0, 3), i * 6.5, dice.range(-1, 2), [dice.range(4.5, 6), dice.range(9, 13), dice.range(4.5, 6)], 0);
        if (from + CHUNK >= last) { const p = path.place(last + 9, 0, -0.4); pieces.push({ name: 'TunnelGate', at: [p.x - origin[0], p.y - origin[1], p.z - origin[2]], turn: [0, this.yaw(last - 1), 0], size: [1, 1, 1] }); }
    }
}
