import { clamp, Drive, IDLE, Role, wrap } from './Cart';
import { Look, Prop, Rail } from './Course';
import { Fx, GameEvent } from './Events';
import { Pull } from './Grapple';
import { Harm, Job, Task } from './Layout';
import type { Match } from './Match';
import { Spot } from './Path';
import { TUNE } from './Tuning';
import { Dive } from './Well';
import { Phase } from './Work';

/** 路況表：每 ROW 公尺一排、每公尺一格，左右各 SIDE 公尺 */
export const ROW = 2;
const SIDE = 15, COLS = SIDE * 2 + 1;
/** 一份路況表比礦區往前、往後各多看幾公尺 */
const BEFORE = 40, AFTER = 80;
/** 一次看前面幾排 */
const AHEAD = 18;
/** 每個電腦駕駛一步最多幫忙畫幾排路況 */
const SURVEY = 12;
/** 串著安全繩過窄橋時，讓路和超過去的人各往旁邊靠幾公尺 */
const LANE = 1.6;

/** 把一個礦區的路畫成格子，記下每一格離邊緣或障礙多遠。每種路況（開了幾道橋、升了哪些護欄）各一份，大家共用。 */
export class Guide {
    private static readonly known = new Map<string, Guide>();
    readonly rows: number;
    /** 離最近的邊緣或障礙幾格；0 是不能走 */
    readonly clear: Uint8Array;
    /** 跳台、緩衝帶：能不走就不走 */
    readonly rough: Uint8Array;
    /** 跳台和它前面的缺口：要全速衝過去 */
    readonly leap: Uint8Array;
    /** 每一排的路有多彎（每公尺轉幾弧度）、是不是冰、會不會崩落或漂動 */
    readonly bend: Float32Array;
    readonly ice: Uint8Array;
    readonly loose: Uint8Array;
    /** 有一邊沒有護欄 */
    readonly bare: Uint8Array;
    /** 還有幾排沒畫 */
    private left: number;
    /** 每種靠邊的喜好各算一次路線 */
    private readonly plans = new Map<number, { next: Int8Array; toll: Float32Array }>();

    /** 里程 s 那一區現在的路況。門開了、橋升了就要重畫，一次畫完會卡一下，所以分好幾步，畫好之前先用 old。 */
    static of(match: Match, s: number, old: Guide | null) {
        const { route, mine } = match, { areas } = route;
        let k = 0;
        while (k < areas.length - 1 && s >= areas[k + 1].s) k++;
        const from = areas[k].s - BEFORE, to = (areas[k + 1]?.s ?? match.course.path.length) + AFTER, tasks = route.tasks.filter((t) => t.to >= from && t.from <= to).map((t) => route.tasks.indexOf(t));
        const done = tasks.length ? clamp(mine.done, tasks[0], tasks[tasks.length - 1] + 1) : -1;
        let mask = 0;
        for (const p of route.plates) if (p.guard >= 0 && p.s > from - 100 && p.s < to + 100) mask |= 1 << p.guard;
        const key = `${route.version}/${k}/${done}/${mine.raised & mask}`;
        let guide = Guide.known.get(key);
        if (!guide) Guide.known.set(key, guide = new Guide(Math.max(0, Math.floor(from / ROW)), Math.min(Math.floor(match.course.path.length / ROW), Math.ceil(to / ROW))));
        if (!guide.left) return guide;
        guide.draw(match, old?.covers(s) ? SURVEY : Infinity);
        return guide.left ? old! : guide;
    }

    /** first 是從整條路的第幾排開始。 */
    private constructor(readonly first: number, last: number) {
        this.rows = last - first + 1;
        this.clear = new Uint8Array(this.rows * COLS);
        this.rough = new Uint8Array(this.rows * COLS);
        this.leap = new Uint8Array(this.rows * COLS);
        this.bend = new Float32Array(this.rows);
        this.ice = new Uint8Array(this.rows);
        this.loose = new Uint8Array(this.rows);
        this.bare = new Uint8Array(this.rows);
        this.left = this.rows;
    }

    /** 從里程 s 往前看的那幾排，都在這一份裡。 */
    private covers(s: number) {
        return s > this.first * ROW && s < (this.first + this.rows - AHEAD) * ROW;
    }

    /** 再畫幾排。 */
    private draw(match: Match, rows: number) {
        match.course.calmly(() => { for (let n = rows; n > 0 && this.left > 0; n--) this.survey(match, --this.left); });
    }

    private survey({ course, route }: Match, r: number) {
        const s = (this.first + r) * ROW, { path } = course, base = path.at(s).y, open: boolean[] = [];
        this.bend[r] = (path.at(s + 2).yaw - path.at(Math.max(0, s - 2)).yaw) / 4;
        for (let c = 0; c < COLS; c++) {
            const d = c - SIDE, top = course.top(s, d);
            open[c] = top !== null && [-1.4, 1.4].every((side) => { const by = course.top(s, d + side); return by !== null && Math.abs(by - top) < 0.6; }); // 旁邊高低差太多，是另一條路
            this.rough[r * COLS + c] = top !== null && base - top > 0.45 ? 1 : 0;
        }
        for (const b of route.slabs) if (s >= b.s0 && s <= b.s1) {
            if (b.ice > 0.5) this.ice[r] = 1;
            if (b.fall >= 0 || b.reach) this.loose[r] = 1;
            if (b.left === Rail.NONE || b.right === Rail.NONE) this.bare[r] = 1;
            if (b.power >= 0) for (let c = Math.ceil(b.l0) + SIDE; c <= Math.floor(b.r0) + SIDE; c++) this.rough[r * COLS + c] = 5; // 通電才有的橋：有別條路就走別條
        }
        for (const b of route.blocks) {
            const near = b.long + (b.spring ? 2.2 : 1.4), wide = b.wide + (b.spring ? 1.6 : 1.35);
            if (b.look !== Prop.WALL && b.look !== Prop.FLAP && b.look !== Prop.BRICK && b.look !== Prop.SHUTTER && b.look !== Prop.HURDLE && Math.abs(b.s - s) < near && course.blocks(b)) for (let c = 0; c < COLS; c++) if (Math.abs(c - SIDE - b.d) < wide) open[c] = false;
        }
        for (const q of route.blasts) if (q.kind === Harm.THORN && Math.abs(q.s - s) < q.long + 1.3 && !route.hops.some((h) => h.s === q.s - q.long)) for (let c = 0; c < COLS; c++) if (Math.abs(c - SIDE - q.d) < q.wide + 1.2) open[c] = false; // 刺排旁邊有路就繞；整條路都是刺的要跳
        for (let c = 0; c < COLS; c++) {
            let n = 0;
            while (n < 9 && open[c - n] && open[c + n]) n++;
            this.clear[r * COLS + c] = n;
        }
        for (const b of route.slabs) if (b.look === Look.RAMP && b.h1 > 1 && s >= b.s0 && s < b.s1 + 7) for (let c = Math.ceil(b.l1 + 2) + SIDE; c <= Math.floor(b.r1 - 2) + SIDE; c++) {
            this.leap[r * COLS + c] = this.rough[r * COLS + c] = 1;
            this.clear[r * COLS + c] ||= 2;
        }
        for (const { s: from, long, l, r: right } of route.hops) if (long && s > from - 5 && s < from + long + 1) for (let c = Math.ceil(l + 1.4) + SIDE; c <= Math.floor(right - 1.4) + SIDE; c++) { // 要自己跳的缺口
            this.leap[r * COLS + c] = 1;
            this.clear[r * COLS + c] ||= 2;
        }
    }

