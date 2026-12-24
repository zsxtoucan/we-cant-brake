import { Cart, clamp, Drive, IDLE, Role } from './Cart';
import { Look, Prop } from './Course';
import { Fx, GameEvent } from './Events';
import type { Match } from './Match';
import { Spot } from './Path';
import { Job, Task } from './Route';
import { TUNE } from './Tuning';

/** 路況表：每 ROW 公尺一排、每公尺一格，左右各 SIDE 公尺 */
const ROW = 2, SIDE = 15, COLS = SIDE * 2 + 1;

/** 把整條路畫成格子，記下每一格離邊緣或障礙多遠。每種路況（開了幾道橋、升了哪些護欄）各一份，大家共用。 */
class Guide {
    private static readonly known = new Map<string, Guide>();
    readonly rows: number;
    /** 離最近的邊緣或障礙幾格；0 是不能走 */
    readonly clear: Uint8Array;
    /** 跳台、緩衝帶：能不走就不走 */
    readonly rough: Uint8Array;
    /** 跳台和它前面的缺口：要全速衝過去 */
    readonly leap: Uint8Array;
    /** 每種靠邊的喜好各算一次路線 */
    private readonly plans = new Map<number, Int8Array>();

    /** 現在的路況。old 是別的路況，機關沒動到的地方直接照抄。 */
    static of(match: Match) {
        const { route, mine } = match, key = `${route.version}/${mine.done}/${mine.raised}`;
        let guide = Guide.known.get(key);
        if (!guide) Guide.known.set(key, guide = new Guide(match, Guide.known.get(`${route.version}/first`)));
        if (!Guide.known.has(`${route.version}/first`)) Guide.known.set(`${route.version}/first`, guide);
        return guide;
    }

    private constructor(match: Match, old?: Guide) {
        this.rows = Math.floor(match.course.path.length / ROW) + 1;
        const make = (from?: Uint8Array) => (from ? from.slice() : new Uint8Array(this.rows * COLS));
        this.clear = make(old?.clear);
        this.rough = make(old?.rough);
        this.leap = make(old?.leap);
        if (!old) for (let r = 0; r < this.rows; r++) this.survey(match, r);
        else for (const b of match.route.slabs) if (b.after >= 0 || b.until >= 0 || b.guard >= 0) for (let r = Math.max(0, Math.floor(b.s0 / ROW)); r <= Math.min(this.rows - 1, Math.ceil(b.s1 / ROW)); r++) this.survey(match, r);
    }

    private survey({ course, route }: Match, r: number) {
        const s = r * ROW, base = course.path.at(s).y, open: boolean[] = [];
        for (let c = 0; c < COLS; c++) {
            const d = c - SIDE, top = course.top(s, d);
            open[c] = top !== null && course.top(s, d - 1.4) !== null && course.top(s, d + 1.4) !== null;
            this.rough[r * COLS + c] = top !== null && Math.abs(top - base) > 0.45 ? 1 : 0;
        }
        for (const b of route.blocks) if (b.look !== Prop.WALL && Math.abs(b.s - s) < b.long + 1.4 && course.there(b)) for (let c = 0; c < COLS; c++) if (Math.abs(c - SIDE - b.d) < b.wide + 1.35) open[c] = false;
        for (let c = 0; c < COLS; c++) {
            let n = 0;
            while (n < 9 && open[c - n] && open[c + n]) n++;
            this.clear[r * COLS + c] = n;
        }
        for (const b of route.slabs) if (b.look === Look.RAMP && b.h1 > 1 && s >= b.s0 && s < b.s1 + 7) for (let c = Math.ceil(b.l1 + 2) + SIDE; c <= Math.floor(b.r1 - 2) + SIDE; c++) {
            this.leap[r * COLS + c] = this.rough[r * COLS + c] = 1;
            this.clear[r * COLS + c] ||= 2;
        }
    }

