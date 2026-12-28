import { bed, deathFrame, deathPlate } from './Blades';
import { BOARDS, Carpenter, Coat, Dice, Floor, Line, PLANKS, spot, STEEL, Vec } from './Carpenter';
import { decorate } from './Decor';
import { divider, frameOff, gantry, lampPost, lintel, mileSign, ribbon, vault } from './Mason';
import { Course, FENCE, Look, Prop, Rail, Slab } from './sim/Course';
import { Path, Spot } from './sim/Path';
import { Arm, Blast, Current, deadly, Flow, Harm, Job, Mark, ropeOf, Route, thorny } from './sim/Layout';
import { TUNE } from './sim/Tuning';
import { Frame, ICY, Theme, themeAt, THEMES } from './Themes';

/** 一段路幾公尺；畫面一次搭一段 */
export const CHUNK = 24;

/** 擺一個現成的模型：位置相對於這一段路的原點，旋轉是角度。 */
export interface Piece { name: string; at: Vec; turn: Vec; size: Vec }

/** 會動的路面與護欄怎麼動：左右搖或歪、踩踏板才升起、左右漂、通電才伸出來、一塊一塊崩落、通電才亮的加速地板。 */
export enum Motion { SWAY, GUARD, FLOE, POWER, FALL, BOOST }

/** 自己會動的一組木工。原點在 line；group 是第幾組線路（護欄是第幾座、崩落是第幾段），s 是從哪個里程開始、long 是多長。 */
export interface Moving { kind: Motion; slab: Slab | null; group: number; s: number; long: number; line: Line; work: Carpenter }

export interface Chunk {
    index: number;
    /** 原點在世界中的位置 */
    origin: Vec;
    work: Carpenter;
    movers: Moving[];
    pieces: Piece[];
    /** 燈籠的位置，補光燈放在這附近 */
    lanterns: Vec[];
}

/** 一塊路面的一側。more 是後面接著同一條護欄，柱子由後面那段立。 */
interface Side { side: -1 | 1; rail: Rail; guard: boolean; more: boolean }

/** 護欄柱子的間距、橋腳的間距與深度 */
const SPAN = 4, LEG = 8, DEEP = 26;
/** 沿路每幾公尺一格，記下附近的路面 */
const CELL = 12;
const SIGNS = { [Mark.RIGHT]: 'SignRight', [Mark.LEFT]: 'SignLeft', [Mark.SLOW]: 'SignSlow', [Mark.JUMP]: 'SignJump', [Mark.MERGE]: 'SignMerge' };
const DEG = 180 / Math.PI, HERE = new Spot();
/** 沿路每隔幾公尺記一次中心與寬度，找岩石能放的地方用 */
const STEP = 3;
/** 貼圖一格是水流走幾秒的距離：流得越快，花紋拉得越長 */
const BEAT = 0.5;
const FLOWS = { [Flow.STREAM]: Coat.STREAM, [Flow.BELT]: Coat.BELT, [Flow.BOOST]: Coat.BOOST, [Flow.MAGNET]: Coat.MAGNET };

const lane = (b: Slab, s: number) => { const t = Math.max(0, Math.min(1, (s - b.s0) / (b.s1 - b.s0))); return { l: b.l0 + (b.l1 - b.l0) * t, r: b.r0 + (b.r1 - b.r0) * t, h: b.h0 + (b.h1 - b.h0) * t, slope: (b.h1 - b.h0) / (b.s1 - b.s0) }; };

/** 里程 s、比路線高 h 的橫線；slope 是路面自己另外的坡度。origin 是原點。 */
export function lineAt(path: Path, s: number, h: number, slope: number, origin: Vec): Line {
    const { fx, fz, grade } = path.at(s, HERE), p = path.place(s, 0, h), g = grade + slope, q = 1 / Math.hypot(1, g);
    return { at: [p.x - origin[0], p.y - origin[1], p.z - origin[2]], f: [fx * q, g * q, fz * q], r: [-fz, 0, fx], u: [-fx * g * q, q, -fz * g * q] };
}

/**
 * 整條路要怎麼搭：路面、護欄、橋腳、支架照碰撞用的同一份資料產生，所以看到的邊緣就是規則裡的邊緣；
 * 岩壁、佈景的位置由種子決定，每台電腦看到的都一樣。每一區的材料與顏色在 Themes，路旁的佈景在 Decor。不碰引擎。
 */
export class RoadPlan {
    readonly count: number;
    private readonly slabs: Slab[];
    private readonly cells: Slab[][] = [];
    private readonly arches: number[] = [];
    /** 橫在頭頂上的東西：在哪裡、底下有多高 */
    private readonly bars: { s: number; h: number }[] = [];
    private readonly centers: { x: number; z: number; half: number }[] = [];
    private readonly spot = new Spot();

