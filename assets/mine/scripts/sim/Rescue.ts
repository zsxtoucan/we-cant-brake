import { Cart, clamp, Mode, Role } from './Cart';
import { Fx, RESET_ALL } from './Events';
import type { Match } from './Match';
import { TUNE } from './Tuning';

interface Point { x: number; y: number; z: number }

/** 情境互動的種類：拉人、抓上隊友的車、載徒步的隊友、跳車 */
export const KINDS = ['rescue', 'board', 'scoop', 'jump'] as const;
export interface Option { kind: typeof KINDS[number]; target: number }

/** 正在飛：沒有、飛去落腳點、飛去隊友車上的座位 */
const NONE = 0, SHORE = 1, SEAT = 2;

/** 每位玩家的救援狀態。欄位只放數字與布林，才能存成快照。 */
export class Man {
    /** 還能掛幾秒 */
    hang = 0;
    /** 掛點、朝外的方向、最後站穩的位置 */
    edgeX = 0; edgeY = 0; edgeZ = 0;
    outX = 0; outZ = 0;
    safeX = 0; safeY = 0; safeZ = 0;
    /** 沒有車多久了；新車的位置（toX～toZ）選好了，還有幾秒出現 */
    cartless = 0;
    fresh = 0;
    /** 意外丟了車的人，安全繩還有幾秒來接；0 是不接（自己跳車的） */
    rope = 0;
    /** 助推冷卻 */
    push = 0;
    /** 搭誰的車 */
    host = -1;
    flips = 0;
    /** 飛行：目的地種類、起點、終點、總秒數、進度 0～1、弧線高度、落地後還有沒有車 */
    flight = NONE;
    fromX = 0; fromY = 0; fromZ = 0;
    toX = 0; toY = 0; toZ = 0;
    span = 0;
    t = 0;
    arc = 0;
    keepsCart = false;
}

/** 繩子：誰正在拉誰，拉了多少 0～1。 */
export class Tow {
    on = false;
    by = 0;
    target = 0;
    t = 0;
}

/** 掛著時離崖邊往外、往下幾公尺；從崖邊往內幾公尺是落腳點 */
const OUTWARD = 1.5, DROP = 1.15, INLAND = 2.4;
/** 放車前要檢查的格點；間距小於 1 m，木箱才不會剛好漏掉 */
const GRID = [-1.1, -0.37, 0.37, 1.1];
/** 搭車時站的位置（相對駕駛的車，-Z 是車頭）：抓在車尾偏右，才不會擋住駕駛 */
export const SEAT_AT = { x: 0.6, y: 0.05, z: 1.2 };
/** 飛向座位時瞄準的高度比座位高一點，落下來才是坐上去 */
const SEAT_RISE = 0.35;

/**
 * 救援與搭便車的裁判，由 Match 每一步推進。
 * 掉出邊緣 → 抓繩 4 秒 → 隊友拉回來（車還在），或手滑、由安全繩送上隊友的車。
 * 嚴重翻車 → 車解體，徒步追車；4 秒內沒搭上就由安全繩送上隊友的車。
 * 沒有車的人到存點圈或滿 15 秒領新車；全員都沒有車、也沒有人能救，才共同重生。
 */
export class Rescue {
    readonly men: Man[];
    readonly tow = new Tow();

    constructor(private readonly match: Match) {
        this.men = match.carts.map(() => new Man());
    }

    /** 重新開始：清掉所有人的倒數與狀態。 */
    reset() {
        this.tow.on = false;
        this.match.team.doom = 0;
        this.men.forEach((m, i) => { m.cartless = m.rope = 0; this.settle(i); });
    }

    /** 剛站穩或剛領到車：清掉掛著、搭車、飛行的狀態。沒有車的人保留補車與安全繩的倒數。 */
    private settle(i: number) {
        const m = this.men[i], c = this.match.carts[i];
        m.hang = m.push = m.fresh = c.heave = 0;
        if (c.hasCart) m.cartless = m.rope = 0;
        m.host = -1;
        m.flight = NONE;
        m.flips = c.flips;
        this.stood(m, c);
        c.face(null);
        if (this.tow.by === i || this.tow.target === i) this.tow.on = false;
    }