    /** 從終點往回推，每一格的下一排該往左右移幾格。lane 是喜歡靠哪邊開（-1～1）。 */
    plan(lane: number) {
        const { rows, clear, rough } = this, known = this.plans.get(lane), next = known ?? new Int8Array(rows * COLS), MOVE = [0, 0.35, 2.2];
        if (known) return known;
        this.plans.set(lane, next);
        let ahead = new Float32Array(COLS), here = new Float32Array(COLS);
        for (let r = rows - 2; r >= 0; r--) {
            let first = COLS, last = 0;
            for (let c = 0; c < COLS; c++) if (clear[r * COLS + c]) { first = Math.min(first, c); last = c; }
            const like = (first + last) / 2 + lane * Math.max(0, last - first - 2) / 2;
            for (let c = 0; c < COLS; c++) {
                const n = clear[r * COLS + c];
                let best = Infinity, step = 0;
                for (let k = -2; k <= 2; k++) {
                    if (c + k < 0 || c + k >= COLS) continue;
                    const cost = ahead[c + k] + MOVE[Math.abs(k)];
                    if (cost < best) { best = cost; step = k; }
                }
                here[c] = best + (n ? 6 / (n * n) + rough[r * COLS + c] * 4 : 300) + 0.05 * Math.abs(c - like);
                next[r * COLS + c] = step;
            }
            [ahead, here] = [here, ahead];
        }
        return next;
    }

    /** 路上某個地方是第幾格。 */
    cell(s: number, d: number) {
        return clamp(Math.round(s / ROW), 0, this.rows - 1) * COLS + clamp(Math.round(d) + SIDE, 0, COLS - 1);
    }
}

/**
 * 電腦駕駛：一個人練習時的隊友，也拿來自動測試「幾個人都開得完整條路」。
 * 先把整條路的最佳路線算好，再一邊閃人、閃採礦機、等落後的人；會救人、搭車、操作機關，被撥了會撥回去。
 * 它和真人一樣只能送出操作，不能直接改車的位置或速度。
 */
export class Bot {
    private clock = 0;
    /** 剛才撥我的人、還手的剩餘秒數 */
    private rival = -1;
    private revenge = 0;
    /** 開不動多久了；倒車脫困的剩餘秒數 */
    private jam = 0;
    private back = 0;
    private lastAt = 0;
    private readonly spot = new Spot();

    /** lane 是喜歡靠哪邊開（-1～1），pace 是平常開多快。 */
    constructor(private readonly me: number, private readonly lane = 0, private readonly pace = 12.4) {}

    reset() {
        this.revenge = this.jam = this.back = 0;
    }

    /** 剛才發生的事：被撥會想撥回去。 */
    hear(e: GameEvent) {
        if (e.type === Fx.RESET) this.reset();
        if (e.type === Fx.HIT && e.b === this.me) { this.rival = e.a; this.revenge = 5; }
    }

    think(match: Match, dt: number): Drive {
        const me = match.carts[this.me], at = match.spots[this.me], out: Drive = { ...IDLE, yaw: at.yaw }, { work, crew } = match, { task } = work;
        this.clock += dt;
        this.revenge = Math.max(0, this.revenge - dt);
        this.back = Math.max(0, this.back - dt);
        if (work.carrying) { this.operate(match, out); return out; }
        if (me.role === Role.RIDE) { // 只在低速幫忙推；高速再推一把會害駕駛點放煞車時翻車
            const h = match.carts[crew.men[this.me].host];
            out.hold = work.busy(this.me);
            out.y = h.speed < 7.5 && h.speed > 1 && !h.wantBrake && !work.calm(h) ? 1 : 0;
            return out;
        }
        if (me.role === Role.HANG || me.role === Role.FLY) return out;
        const target = crew.pulling(this.me);
        if (target >= 0) { out.brake = me.speed < TUNE.flipSpeed - 0.4; return out; } // 拉人時踩住煞車
        if (this.back > 0) {
            out.y = -1;
            out.x = Math.sin(this.clock * 5 + this.me) > 0 ? 0.6 : -0.6;
            return out;
        }
        if (this.save(match, out)) return out;
        if (me.role === Role.FOOT) { this.walk(match, out); return out; }
        if (this.split(match, out)) return out;
        if (task && at.s > task.from - 4) this.gate(match, task, out);
        else this.cruise(match, dt, out);
        this.punch(match, out);
        return out;
    }