    /** 從終點往回推，每一格的下一排該往左右移幾格。lane 是喜歡靠哪邊開（-1～1）。 */
    plan(lane: number) {
        return this.solve(lane).next;
    }

    /** 每一格走到終點還要付多少代價。 */
    toll(lane: number) {
        return this.solve(lane).toll;
    }

    private solve(lane: number) {
        const { rows, clear, rough } = this, known = this.plans.get(lane), MOVE = [0, 0.35, 2.2];
        if (known) return known;
        const next = new Int8Array(rows * COLS), toll = new Float32Array(rows * COLS), plan = { next, toll };
        this.plans.set(lane, plan);
        for (let r = rows - 2; r >= 0; r--) {
            let first = COLS, last = 0;
            for (let c = 0; c < COLS; c++) if (clear[r * COLS + c]) { first = Math.min(first, c); last = c; }
            const like = (first + last) / 2 + lane * Math.max(0, last - first - 2) / 2;
            for (let c = 0; c < COLS; c++) {
                const n = clear[r * COLS + c];
                let best = Infinity, step = 0;
                for (let k = -2; k <= 2; k++) {
                    if (c + k < 0 || c + k >= COLS) continue;
                    const cost = toll[(r + 1) * COLS + c + k] + MOVE[Math.abs(k)];
                    if (cost < best) { best = cost; step = k; }
                }
                toll[r * COLS + c] = best + (n ? 6 / (n * n) + rough[r * COLS + c] * 4 : 300) + 0.05 * Math.abs(c - like);
                next[r * COLS + c] = step;
            }
        }
        return plan;
    }

    row(s: number) {
        return clamp(Math.round(s / ROW) - this.first, 0, this.rows - 1);
    }

    /** 路上某個地方是第幾格。 */
    cell(s: number, d: number) {
        return this.row(s) * COLS + clamp(Math.round(d) + SIDE, 0, COLS - 1);
    }
}

/** 在里程 s、往右 d、過 t 秒之後，會不會被某個危險打到。 */
type Threat = (s: number, d: number, t: number) => boolean;

/** 前面每一排：離我多遠、該在往右幾公尺的地方、那裡的路線有多彎、兩邊還有幾格空、是第幾格。 */
interface Line { far: number[]; d: number[]; curve: number[]; free: number[]; cell: number[] }

/**
 * 電腦駕駛：一個人練習時的隊友，也拿來自動測試「幾個人都開得完整條路」。
 * 先把這一區的最佳路線算好，再一邊看彎度與路障減速、算準岩漿和採礦機的時間、等落後的人；會救人、搭車、操作機關；隊友快滑出去會丟繩子拉住，偶爾也鉤一下前車借力。
 * 它和真人一樣只能送出操作，不能直接改車的位置或速度。
 */
export class Bot {
    private clock = 0;
    /** 坐在別人頭上時，過幾秒會手癢敲一下；開車時，再過幾秒會想鉤一下前車。手上這條繩子拉了幾秒 */
    private itch = 2;
    private urge = 0;
    private towing = 0;
    /** 練習：在井口旁邊等玩家幾秒了 */
    private wait = 0;
    /** 開不動多久了；倒車脫困的剩餘秒數 */
    private jam = 0;
    private back = 0;
    /** 上次有往前進時的里程、之後過了幾秒；一直擠不進旁邊的車道就先照現在的車道直直開，還要幾秒 */
    private gain = 0;
    private idle = 0;
    private hug = 0;
    /** 這樣試過幾次還是沒有往前；第二次起放慢慢慢穿過去，才不會一直用同樣的角度撞上彈射水晶 */
    private fails = 0;
    /** 正在衝向要撞垮的牆，還要衝幾秒 */
    private charge = 0;
    private lastAt = 0;
    /** 閃危險時選的走法：固定靠哪裡還是跟著路線偏多少、開多快；幾秒的時候再重想一次 */
    private way = { fixed: false, x: 0, v: 0 };
    private rethink = 0;
    /** 正在照哪一份路況開 */
    private guide: Guide | null = null;
    private readonly spot = new Spot();

    /** lane 是喜歡靠哪邊開（-1～1），pace 是平常開多快，rash 是只會一路踩到底（測地圖夠不夠難用）。 */
    constructor(private readonly me: number, private readonly lane = 0, private readonly pace = 14.9, private readonly rash = false, private readonly practice = false) {}

    reset() {
        this.jam = this.back = this.idle = this.hug = this.fails = this.wait = 0;
    }

    /** 剛才發生的事。 */
    hear(e: GameEvent) {
        if (e.type === Fx.RESET) this.reset();
    }

    think(match: Match, dt: number): Drive {
        const me = match.carts[this.me], at = match.spots[this.me], out: Drive = { ...IDLE, yaw: at.yaw }, { work, crew, tie } = match, { task } = work;
        this.clock += dt;
        this.back = Math.max(0, this.back - dt);
        this.charge = Math.max(0, this.charge - dt);
        if (work.carrying) { this.operate(match, out); return out; }
        if (me.role === Role.RIDE) { // 只在低速幫忙推；高速再推一把會害駕駛點放煞車時翻車
            const h = match.carts[crew.men[this.me].host];
            out.hold = work.busy(this.me);
            out.y = h.speed < 7.5 && h.speed > 1 && !h.wantBrake && !work.calm(h) ? 1 : 0;
            if ((this.itch -= dt) < 0) { // 沒事就敲一下正下方的人，偶爾連敲好幾下
                out.punch = Math.sin(this.clock * 9 + this.me) > 0 ? 1 : -1;
                this.itch = Math.sin(this.clock * 3.7 + this.me * 2) > 0.4 ? 0.5 : 1.6 + this.me * 0.3;
            }
            return out;
        }
        if (me.role === Role.DIP) { this.swing(match, out); return out; }
        if (me.role === Role.HANG || me.role === Role.FLY) return out;
        if (crew.holding(this.me) >= 0) { out.brake = true; return out; } // 拉人時踩住煞車
        if (tie.line(this.me).some((j) => match.carts[j].role === Role.HANG)) { this.push(match, 0, 0, out); return out; } // 繩子上有人掉下去：先停下來，前後順序才不會亂
        if (this.back > 0) {
            out.y = -1;
            out.x = Math.sin(this.clock * 5 + this.me) > 0 ? 0.6 : -0.6;
            return out;
        }
        if (this.save(match, out)) return out;
        if (me.role === Role.FOOT) { this.walk(match, out); return out; }
        if (match.gongs.length && this.gong(match, out)) return out;
        if (match.wells.length && this.well(match, dt, out)) return out;
        if (this.split(match, out)) return out;
        if (match.hooks.front(this.me) >= 0 && match.hooks.ropes[this.me].age > 2 + this.me * 0.25 && me.reach <= 0) out.act = true; // 復活後接在車尾，坐穩了就自己解開
        const gate = !!task && at.s > task.from - 4 && !work.tied;
        if (gate || this.queue(match, out)) {
            if (gate) this.gate(match, task!, out);
            this.jam = !work.busy(this.me) && me.speed < 0.6 && !out.brake && Math.hypot(out.x, out.y) > 0.3 ? this.jam + dt : 0; // 被停著的車擋住：倒退一下再繞過去
            if (this.jam > 1.6) { this.jam = 0; this.back = 0.8; }
        } else this.cruise(match, dt, out);
        this.bound(match, out);
        this.rope(match, dt, out);
        return out;
    }