    /** 記住最後站穩的位置。 */
    private stood(m: Man, c: Point) {
        m.safeX = c.x;
        m.safeY = c.y;
        m.safeZ = c.z;
    }

    private pulledBy(i: number) {
        return this.tow.on && this.tow.by === i;
    }

    private pulled(i: number) {
        return this.tow.on && this.tow.target === i;
    }

    // ---------- 情境互動 ----------

    /** 現在按空白鍵會做什麼；救援優先，其次搭車，最後跳車。介面也用它顯示提示。late 是預備動作做完那一刻，放寬一點才不會按了沒反應。 */
    option(i: number, late = false): Option | null {
        const { carts, bond } = this.match, c = carts[i], more = late ? 1 : 0;
        if (bond.on || this.tow.on || c.role === Role.HANG || c.role === Role.FLY || c.flip > 0 || c.bounced > 0) return null;
        const find = (range: number, drop: number, ok: (q: Cart, j: number) => boolean) => carts.findIndex((q, j) => j !== i && ok(q, j) && Math.hypot(q.x - c.x, q.z - c.z) <= range + more && Math.abs(q.y - c.y) < drop + more);
        const hung = c.grounded || late ? find(TUNE.rescueRange, 3.5, (q, j) => q.role === Role.HANG && this.men[j].hang > 0) : -1;
        if (hung >= 0) return { kind: 'rescue', target: hung };
        if (c.role === Role.RIDE) return { kind: 'jump', target: this.men[i].host };
        const foot = c.role === Role.FOOT, other = find(TUNE.hitchRange, 1.6, (q) => q.role === (foot ? Role.DRIVE : Role.FOOT) && q.flip <= 0 && q.bounced <= 0);
        return other < 0 ? null : { kind: foot ? 'board' : 'scoop', target: other };
    }

    /** 按下空白鍵：做得到就先做預備動作，過了前搖才生效。 */
    act(i: number) {
        const { match, tow } = this, c = match.carts[i];
        if (c.reach > 0) return;
        const o = this.option(i);
        if (o) {
            c.reach = match.pace.wind;
            c.reachFor = KINDS.indexOf(o.kind);
            c.reachYaw = c.look + (Math.sign(c.stickX) || (c.x > 0 ? -1 : 1)) * Math.PI / 2; // 按下時就決定往哪邊跳，起跳前才換方向的話，隊友的畫面會來不及知道
        } else if (!match.bond.on && !tow.on && c.role !== Role.HANG && this.men.some((m, j) => j !== i && m.hang > 0)) match.fx(Fx.FAR, i);
    }

    /** 預備動作做完：還做得到同一件事才生效；中途被撞、被載走就作罷。 */
    grasp(i: number) {
        const { match, tow } = this, { carts } = match, c = carts[i], o = this.option(i, true);
        c.reach = 0;
        if (o?.kind !== KINDS[c.reachFor]) return;
        if (o.kind === 'rescue') {
            tow.on = true;
            tow.by = i;
            tow.target = o.target;
            tow.t = 0;
            match.fx(Fx.GRAB, i, o.target);
        } else if (o.kind === 'jump') {
            const h = carts[o.target];
            this.dismount(i, h.vx * 0.8 + Math.sin(c.reachYaw) * 4.5, 6, h.vz * 0.8 - Math.cos(c.reachYaw) * 4.5, 0);
            match.fx(Fx.JUMP, i, o.target);
        } else if (o.kind === 'board') {
            this.climb(i, o.target, 0.34, 0.8);
            match.fx(Fx.BOARD, i, o.target);
        } else {
            this.climb(o.target, i, 0.34, 0.8);
            match.fx(Fx.SCOOP, i, o.target);
        }
    }

    // ---------- 每一步 ----------