    constructor(private readonly course: Course, readonly route: Route) {
        this.count = Math.ceil(course.path.length / CHUNK);
        this.slabs = route.slabs.filter((b) => b.look !== Look.LEAF && b.look !== Look.RAFT); // 斷橋與渡台由 GateView 搭
        for (const b of this.slabs) for (let k = Math.max(0, Math.floor((b.s0 - 1) / CELL)); k <= Math.floor((b.s1 + 1) / CELL); k++) (this.cells[k] ??= []).push(b);
        for (let s = 0; s <= course.path.length; s += STEP) {
            const { x, z } = course.path.place(s, 0, 0), [l, r] = this.outer(s);
            this.centers.push({ x, z, half: Math.max(-l, r) });
        }
        const dice = new Dice(41), busy = [...route.holes.map((q) => [q.s0 - 1.5, q.s1 + 1.5]), ...route.tasks.map((t) => (t.job === Job.WINCH ? [t.to - 15, t.to + 20] : t.job === Job.FERRY ? [t.start - 12, t.end + 10] : [t.start - 4, t.end + 4])), ...route.sweepers.map((q) => [q.s - 4, q.s + 4]), ...route.blasts.filter((q) => q.kind === Harm.CRUSHER || q.kind === Harm.ICICLE).map((q) => [q.s - 4, q.s + 4]), ...route.duos.map((q) => [q.s - 3, q.s + 30]), ...route.leashes.map((q) => [q.from - 4, q.start + 4])];
        for (let s = 9; s < course.path.length - 20; s += dice.range(19, 27)) {
            const here = this.near(s).filter((b) => b.s0 < s + 3 && b.s1 > s - 3);
            if (here.length && here.every((b) => b.look === Look.DECK && Math.max(b.h0, b.h1) < 1 && b.s0 < s - 1 && b.s1 > s + 1 && b.fall < 0) && !busy.some(([a, b]) => s > a && s < b) && !route.depots.some((d) => Math.abs(d.s - s) < 5)) this.arches.push(s);
        }
        for (const s of this.arches) {
            const { frame } = this.theme(s), [l, r] = this.outer(s);
            if (frame !== Frame.POST) this.bars.push({ s, h: frame === Frame.VAULT ? 4 + Math.min(6.2, (r - l + 1.8) * 0.275) : 7 });
        }
        for (const { s, d } of route.signs) if (Math.abs(d) <= 3) this.bars.push({ s, h: 4.7 });
        for (const { s, kind } of route.blasts) if (kind === Harm.CRUSHER || kind === Harm.ICICLE) this.bars.push({ s, h: 5.4 });
        for (const { start } of route.leashes) this.bars.push({ s: start, h: 5.8 });
        for (const { job, start, end, rows } of route.tasks) for (const s of job === Job.RELAY ? [start, end] : job === Job.ROPE ? [start] : job === Job.SCOUT ? rows : []) this.bars.push({ s, h: job === Job.ROPE ? 5.8 : job === Job.RELAY ? 5.4 : 5 });
    }

    /** 從里程 s 往前 ahead 公尺，頭頂上最低有多高；什麼都沒有是 Infinity。 */
    headroom(s: number, ahead: number) {
        return this.bars.reduce((low, b) => (b.s > s - 1.2 && b.s < s + ahead ? Math.min(low, b.h) : low), Infinity);
    }

    /** 里程 s 附近的路面。 */
    private near(s: number) {
        return this.cells[Math.max(0, Math.floor(s / CELL))] ?? [];
    }

    theme(s: number): Theme {
        return THEMES[themeAt(this.route.areas, s)];
    }

    /** 里程 s 兩側最外面的邊緣；那裡是空隙就用附近的寬度。 */
    outer(s: number): [number, number] {
        let l = Infinity, r = -Infinity;
        for (let far = 0; l > r && far < 60; far += 4) for (let k = Math.floor((s - far) / CELL); k <= Math.floor((s + far) / CELL); k++) for (const b of this.cells[k] ?? []) {
            if (b.s0 > s + far || b.s1 < s - far) continue;
            const at = lane(b, s);
            l = Math.min(l, at.l);
            r = Math.max(r, at.r);
        }
        for (const q of this.route.holes) if (s > q.s0 && s < q.s1 && q.l < r + 8 && q.r > l - 8) { l = Math.min(l, q.l); r = Math.max(r, q.r); } // 路邊破了洞，還是照原本的邊緣算
        return l > r ? [-8, 8] : [l, r];
    }

    /** 一直都在的路面有沒有蓋到這裡。 */
    private covered(s: number, d: number) {
        return this.near(s).some((b) => { if (s < b.s0 || s > b.s1) return false; const { l, r } = lane(b, s); return d >= l && d <= r; });
    }

    /** 里程 s 的正中央是不會動的一般路面。 */
    solid(s: number) {
        return this.near(s).some((b) => s > b.s0 && s < b.s1 && b.look === Look.DECK && b.fall < 0 && b.power < 0);
    }

    line(s: number, h: number, slope: number, origin: Vec) {
        return lineAt(this.course.path, s, h, slope, origin);
    }

    /** 路線方向與坡度換成節點的角度。 */
    yaw(s: number) {
        return -this.course.path.at(s, this.spot).yaw * DEG;
    }

    pitch(s: number) {
        return Math.atan(this.course.path.at(s, this.spot).grade) * DEG;
    }

    /** 一塊石頭放在 (x, z) 會不會壓到附近的路。 */
    free(x: number, z: number, s: number, radius: number) {
        const from = Math.max(0, Math.floor((s - 130) / STEP)), to = Math.min(this.centers.length - 1, Math.ceil((s + 130) / STEP));
        for (let i = from; i <= to; i++) { const c = this.centers[i], far = radius + c.half + 1; if ((c.x - x) ** 2 + (c.z - z) ** 2 < far * far) return false; }
        return true;
    }