    /** 雙鑼：前兩台各去一側，停在拉得緊的地方，鉤住拉環不放，等另一邊也拉緊。練習時由第二台陪玩家，另一側留給玩家拉。 */
    private gong(match: Match, out: Drive) {
        const { carts, spots, roster, grapple } = match, i = this.me, me = carts[i], at = spots[i], game = match.gongs.find((g) => g.near(at.s));
        if (!game) {
            const open = match.gongs.find(({ gate }) => at.s > gate.s - 24 && at.s < gate.s + 4);
            return !!open && this.file(match, out, open.gate.s - 24, open.gate.s + 4);
        }
        if (match.pair(i)) { out.punch = 1; return true; }
        if (match.hooks.front(i) >= 0) { out.act = true; return true; }
        const { gate } = game, line = grapple.lines[i], drivers = roster.filter((j) => carts[j].role === Role.DRIVE && spots[j].s > gate.s - 48), rank = drivers.indexOf(i), post = grapple.lines[0].post;
        const dir = !this.practice ? (rank === 0 ? -1 : rank === 1 ? 1 : 0) : i !== 1 ? 0 : post ? (post % 2 ? 1 : -1) : line.dir || (spots[0].d > 0 ? -1 : 1); // 奇數是左邊的拉環
        if (!dir) { this.goto(match, gate.s - 15 - (i >> 1) * 3.2, (i % 2 ? 1 : -1) * 2.2, 9, out); return true; }
        const far = this.goto(match, gate.s - 11, dir * 6.2, 10, out);
        out.pull = grapple.busy(i) && line.dir === dir;
        if (!grapple.busy(i) && far < 1.2 && me.speed < 1.5 && grapple.ready(i)) { out.punch = dir; out.pull = true; }
        return true;
    }

    /** 門開了：里程 from 到 to 之間，前後差不多的人照順序一台一台出發，不會一起往中間擠。玩家不動的時候不等他。 */
    private file(match: Match, out: Drive, from: number, to: number) {
        const { carts, spots, roster } = match, i = this.me, at = spots[i];
        if (at.s < from || at.s > to || !roster.some((j) => j < i && (j || !this.practice) && carts[j].role === Role.DRIVE && spots[j].s > from && spots[j].s < at.s + 8)) return false;
        this.push(match, 0, 0, out);
        return true;
    }

    /** 橋下開閘：一個人停在井口前面等人鉤住，鉤住了就滑下去；後面的人用車距控制他的高低，開門後把他拉回來。練習時由第二台陪玩家：玩家到井口就幫他拉著，不然就自己下去。 */
    private well(match: Match, dt: number, out: Drive) {
        const { carts, spots, roster, grapple } = match, i = this.me, me = carts[i], at = spots[i], game = match.wells.find((w) => at.s > w.shaft.slope - 40 && at.s < w.shaft.gate);
        if (!game) return false;
        const { lip, slope, half, end } = game.shaft, hung = roster.find((j) => game.dips[j].mode === Dive.ROPED) ?? -1;
        if (hung < 0 && game.open) {
            if (this.file(match, out, slope - 24, lip)) return true;
            if (at.s > end) return false;
            const lane = (Math.abs(at.d) > 1 ? Math.sign(at.d) : i % 2 ? 1 : -1) * (half + 3.4); // 先靠到一邊，再從井口旁邊繞過去
            if (at.s > slope - 8 && Math.abs(at.d) < half + 1.3) this.goto(match, slope - 6, lane, 8, out);
            else this.push(match, 10, clamp((lane - at.d) * 1.2, -5, 5), out);
            return true;
        }
        if (match.pair(i)) { out.punch = 1; return true; }
        if (match.hooks.front(i) >= 0) { out.act = true; return true; }
        if (hung !== i && at.s > slope - 1 && at.s < lip + 1 && Math.abs(at.d) > half) { this.goto(match, slope - 6, at.d, 8, out); return true; } // 開到旁邊的橋面上了，中間隔著護欄
        const crowd = roster.filter((j) => spots[j].s > slope - 44 && (carts[j].role === Role.DRIVE || carts[j].role === Role.DIP)), wants = spots[0].s > slope - 3 && Math.abs(spots[0].d) < half + 1;
        this.wait = this.practice && hung < 0 && !wants && crowd.indexOf(0) >= 0 ? this.wait + (carts[0].speed < 1.5 ? dt * 2 : dt) : 0; // 練習：先在旁邊等一下，看玩家要自己下去，還是要在上面拉
        const diver = hung >= 0 ? hung : !this.practice ? crowd[0] : wants ? 0 : this.wait > 5 ? 1 : -1, keeper = !this.practice ? crowd.find((j) => j !== diver) : diver === 0 ? 1 : 0;
        if (diver < 0 && i === 1) { this.goto(match, slope - 11, spots[0].d > 0 ? -4 : 4, 7, out); return true; }
        const rank = crowd.filter((j) => j !== diver && j !== keeper).indexOf(i);
        if (rank >= 0) { this.goto(match, slope - 18 - (rank >> 1) * 4, (rank % 2 ? 1 : -1) * 4.5, 8, out); return true; }
        out.pull = diver >= 0 && grapple.lines[i].to === diver + 1; // 路上鉤著玩的那一條放掉，才空得出手
        if (hung >= 0 && game.holders(hung).indexOf(i) >= 0) {
            const off = game.open ? 9 : game.reach(i) - TUNE.wellDepth, back = Math.hypot(at.d, lip - at.s) || 1; // 太深就往外開，太淺就放掉煞車讓他往下
            if (off > 0.3) this.push(match, -(lip - at.s) / back * Math.min(3, off * 2), at.d * -0.3, out);
            else out.brake = off > -0.3 || me.speed > 1.6 || this.clock % 0.4 < 0.1;
            return true;
        }
        if (i === diver) {
            if (grapple.rears(i).length && grapple.lines[grapple.rears(i)[0]].age > 0.4) { out.x = clamp(-at.d * 0.4, -1, 1); out.y = 0.5; } else if (Math.abs(wrap(me.heading - at.yaw)) > 0.7 && this.clock % 5 < 2.4) this.goto(match, slope - 10, at.d < 0 ? -2.5 : 2.5, 8, out); // 車頭歪著停，後面的人鉤不到車尾：退到旁邊，再斜著開回來擺正
            else this.goto(match, slope - 1.2, 0, 7, out);
            return true;
        }
        const front = spots[diver < 0 ? 0 : diver], beside = at.s > front.s - 3.5 && Math.abs(at.d - front.d) < 3; // 在他旁邊或前面：先讓到一邊，再退到他後面
        const far = this.goto(match, Math.min(slope - 1.2, front.s) - (beside ? 6.5 : 5.2), front.d + (beside ? (at.d < front.d ? -4 : 4) : 0), 8, out);
        if (diver >= 0 && far < 1.6 && me.speed < 2 && !grapple.busy(i) && front.s > slope - 3 && carts[diver].speed < 4) {
            const dir = grapple.aim(i, 1) === diver ? 1 : grapple.aim(i, -1) === diver ? -1 : 0;
            if (dir) { out.punch = dir; out.pull = true; }
        }

        return true;
    }