    /** 駕駛之前：乘客的重心與助推先作用到駕駛的車上。 */
    assist(dt: number) {
        const { carts } = this.match;
        carts.forEach((c, i) => {
            const m = this.men[i];
            m.push = Math.max(0, m.push - dt);
            if (c.role !== Role.RIDE) return;
            const h = carts[m.host], { speed } = h;
            if (h.role !== Role.DRIVE || h.flip > 0) return;
            if (speed > 1 && h.grounded && h.kick <= 0) { // 往旁邊壓重心，車子稍微偏過去
                // 駕駛有踩油門時幫忙轉向；滑行時只輕推，不能當成駕駛在轉向，否則側向抓地會把車煞住
                const nx = -h.vz / speed, nz = h.vx / speed, lean = c.wishX * nx + c.wishZ * nz, gas = Math.min(1, Math.hypot(h.wishX, h.wishZ)), steer = lean * 0.3 * gas, nudge = lean * 5 * (1 - gas) * dt;
                h.wishX += nx * steer;
                h.wishZ += nz * steer;
                const l = Math.max(1, Math.hypot(h.wishX, h.wishZ));
                h.wishX /= l;
                h.wishZ /= l;
                h.vx += nx * nudge;
                h.vz += nz * nudge;
            }
            if (c.heave <= 0) { // 先蹬腿，過了前搖才推到；駕駛正在煞車就不推
                if (c.stickY <= 0 || m.push > 0 || !h.grounded || h.kick > 0 || h.wantBrake) return;
                c.heave = this.match.pace.wind;
                m.push = TUNE.pushCooldown;
            }
            if ((c.heave -= dt) >= 1e-6) return;
            c.heave = 0;
            if (!h.grounded || h.kick > 0) { m.push = 0; return; } // 車子剛好離地或被撞，這一下不算
            const dx = speed > 1.5 ? h.vx / speed : Math.sin(h.heading), dz = speed > 1.5 ? h.vz / speed : -Math.cos(h.heading);
            h.vx += dx * TUNE.pushSpeed;
            h.vz += dz * TUNE.pushSpeed;
            h.measure(); // 讓駕駛端知道這是外力，超過極速的部分才會慢慢掉而不是立刻被切掉
            this.match.fx(Fx.PUSH, i, m.host, 0, 0, h.x - dx * 1.4, h.y + 0.5, h.z - dz * 1.4, 0);
        });
    }

    /** 駕駛與碰撞之後：翻車輕重、墜落、掛繩、拉人、飛行、補車、全隊重生。 */
    step(dt: number) {
        const { carts, bond } = this.match;
        for (const c of carts) c.braced = false;
        carts.forEach((c, i) => {
            const m = this.men[i];
            if (c.flips !== m.flips) { m.flips = c.flips; if (!bond.on) this.flipped(i); }
            m.cartless = c.hasCart ? 0 : m.cartless + dt;
            if (m.flight) this.glide(i, dt);
            else if (c.role === Role.HANG) this.dangle(i, dt);
            else if (c.role === Role.RIDE) this.follow(i);
            else if (!bond.on) this.watch(i);
            if (c.role === Role.FOOT) this.recall(i, dt);
            if (!c.hasCart && (c.role === Role.FOOT || c.role === Role.RIDE)) this.resupply(i, dt);
        });
        this.haul(dt);
        this.judge(dt);
    }

    /** 車子移動之後，乘客跟到駕駛的位置。 */
    settleRiders() {
        this.match.carts.forEach((c, i) => {
            if (c.role !== Role.RIDE) return;
            const h = this.match.carts[this.men[i].host];
            c.x = h.x;
            c.y = h.y;
            c.z = h.z;
            c.heading = h.heading;
        });
    }

    /** 輕微翻車自動扶正，但會把乘客甩下去；嚴重翻車整台解體。 */
    private flipped(i: number) {
        const { match } = this, c = match.carts[i];
        match.carts.forEach((r, j) => { if (r.role === Role.RIDE && this.men[j].host === i) this.dismount(j, c.vx * 0.9 + 2, 7, c.vz * 0.9, TUNE.hangTime); });
        if (c.flipFrom <= TUNE.wreckSpeed) return;
        match.fx(Fx.WRECK, i, -1, 0, c.flipFrom, c.x, c.y + 1, c.z, 0.9);
        c.flip = 0;
        c.hasCart = false;
        c.role = Role.FOOT;
        c.swing = 0;
        c.vx *= 0.8;
        c.vy = 7.5;
        c.vz *= 0.8;
        c.knock(0.55, 0.72, 0.8);
        this.men[i].cartless = 0;
        this.men[i].rope = TUNE.hangTime;
        match.protect(i, 1);
    }