    /** 搭第 k 段。每搭好一小部分就交還一次，讓畫面可以分好幾幀做完。 */
    *build(k: number): Generator<void, Chunk> {
        const from = k * CHUNK, to = from + CHUNK, start = this.course.path.place(from, 0, 0), origin: Vec = [start.x, start.y, start.z], inside = (s: number) => s >= from && s < to, theme = this.theme(from + CHUNK / 2);
        const chunk: Chunk = { index: k, origin, work: new Carpenter(1000 + k, theme.wood), movers: [], pieces: [], lanterns: [] };
        for (const b of this.slabs) {
            if (b.s0 >= to + 1 || b.s1 <= from - 1) continue;
            const pick = this.pick(b, chunk, theme, from);
            yield* this.deck(b, pick, inside, from, theme);
            this.edges(b, pick, chunk, inside, theme);
        }
        yield;
        for (const s of this.arches) if (inside(s)) this.arch(chunk, s, theme);
        yield;
        this.furniture(chunk, inside, theme);
        this.hops(chunk, inside);
        yield;
        yield* this.hazards(chunk, inside, theme);
        yield* decorate(this, this.course.path, this.route, chunk, from, themeAt(this.route.areas, from + CHUNK / 2));
        return chunk;
    }

    /** 新的一組會動的東西，原點在里程 s。 */
    private mover(chunk: Chunk, kind: Motion, s: number, h: number, slab: Slab | null, group: number, theme: Theme, long = 0): Moving {
        const m: Moving = { kind, slab, group, s, long, line: this.line(s, h, 0, chunk.origin), work: new Carpenter(3000 + Math.round(s * 7), theme.wood) };
        chunk.movers.push(m);
        return m;
    }

    /** 這塊路面在里程 s 的部分要蓋在哪一組木工上：不會動的就是整段的木工；會崩的路每 4 公尺一塊。 */
    private pick(b: Slab, chunk: Chunk, theme: Theme, from: number) {
        const still = { work: chunk.work, zero: chunk.origin }, zero = ({ line: { at }, work }: Moving) => ({ work, zero: [chunk.origin[0] + at[0], chunk.origin[1] + at[1], chunk.origin[2] + at[2]] as Vec });
        if (b.fall >= 0) {
            const n = Math.max(1, Math.round((b.s1 - b.s0) / SPAN)), long = (b.s1 - b.s0) / n, slices: { work: Carpenter; zero: Vec }[] = [];
            return (s: number) => { const i = Math.max(0, Math.min(n - 1, Math.floor((s - b.s0) / long))), at = b.s0 + long * i; return slices[i] ??= zero(this.mover(chunk, Motion.FALL, at, lane(b, at).h, b, b.fall, theme, long)); };
        }
        const kind = b.reach ? Motion.FLOE : b.power >= 0 ? Motion.POWER : b.sway || b.lean >= 0 ? Motion.SWAY : -1;
        if (kind === -1) return () => still;
        let one: { work: Carpenter; zero: Vec } | null = null;
        return () => one ??= zero(this.mover(chunk, kind, Math.max(b.s0, from), lane(b, Math.max(b.s0, from)).h, b, b.power, theme));
    }

    // ---------- 路面 ----------

    private style(b: Slab, theme: Theme): Floor {
        if (b.ice > 0) return ICY;
        return b.look === Look.DECK || b.look === Look.RAMP || b.look === Look.STEP ? theme.deck ?? PLANKS : theme.bridge ?? BOARDS;
    }