    /** 吊在井裡：順著擺的方向推，越盪越高，碰得到拉桿就按一次。 */
    private swing(match: Match, out: Drive) {
        const i = this.me, game = match.wells.find((w) => w.dips[i].mode === Dive.ROPED), { yaw } = match.spots[i];
        if (!game || game.open) return;
        const { x, drift } = game.dips[i], { side } = game.shaft;
        out.yaw = yaw;
        out.x = !game.level(i) ? 0 : Math.abs(drift) > 0.4 ? Math.sign(drift) : x * side > 0.5 ? side : -side;
        if (game.handy(i) && match.carts[i].reach <= 0) out.act = true;
    }

    /** 往路上的某個地方開，到了就停。 */
    /** 停在原地：踩住煞車，不然會自己往前滾。 */
    private stay(match: Match, out: Drive) {
        out.x = out.y = 0;
        out.brake = match.carts[this.me].role === Role.DRIVE;
    }

    private goto(match: Match, s: number, d: number, speed: number, out: Drive) {
        const me = match.carts[this.me], at = match.spots[this.me], p = match.course.path.place(s, d, 0), dx = p.x - me.x, dz = p.z - me.z, far = Math.hypot(dx, dz), k = Math.min(speed, far * 1.8) / Math.max(far, 0.01);
        this.push(match, (dx * at.fx + dz * at.fz) * k, (dx * at.rx + dz * at.rz) * k, out);
        return far;
    }

    /** 想要的速度（沿路、往右）換成方向鍵與煞車。地面會動時，先扣掉地面自己的速度。 */
    private push(match: Match, along: number, side: number, out: Drive) {
        const me = match.carts[this.me], at = match.spots[this.me], flow = match.carried(this.me), x = me.vx - flow.x, z = me.vz - flow.z;
        const v = x * at.fx + z * at.fz, w = x * at.rx + z * at.rz, a = along - flow.x * at.fx - flow.z * at.fz, b = side - flow.x * at.rx - flow.z * at.rz, speed = Math.hypot(v, w), want = Math.hypot(a, b);
        if (me.role === Role.DRIVE && speed > want + (want < 1 ? 0.3 : 0.8)) { // 太快就點放煞車，一直踩著輪子會鎖死；邊煞邊轉向
            out.brake = speed < 2 || this.clock % 0.24 < 0.18;
            if (want > 0.5) { out.x = b / want; out.y = Math.max(0, a / want); }
            if (out.brake) return;
        }
        if (want < 0.15 && speed < 0.3) { out.brake = me.role === Role.DRIVE; return; } // 不踩住就會自己往前滾
        const y = a + (a - v) * 0.5, h = b + (b - w) * 1.6, l = Math.hypot(h, y) || 1, gas = clamp((want - speed) * 1.2 + 0.12, me.role === Role.FOOT ? 0.5 : 0.06, 1);
        out.x = h / l * gas;
        out.y = y / l * gas;
    }

    /** 沿著算好的路線往前看，每一排該在哪裡。格子連起來是折線，在能走的範圍內把它拉成最平順的彎，像人一樣切內線。 */
    private look(guide: Guide, match: Match) {
        const at = match.spots[this.me], me = match.carts[this.me], next = guide.plan(this.lane), line: Line = { far: [], d: [], curve: [], free: [], cell: [] }, low: number[] = [], high: number[] = [], bend: number[] = [], { clear } = guide;
        let k = guide.cell(at.s, at.d);
        for (let n = 0; n < AHEAD; n++) {
            const row = Math.floor(k / COLS), col = k % COLS + next[k];
            if (row + 1 >= guide.rows) break;
            k = (row + 1) * COLS + col;
            const s = (guide.first + row + 1) * ROW, far = s - at.s, raft = match.course.raft(s), off = raft ? match.course.shift(raft, -far / Math.max(4, me.speed)) : 0;
            let l = 0, r = 0;
            while (clear[k] && l < col && clear[k - l - 1]) l++;
            while (clear[k] && r < COLS - 1 - col && clear[k + r + 1]) r++;
            const spare = Math.min(0.4, (l + r) / 4);
            line.far.push(far);
            line.free.push(clear[k]);
            line.cell.push(k);
            line.d.push(col - SIDE + off);
            low.push(col - SIDE - l + spare + off);
            high.push(col - SIDE + r - spare + off);
            bend.push(guide.bend[row + 1]);
        }
        const { d, far } = line, n = d.length, v = Math.max(me.speed, 1), slope = clamp((me.vx * at.rx + me.vz * at.rz) / v, -1, 1), first = far[0] ?? 0;
        const get = (i: number) => (i === -1 ? at.d + slope * Math.max(0, first - ROW) : i < 0 ? at.d + slope * (first - 2 * ROW) : i < n ? d[i] : d[n - 1]), turn = (i: number) => bend[clamp(i, 0, n - 1)] * ROW * ROW;
        for (let round = 0; round < 24; round++) for (let i = 0; i < n; i++) d[i] = clamp((4 * (get(i - 1) + get(i + 1)) - get(i - 2) - get(i + 2) - turn(i - 1) + 2 * turn(i) - turn(i + 1)) / 6, low[i], high[i]);
        for (let i = 0; i < n; i++) line.curve.push(Math.abs(bend[i] + (get(i - 1) - 2 * d[i] + get(i + 1)) / (ROW * ROW)));
        return line;
    }