    /** 記住最後站穩的位置；掉出去而且底下沒有地面，就掛到最近的崖邊。 */
    private watch(i: number) {
        const { match } = this, { course } = match, c = match.carts[i], m = this.men[i];
        if (c.grounded) { this.stood(m, c); return; }
        if (c.vy > 0 || c.y > m.safeY - 1.1 || course.ground(c.x, c.y + 0.5, c.z, 12) !== null) return;
        const top = m.safeY + 1.6, floor = (x: number, z: number) => course.ground(x, top, z, 3.4), turn = Math.PI / 8;
        let found = false;
        for (let r = 0.25; r < 6 && !found; r += 0.25) for (let k = 0; k < 16 && !found; k++) {
            const x = c.x + Math.cos(k * turn) * r, z = c.z + Math.sin(k * turn) * r, y = floor(x, z);
            if (y !== null) { m.edgeX = x; m.edgeY = y; m.edgeZ = z; found = true; }
        }
        if (!found) { m.edgeX = m.safeX; m.edgeY = m.safeY; m.edgeZ = m.safeZ; }
        let ox = 0, oz = 0;
        for (let k = 0; k < 16; k++) { const x = Math.cos(k * turn), z = Math.sin(k * turn); if (floor(m.edgeX + x * 0.9, m.edgeZ + z * 0.9) === null) { ox += x; oz += z; } }
        if (Math.hypot(ox, oz) < 0.1) { ox = c.x - m.edgeX; oz = c.z - m.edgeZ; }
        if (Math.hypot(ox, oz) < 0.1) { ox = 0; oz = -1; }
        const l = Math.hypot(ox, oz);
        m.outX = ox / l;
        m.outZ = oz / l;
        m.hang = TUNE.hangTime;
        m.rope = m.fresh = 0;
        if (this.pulledBy(i)) this.tow.on = false;
        c.freeze(true);
        c.role = Role.HANG;
        c.grounded = false;
        c.swing = 0;
        c.face(Math.atan2(-m.outX, m.outZ)); // 車頭轉回來面向崖邊
        c.mode = Mode.HELP;
        match.team.falls++;
        match.fx(Fx.HANG, i);
        match.carts.forEach((r, j) => { if (r.role === Role.RIDE && this.men[j].host === i) this.bail(j, i); });
    }

    private dangle(i: number, dt: number) {
        const c = this.match.carts[i], m = this.men[i], t = TUNE.hangTime - m.hang, k = 1 - Math.exp(-12 * dt), held = this.pulled(i);
        c.x += (m.edgeX + m.outX * OUTWARD + Math.sin(t * 4.3) * 0.1 - c.x) * k;
        c.y += (m.edgeY - DROP + (held ? this.tow.t * 0.5 : 0) + Math.sin(t * 9) * 0.05 - c.y) * k;
        c.z += (m.edgeZ + m.outZ * OUTWARD - c.z) * k;
        c.speed = 0;
        if (held) return; // 有人在拉就不倒數
        m.hang = Math.max(0, m.hang - dt);
        if (m.hang === 0) this.slip(i);
    }

    /** 手滑：車掉下去，安全繩把人送到隊友車上。沒有隊友的車可以送就先掛著，由 judge 判定。 */
    private slip(i: number) {
        const { match } = this, c = match.carts[i], host = this.driver(i);
        if (c.hasCart) {
            match.fx(Fx.DROP, i);
            c.hasCart = false;
            this.men[i].cartless = 0;
        }
        if (host < 0) return;
        this.climb(i, host, 0.9, 3.2);
        match.fx(Fx.SLIP, i, host);
    }

