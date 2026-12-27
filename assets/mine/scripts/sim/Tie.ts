import { Cart, clamp, Role } from './Cart';
import { Fx } from './Events';
import type { Match } from './Match';
import { wipe } from './State';
import { TUNE } from './Tuning';

/** 第 i 位在安全繩上的狀態。欄位只放數字與布林，才能存成快照；沒有扣上的時候全部是 0。 */
export class Knot {
    /** 扣上時從前面數來第幾個（1 開始）；0 是沒有扣 */
    order = 0;
    /** band 是繩子編號。zone 為短繩區編號，0 是全隊共用，-1 是出發時已經扣好的繩。 */
    band = 0;
    zone = 0;
    /** 扣上幾秒了；還沒扣的，是開進短繩的停車區幾秒了 */
    age = 0;
    /** 掉出去幾秒了；還在往下掉，兩邊的繩子都還沒拉直 */
    since = 0;
    loose = false;
    /** 前面、後面那段繩子拉直的那一刻，要把那邊的隊友扯多快 m/s。扯過就歸零，每次掉下去只算一次 */
    front = 0;
    back = 0;
    /** 最近十步有沒有踩著煞車，一步一個位元，最新的在最低位 */
    pedal = 0;
    /** 起跑鉤剩餘秒數。負值表示這組已觸發過。扣到繩子時記在後一個結，否則記在被鉤的車。 */
    snag = 0;
    across = false;
}

/** 掉出去最慢幾秒後，繩子一定會拉直；一邊拉直之後，另一邊最慢再過幾秒也會。衝力再小也記一點點，才知道那一段還沒拉直 */
const LATEST = 0.5, NEXT = 0.15, LEAST = 0.02;
/** 剛扣上時，隔太遠的人在幾秒內慢慢收緊 */
const SNUG = 1.5;
/** 離短繩的門幾公尺內，才要看過不過得了 */
const DOORWAY = 6;

/**
 * 安全繩有兩種：全隊共用的一條，由機關扣上；兩人短繩，開進停車區就照前後順序兩台一組自動扣上（剩三個人就三台一組），整組過了終點自動解開。
 * 扣上時記住前後順序，之後超車也不換人。相鄰兩台隔太遠會互相拉。
 * 有人飛出去時，等繩子拉直的那一刻，把他飛出去的衝力扯到相鄰的隊友身上，接著往橋邊拖，越拉上來越輕。
 * 兩邊都有隊友就各分一半；踩煞車能抵消大部分。隊友跟著掉下去，才會再扯到下一個人。
 */
export class Tie {
    readonly knots: Knot[];

    constructor(private readonly match: Match) {
        this.knots = match.carts.map(() => new Knot());
    }

    /** 第 i 位扣在繩子上。 */
    on(i: number) {
        return this.knots[i].order > 0;
    }

    starting(i: number) {
        return this.knots[i].zone === -1;
    }

    /** 同排、相鄰的車一組。奇數時最後三台共用一條，單人照常出發。 */
    start() {
        const { roster } = this.match;
        for (let k = 0; k + 1 < roster.length; k += 2) {
            const count = roster.length - k === 3 ? 3 : 2;
            this.bind(roster.slice(k, k + count), -1);
        }
    }

    /** 和第 i 位同一條繩子的人，照扣上時的順序由前到後，包含他自己；他沒有扣就是空的。 */
    line(i: number) {
        const { knots } = this, { band } = knots[i];
        return band ? this.match.roster.filter((j) => knots[j].band === band).sort((a, b) => knots[a].order - knots[b].order) : [];
    }

    /** 現在的每一條繩子，各由前到後。 */
    get lines() {
        const { knots } = this, { roster } = this.match;
        return roster.filter((i, k) => knots[i].band && !roster.slice(0, k).some((j) => knots[j].band === knots[i].band)).map((i) => this.line(i));
    }

    /** 第 i 位那條繩子，相鄰兩台之間有多長 m。 */
    long(i: number) {
        if (this.starting(i)) return TUNE.startLine;
        return this.knots[i].zone ? TUNE.leashLength : TUNE.tieLength;
    }

    /** 這些人照現在的前後順序扣在一條新的繩子上。回傳由前到後是誰。 */
    private bind(list: readonly number[], zone: number) {
        const { knots } = this, { spots } = this.match, line = [...list].sort((a, b) => spots[b].s - spots[a].s || a - b);
        for (const i of line) wipe(knots[i]);
        let band = 1;
        while (knots.some((k) => k.band === band)) band++;
        line.forEach((i, k) => { Object.assign(knots[i], { order: k + 1, band, zone }); });
        return line;
    }

    /** 全員到齊，照現在的前後順序扣在同一條繩子上。 */
    fasten() {
        this.loosen(true);
        this.bind(this.match.roster, 0);
    }