    /** 這條路線能開多快：彎越急越慢，前面要慢的地方要提早減速。 */
    private limit(guide: Guide, line: Line, speed: number) {
        const { far, curve, free, cell } = line;
        let most = speed, slick = false;
        for (let n = 0; n < far.length; n++) {
            const ice = guide.ice[Math.floor(cell[n] / COLS)] > 0, stop = (slick ||= ice) ? 3.2 : 7, room = Math.max(0, far[n] - 2.5);
            const here = Math.min(free[n] ? free[n] <= 2 ? 10 : Infinity : 0, Math.sqrt((ice ? 2.4 : 8.5) / Math.max(curve[n], 1e-3)));
            most = Math.min(most, Math.sqrt(here * here + 2 * stop * room));
        }
        return most;
    }

    /** 沿著算好的路線開，看前面決定能開多快。 */
    private cruise(match: Match, dt: number, out: Drive) {
        const { carts, spots, course, route, roster, work, tie } = match, tied = tie.on(this.me), me = carts[this.me], at = spots[this.me], guide = this.guide = Guide.of(match, at.s, this.guide), line = this.look(guide, match), row = guide.row(at.s);
        const last = Math.min(...roster.map((j) => carts[j].at)), lead = me.at - last, end = route.stops[match.last].s, reach = clamp(me.speed * 0.55, 4, 8), near = Math.max(0, line.far.findIndex((far) => far >= reach));
        let d = line.d[near] ?? at.d, limit = this.pace, waiting = false;
        if (at.s > end - 4) { this.goto(match, end + 1 + this.me % 3 * 2, d, 6, out); return; }
        const p = (to: number, speed: number) => {
            const q = course.path.place(at.s + reach, to, 0), dx = q.x - me.x, dz = q.z - me.z, far = Math.max(0.1, Math.hypot(dx, dz));
            this.push(match, (dx * at.fx + dz * at.fz) / far * speed, (dx * at.rx + dz * at.rz) / far * speed, out);
        };
        if (this.rash) { p(d, 30); out.brake = false; return; }
        const jump = (far: number) => line.cell.some((k, n) => guide.leap[k] && line.far[n] < far), { hard, soft } = this.threats(match), leap = jump(hard.length ? 8 : 18); // 跳台前面還有陷阱：先閃過去，最後一小段再衝
        let sprint = false;
        limit = leap ? 15 : Math.min(this.limit(guide, line, limit), this.fails > 1 ? 3.5 : 30);
        const slick = guide.ice[row] > 0, stop = slick ? 3.2 : 7, hold = (far: number) => { limit = Math.min(limit, Math.sqrt(2 * stop * Math.max(0, far))); waiting = true; };
        for (let k = 0; k < route.falls.length; k++) {
            const f = route.falls[k], ahead = f.s0 - at.s, { t } = match.slides[k];
            if (ahead < 0 || ahead > Math.max(30, f.gather)) continue;
            if (course.fronts[k] > f.s0 + (f.gather ? 2 : 0)) hold(ahead - 4); // 正在崩，等它長回來
            else if (f.gather && !t) { const { side, row: rank } = work.group(this.me); if (this.goto(match, f.s0 - 3.4 - rank * 3.4, side * 1.7, 9, out) < 1) this.stay(match, out); return; } // 門前排好，等大家到齊
            else if (f.gather) { limit = Math.max(limit, 15); sprint = true; } // 開始了，全速衝
        }
        for (let k = 0; k < route.duos.length; k++) { // 雙人動力門：在感應帶前等另一個人，一起衝過去
            const { s, group } = route.duos[k], ahead = s - at.s, u = match.pairings[k];
            if (course.live[group] || ahead > 40 || ahead < -30) continue;
            const mates = roster.filter((j) => j !== this.me && carts[j].role === Role.DRIVE && spots[j].s < s + 4 && spots[j].s > s - 22), { side } = work.group(this.me);
            if (this.charge > 0 && ahead > -4) { limit = Math.max(limit, 15); break; }
            if (ahead < 0 && u.first === this.me + 1) { limit = Math.min(limit, 2); break; } // 先通過了，慢下來等人跟上
            if (ahead > 0 && ahead < 16 && (u.t > 0.6 && u.first !== this.me + 1 || mates.length && mates.every((j) => s - spots[j].s < 16))) { this.charge = 2.4; limit = 15; break; }
            if (this.goto(match, s - 10 - (this.me % 3) * 1.5, side * 2.4, 9, out) < 1.2) this.stay(match, out);
            return;
        }
        if ((this.hug -= dt) > 0 && [3, 6, 9].every((far) => guide.clear[guide.cell(at.s + far, at.d)] > 0)) d = at.d;
        const steady = limit;
        // 起跑是橫排，先並肩出發，不為了排成縱隊而停在柱子前面。
        if (tied && !tie.starting(this.me)) { [d, limit] = this.convoy(match, guide, d, limit); waiting ||= limit < 2; }
        if (!sprint) for (const j of roster) { // 前面有車就閃開或跟著，不要追撞；串著繩子時不超車，跟近一點
            const q = carts[j], ds = spots[j].s - at.s, dd = spots[j].d - d;
            if (j === this.me || match.mate(this.me) === j || q.role !== Role.DRIVE && q.role !== Role.FOOT || ds < 0.5 || ds > 9 || Math.abs(dd) > 2.7) continue;
            const aside = d + (dd > 0 || dd === 0 && this.me > j ? -3 : 3);
            if (!tied && guide.clear[guide.cell(at.s + ds, aside)] > 1 && guide.clear[guide.cell(at.s + 2, aside)] > 1) d = aside;
            else { limit = Math.min(limit, Math.max(1, q.speed + (ds - (tied ? 3.4 : 5)) * 0.8)); waiting ||= q.speed < 1; }
        }
        const calm = guide.clear[guide.cell(at.s, at.d)] > 3 && !guide.loose[row] && !slick && !jump(36) && !match.zone(at.s).blasts.length;
        if (!tied && calm && lead > 20) { limit = Math.min(limit, lead > 34 ? 0 : 5); waiting = true; } // 在寬的地方等落後的人
        if (this.detour(match, guide, line, out)) waiting = false;
        else if (!leap && hard.length + soft.length) waiting = this.weave(match, guide, line, Math.max(steady, waiting ? 0 : 2), slick, { hard, soft }, out) || waiting;
        else p(d, Math.max(limit, waiting ? 0 : 2));
        const ahead = Math.max(...roster.map((j) => carts[j].at)) - me.at;
        out.turbo = !waiting && !leap && !slick && ahead > 9 && limit >= this.pace && me.heat < 0.7 && me.speed > 8 && line.free.every((n) => n > 2); // 前面是直路又落後，就超載追上去
        this.jam = !waiting && Math.abs(at.s - this.lastAt) < 0.004 ? this.jam + dt : 0;
        this.lastAt = at.s;
        if (this.jam > 1.6) { this.jam = 0; this.back = 0.8; }
        if (waiting || at.s > this.gain + 1 || at.s < this.gain - 9) { this.gain = at.s; this.idle = this.fails = 0; }
        else if ((this.idle += dt) > 5) { this.idle = 0; this.hug = 5; this.fails++; } // 例如天秤橋：旁邊那一塊翹得比較高，怎麼擠都上不去
    }