    /** 丟了車又徒步太久：安全繩送上隊友的車。正在拉人就等拉完。 */
    private recall(i: number, dt: number) {
        const m = this.men[i];
        if (m.rope <= 0 || this.pulledBy(i)) return;
        m.rope = Math.max(0.01, m.rope - dt);
        const host = m.rope > 0.01 || this.match.carts[i].bounced > 0 ? -1 : this.driver(i);
        if (host < 0) return;
        this.climb(i, host, 0.8, 2.6);
        this.match.fx(Fx.ROPED, i, host);
    }

    /** 能載人的隊友；沒有就 -1。 */
    driver(i: number) {
        return this.match.carts.findIndex((q, j) => j !== i && q.role === Role.DRIVE);
    }

    /** 拉人：救援者會被往崖邊拖，踩煞車頂住；往反方向開會拉得更快。 */
    private haul(dt: number) {
        const { tow, match } = this;
        if (!tow.on) return;
        const by = match.carts[tow.by], target = match.carts[tow.target], dx = target.x - by.x, dz = target.z - by.z, d = Math.max(0.01, Math.hypot(dx, dz)), x = dx / d, z = dz / d;
        if (target.role !== Role.HANG || by.role === Role.HANG || by.role === Role.FLY || by.bounced > 0 || by.flip > 0 || d > TUNE.rescueRange + 2.2) {
            tow.on = false;
            if (target.role === Role.HANG) match.fx(Fx.SLACK, tow.by, tow.target);
            return;
        }
        by.braced = true;
        const toward = by.vx * x + by.vz * z, away = Math.max(0, -(by.wishX * x + by.wishZ * z));
        if (by.role === Role.DRIVE && !by.wantBrake && toward < TUNE.dragSpeed) {
            const add = Math.min(TUNE.dragSpeed - toward, (TUNE.pullDrag + TUNE.coastDeceleration) * dt);
            by.vx += x * add;
            by.vz += z * add;
        }
        tow.t += dt / (TUNE.pullTime * (by.role === Role.FOOT ? 1.5 : 1)) * (1 + away * 0.5);
        if (tow.t < 1) return;
        tow.on = false;
        match.team.saves++;
        const i = tow.target, left = this.men[i].hang;
        if (!target.hasCart && by.role === Role.DRIVE) {
            this.climb(i, tow.by, 0.5, 1.8);
            match.fx(Fx.FISHED, tow.by, i, 0, left);
            return;
        }
        this.fly(i, 0.62, 2.1, this.clearing(i, by, target) ?? this.ashore(i), target.hasCart);
        target.face(TUNE.roadYaw); // 飛回來的途中車頭轉回道路方向
        match.fx(Fx.SAVED, tow.by, i, 0, left);
    }

    /** 抓上隊友的車，或由安全繩送上去；離得越遠飛越久。 */
    private climb(i: number, host: number, time: number, height: number) {
        const { carts } = this.match, c = carts[i], h = carts[host], m = this.men[i];
        m.host = host;
        m.rope = 0;
        this.fly(i, clamp(Math.hypot(c.x - h.x, c.y - h.y, c.z - h.z) / 24, time, 1.5), height, null, false);
        c.face(h.heading); // 途中先轉向座位的方向
    }

    /** 司機掉下去時，乘客往崖上跳：有人站在崖邊，才有機會把車拉回來。 */
    private bail(i: number, host: number) {
        this.men[i].host = -1;
        this.fly(i, 0.5, 1.6, this.ashore(host), false);
        this.men[i].rope = TUNE.hangTime;
    }

    /** 飛完落地：有車就開車，沒車就徒步。 */
    private stand(i: number) {
        const c = this.match.carts[i];
        c.freeze(false);
        c.role = c.hasCart ? Role.DRIVE : Role.FOOT;
        this.settle(i);
        this.match.protect(i, 1);
        this.match.fx(Fx.LAND, i, -1, 0, 0, c.x, c.y + 0.4, c.z, 0.2);
    }