    /** 全隊共用的那一條解開；all 是連短繩也解開：重生的時候。 */
    loosen(all = false) {
        for (const k of this.knots) if (all || !k.zone) wipe(k);
    }

    /** 第 i 位站穩了：清掉這一次掉下去的狀態，還扣在原來的位置。 */
    clear(i: number) {
        const { order, band, zone, age } = this.knots[i];
        wipe(this.knots[i]);
        Object.assign(this.knots[i], { order, band, zone, age });
    }

    // ---------- 兩人短繩 ----------

    /** 還沒過第 k 段短繩的門、也還沒在那裡扣上的人，由前到後。坐在別人頭上的不算，他跟著車走。 */
    rest(k: number) {
        const { route, roster, carts, spots } = this.match, { start } = route.leashes[k];
        return roster.filter((i) => this.knots[i].zone !== k + 1 && carts[i].role !== Role.RIDE && spots[i].s < start - 0.5).sort((a, b) => spots[b].s - spots[a].s || a - b);
    }

    /** 第 i 位過得了第 k 段短繩的門：扣上了、沒有別人可以搭檔，或在停車區等太久了。已經在門後面的也算。 */
    through(i: number, k: number) {
        const { zone, order, age } = this.knots[i], { from } = this.match.route.leashes[k], rest = this.rest(k);
        return zone === k + 1 || rest.indexOf(i) < 0 || rest.length === 1 || !order && age > TUNE.leashWait && this.match.spots[i].s > from;
    }

    /** 第 i 位過得了哪幾段短繩的門（位元）；離門還遠的不用算。 */
    passes(i: number) {
        const { route, spots } = this.match;
        return route.leashes.reduce((mask, q, k) => (Math.abs(spots[i].s - q.start) > DOORWAY || this.through(i, k) ? mask | 1 << k : mask), 0);
    }

    /** 停車區裡的人照前後順序扣上；整組都過了終點，或只剩自己一個人，就解開。 */
    private leash(dt: number) {
        const { match, knots } = this, { route, roster, carts, spots } = match, { leashes } = route, free = (i: number) => carts[i].role === Role.DRIVE || carts[i].role === Role.FOOT;
        for (const i of roster) {
            const k = knots[i];
            if (k.zone && carts[i].role === Role.RIDE) wipe(k); // 車沒了，坐到別人頭上：不再扣著
            k.age = k.order || free(i) && leashes.some((q) => spots[i].s > q.from && spots[i].s < q.start) ? k.age + dt : 0;
        }
        for (const line of this.lines) {
            const { zone } = knots[line[0]];
            if (!zone) continue;
            const end = zone === -1 ? TUNE.startFree : leashes[zone - 1].end + 1;
            if (line.length > 1 && !line.every((i) => free(i) && spots[i].s > end)) continue;
            if (line.length > 1) match.fx(Fx.FREED, line[0], line[line.length - 1], line.length > 2 ? line[1] + 1 : 0);
            for (const i of line) wipe(knots[i]);
        }
        leashes.forEach((q, k) => {
            const ready = (i: number) => !knots[i].order && knots[i].age > TUNE.leashSettle && spots[i].s > q.from && spots[i].s < q.start;
            if (roster.filter(ready).length < 2) return;
            const rest = this.rest(k), list = rest.filter(ready), n = rest.length === 3 && !list.some((i) => knots[i].age > TUNE.leashWait) ? 3 : 2; // 剩三個人就三台一組，才不會有人落單
            if (list.length < n) return;
            const line = this.bind(list.slice(0, n), k + 1);
            match.fx(Fx.LEASH, line[0], line[n - 1], n, k);
        });
    }

    // ---------- 拉扯 ----------