    /** 往路上的某個地方開，到了就停。 */
    private goto(match: Match, s: number, d: number, speed: number, out: Drive) {
        const me = match.carts[this.me], at = match.spots[this.me], p = match.course.path.place(s, d, 0), dx = p.x - me.x, dz = p.z - me.z, far = Math.hypot(dx, dz), k = Math.min(speed, far * 1.8) / Math.max(far, 0.01);
        this.push(me, at, (dx * at.fx + dz * at.fz) * k, (dx * at.rx + dz * at.rz) * k, out);
        return far;
    }

    /** 想要的速度（沿路、往右）換成方向鍵與煞車。 */
    private push(me: Cart, at: Spot, along: number, side: number, out: Drive) {
        const v = me.vx * at.fx + me.vz * at.fz, w = me.vx * at.rx + me.vz * at.rz, y = (along - v) * 0.5, x = (side - w) * 0.5, l = Math.max(1, Math.hypot(x, y));
        out.x = x / l;
        out.y = y / l;
        if (v > Math.max(0, along) + 1.6 && me.role === Role.DRIVE) { // 太快就煞車；紅區只能點放
            out.brake = me.speed < TUNE.flipSpeed - 0.3 || this.clock % 0.17 < 0.09;
            if (out.brake) out.x = out.y = 0;
        }
    }

    /** 沿著算好的路線開，看前面決定能開多快。 */
    private cruise(match: Match, dt: number, out: Drive) {
        const { carts, spots, course, route, roster } = match, me = carts[this.me], at = spots[this.me], guide = Guide.of(match), next = guide.plan(this.lane);
        const last = Math.min(...roster.map((j) => carts[j].at)), lead = me.at - last, end = route.stops[match.last].s;
        let limit = this.pace, k = guide.cell(at.s, at.d), d = at.d, waiting = false, leap = false;
        const reach = clamp(me.speed * 0.55, 4, 8);
        for (let n = 1; n <= 15; n++) {
            const row = Math.floor(k / COLS), col = k % COLS + next[k];
            if (row + 1 >= guide.rows) break;
            k = (row + 1) * COLS + col;
            const far = (row + 1) * ROW - at.s, free = guide.clear[k];
            if (far <= reach) d = col - SIDE;
            if (guide.leap[k] && far < 18) leap = true;
            if (!free) limit = Math.min(limit, Math.sqrt(14 * Math.max(0, far - 3)));
            else if (free <= 3) limit = Math.min(limit, Math.sqrt(90 + 14 * Math.max(0, far)));
        }
        if (leap) limit = 15; // 起跳前要全速
        for (const [n, q] of route.sweepers.entries()) { // 算到達時採礦機會在哪裡：閃得過就換邊，閃不過就在前面等
            const far = q.s - at.s;
            if (far < -1 || far > 16) continue;
            const { d: now, v } = match.sweeper(n), arrive = far / Math.max(me.speed, 5), gang = match.gangs[q.group], phase = ((gang.phase + gang.rate * arrive) / TUNE.sweepTime + q.phase) * Math.PI * 2, then = q.reach * Math.sin(phase), wide = q.wide + 2.1, hit = (x: number) => Math.abs(x - then) < wide || far < 5 && Math.abs(x - now - v * 0.2) < wide;
            if (!hit(d)) continue;
            const side = [-7, -5.5, 5.5, 7].filter((x) => !hit(x) && (gang.rate < 0.1 || Math.abs(x - at.d) < 4.5 * arrive + 1.5)).sort((a, b) => Math.abs(a - at.d) - Math.abs(b - at.d))[0];
            if (side === undefined) { limit = Math.min(limit, Math.sqrt(12 * Math.max(0, far - 4.5))); waiting = true; }
            else d = side;
        }
        for (const j of roster) { // 前面有車就閃開或跟著，不要追撞
            const q = carts[j], ds = spots[j].s - at.s, dd = spots[j].d - d;
            if (j === this.me || match.mate(this.me) === j || q.role !== Role.DRIVE && q.role !== Role.FOOT || ds < 0.5 || ds > 9 || Math.abs(dd) > 2.7) continue;
            const aside = d + (dd > 0 || dd === 0 && this.me > j ? -3 : 3);
            if (guide.clear[guide.cell(at.s + ds, aside)] > 1 && guide.clear[guide.cell(at.s + 2, aside)] > 1) d = aside;
            else { limit = Math.min(limit, Math.max(1, q.speed + (ds - 5) * 0.8)); waiting ||= q.speed < 1; }
        }
        const wide = guide.clear[guide.cell(at.s, at.d)] > 3;
        if (wide && lead > 20) { limit = Math.min(limit, lead > 34 ? 0 : 5); waiting = true; } // 在寬的地方等落後的人
        if (at.s > end - 4) { this.goto(match, end + 2 + this.me % 3 * 3, d, 6, out); return; }
        const p = course.path.place(at.s + reach, d, 0), dx = p.x - me.x, dz = p.z - me.z, far = Math.max(0.1, Math.hypot(dx, dz));
        this.push(me, at, (dx * at.fx + dz * at.fz) / far * limit, (dx * at.rx + dz * at.rz) / far * Math.max(limit, waiting ? 0 : 2), out);
        this.jam = !waiting && Math.abs(at.s - this.lastAt) < 0.004 ? this.jam + dt : 0;
        this.lastAt = at.s;
        if (this.jam > 1.6) { this.jam = 0; this.back = 0.8; }
    }