    /** 前面有要跳的台階、矮欄、缺口：到了起跳的地方就跳。 */
    private bound(match: Match, out: Drive) {
        const me = match.carts[this.me], at = match.spots[this.me], v = me.vx * at.fx + me.vz * at.fz;
        if (!me.grounded) { out.hold ||= me.jumpWait > 0 && me.vy > 0; return; } // 一律跳到最高
        for (const { s, long, l, r } of match.route.hops) {
            const far = s - at.s;
            if (far < -0.3 || far > 9 || at.d < l - 0.6 || at.d > r + 0.6) continue;
            if (far < (long ? 0.4 + v * 0.1 : 1.2 + Math.max(0, v) * 0.27) && (!long || v > 2.5) && match.crew.option(this.me)?.kind === 'leap') out.act = true;
            return;
        }
    }

    /**
     * 串著安全繩：照繩子的順序排成一列過橋。並排時讓前面那一位先走；後面那一位離太遠就配合他的速度，繩子快拉直就停下來等。
     * 有人掉下去再救上來，順序可能會亂：該在後面的人靠右慢下來，該在前面的人從左邊過去。回傳該往右幾公尺、開多快。
     */
    private convoy({ tie, carts, spots }: Match, guide: Guide, d: number, limit: number): [number, number] {
        const line = tie.line(this.me), long = tie.long(this.me), at = spots[this.me], k = line.indexOf(this.me), front = line[k - 1], back = line[k + 1], ahead = front === undefined ? 9 : spots[front].s - at.s, gap = back === undefined ? 0 : at.s - spots[back].s;
        const fits = (to: number) => [0, 3, 6].every((far) => guide.clear[guide.cell(at.s + far, to)] > 0), near = (j: number, from: number, to: number) => carts[j].role === Role.DRIVE && spots[j].s - at.s > from && spots[j].s - at.s < to;
        if (Math.abs(ahead) < 3 && Math.abs(spots[front].d - at.d) > 1.6) limit = Math.min(limit, Math.max(1, carts[front].speed + (ahead - 3.4) * 0.8));
        if (gap > 4) limit = Math.min(limit, Math.max(0, (long + 0.1 - gap) * 1.6, carts[back].speed + (long - 0.5 - gap) * 1.6));
        if (line.slice(0, k).some((j) => near(j, -14, -1.5)) && fits(d + LANE)) return [d + LANE, Math.min(limit, 1.2)];
        if (line.slice(k + 1).some((j) => near(j, -1.5, 12)) && fits(d - LANE)) return [d - LANE, Math.min(limit, 5)];
        return [d, limit];
    }

    /** 前面會發作的危險：在里程 s、往右 d、過 t 秒之後會不會被打到。減速滾輪只是慢，另外算。 */
    private threats(match: Match) {
        const { route, spots } = match, at = spots[this.me], seen: number[] = [], hard: Threat[] = [], soft: Threat[] = [];
        for (let s = at.s - 16; s < at.s + 50; s += 16) {
            const { sweepers, blasts } = match.zone(s);
            for (const k of sweepers) if (seen.indexOf(k) < 0) {
                const q = route.sweepers[k], long = q.long + 1.2, wide = q.wide + 1.35;
                seen.push(k);
                if (Math.abs(q.s - at.s - 18) < 24) hard.push((x, d, t) => Math.abs(x - q.s) < long && Math.abs(d - match.sweeper(k, t).d) < wide);
            }
            for (const k of blasts) if (seen.indexOf(-k - 1) < 0) {
                const q = route.blasts[k], long = q.long + 1.05, wide = q.wide + 1.05, brief = q.kind === Harm.ICICLE || q.kind === Harm.ROCK;
                seen.push(-k - 1);
                if (q.kind === Harm.THORN) continue; // 一直都在：地圖上已經避開，或是要跳
                if (Math.abs(q.s - at.s - 18) < 24 + q.long) (q.kind === Harm.ROLLER ? soft : hard).push((x, d, t) => {
                    if (Math.abs(x - q.s) >= long || Math.abs(d - q.d) >= wide) return false;
                    const b = match.blast(q, t);
                    return b >= -0.1 && (!brief || b < 0.32);
                });
            }
        }
        return { hard, soft };
    }

    /** 附近有定時的危險：把接下來兩秒多的每一種走法（往左右哪裡、開多快）都試想一遍，挑不會被打到又走得遠的。每 0.1 秒重想一次。回傳是不是停下來等。 */
    private weave(match: Match, guide: Guide, line: Line, most: number, slick: boolean, { hard, soft }: { hard: Threat[]; soft: Threat[] }, out: Drive) {
        const { spots, carts, roster } = match, me = carts[this.me], at = spots[this.me], T = 26, course = (far: number) => line.d[clamp(Math.round((far - line.far[0]) / ROW), 0, line.d.length - 1)] ?? at.d, ahead = (v: number) => clamp(v * 0.45, 2, 6);
        if (this.clock >= this.rethink) {
            this.rethink = this.clock + 0.1;
            const along = me.vx * at.fx + me.vz * at.fz, across = me.vx * at.rx + me.vz * at.rz, grip = slick ? 0.3 : 1;
            const cars = roster.filter((j) => j !== this.me && carts[j].role === Role.DRIVE && match.mate(this.me) !== j && Math.abs(spots[j].s - at.s) < 14).map((j) => ({ s: spots[j].s, d: spots[j].d, v: carts[j].vx * at.fx + carts[j].vz * at.fz, w: carts[j].vx * at.rx + carts[j].vz * at.rz }));
            let best = Infinity;
            for (let c = -13; c < 5; c++) for (const share of [1, 0.75, 0.5, 0.25, 0]) {
                const fixed = c < 4, x = (c + 5) * 1.5;
                for (const off of fixed ? [x] : [0, -1.6, 1.6, -3.2, 3.2]) {
                    const speed = most * share;
                    let s = at.s, d = at.d, v = along, w = across, cost = 0, met = false;
                    for (let n = 1; n <= T; n++) {
                        const t = n * 0.1, to = clamp(((fixed ? off : course(s - at.s + ahead(v)) + off) - d) * 2.2, -6, 6);
                        v += clamp(speed - v, -0.7 * (slick ? 0.45 : 1), 0.8 * grip);
                        w += clamp(to - w, -1.1 * grip, 1.1 * grip);
                        s += v * 0.1;
                        d += w * 0.1;
                        if (!guide.clear[guide.cell(s, d)]) { cost += 12 + 90 * (1 - n / T); break; }
                        if (hard.some((h) => h(s, d, t))) { cost += 30 + 90 * (1 - n / T); break; } // 被打到幾乎都會死，寧可先停下來等
                        if (soft.some((h) => h(s, d, t))) cost += 1.2;
                        if (!met && cars.some((q) => Math.abs(q.s + q.v * t - s) < 2.5 && Math.abs(q.d + q.w * Math.min(t, 0.5) - d) < 2.5)) { met = true; cost += 16 * (1 - n / T); }
                    }
                    cost += Math.abs(d - course(s - at.s)) * 0.25 - (s - at.s) + (fixed ? 0.4 : Math.abs(off) * 0.1) + (fixed === this.way.fixed && Math.abs(off - this.way.x) < 0.1 ? -0.6 : 0);
                    if (cost < best) { best = cost; this.way = { fixed, x: off, v: speed }; }
                }
            }
        }
        const { fixed, x, v } = this.way;
        this.push(match, v, clamp(((fixed ? x : course(ahead(me.speed)) + x) - at.d) * 2.2, -6, 6), out);
        return v < 0.5;
    }