    /** 第 i 位前面（-1）或後面（1）最近的隊友，和中間有幾段繩子。搭在別人車上、正在飛的人先跳過；沒有人是 null。 */
    private beside(i: number, dir: number) {
        const line = this.line(i), { carts } = this.match, from = line.indexOf(i);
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

    /** 黃鉤的支點，繩子和受力都用同一個世界座標。 */
    get pin() {
        return this.match.course.path.place(TUNE.startPost - TUNE.hookOffset, 0, 1.55);
    }

    /** 機具撞飛一台車時，衝力傳到相鄰的車。中間的車被打飛，兩端各接一半。 */
    hit(i: number, vx: number, vz: number) {
        if (!this.on(i)) return;
        const mates = this.holders(i), speed = Math.hypot(vx, vz);
        if (!speed) return;
        const amount = Math.min(TUNE.tieJoltMost, speed * 0.48) / mates.length;
        for (const j of mates) this.jerk(i, j, vx / speed, vz / speed, amount);
    }

    private jerk(from: number, i: number, x: number, z: number, amount: number) {
        const c = this.match.carts[i], keep = c.wantBrake && c.grounded ? 1 - TUNE.tieBrake : 1;
        const kick = amount * keep;
        c.vx += x * kick;
        c.vz += z * kick;
        c.measure();
        this.match.fx(Fx.YANK, from, i, kick, keep, c.x, c.y + 0.7, c.z, Math.min(0.8, kick / 6));
    }

    /** 分兩側過柱子，鉤住兩車中間的繩。走同一側但貼得太近，則鉤住那台車。 */
    private catchPost(line: readonly number[]) {
        const { carts, spots } = this.match, s = TUNE.startPost - TUNE.hookOffset;
        const rolling = (i: number) => carts[i].role === Role.DRIVE && carts[i].grounded && Math.abs(spots[i].s - s) < 7;
        for (let k = 1; k < line.length; k++) {
            const a = line[k - 1], b = line[k], p = spots[a], q = spots[b];
            if (!rolling(a) || !rolling(b) || p.d * q.d >= 0) continue;
            const cross = p.s + (q.s - p.s) * p.d / (p.d - q.d);
            if (cross >= s - 0.35 && cross <= s + 0.6) {
                this.knots[b].across = true;
                return b;
            }
        }
        return line.find((i) => rolling(i) && spots[i].s >= s + 0.9 && spots[i].s < s + 1.8 && Math.abs(spots[i].d) < 3.5);
    }

    /** 每組最多勾一次。隊友踩住煞車可縮短受力時間，否則跟著被拖過去。 */
    private post(line: readonly number[], dt: number) {
        const { match, knots } = this, { carts, spots } = match;
        let caught = line.find((i) => knots[i].snag > 0);
        const first = caught === undefined;
        if (caught === undefined) {
            if (line.some((i) => knots[i].snag < 0)) return;
            caught = this.catchPost(line);
            if (caught === undefined) return;
            for (const i of line) knots[i].snag = -1;
            knots[caught].snag = TUNE.snagTime;
        }
        const knot = knots[caught], pin = this.pin, mate = line[line.indexOf(caught) - 1];
        const stuck = knot.across ? [mate, caught] : [caught];
        if (mate === undefined && knot.across || stuck.some((i) => carts[i].role !== Role.DRIVE)) {
            knot.snag = -1;
            return;
        }
        const brace = line.some((i) => (knot.across || i !== caught) && carts[i].grounded && carts[i].wantBrake);
        knot.snag -= dt * (brace ? 2.4 : 1);
        for (const i of stuck) {
            const c = carts[i], dx = pin.x - c.x, dz = pin.z - c.z, far = Math.max(0.1, Math.hypot(dx, dz));
            const x = dx / far, z = dz / far;
            if (first) {
                const kick = clamp(2 + c.speed * 0.26, 3, 6);
                if (knot.across) this.jerk(i === caught ? mate : caught, i, x, z, kick);
                else this.hit(i, x * kick * 2, z * kick * 2);
            }
            if (knot.snag <= 0) {
                // 鉤口彈開，車往所在的那一側甩，避開柱心。煞車壓得住回彈。
                const p = spots[i], side = Math.sign(p.d || 1);
                this.jerk(i === line[0] ? line[1] : line[line.indexOf(i) - 1], i,
                    p.rx * side, p.rz * side, clamp((far - 2) * 1.1, 1.8, 5));
            } else {
                const away = -c.vx * x - c.vz * z;
                const pull = clamp((far - 1.5) * 7 + away * 2, 0, 32) * dt * (brace ? 0.45 : 1);
                c.vx += x * pull;
                c.vz += z * pull;
            }
        }
        if (knot.snag <= 0) knot.snag = -1;
    }

    step(dt: number) {
        this.leash(dt);
        for (const line of this.lines) this.strain(line, dt);
    }

    /** 一條繩子的一步。 */
    private strain(line: readonly number[], dt: number) {
        const { match, knots } = this, { carts } = match, each = this.long(line[0]), snug = Math.min(1, knots[line[0]].age / SNUG);
        if (this.starting(line[0])) this.post(line, dt);
        for (const i of line) {
            const { role, wantBrake } = carts[i], knot = knots[i];
            if (role === Role.HANG) knot.since += dt;
            knot.pedal = (knot.pedal * 2 + (wantBrake && role === Role.DRIVE ? 1 : 0)) % 1024;
        }
        for (let k = 1, a = 0; k < line.length; k++) {
            if (!roped(carts[line[a]])) { a = k; continue; }
            if (!roped(carts[line[k]])) continue;
            const front = line[a], back = line[k], long = each * (k - a), up = carts[front].role === Role.HANG, down = carts[back].role === Role.HANG;
            if (up !== down) this.brace(up ? back : front, up ? front : back, down, long, dt);
            else if (!up) this.stretch(carts[front], carts[back], long, snug * dt);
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
        const x = dx / d, z = dz / d, apart = (a.vx - b.vx) * x + (a.vz - b.vz) * z, pull = clamp(over * TUNE.tiePull + apart * Math.sqrt(2 * TUNE.tiePull), 0, TUNE.tieMost) * dt;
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