    private *deck(b: Slab, pick: ReturnType<RoadPlan['pick']>, inside: (s: number) => boolean, from: number, theme: Theme) {
        const style = this.style(b, theme), len = b.s1 - b.s0, n = Math.max(1, Math.round(len / style.row)), pitch = len / n, first = Math.max(0, Math.floor((from - b.s0) / pitch) - 1), pale = theme.frame === Frame.POST && b.look === Look.BRIDGE;
        let a: Line | null = null, was: Carpenter | null = null, count = 0;
        for (let i = first; i < n; i++) {
            const s = b.s0 + pitch * i;
            if (!inside(s + pitch / 2)) { if (s > from) break; continue; }
            const p = lane(b, s), q = lane(b, s + pitch), { work, zero } = pick(s + pitch / 2);
            if (work !== was) { a = null; was = work; }
            a ??= this.line(s, p.h, p.slope, zero);
            const next = this.line(s + pitch, q.h, q.slope, zero);
            work.row(a, next, p.l, p.r, q.l, q.r, style);
            if (b.look === Look.RAMP && b.h1 > b.h0 && b.h1 > 0.5 && i % 3 === 1) for (let d = p.l + 1.6; d < p.r - 1; d += 2.4) work.chevron(a, next, d, 0.8);
            a = next;
            if (++count % 6 === 0) yield;
        }
        for (const [s, back] of [[b.s0, 1], [b.s1, -1]]) { // 懸空的頭尾貼警示條
            const at = lane(b, s), open: [number, number][] = [];
            if (!inside(s + back * 0.3) || at.r - at.l < 1 || s < 1 || s > this.course.path.length - 1) continue;
            for (let d = at.l + 0.25; d < at.r; d += 0.5) if (b.reach || !this.covered(s - back * 0.4, d)) { const last = open[open.length - 1]; if (last && last[1] > d - 0.6) last[1] = d; else open.push([d, d]); } // 只貼前面沒有路的那幾截
            if (!open.length) continue;
            const { work, zero } = pick(s + back * 0.3), line = this.line(s + back * 0.27, at.h, at.slope, zero);
            for (const [l, r] of open) if (r - l > 0.6) work.stripes(spot(line, l - 0.2, 0.015), spot(line, r + 0.2, 0.015), 0.5, 0.06, line.u);
        }
        if (b.look === Look.STEP) this.riser(b, pick, inside);
        if (b.reach) { this.floe(b, pick(b.s0), style); return; }
        for (let s = Math.ceil(Math.max(b.s0 + 1, from) / LEG) * LEG - LEG / 2; s < b.s1 - 0.6; s += LEG) {
            if (s < b.s0 + 0.6 || !inside(s)) continue;
            const at = lane(b, s);
            if (at.r - at.l < 3) continue;
            const { work, zero } = pick(s), line = this.line(s, at.h, 0, zero);
            if (this.route.wells.some((w) => s > w.slope - 13 && s < w.end + 13 && at.l < 1 - w.half && at.r > w.half - 1)) { // 橋下有人要吊著、鏡頭在橋板下面：中間空出來，支架只撐兩側
                if (at.r - at.l > 14) for (const [l, r] of [[at.l, at.l + 4.5], [at.r - 4.5, at.r]]) work.trestle(line, l, r, DEEP);
                continue;
            }
            if (!b.sway && !pale) {
                const deep = theme.pool ? theme.pool.deep + 1.5 : DEEP; // 支架一路伸到谷底，看不到腳
                if (style.coat === Coat.STEEL) work.trestle(line, at.l, at.r, deep, work.floor.steel, [0.44, 0.5, 0.64]);
                else if (theme.frame === Frame.VAULT) work.trestle(line, at.l, at.r, deep, work.floor.stone, [theme.stone[0] * 0.8, theme.stone[1] * 0.8, theme.stone[2] * 0.8]);
                else work.trestle(line, at.l, at.r, theme.frame === Frame.POST ? 7 : deep);
                continue;
            }
            for (const d of [at.l + 0.12, at.r - 0.12]) work.bar(work.frame.paint, spot(line, d, -0.4), [spot(line, d)[0], spot(line, d)[1] + 17, spot(line, d)[2]], 0.09, 0.09, { up: line.f, col: [1, 0.91, 0.72], round: 0.03, caps: false }); // 會搖的橋、深淵裡的橋是吊著的
            work.bar(work.floor.wood, spot(line, at.l, -0.42), spot(line, at.r, -0.42), 0.36, 0.3, { up: line.f });
        }
    }

    /** 台階立起來的那一面釘滿警示斜紋，遠遠就看得出有多高；往下的那一面，邊緣也貼一條。 */
    private riser(b: Slab, pick: ReturnType<RoadPlan['pick']>, inside: (s: number) => boolean) {
        for (const [s, back, high] of [[b.s0, 1, b.h0], [b.s1, -1, b.h1]]) {
            if (high < 0.3 || !inside(s + back * 0.3)) continue;
            const at = lane(b, s), { work, zero } = pick(s + back * 0.3), face = this.line(s - back * 0.02, at.h, 0, zero), edge = this.line(s + back * 0.27, at.h, at.slope, zero), out: Vec = [-back * face.f[0], 0, -back * face.f[2]];
            const [p, q] = back > 0 ? [at.r - 0.05, at.l + 0.05] : [at.l + 0.05, at.r - 0.05];
            work.stripes(spot(face, p, -high / 2 - 0.02), spot(face, q, -high / 2 - 0.02), high - 0.06, 0.1, out);
            if (back < 0) work.stripes(spot(edge, at.l + 0.05, 0.015), spot(edge, at.r - 0.05, 0.015), 0.5, 0.06, edge.u);
        }
    }

    /** 要跳的地方前面，地上漆兩排往前的箭頭。 */
    private hops({ work, origin }: Chunk, inside: (s: number) => boolean) {
        for (const { s, l, r } of this.route.hops) for (const back of [2, 4.4]) {
            const from = s - back, b = this.near(from).find((q) => { const at = lane(q, from), mid = (l + r) / 2; return q.s0 < from - 0.5 && q.s1 > from && mid > at.l && mid < at.r; });
            if (!b || !inside(from) || b.reach || b.fall >= 0 || b.sway || b.power >= 0) continue; // 會動的路面不漆，箭頭才不會浮在半空
            const at = lane(b, from), wide = Math.min(r, at.r) - Math.max(l, at.l) - 1.4, n = Math.max(1, Math.floor(wide / 2.6)), mid = (Math.min(r, at.r) + Math.max(l, at.l)) / 2;
            const near = this.line(from - 0.5, lane(b, from - 0.5).h + 0.012, at.slope, origin), far = this.line(from + 0.4, lane(b, from + 0.4).h + 0.012, at.slope, origin);
            for (let i = 0; i < n; i++) work.chevron(near, far, mid + (i - (n - 1) / 2) * 2.6, 0.85);
        }
    }

