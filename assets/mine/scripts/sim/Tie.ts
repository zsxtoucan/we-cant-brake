import { Cart, clamp, Role } from './Cart';
import { Fx } from './Events';
import type { Match } from './Match';
import { wipe } from './State';
import { TUNE } from './Tuning';

/** 第 i 位在共用安全繩上的狀態。欄位只放數字與布林，才能存成快照；沒有扣上的時候全部是 0。 */
export class Knot {
    /** 扣上時從前面數來第幾個（1 開始）；0 是沒有扣 */
    order = 0;
    /** 掉出去幾秒了；還在往下掉，兩邊的繩子都還沒拉直 */
    since = 0;
    loose = false;
    /** 前面、後面那段繩子拉直的那一刻，要把那邊的隊友扯多快 m/s。扯過就歸零，每次掉下去只算一次 */
    front = 0;
    back = 0;
    /** 最近十步有沒有踩著煞車，一步一個位元，最新的在最低位 */
    pedal = 0;
}

/** 掉出去最慢幾秒後，繩子一定會拉直；一邊拉直之後，另一邊最慢再過幾秒也會。衝力再小也記一點點，才知道那一段還沒拉直 */
const LATEST = 0.5, NEXT = 0.15, LEAST = 0.02;
/** 剛扣上時，隔太遠的人在幾秒內慢慢收緊 */
const SNUG = 1.5;

/**
 * 共用安全繩：扣上時記住前後順序，之後超車也不換人。相鄰兩台隔太遠會互相拉。
 * 有人飛出去時，等繩子拉直的那一刻，把他飛出去的衝力扯到相鄰的隊友身上，接著往橋邊拖，越拉上來越輕。
 * 兩邊都有隊友就各分一半；踩煞車能抵消大部分。隊友跟著掉下去，才會再扯到下一個人。
 */
export class Tie {
    readonly knots: Knot[];

    constructor(private readonly match: Match) {
        this.knots = match.carts.map(() => new Knot());
    }

    /** 扣在繩子上的人，照扣上時的順序由前到後。 */
    get line() {
        const { knots } = this;
        return this.match.roster.filter((i) => knots[i].order).sort((a, b) => knots[a].order - knots[b].order);
    }

    /** 全員到齊，照現在的前後順序扣上。 */
    fasten() {
        const { roster, spots } = this.match;
        this.loosen();
        [...roster].sort((a, b) => spots[b].s - spots[a].s || a - b).forEach((i, k) => { this.knots[i].order = k + 1; });
    }

    /** 全隊解開：過關、重生、有人進出時。 */
    loosen() {
        for (const k of this.knots) wipe(k);
    }

    /** 第 i 位站穩了：清掉這一次掉下去的狀態，還扣在原來的位置。 */
    clear(i: number) {
        const { order } = this.knots[i];
        wipe(this.knots[i]);
        this.knots[i].order = order;
    }

    /** 第 i 位前面（-1）或後面（1）最近的隊友，和中間有幾段繩子。搭在別人車上、正在飛的人先跳過；沒有人是 null。 */
    private beside(i: number, dir: number) {
        const { line } = this, { carts } = this.match, from = line.indexOf(i);
        if (from >= 0) for (let k = from + dir; k >= 0 && k < line.length; k += dir) if (roped(carts[line[k]])) return { j: line[k], spans: Math.abs(k - from) };
        return null;
    }

    /** 第 i 位掉下去了，他和第 j 位之間那段繩子還鬆著，還沒扯到人。 */
    slack(i: number, j: number) {
        const { order, front, back } = this.knots[i];
        return (this.knots[j].order < order ? front : back) > 0;
    }

    /** 第 i 位掛在外面，兩邊的繩子都拉直了，可以開始往上拉。 */
    firm(i: number) {
        const { front, back } = this.knots[i];
        return front + back === 0;
    }

    /** 正拉著第 i 位的人：繩子上相鄰、自己還在路上的隊友，先前後後。 */
    holders(i: number) {
        const list: number[] = [];
        for (const dir of [-1, 1]) { const q = this.beside(i, dir); if (q && this.match.carts[q.j].role !== Role.HANG) list.push(q.j); }
        return list;
    }