    /** 開到自己的工作位，按住空白鍵；渡台就開上去停好。 */
    private gate(match: Match, task: Task, out: Drive) {
        const { work } = match, slot = work.slot(this.me), p = task.job === Job.WINCH ? work.post(this.me, task) : { s: task.start + slot.s, d: slot.d }, far = this.goto(match, p.s, p.d, 9, out);
        if (far > (task.job === Job.WINCH ? 2.2 : 1)) return;
        out.x = out.y = 0;
        out.hold = task.job === Job.WINCH;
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
        const { carts, crew, roster, course } = match, me = carts[this.me], far = (j: number, k: number) => Math.hypot(carts[j].x - carts[k].x, carts[j].z - carts[k].z);
        let best = 45, target = -1;
        for (const j of roster) {
            if (carts[j].role !== Role.HANG || crew.men[j].puller >= 0 || far(j, this.me) >= best) continue;
            if (roster.some((k) => k !== this.me && (carts[k].role === Role.DRIVE || carts[k].role === Role.FOOT) && crew.pulling(k) < 0 && far(j, k) < far(j, this.me))) continue;
            best = far(j, this.me);
            target = j;
        }
        if (target < 0) return false;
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

    /** 合車一陣子後，在寬的地方各往外拉開。 */
    private split(match: Match, out: Drive) {
        const bond = match.pair(this.me), at = match.spots[this.me];
        if (!bond || bond.age < 3) return false;
        const guide = Guide.of(match);
        if (guide.clear[guide.cell(at.s, at.d)] < 6 && bond.tug === 0) return false;
        const o = match.outward(this.me);
        out.x = o.x * at.rx + o.z * at.rz;
        out.y = o.x * at.fx + o.z * at.fz;
        return true;
    }

    /** 想還手，而且對方就在搆得到的地方。 */
    private punch(match: Match, out: Drive) {
        const me = match.carts[this.me], you = match.carts[this.rival];
        if (this.revenge <= 0 || this.revenge > 4 || !you?.here || me.cooldown > 0 || me.kick > 0) return;
        const yaw = Math.atan2(you.x - me.x, me.z - you.z), at = match.spots[this.me];
        if (Math.hypot(you.x - me.x, you.z - me.z) > 4.2) return;
        const x = out.x, y = out.y, turn = at.yaw - yaw;
        out.yaw = yaw;
        out.x = x * Math.cos(turn) + y * Math.sin(turn);
        out.y = y * Math.cos(turn) - x * Math.sin(turn);
        out.punch = you.x * at.rx + you.z * at.rz > me.x * at.rx + me.z * at.rz ? 1 : -1;
        this.revenge = 0;
    }
}