    /** 正前方被擋住了：在前後十幾公尺內找一條繞得過去的路，必要時先退後。回傳有沒有在繞。 */
    private detour(match: Match, guide: Guide, line: Line, out: Drive) {
        const at = match.spots[this.me];
        if (!line.free.slice(0, 5).some((n) => !n)) return false;
        const { clear, rows } = guide, toll = guide.toll(this.lane), first = Math.max(0, guide.row(at.s) - 8), last = Math.min(rows - 1, first + 17), size = (last - first + 1) * COLS, cost = new Float32Array(size).fill(1e6), next = new Int16Array(size).fill(-1), me = guide.cell(at.s, at.d) - first * COLS;
        for (let c = 0; c < COLS; c++) if (clear[last * COLS + c]) cost[size - COLS + c] = toll[last * COLS + c];
        for (let round = 0, moved = true; moved && round < 60; round++) {
            moved = false;
            for (let k = size - 1; k >= 0; k--) {
                const n = clear[first * COLS + k], c = k % COLS;
                if (!n && k !== me) continue;
                for (let dr = -1; dr <= 1; dr++) for (let dc = -2; dc <= 2; dc++) {
                    const q = k + dr * COLS + dc;
                    if (!dr && !dc || dr && Math.abs(dc) > 1 || c + dc < 0 || c + dc >= COLS || q < 0 || q >= size || cost[q] > 9e5) continue;
                    const sum = cost[q] + Math.hypot(dr * ROW, dc) * (dr < 0 ? 1.3 : 1) + (n ? 3 / (n * n) : 3);
                    if (sum < cost[k] - 1e-3) { cost[k] = sum; next[k] = q; moved = true; }
                }
            }
        }
        let to = me;
        for (let n = 0; n < 2 && next[to] >= 0; n++) to = next[to];
        if (to === me) return false;
        this.goto(match, (guide.first + first + Math.floor(to / COLS)) * ROW, to % COLS - SIDE, 6, out);
        return true;
    }

    /** 短繩的停車區：前後都還沒有人可以扣，就在門前停好等隊友；扣上了就不用停，直接開過去。回傳是不是在等。 */
    private queue(match: Match, out: Drive) {
        const { route, tie, spots, work } = match, at = spots[this.me], k = route.leashes.findIndex((q) => at.s > q.from - 6 && at.s < q.start - 0.5);
        if (k < 0 || tie.through(this.me, k)) return false;
        const { side, row } = work.group(this.me), { start, wide } = route.leashes[k];
        if (this.goto(match, start - 3.2 - row * 4, side * Math.min(2.6, wide / 4), 9, out) < 1) this.stay(match, out);
        return true;
    }

    /** 到自己該在的地方：工作位、渡台、接力的門前或對岸。 */
    private gate(match: Match, task: Task, out: Drive) {
        const { work, spots } = match, { side, row } = work.group(this.me), stay = (s: number, d: number, close: number) => {
            if (this.goto(match, s, d, 9, out) > close) return false;
            out.x = out.y = 0;
            return true;
        };
        if (task.job === Job.FERRY) { const slot = work.slot(this.me); stay(task.start + slot.s, slot.d, 1); return; }
        if (task.job === Job.ROPE) { const slot = work.slot(this.me); stay(task.start - task.long / 2 + slot.s, slot.d, 1); return; }
        if (task.job === Job.WINCH) { const p = work.post(this.me, task); out.hold = stay(p.s, p.d, 2.2); return; }
        if (task.job === Job.RAM) { // 撞牆：各走各的線，退後排好，大家都到了再一起衝；撞過就退回來
            const d = side * (1.6 + row * 2.6), start = task.start - 18, all = match.roster.every((j) => match.carts[j].role === Role.RIDE || spots[j].s > start - 5);
            if (work.state.lanes >> this.me & 1) this.charge = 0;
            if (this.charge > 0) { this.goto(match, task.start + 6, d, 12, out); return; }
            if (stay(start, d, 1.4) && all) this.charge = 2.6;
            return;
        }
        const scout = task.job === Job.SCOUT, { leg, rows } = work.state, at = spots[this.me], over = at.s > task.end + 1;
        if (work.holds(this.me) || !leg && !scout && over) { // 守著的人：按住；報路時照著下一排打信號
            const p = work.post(this.me, task);
            if (!stay(p.s, p.d, 2.2)) return;
            out.hold = true;
            if (scout && rows < task.rows.length) {
                const safe = work.safe(task, rows);
                out.x = safe;
                out.y = safe ? 0 : 1;
            }
            return;
        }
        if (over) { stay(task.end + 9 + row * 4, side * 2.4, 1.2); return; }
        const queue = task.start - 4.5 - row * 3.6;
        if (!work.open && at.s < task.start) { stay(queue, side * 1.4, 0.8); return; }
        if (!scout) { this.goto(match, Math.min(at.s + 9, task.end + 9), side * 1.2, 11, out); return; }
        const next = task.rows.findIndex((s) => s > at.s - 1.6); // 下一排：亮著的照走，沒亮的等信號
        if (next < 0) { this.goto(match, task.end + 9, 0, 8, out); return; }
        const lit = next < rows ? work.safe(task, next) : next === rows ? work.signal : null, wait = task.rows[next] - 5.2;
        if (lit === null) { if (at.s < task.rows[next] - 2) stay(Math.max(wait - row * 2.6, task.start + 2), at.d, 0.6); return; }
        const lane = lit * 5.4, off = Math.abs(at.d - lane);
        if (off > 1.2 && at.s < task.rows[next] - 1.5) this.goto(match, Math.max(at.s, Math.min(at.s + 1.5, wait + 0.6)), lane, 7, out);
        else this.goto(match, task.rows[next] + 4, lane, 8, out);
    }