    /** 下車或被甩出去：從座位的位置變成徒步。rope 是幾秒後由安全繩來接，0 是不接。 */
    private dismount(i: number, vx: number, vy: number, vz: number, rope: number) {
        const c = this.match.carts[i], m = this.men[i];
        if (c.role === Role.RIDE) {
            const at = this.seat(m.host);
            c.x = at.x;
            c.y += 0.6;
            c.z = at.z;
        }
        m.host = -1;
        m.flight = NONE;
        c.heave = 0;
        m.rope = rope;
        c.freeze(false);
        c.role = Role.FOOT;
        c.face(null);
        c.vx = vx;
        c.vy = vy;
        c.vz = vz;
        c.measure();
        c.knock(0.25, 0.5, 0.5);
        this.match.protect(i, 0.9);
    }

    private follow(i: number) {
        const c = this.match.carts[i], h = this.match.carts[this.men[i].host];
        c.x = h.x; c.y = h.y; c.z = h.z;
        c.vx = h.vx; c.vy = h.vy; c.vz = h.vz;
        c.speed = h.speed;
        c.grounded = h.grounded;
        c.mode = Mode.RIDE;
    }

    /** to 是落腳點；null 代表飛去 host 車上的座位，座位會跟著車移動。 */
    private fly(i: number, time: number, height: number, to: Point | null, keepsCart: boolean) {
        const c = this.match.carts[i], m = this.men[i];
        c.freeze(true);
        c.role = Role.FLY;
        c.face(null);
        c.grounded = false;
        c.mode = Mode.FLY;
        m.hang = m.fresh = c.heave = 0;
        m.flight = to ? SHORE : SEAT;
        m.fromX = c.x; m.fromY = c.y; m.fromZ = c.z;
        if (to) { m.toX = to.x; m.toY = to.y; m.toZ = to.z; }
        m.span = time;
        m.t = 0;
        m.arc = height;
        m.keepsCart = keepsCart;
    }

    private glide(i: number, dt: number) {
        const { carts } = this.match, c = carts[i], m = this.men[i], seat = m.flight === SEAT ? this.seat(m.host) : null;
        m.t = Math.min(1, m.t + dt / m.span);
        c.x = m.fromX + ((seat ? seat.x : m.toX) - m.fromX) * m.t;
        c.y = m.fromY + ((seat ? seat.y + SEAT_RISE : m.toY) - m.fromY) * m.t + m.arc * 4 * m.t * (1 - m.t);
        c.z = m.fromZ + ((seat ? seat.z : m.toZ) - m.fromZ) * m.t;
        if (m.t < 1) return;
        m.flight = NONE;
        if (!seat) { this.stand(i); return; }
        const h = carts[m.host];
        if (h.role === Role.HANG) this.bail(i, m.host); // 飛到一半，隊友也掉下去了
        else if (h.role !== Role.DRIVE) this.dismount(i, 0, 3, 0, TUNE.hangTime);
        else { c.role = Role.RIDE; c.face(null); this.follow(i); }
    }

    /** 到存點圈，或沒車滿時間，就在安全的地方補一台：先選好位置，過了前搖才出現。正在拉人就等拉完，不然繩子會脫手。 */
    private resupply(i: number, dt: number) {
        const { match } = this, c = match.carts[i], m = this.men[i];
        if (m.fresh <= 0) {
            if (m.cartless < 1.5 || !c.grounded || c.bounced > 0 || this.pulledBy(i)) return;
            const ring = match.course.checkpoints.some((r, k) => k > 0 && Math.hypot(r.x - c.x, r.z - c.z) < TUNE.ringRadius && Math.abs(r.y - c.y) < 1);
            if (!ring && m.cartless < TUNE.newCartTime) return;
            const s = this.clearing(i, c, { x: c.x + Math.cos(c.heading) * 3, y: c.y, z: c.z + Math.sin(c.heading) * 3 }, c.role === Role.FOOT);
            if (!s) return; // 旁邊沒有空位，晚一點再補
            m.toX = s.x; m.toY = s.y; m.toZ = s.z;
            m.fresh = match.pace.wind;
        }
        if ((m.fresh -= dt) >= 1e-6) return;
        m.fresh = 0;
        if (this.pulledBy(i)) return;
        const { vx, vz } = c, early = m.cartless < TUNE.newCartTime;
        c.freeze(false);
        c.role = Role.DRIVE;
        c.hasCart = true;
        c.x = m.toX;
        c.y = m.toY + 1.1;
        c.z = m.toZ;
        c.vx = vx * 0.9;
        c.vy = 0;
        c.vz = vz * 0.9;
        this.settle(i);
        match.protect(i, 0.9);
        match.fx(Fx.SPARE, i, -1, early ? 1 : 0, 0, m.toX, m.toY + 0.8, m.toZ, 0.4);
    }