    /** 浮台底下：冰塊是厚厚一塊冰，水上的是浮筒。 */
    private floe(b: Slab, { work, zero }: { work: Carpenter; zero: Vec }, style: Floor) {
        const at = (s: number) => this.line(s, 0, 0, zero);
        if (style.coat === Coat.ICE) {
            const g = work.floor.of(Coat.ICE), a = at(b.s0 + 0.5), c = at(b.s1 - 0.5);
            for (const [d, wide, deep, k] of [[b.l0 + 0.8, 1.4, 1.3, 0.92], [b.r0 - 0.8, 1.4, 1.3, 0.92], [(b.l0 + b.r0) / 2, b.r0 - b.l0 - 2.6, 1.9, 0.8]]) work.bar(g, spot(a, d, -0.22 - deep / 2), spot(c, d, -0.22 - deep / 2), wide, deep, { col: [0.5 * k, 0.82 * k, 1 * k], round: 0.3 });
            return;
        }
        for (let s = b.s0 + 1.6; s < b.s1; s += 3.6) for (const d of [b.l0 + 0.9, b.r0 - 0.9]) { const p = at(s); work.bar(work.floor.paint, spot(p, d - 0.9, -0.75), spot(p, d + 0.9, -0.75), 1, 1, { up: p.f, col: [0.96, 0.56, 0.18], round: 0.36 }); }
        for (const d of [b.l0 + 0.9, b.r0 - 0.9]) work.bar(work.floor.wood, spot(at(b.s0 + 0.2), d, -0.3), spot(at(b.s1 - 0.2), d, -0.3), 0.3, 0.24);
    }

    /** 路面兩側的護欄、邊條與底下的側樑。 */
    private edges(b: Slab, pick: ReturnType<RoadPlan['pick']>, chunk: Chunk, inside: (s: number) => boolean, theme: Theme) {
        for (const side of [-1, 1] as const) {
            const own = side < 0 ? b.left : b.right, guard = own === Rail.NONE && b.guard >= 0, rail = guard ? Rail.LOW : own, end = side < 0 ? b.l1 : b.r1;
            const more = rail !== Rail.NONE && this.near(b.s1).some((q) => Math.abs(q.s0 - b.s1) < 0.01 && Math.abs(q.h0 - b.h1) < 0.01 && Math.abs((side < 0 ? q.l0 : q.r0) - end) < 0.4 && (side < 0 ? q.left : q.right) !== Rail.NONE);
            this.edge(b, { side, rail, guard, more }, pick, chunk, inside, theme);
        }
    }

    private edge(b: Slab, { side, rail, guard, more }: Side, pick: ReturnType<RoadPlan['pick']>, chunk: Chunk, inside: (s: number) => boolean, theme: Theme) {
        const len = b.s1 - b.s0, n = Math.max(1, Math.round(len / SPAN)), { coat, tone } = this.style(b, theme), wooden = coat === Coat.WOOD;
        for (let i = 0; i < n; i++) {
            const s0 = b.s0 + len * i / n, s1 = b.s0 + len * (i + 1) / n;
            if (!inside((s0 + s1) / 2)) continue;
            let { work, zero } = pick((s0 + s1) / 2);
            const at = (s: number) => { const p = lane(b, s); return { line: this.line(s, p.h, p.slope, zero), d: (side < 0 ? p.l : p.r) - side * FENCE / 2, gap: p.r - p.l }; };
            let p = at(s0), q = at(s1);
            if (p.gap < 0.3 && q.gap < 0.3) continue;
            work.bar(work.floor.of(coat), spot(p.line, p.d, -0.37), spot(q.line, q.d, -0.37), 0.3, 0.52, { caps: i === 0 || i === n - 1 || b.fall >= 0, col: wooden ? work.under : [tone[0] * 0.72, tone[1] * 0.74, tone[2] * 0.78] });
            if (b.look === Look.STEP && lane(b, (s0 + s1) / 2).h > 0.5) work.bar(work.floor.wood, spot(p.line, p.d, -0.8), spot(q.line, q.d, -0.8), 0.26, 0.4, { col: work.under }); // 台階側面多一道板子，才不會看穿過去
            if (rail === Rail.NONE) {
                const a = spot(p.line, p.d, 0.01), c = spot(q.line, q.d, 0.01);
                if (b.look === Look.BRIDGE || b.look === Look.FLOE) work.trim(a, c, p.line.u); else work.stripes(side < 0 ? c : a, side < 0 ? a : c, 0.34, 0.05, p.line.u);
                continue;
            }
            if (guard) { // 先沉在橋面下，踩了踏板才升起來
                const m = this.mover(chunk, Motion.GUARD, s0, lane(b, s0).h, b, b.guard, theme);
                work = m.work;
                zero = [chunk.origin[0] + m.line.at[0], chunk.origin[1] + m.line.at[1], chunk.origin[2] + m.line.at[2]];
                p = at(s0);
                q = at(s1);
            }
            work.post(spot(p.line, p.d), p.line.u, 1.12, p.line.f);
            if (i === n - 1 && !more) work.post(spot(q.line, q.d), q.line.u, 1.12, q.line.f);
            work.rail(p.line, p.d, q.line, q.d, rail === Rail.SOFT, i);
            if (rail === Rail.SOFT) work.pole(p.line, p.d);
        }
    }

    // ---------- 路上的東西 ----------