    /** 第 i 位被第 j 位拉上來之後要放在哪裡：照繩子的順序在他的前面或後面，繩子才不會交叉。 */
    berth(i: number, j: number) {
        const { carts, spots } = this.match, { x, y, z } = carts[j], { fx, fz } = spots[j], far = this.knots[i].order < this.knots[j].order ? 3 : -3;
        return { x: x + fx * far, y, z: z + fz * far };
    }

    /** 第 i 位剛掉出去，那一刻的速度是 v：讓他照原來的方向繼續掉，等繩子拉直才扯到兩邊的隊友。 */
    drop(i: number, vx: number, vy: number, vz: number) {
        const { carts } = this.match, c = carts[i], knot = this.knots[i], wait = (dir: number) => { const q = this.beside(i, dir); return q && carts[q.j].role !== Role.HANG ? LEAST : 0; };
        this.clear(i);
        knot.front = wait(-1);
        knot.back = wait(1);
        if (!(knot.loose = knot.front + knot.back > 0)) return;
        c.vx = vx;
        c.vy = vy;
        c.vz = vz;
    }

    /** 繩子還沒拉直時繼續往下掉；沿著路的速度很快就沒了，不會離掉下去的地方太遠。 */
    fall(c: Cart, outX: number, outZ: number, dt: number) {
        const out = c.vx * outX + c.vz * outZ, k = Math.exp(-5 * dt);
        c.vx = outX * out + (c.vx - outX * out) * k;
        c.vz = outZ * out + (c.vz - outZ * out) * k;
        c.vy -= TUNE.gravity * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.z += c.vz * dt;
    }

    step(dt: number) {
        const { match, knots, line } = this, { carts, work } = match;
        if (!work.tied) return;
        for (const i of line) {
            const { role, wantBrake } = carts[i], knot = knots[i];
            if (role === Role.HANG) knot.since += dt;
            knot.pedal = (knot.pedal * 2 + (wantBrake && role === Role.DRIVE ? 1 : 0)) % 1024;
        }
        for (let k = 1, a = 0; k < line.length; k++) {
            if (!roped(carts[line[a]])) { a = k; continue; }
            if (!roped(carts[line[k]])) continue;
            const front = line[a], back = line[k], long = TUNE.tieLength * (k - a), up = carts[front].role === Role.HANG, down = carts[back].role === Role.HANG;
            if (up !== down) this.brace(up ? back : front, up ? front : back, down, long, dt);
            else if (!up) this.stretch(carts[front], carts[back], long, dt);
            a = k;
        }
        for (const i of line) if (carts[i].role === Role.HANG && knots[i].since >= LATEST) { // 本來該被扯的隊友自己也掉下去、或搭上別人的車了：不等他
            knots[i].front = knots[i].back = 0;
            if (knots[i].loose) this.taut(i);
        }
    }

    /** 掉下去的第 i 位被繩子拉住，不再往下掉。 */
    private taut(i: number) {
        const c = this.match.carts[i];
        this.knots[i].loose = false;
        c.vx = c.vy = c.vz = 0;
    }

    /** 兩台都在路上：隔得比繩子還遠就互相拉。拉回來的途中會自己減速，繩子不會像彈弓一樣把人甩回來。 */
    private stretch(a: Cart, b: Cart, long: number, dt: number) {
        const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, d = Math.hypot(dx, dy, dz), over = d - long;
        if (over <= 0) return;
        const x = dx / d, z = dz / d, apart = (a.vx - b.vx) * x + (a.vz - b.vz) * z, pull = clamp(over * TUNE.tiePull + apart * Math.sqrt(2 * TUNE.tiePull), 0, TUNE.tieMost) * Math.min(1, this.match.work.state.t / SNUG) * dt;
        a.vx -= x * pull; a.vz -= z * pull;
        b.vx += x * pull; b.vz += z * pull;
    }