    /** 渡台上：拉繩的按住空白鍵，配重的把自己那顆推進亮框。 */
    private operate(match: Match, out: Drive) {
        const { work } = match, h = work.hands[this.me];
        if (work.pulls(this.me)) { out.hold = true; return; }
        const push = (work.side * TUNE.frameAt - h.weight) * 5 - h.drift * 1.6;
        out.x = Math.abs(push) < 0.25 ? 0 : clamp(push, -1, 1);
    }

    /** 有人掛在崖邊，而且我離他最近，就去拉。 */
    private save(match: Match, out: Drive) {
        const { carts, crew, roster, course, work } = match, me = carts[this.me], far = (j: number, k: number) => Math.hypot(carts[j].x - carts[k].x, carts[j].z - carts[k].z);
        let best = 45, target = -1;
        for (const j of roster) {
            if (carts[j].role !== Role.HANG || crew.men[j].puller >= 0 || far(j, this.me) >= best) continue;
            if (roster.some((k) => k !== this.me && (carts[k].role === Role.DRIVE || carts[k].role === Role.FOOT) && crew.pulling(k) < 0 && far(j, k) < far(j, this.me))) continue;
            best = far(j, this.me);
            target = j;
        }
        if (target < 0 || work.state.phase === Phase.DROP && work.state.drop > 0.5) return false;
        const m = crew.men[target], p = course.path.find(m.edgeX - m.outX * 3, m.edgeZ - m.outZ * 3, carts[target].at, this.spot);
        this.goto(match, p.s, p.d, 9, out);
        out.act = me.speed < 7 && crew.option(this.me)?.kind === 'rescue';
        return true;
    }

    /** 沒有車：跑去搭最近的隊友。 */
    private walk(match: Match, out: Drive) {
        const host = match.crew.driver(this.me);
        if (host < 0) return;
        this.goto(match, match.spots[host].s, match.spots[host].d, TUNE.footSpeed, out);
        out.act = match.crew.option(this.me)?.kind === 'board';
    }

    /** 合車一陣子後，在寬的地方各往外拉開；前面太窄、整台車過不去時，一前一後拉開。 */
    private split(match: Match, out: Drive) {
        const bond = match.pair(this.me), at = match.spots[this.me];
        if (!bond || bond.age < 1) return false;
        const { s, d } = match.spots[bond.left];
        if (match.route.falls.some((f, k) => f.gather > 0 && !match.slides[k].t && s > f.s0 - f.gather && s < f.s0)) return false; // 在會崩的橋前排隊：不拉，等它自己鬆開，才不會門一開就被彈飛
        const guide = this.guide = Guide.of(match, s, this.guide), next = guide.plan(this.lane);
        let wide = true, tight = false, solid = true;
        for (let r = guide.row(s) - 7; r < guide.row(s) + 8; r++) if (r < 0 || r >= guide.rows || guide.loose[r] || !guide.clear[clamp(r, 0, guide.rows - 1) * COLS + clamp(Math.round(d) + SIDE, 0, COLS - 1)] && r < guide.row(s)) solid = false;
        for (let n = 0, k = guide.cell(s, d); n < 10 && k + COLS < guide.clear.length; n++) {
            const row = Math.floor(k / COLS), free = guide.clear[k];
            if (n < 8 && (free < (guide.bare[row] ? 8 : 6) || guide.leap[k] || guide.ice[row])) wide = false;
            if (n < 6 && free < 2) tight = true;
            k += COLS + next[k];
        }
        if (!(wide && solid) && !(tight && solid && bond.speed < 2.5) && bond.tug === 0) return false;
        const o = match.outward(this.me);
        if (wide || bond.speed > 5) {
            out.x = o.x * at.rx + o.z * at.rz;
            out.y = o.x * at.fx + o.z * at.fz;
        } else out.y = bond.left === this.me ? -1 : 1;
        return true;
    }

    /** 照現在的速度，第 i 位再過 time 秒就沒有路了。 */
    private doomed(match: Match, i: number, time: number) {
        const { x, y, z, vx, vz, at, speed } = match.carts[i];
        if (match.route.hops.some((h) => h.long > 0 && at > h.s - 2 - speed * time && at < h.s + h.long + 1)) return false; // 前面是要跳過去的缺口
        return speed > 3 && match.course.ground(x + vx * time, y + 1, z + vz * time, 4, at) === null;
    }

    /** 第 i 位前面一段路夠寬，兩台車左右晃也不會掉下去；窄路和橋前面不鉤著玩。 */
    private roomy(match: Match, i: number) {
        const { s, d } = match.spots[i];
        return [0, 9, 18, 27].every((far) => [-3.4, 3.4].every((side) => match.course.top(s + far, clamp(d, -2, 2) + side) !== null));
    }

    /** 連接繩：隊友被撞飛、快滑出去，就鉤住他踩煞車；平常隔一陣子鉤一下前面的車借力，拉太緊、路變窄就放手。自己快被別人拖下去時按空白鍵甩掉。 */
    private rope(match: Match, dt: number, out: Drive) {
        const { grapple, carts, spots } = match, i = this.me, j = grapple.front(i);
        this.urge = Math.max(0, this.urge - dt);
        if (grapple.rears(i).length && carts[i].grounded && this.doomed(match, i, 0.5) && carts[i].reach <= 0) out.act = true;
        if (grapple.busy(i)) {
            this.towing += dt;
            const save = j >= 0 && (carts[j].bounced > 0 || !carts[j].grounded || this.doomed(match, j, 0.8));
            out.pull = j < 0 || save && this.towing < 5 || this.towing < 1.8 && grapple.pull(i) < Pull.TIGHT && this.roomy(match, i) && !this.doomed(match, i, 0.6);
            if (save) { out.brake = true; out.y = 0; }
            return;
        }
        this.towing = 0;
        for (const dir of [-1, 1]) {
            const k = grapple.aim(i, dir);
            if (k < 0) continue;
            const save = carts[k].bounced > 0 || this.doomed(match, k, 0.6);
            if (!save && (this.urge > 0 || spots[k].s - spots[i].s < 6 || carts[i].speed < 6 || !this.roomy(match, i) || !this.roomy(match, k))) continue;
            this.urge = 14 + 9 * Math.abs(Math.sin(this.clock * 2.3 + i * 1.7));
            out.punch = dir;
            out.pull = true;
            return;
        }
    }
}