    /** 橫跨路面的支架，掛兩盞燈籠。 */
    private arch(chunk: Chunk, s: number, { frame, stone }: Theme) {
        const { work } = chunk, [l, r] = this.outer(s), line: Line = { ...this.line(s, 0, 0, chunk.origin), u: [0, 1, 0] };
        const hang = frame === Frame.TIMBER ? work.arch(line, l - 0.62, r + 0.62, 3) : frame === Frame.VAULT ? vault(work, line, l - 0.9, r + 0.9, 7, stone) : frame === Frame.GANTRY ? gantry(work, line, l - 0.7, r + 0.7, 5, stone) : [lampPost(work, line, l, -1), lampPost(work, line, r, 1)];
        for (const at of hang) {
            chunk.lanterns.push(at);
            chunk.pieces.push({ name: 'Lantern', at, turn: [0, this.yaw(s), 0], size: [1, 1, 1] });
        }
    }

    /** 把模型擺在路上：往右 d、離路面 h，正面朝著開過來的車；turn 是再往右轉幾度，lie 是順著坡度躺平。 */
    private put({ origin, pieces }: Chunk, name: string, s: number, d: number, h = 0, turn = 0, size: number | Vec = 1, lie = false) {
        const p = this.course.path.place(s, d, h);
        pieces.push({ name, at: [p.x - origin[0], p.y - origin[1], p.z - origin[2]], turn: [lie ? this.pitch(s) : 0, this.yaw(s) - turn, 0], size: typeof size === 'number' ? [size, size, size] : size });
    }

    /** 試車道的大黃鉤。鉤尖和模擬共用位置，兩翼保留超車空間。 */
    private startHook({ work, origin }: Chunk) {
        const steel: Vec = [0.14, 0.19, 0.25], gold: Vec = [1, 0.65, 0.06], red: Vec = [0.89, 0.15, 0.05];
        const pole = this.line(TUNE.startPost, 0, 0, origin);
        const hook = this.line(TUNE.startPost - TUNE.hookOffset, 0, 0, origin);
        const beam = (a: Vec, b: Vec, w: number, h: number, col: Vec) =>
            work.bar(work.frame.paint, a, b, w, h, { col, round: 0.09, up: pole.f });
        beam(spot(pole, 0, -0.4), spot(pole, 0, 4.85), 2.25, 2.2, steel);
        for (let n = 0; n < 4; n++) {
            beam(spot(pole, 0, n * 0.3), spot(pole, 0, (n + 1) * 0.3), 3, 3, n % 2 ? steel : gold);
        }
        beam(spot(pole, 0, 4.5), spot(hook, 0, 4.5), 2.7, 0.64, red);
        beam(spot(hook, 0, 4.5), spot(hook, 0, 3.55), 0.26, 0.3, steel);
        const curve = [[0, 3.65], [0, 3.1], [0.65, 2.5], [0.65, 1.92], [0.22, 1.55], [-0.32, 1.55], [-0.78, 1.98], [-0.72, 2.5]];
        for (let i = 1; i < curve.length; i++) {
            const [a, b] = curve[i - 1], [x, y] = curve[i];
            beam(spot(hook, a, b), spot(hook, x, y), 0.44, 0.44, gold);
        }
        for (const side of [-1, 1]) {
            beam(spot(hook, side * 1.1, 4.8), spot(hook, side * 1.1, 5.2), 0.34, 0.34, gold);
        }
    }