    /** 第 i 位在路上，相鄰的第 j 位掛在外面：先等繩子拉直，扯一下，再慢慢往橋邊拖。ahead 是 i 在 j 的前面。 */
    private brace(i: number, j: number, ahead: boolean, long: number, dt: number) {
        const { match } = this, c = match.carts[i], q = match.carts[j], m = match.crew.men[j], knot = this.knots[j];
        let jolt = ahead ? knot.front : knot.back;
        const dx = q.x - c.x, dz = q.z - c.z, d = Math.max(0.01, Math.hypot(dx, dz)), x = dx / d, z = dz / d, keep = c.wantBrake && c.role === Role.DRIVE ? 1 - TUNE.tieBrake : 1;
        if (jolt > 0) { // 繩子從隊友拉到橋邊，再垂到掉下去的人
            const nx = m.edgeX - c.x, nz = m.edgeZ - c.z, near = Math.max(0.01, Math.hypot(nx, nz)), fx = q.x - m.edgeX, fz = q.z - m.edgeZ, used = near + Math.hypot(fx, q.y - m.edgeY, fz);
            if (knot.loose) { // 還在往下掉：記著繩子被拉長得多快（往下掉的速度不算，大家都一樣），一拉直就是這股衝力
                const out = (q.vx * fx + q.vz * fz) / Math.max(0.01, Math.hypot(fx, fz)), apart = out - (c.vx * nx + c.vz * nz) / near;
                jolt = clamp(apart * TUNE.tieJolt, LEAST, TUNE.tieJoltMost) / this.holders(j).length;
                if (ahead) knot.front = jolt; else knot.back = jolt;
            }
            if (knot.since < match.pace.wind || used < long && knot.since < LATEST) return; // 還鬆著；至少等一個前搖，消息才來得及傳到隊友的電腦
            if (ahead) knot.front = 0; else knot.back = 0;
            knot.since = Math.max(knot.since, LATEST - NEXT);
            this.taut(j);
            const left = this.knots[i].pedal >> Math.round(match.pace.wind / dt) & 1 ? 1 - TUNE.tieBrake : 1; // 看一個前搖以前有沒有踩煞車：消息一定傳到隊友的電腦了，大家看到的力道才會一樣
            jolt *= left;
            c.vx += x * jolt;
            c.vz += z * jolt;
            c.measure();
            match.fx(Fx.YANK, j, i, jolt, left, c.x + x * 0.9, c.y + 0.5, c.z + z * 0.9, jolt > 0.8 ? clamp(jolt / 5, 0, 1) : -1);
        }
        const over = d - long, toward = c.vx * x + c.vz * z;
        if (over > 0) { // 自己還一直往前衝：繩子到底了，往外跑的速度被扯掉，人會繞著掉下去的地方往橋邊盪；踩住煞車時繩子只幫忙停下來
            const pull = clamp(over * TUNE.tiePull - toward * 2 * Math.sqrt(TUNE.tiePull), 0, TUNE.tieMost) * dt, stop = keep < 1 ? Math.max(0, 1 - pull / Math.max(c.speed, 0.01)) : 1;
            c.vx = c.vx * stop + (keep < 1 ? 0 : x * pull);
            c.vz = c.vz * stop + (keep < 1 ? 0 : z * pull);
            c.measure();
        } else if (c.role === Role.DRIVE) {
            const load = (1 - m.pull) / this.holders(j).length, idle = !c.wantBrake && Math.hypot(c.wishX, c.wishZ) < 0.05, add = clamp(TUNE.tieSpeed * load - toward, 0, (TUNE.tieDrag * load * keep + (idle ? TUNE.coastDeceleration : 0)) * dt); // 什麼都沒按時要先蓋過滑行的阻力才拖得動
            c.vx += x * add;
            c.vz += z * add;
        }
    }
}

/** 自己在繩子上：開車、徒步或掛著。 */
function roped({ role }: Cart) {
    return role === Role.DRIVE || role === Role.FOOT || role === Role.HANG;
}