    /** 在 p 旁邊約 2.9 m 找一塊放得下車、也沒有別台車的地面，越靠近 near 越好；here 為 true 時先試原地。 */
    private clearing(i: number, p: Point, near: Point, here = false): Point | null {
        const { carts, course } = this.match, solid = (x: number, z: number) => course.ground(x, p.y + 1.4, z, 2.6);
        const level = (x: number, z: number, y: number) => GRID.every((u) => GRID.every((w) => { const h = solid(x + u, z + w); return h !== null && Math.abs(h - y) < 0.45; })); // 底下要夠平，木箱上不算
        const free = (x: number, z: number) => !carts.some((c, j) => j !== i && (c.role === Role.DRIVE || c.role === Role.FOOT) && Math.hypot(c.x - x, c.z - z) < 2.6);
        const middle = here && free(p.x, p.z) ? solid(p.x, p.z) : null;
        if (middle !== null && level(p.x, p.z, middle)) return { x: p.x, y: middle, z: p.z };
        let best = Infinity, spot: Point | null = null;
        for (let k = 0; k < 16; k++) {
            const a = k * Math.PI / 8, dx = Math.cos(a), dz = Math.sin(a), x = p.x + dx * 2.9, z = p.z + dz * 2.9, y = solid(x, z), d = Math.hypot(x - near.x, z - near.z);
            if (y === null || Math.abs(y - p.y) > 0.7 || d >= best || !free(x, z) || !level(x, z, y)) continue;
            const rise = (y - p.y) / 2.9, l = Math.hypot(1, rise);
            if (course.cast(p.x, p.y + 0.6, p.z, dx / l, rise / l, dz / l, 4.2) >= 0) continue; // 中間隔著牆、欄杆或木箱
            best = d;
            spot = { x, y, z };
        }
        return spot;
    }

    /** 崖邊往內的落腳點；那裡沒有地面就回到他最後站穩的位置。 */
    private ashore(i: number): Point {
        const m = this.men[i], x = m.edgeX - m.outX * INLAND, z = m.edgeZ - m.outZ * INLAND, y = this.match.course.ground(x, m.edgeY + 1.4, z, 2.6);
        return y === null ? { x: m.safeX, y: m.safeY, z: m.safeZ } : { x, y, z };
    }

    /** 搭車的座位在世界中的位置。 */
    seat(host: number): Point {
        const h = this.match.carts[host], s = Math.sin(h.heading), c = Math.cos(h.heading);
        return { x: h.x + c * SEAT_AT.x - s * SEAT_AT.z, y: h.y + SEAT_AT.y, z: h.z + s * SEAT_AT.x + c * SEAT_AT.z };
    }

    /** 還有車能開，或還有人能把掛著的車拉回來，就繼續；否則全隊回共同存點。 */
    private judge(dt: number) {
        const { match, men } = this, { carts, team } = match, drivable = carts.some((c, i) => c.role === Role.DRIVE || men[i].flight !== NONE && men[i].keepsCart);
        const savable = carts.some((c, i) => c.hasCart && men[i].hang > 0) && carts.some((c) => c.role === Role.FOOT || c.role === Role.FLY);
        if (drivable || savable) { team.doom = 0; return; }
        if (team.doom === 0) match.fx(Fx.STRANDED);
        team.doom += dt;
        if (team.doom > 1.4) match.regroup(RESET_ALL);
    }
}