    private furniture(chunk: Chunk, inside: (s: number) => boolean, theme: Theme) {
        const { route } = this, { path } = this.course, { origin, work } = chunk, rock = theme.rock;
        for (const b of route.blocks) {
            if (!inside(b.s)) continue;
            if (b.look === Prop.CRATE) this.put(chunk, 'Crate', b.s, b.d, b.h, b.turn, b.wide * 2);
            else if (b.look === Prop.BARRIER) work.barrier(this.line(b.s, b.h, 0, origin), b.d - b.wide, b.d + b.wide);
            else if (b.look === Prop.HURDLE) work.hurdle(this.line(b.s, b.h, 0, origin), b.d - b.wide, b.d + b.wide, b.tall + 0.18);
            else if (b.look === Prop.SPRING) this.put(chunk, 'Bumper', b.s, b.d, b.h, b.turn, 1);
            else if (b.look === Prop.DIVIDER) divider(work, this.line(b.s - b.long, 0, 0, origin), this.line(b.s + b.long, 0, 0, origin), b.d, b.tall);
            else if (b.look === Prop.PILLAR) {
                if (b.s === TUNE.startPost && b.d === 0) {
                    this.startHook(chunk);
                    continue;
                }
                const k = b.wide * 1.32;
                if (rock === 5) { this.put(chunk, 'Chimney', b.s, b.d, 0, b.turn, [b.wide / 1.15, 0.62, b.wide / 1.15]); continue; } // 工廠裡是鋼柱
                this.put(chunk, `Rock${rock}${'ABC'[Math.round(b.s) % 3]}`, b.s, b.d, 1.2, b.turn, [k, 6.2, k]);
                this.put(chunk, ['Crystal', 'CrystalPink', 'CrystalGold'][Math.round(b.s) % 3], b.s + 0.2, b.d + b.wide * 0.55, 3.2, b.turn, 0.9);
            }
        }
        for (const [i, { s }] of route.stops.entries()) if (inside(s) && !route.tasks.some((t) => t.stop === i)) this.put(chunk, 'CheckRing', s, 0, 0.012);
        for (const { s, d, mark } of route.signs) if (inside(s)) {
            const [l, r] = this.outer(s);
            if (Math.abs(d) > 3) { this.put(chunk, SIGNS[mark], s, d < 0 ? Math.min(d, l - 0.1) : Math.max(d, r + 0.1), 0, Math.sign(d) * -10); continue; } // 立在護欄邊，不擋路
            const coat = theme.frame === Frame.GANTRY ? Coat.STEEL : theme.frame === Frame.VAULT ? Coat.STONE : Coat.WOOD; // 說的是整條路：架在頭頂
            lintel(work, { ...this.line(s, 0, 0, origin), u: [0, 1, 0] }, l - 0.6, r + 0.6, 4.7, coat, coat === Coat.WOOD ? work.beam : theme.stone);
            this.put(chunk, SIGNS[mark], s, 0, 5.4, 0, 1.25);
        }
        for (const { s, d } of route.depots) if (inside(s)) {
            const side = Math.sign(d), edge = this.outer(s)[side < 0 ? 0 : 1];
            this.put(chunk, 'DepotRing', s, d, 0.012);
            this.put(chunk, 'Depot', s, edge + side * 1.5, 0, side * 90);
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
        for (let n = 1; n * 1000 < goal - 50; n++) { // 走了多遠，看路邊的牌子就知道；前後挪幾公尺，避開礦區交界的大岩石，也不會被開過來時先看到的門架擋住
            const s = [0, -4, 4, -8, 8, -12, 12, 16, 20].map((k) => n * 1000 + k).find((q) => !this.arches.some((a) => a > q - 11 && a < q + 1) && !route.areas.some((a) => Math.abs(a.s - q) < 10)) ?? n * 1000;
            if (inside(s)) mileSign(work, { ...this.line(s, 0, 0, origin), u: [0, 1, 0] }, this.outer(s)[1] + 0.6, n);
        }
        if (inside(goal + 4)) this.put(chunk, 'Finish', goal + 4, 0);
    }

    /** 路的盡頭：橫一道護欄。 */
    private end(work: Carpenter, line: Line, s: number) {
        const [l, r] = this.outer(s), n = Math.round((r - l) / SPAN), at = (i: number) => l + 0.15 + (r - l - 0.3) * i / n, side = (i: number): Line => ({ ...line, at: spot(line, at(i)) });
        for (let i = 0; i <= n; i++) {
            work.post(side(i).at, line.u, 1.12, line.f);
            if (i) work.rail(side(i - 1), 0, side(i), 0, true, i);
        }
    }

    // ---------- 會動的危險：這裡只搭不動的部分，會動的在 HazardView ----------

    private *hazards(chunk: Chunk, inside: (s: number) => boolean, theme: Theme): Generator<void> {
        const { route } = this, { origin, work } = chunk;
        const rows = new Set<number>();
        for (const q of route.sweepers) if (inside(q.s)) { // 機器的軌道與危險範圍；吊著擺的掛在高高的架子上
            const reach = q.reach + q.wide, [l, r] = this.outer(q.s), near = this.line(q.s - q.long - 0.6, q.h, 0, origin), far = this.line(q.s + q.long + 0.6, q.h, 0, origin), rope = ropeOf(q);
            if (rope && !rows.has(q.s)) gantry(work, this.line(q.s, q.h, 0, origin), l - 0.7, r + 0.7, 5 + q.h, STEEL, rope + 1.6);
            rows.add(q.s); // 同一個里程左右兩支，只要一座架子
            if (q.look === Arm.SAW) deathPlate(work, this.line(q.s - 0.2, q.h, 0, origin), this.line(q.s + 0.2, q.h, 0, origin), q.d - reach, q.d + reach);
            else if (!rope) for (const ds of [-0.62, 0.62]) { const line = this.line(q.s + ds, 0, 0, origin); work.bar(work.floor.steel, spot(line, -reach, 0.03), spot(line, reach, 0.03), 0.16, 0.1, { col: [0.44, 0.5, 0.62], round: 0.03 }); }
            deathFrame(work, near, far, Math.max(q.d - reach, l + 0.2), Math.min(q.d + reach, r - 0.2));
        }
        yield;
        rows.clear();
        for (const q of route.blasts) if (inside(q.s)) {
            this.blast(chunk, q, rows, theme);
            yield;
        }
        for (const q of route.currents) this.current(chunk, q, inside, theme);
        for (const { s } of route.duos) if (inside(s)) {
            const [l, r] = this.outer(s);
            for (const d of [l + 0.6, r - 0.6]) this.put(chunk, 'SensorPost', s + TUNE.duoLong / 2, d);
            gantry(work, this.line(s + 27, 0, 0, origin), this.outer(s + 27)[0] - 0.7, this.outer(s + 27)[1] + 0.7, 4, STEEL);
        }
    }

    /** 定時的危險：地上的警示框、噴口、滾輪，以及把壓碎機與冰柱掛起來的架子。 */
    private blast(chunk: Chunk, q: Blast, rows: Set<number>, theme: Theme) {
        const { origin, work } = chunk, near = this.line(q.s - q.long, q.h, 0, origin), far = this.line(q.s + q.long, q.h, 0, origin), hung = q.kind === Harm.CRUSHER || q.kind === Harm.ICICLE;
        if (deadly(q.kind)) deathFrame(work, near, far, q.d - q.wide, q.d + q.wide);
        else if (q.long < 8) frameOff(work, near, far, q.d - q.wide, q.d + q.wide);
        if (thorny(q.kind)) deathPlate(work, near, far, q.d - q.wide, q.d + q.wide);
        if (q.kind === Harm.THORN) { const line = this.line(q.s, q.h, 0, origin); bed(work.frame.steel, q.wide, q.long, 1, (d, f) => { const p = spot(line, q.d + d); return [p[0] + line.f[0] * f, p[1] + line.f[1] * f, p[2] + line.f[2] * f]; }, line.u); }
        if (hung && !rows.has(q.s)) { // 同一排只要一座架子
            rows.add(q.s);
            const [l, r] = this.outer(q.s), line = this.line(q.s, 0, 0, origin);
            if (q.kind === Harm.CRUSHER) gantry(work, line, l - 0.7, r + 0.7, 5, theme.stone, 8.2);
            else lintel(work, line, l - 0.7, r + 0.7, 8.6, Coat.ICE, [0.72, 0.93, 1]);
        }
        if (q.kind !== Harm.LAVA && q.kind !== Harm.STEAM) return;
        const across = Math.max(1, Math.round(q.wide / 1.25)), deep = Math.max(1, Math.round(q.long / (q.long < 8 ? 1.7 : 4.6)));
        for (let i = 0; i < across; i++) for (let j = 0; j < deep; j++) this.put(chunk, q.kind === Harm.LAVA ? 'Vent' : 'SteamVent', q.s + q.long * ((j + 0.5) / deep * 2 - 1), q.d + q.wide * ((i + 0.5) / across * 2 - 1), 0.01, 0, 0.82, true);
    }

    /** 會帶著車走的地面：順著方向流動的花紋，越快花紋越長。轉盤在 HazardView。 */
    private current(chunk: Chunk, q: Current, inside: (s: number) => boolean, theme: Theme) {
        if (q.kind === Flow.MAGNET && inside(q.s0)) for (let s = q.s0 + 3; s < q.s1; s += 14) for (const side of [-1, 1]) this.put(chunk, 'Magnet', s, this.outer(s)[side < 0 ? 0 : 1] + side * 1.3, 0, side < 0 ? 0 : 180, 1.35);
        if (q.kind === Flow.SPIN) return;
        const from = Math.max(q.s0, chunk.index * CHUNK), to = Math.min(q.s1, (chunk.index + 1) * CHUNK);
        if (to - from < 0.05) return;
        const m = q.kind === Flow.BOOST && q.group >= 0 ? this.mover(chunk, Motion.BOOST, from, 0, null, q.group, theme) : null, work = m?.work ?? chunk.work, zero: Vec = m ? [chunk.origin[0] + m.line.at[0], chunk.origin[1] + m.line.at[1], chunk.origin[2] + m.line.at[2]] : chunk.origin;
        const pad = q.kind === Flow.BOOST, speed = Math.hypot(q.along, q.side) || 3, ex = q.side / speed, ey = q.along || q.side ? q.along / speed : 1, long = pad ? 3.5 : speed * BEAT * (q.kind === Flow.STREAM ? 2.4 : 1), soft = q.kind === Flow.STREAM ? 1.6 : 0;
        const n = Math.max(1, Math.ceil((to - from) / 1.5)), at = (i: number) => from + (to - from) * i / n, mid = (q.l + q.r) / 2, high = (s: number) => { const b = this.near(s).find((p) => { const { l, r } = lane(p, s); return s >= p.s0 && s <= p.s1 && mid >= l && mid <= r; }); return b ? lane(b, s).h : 0; }, lines = Array.from({ length: n + 1 }, (_, i) => this.line(at(i), high(at(i)), 0, zero));
        const span = (i: number): [number, number][] => { // 只鋪在路面上，靠近頭尾與兩側時淡掉
            const s = at(i), [l, r] = this.outer(s), a = Math.max(q.l, l + 0.3), b = Math.min(q.r, r - 0.3), k = soft ? Math.min(1, (s - q.s0) / 3, (q.s1 - s) / 3) : 1;
            return soft ? [[a, k * 0.25], [a + soft, k], [b - soft, k], [b, k * 0.25]] : [[a, 1], [b, 1]];
        };
        const wide = pad || q.kind === Flow.BELT ? 2.3 : 5.5;
        ribbon(work.floor.of(FLOWS[q.kind]), lines, span, q.kind === Flow.STREAM ? 0.07 : 0.035, (i, d) => { const s = at(i); return [(d * ey - s * ex) / wide, -(s * ey + d * ex) / long]; });
        if (pad || q.kind === Flow.BELT) for (const s of [q.s0, q.s1]) if (inside(s)) { const line = this.line(s, high(s), 0, chunk.origin), [l, r] = this.outer(s); chunk.work.bar(chunk.work.floor.steel, spot(line, Math.max(q.l, l + 0.3), 0.04), spot(line, Math.min(q.r, r - 0.3), 0.04), 0.3, 0.14, { col: STEEL, round: 0.05 }); }
    }
}
