import { Cart, clamp, Mode, Role } from './Cart';
import { Fx, RESET_ALL } from './Events';
import type { Match } from './Match';
import type { Point } from './Path';
import { TUNE } from './Tuning';

/** 情境互動的種類：拉人、抓上隊友的車、載徒步的隊友、跳車、離隊伍太遠時叫安全繩、鉤住前車、解開拖繩 */
export const KINDS = ['rescue', 'board', 'scoop', 'jump', 'call', 'hook', 'unhook'] as const;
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
    /** 卡在路邊的夾角裡，踩不到地多久了 */
    stuck = 0;
    /** 掛著時，誰正在拉我（沒有是 -1）、拉上來多少 0～1 */
    puller = -1;
    pull = 0;
    /** 沒有車多久了；新車的位置（toX～toZ）選好了，還有幾秒出現 */
    cartless = 0;
    fresh = 0;
    /** 意外丟了車的人，安全繩還有幾秒來接；0 是不接（自己跳車的） */
    rope = 0;
    /** 助推冷卻 */
    push = 0;
    /** 搭誰的車、坐第幾個位子 */
    host = -1;
    seat = 0;
    flips = 0;
    /** 飛行：目的地種類、起點、終點、總秒數、進度 0～1、弧線高度、落地後還有沒有車 */
    flight = NONE;
    fromX = 0; fromY = 0; fromZ = 0;
    toX = 0; toY = 0; toZ = 0;
    span = 0;
    t = 0;
    arc = 0;
    keepsCart = false;
    /** 救了幾個人、搭了幾秒的便車，過關畫面用 */
    saved = 0;
    rode = 0;
}

/** 掛著時離崖邊往外、往下幾公尺；從崖邊往內幾公尺是落腳點 */
const OUTWARD = 1.5, DROP = 1.15, INLAND = 2.4;
/** 放車前要檢查的格點；間距小於 1 m，木箱才不會剛好漏掉 */
const GRID = [-1.1, -0.37, 0.37, 1.1];
/** 搭車時站的位置（相對駕駛的車，-Z 是車頭）：先抓在車尾兩側，再來是車身兩側，最後站到車斗後緣上，都不會擋住駕駛 */
export const SEATS_AT = [[0.6, 0.05, 1.2], [-0.6, 0.05, 1.2], [1.12, 0.05, 0.25], [-1.12, 0.05, 0.25], [0, 0.75, 1.05]] as const;
/** 飛向座位時瞄準的高度比座位高一點，落下來才是坐上去 */
const SEAT_RISE = 0.35;

/**
 * 救援與搭便車的裁判，由 Match 每一步推進。
 * 掉出邊緣 → 抓繩 4 秒 → 隊友拉回來（車還在），或手滑、由安全繩送上隊友的車。
 * 嚴重翻車 → 車解體，徒步追車；4 秒內沒搭上就由安全繩送上隊友的車。
 * 沒有車的人到存點圈、維修站或滿 15 秒領新車；全員都沒有車、也沒有人能救，才共同重生。
 */
export class Rescue {
    readonly men: Man[];

    constructor(private readonly match: Match) {
        this.men = match.carts.map(() => new Man());
    }

    /** 重新開始：清掉所有人的倒數與狀態。 */
    reset() {
        this.match.team.doom = 0;
        for (const i of this.match.roster) {
            this.men[i].cartless = this.men[i].rope = 0;
            this.settle(i);
        }
    }

    /** 剛站穩或剛領到車：清掉掛著、搭車、飛行的狀態。沒有車的人保留補車與安全繩的倒數。 */
    private settle(i: number) {
        const m = this.men[i], c = this.match.carts[i];
        m.hang = m.push = m.fresh = m.pull = c.heave = 0;
        if (c.hasCart) m.cartless = m.rope = 0;
        m.host = m.puller = -1;
        m.flight = NONE;
        m.flips = c.flips;
        this.match.tie.clear(i);
        this.stood(m, c);
        c.face(null);
        this.release(i);
    }

    /** 記住最後站穩的位置。 */
    private stood(m: Man, c: Point) {
        m.safeX = c.x;
        m.safeY = c.y;
        m.safeZ = c.z;
        m.stuck = 0;
    }

    /** 第 i 位正在拉誰；沒有是 -1。 */
    pulling(i: number) {
        for (const j of this.match.roster) if (this.men[j].puller === i) return j;
        return -1;
    }

    /** 第 i 位正在拉誰，包含共用安全繩上幫忙撐住的；沒有是 -1。 */
    holding(i: number) {
        const { roster, carts, tie } = this.match, own = this.pulling(i);
        return own >= 0 ? own : roster.find((j) => carts[j].role === Role.HANG && tie.holders(j).indexOf(i) >= 0) ?? -1;
    }

    /** 第 i 位放開手上的繩子。 */
    private release(i: number) {
        const j = this.pulling(i);
        if (j >= 0) { this.men[j].puller = -1; this.men[j].pull = 0; }
    }

    /** 搭在第 i 位車上的人，包含正要飛上去的。 */
    riders(i: number) {
        return this.match.roster.filter((j) => this.men[j].host === i && j !== i);
    }

    /** 中途加入的人：從隊友上方由安全繩垂下來坐好；沒有人開車就留在存點，用自己的車。 */
    arrive(i: number) {
        const { carts } = this.match, c = carts[i];
        Object.assign(this.men[i], new Man());
        this.settle(i);
        const host = this.driver(i);
        if (host < 0) return;
        const h = carts[host];
        c.hasCart = false;
        c.x = h.x; c.y = h.y + 9; c.z = h.z;
        c.at = h.at;
        this.climb(i, host, 1.3, 0);
    }

    /** 有人要離開：他拉著的、搭他車的、正要飛去他車上的，都放開。 */
    forget(i: number) {
        const { carts } = this.match, c = carts[i];
        this.release(i);
        for (const j of this.riders(i)) this.dismount(j, c.vx * 0.8, 4, c.vz * 0.8, TUNE.hangTime);
    }

    // ---------- 情境互動 ----------

    /** 現在按空白鍵會做什麼，好幾個人都可以時找最近的；救援優先，其次搭車、跳車，最後才是拖曳鉤。介面也用它顯示提示。late 是預備動作做完那一刻，放寬一點才不會按了沒反應。 */
    option(i: number, late = false): Option | null {
        const { match, men } = this, { carts } = match, c = carts[i], more = late ? 1 : 0;
        if (match.work.busy(i) || this.pulling(i) >= 0 || c.role === Role.HANG || c.role === Role.FLY || c.flip > 0 || c.bounced > 0) return null;
        const find = (range: number, drop: number, ok: (q: Cart, j: number) => boolean) => {
            let best = range + more, found = -1;
            for (const j of match.roster) {
                const q = carts[j], d = Math.hypot(q.x - c.x, q.z - c.z);
                if (j !== i && d <= best && Math.abs(q.y - c.y) < drop + more && ok(q, j)) { best = d; found = j; }
            }
            return found;
        };
        const hung = c.grounded || late ? find(TUNE.rescueRange, 3.5, (q, j) => q.role === Role.HANG && men[j].hang > 0 && men[j].puller < 0) : -1;
        if (hung >= 0) return { kind: 'rescue', target: hung };
        if (c.role === Role.RIDE) return { kind: 'jump', target: men[i].host };
        const foot = c.role === Role.FOOT, other = find(TUNE.hitchRange, 1.6, (q) => q.role === (foot ? Role.DRIVE : Role.FOOT) && q.flip <= 0 && q.bounced <= 0);
        if (other >= 0) return { kind: foot ? 'board' : 'scoop', target: other };
        const host = this.behind(i) > TUNE.callRange - more ? this.driver(i) : -1;
        if (host >= 0) return { kind: 'call', target: host };
        if (match.hooks.of(i) >= 0) return { kind: 'unhook', target: match.hooks.partner(i) };
        const front = match.hooks.aim(i, more);
        return front < 0 ? null : { kind: 'hook', target: front };
    }

    /** 最近的隊友在前面幾公尺；自己不是最後一個就是 0。 */
    behind(i: number) {
        const { carts, roster } = this.match, { at } = carts[i];
        return Math.max(0, Math.min(...roster.filter((j) => j !== i && carts[j].role !== Role.HANG).map((j) => carts[j].at - at)));
    }

    /** 按下空白鍵：做得到就先做預備動作，過了前搖才生效。 */
    act(i: number) {
        const { match } = this, c = match.carts[i];
        if (c.reach > 0 || match.work.busy(i)) return;
        const o = this.option(i);
        if (o) {
            c.reach = match.pace.wind;
            c.reachFor = KINDS.indexOf(o.kind);
            c.reachYaw = c.look + (Math.sign(c.stickX) || (match.spots[i].d > 0 ? -1 : 1)) * Math.PI / 2; // 按下時就決定往哪邊跳，起跳前才換方向的話，隊友的畫面會來不及知道
        } else if (this.pulling(i) < 0 && c.role !== Role.HANG && match.roster.some((j) => j !== i && this.men[j].hang > 0)) match.fx(Fx.FAR, i);
    }

    /** 預備動作做完：還做得到同一件事才生效；中途被撞、被載走就作罷。 */
    grasp(i: number) {
        const { match } = this, { carts } = match, c = carts[i], o = this.option(i, true);
        c.reach = 0;
        if (o?.kind !== KINDS[c.reachFor]) return;
        if (o.kind === 'rescue') this.hold(i, o.target);
        else if (o.kind === 'jump') {
            const h = carts[o.target];
            this.dismount(i, h.vx * 0.8 + Math.sin(c.reachYaw) * 4.5, 6, h.vz * 0.8 - Math.cos(c.reachYaw) * 4.5, 0);
            match.fx(Fx.JUMP, i, o.target);
        } else if (o.kind === 'board') {
            this.climb(i, o.target, 0.34, 0.8);
            match.fx(Fx.BOARD, i, o.target);
        } else if (o.kind === 'scoop') {
            this.climb(o.target, i, 0.34, 0.8);
            match.fx(Fx.SCOOP, i, o.target);
        } else if (o.kind === 'hook') match.hooks.attach(i, o.target);
        else if (o.kind === 'unhook') match.hooks.release(i);
        else {
            this.lift(i, o.target);
            match.fx(Fx.CALL, i, o.target);
        }
    }

    /** 安全繩把人帶到隊友車上，自己的車留在原地不要了。 */
    private lift(i: number, host: number) {
        const { match } = this, c = match.carts[i], bond = match.pair(i);
        if (bond) match.unlink(bond);
        for (const j of this.riders(i)) this.dismount(j, c.vx * 0.5, 4, c.vz * 0.5, TUNE.hangTime);
        c.hasCart = false;
        this.men[i].cartless = 0;
        this.climb(i, host, 1.2, 9, 3);
    }

    /** 送回路上的某個地方：接力機關關上、走錯車道時用。車還在就連車一起。 */
    back(i: number, s: number, d: number) {
        const { match } = this, c = match.carts[i], bond = match.pair(i), { course } = match, top = course.top(s, d), p = course.path.place(s, d, 0);
        if (bond) match.unlink(bond);
        for (const j of this.riders(i)) this.back(j, s - 2.5, d); // 乘客跟著一起回去
        this.release(i);
        this.men[i].host = -1;
        c.swing = c.reach = 0;
        this.fly(i, 1.1, 4.5, { x: p.x, y: top ?? p.y, z: p.z }, c.hasCart);
        c.face(course.path.at(s).yaw);
    }

    /** 掉出去又沒掛住的人，由安全繩帶回隊友車上；沒有人能帶就回傳 false。 */
    retrieve(i: number) {
        const host = this.driver(i);
        if (host < 0) return false;
        this.lift(i, host);
        this.match.fx(Fx.SLIP, i, host);
        return true;
    }

    // ---------- 每一步 ----------

    /** 駕駛之前：乘客的重心與助推先作用到駕駛的車上。 */
    assist(dt: number) {
        const { match, men } = this, { carts } = match;
        for (const i of match.roster) {
            const c = carts[i], m = men[i];
            m.push = Math.max(0, m.push - dt);
            if (c.role !== Role.RIDE) continue;
            const h = carts[m.host], { speed } = h;
            if (h.role !== Role.DRIVE || h.flip > 0) continue;
            if (speed > 1 && h.grounded && h.kick <= 0) { // 往旁邊壓重心，車子稍微偏過去
                // 駕駛有踩油門時幫忙轉向；滑行時只輕推，不能當成駕駛在轉向，否則側向抓地會把車煞住。好幾個人一起壓，力道不會照人數加倍
                const nx = -h.vz / speed, nz = h.vx / speed, lean = (c.wishX * nx + c.wishZ * nz) / Math.sqrt(this.riders(m.host).length), gas = Math.min(1, Math.hypot(h.wishX, h.wishZ)), steer = lean * 0.3 * gas, nudge = lean * 5 * (1 - gas) * dt;
                h.wishX += nx * steer;
                h.wishZ += nz * steer;
                const l = Math.max(1, Math.hypot(h.wishX, h.wishZ));
                h.wishX /= l;
                h.wishZ /= l;
                h.vx += nx * nudge;
                h.vz += nz * nudge;
            }
            if (c.heave <= 0) { // 先蹬腿，過了前搖才推到；駕駛正在煞車就不推
                if (c.stickY <= 0 || m.push > 0 || !h.grounded || h.kick > 0 || h.wantBrake || match.work.calm(h)) continue;
                c.heave = match.pace.wind;
                m.push = TUNE.pushCooldown;
            }
            if ((c.heave -= dt) >= 1e-6) continue;
            c.heave = 0;
            if (!h.grounded || h.kick > 0) { m.push = 0; continue; } // 車子剛好離地或被撞，這一下不算
            const dx = speed > 1.5 ? h.vx / speed : Math.sin(h.heading), dz = speed > 1.5 ? h.vz / speed : -Math.cos(h.heading), add = clamp(TUNE.maxSpeed + TUNE.pushLimit - speed, 0, TUNE.pushSpeed);
            h.vx += dx * add;
            h.vz += dz * add;
            h.measure(); // 讓駕駛端知道這是外力，超過極速的部分才會慢慢掉而不是立刻被切掉
            match.fx(Fx.PUSH, i, m.host, 0, 0, h.x - dx * 1.4, h.y + 0.5, h.z - dz * 1.4, 0);
        }
    }

    /** 駕駛與碰撞之後：翻車輕重、墜落、掛繩、拉人、飛行、補車、全隊重生。 */
    step(dt: number) {
        const { match, men } = this, { carts, roster } = match;
        for (const i of roster) carts[i].braced = match.work.tied && this.holding(i) >= 0; // 串在共用安全繩上的，兩邊的人都算在拉
        if (match.work.carrying) { // 渡台上的人和車都固定在台面上
            for (const i of roster) if (carts[i].role === Role.RIDE) this.follow(i, 0);
            return;
        }
        for (const i of roster) {
            const c = carts[i], m = men[i], paired = !!match.pair(i);
            if (c.flips !== m.flips) { m.flips = c.flips; this.flipped(i, paired); }
            m.cartless = c.hasCart ? 0 : m.cartless + dt;
            if (m.flight) this.glide(i, dt);
            else if (c.role === Role.HANG) { this.belay(i); this.dangle(i, dt); }
            else if (c.role === Role.RIDE) this.follow(i, dt);
            else if (c.grounded) this.stood(m, c);
            else if (!paired && (this.falling(i) || this.wedged(i, dt))) this.tumble(i);
            if (c.role === Role.FOOT) this.recall(i, dt);
            if (!c.hasCart && (c.role === Role.FOOT || c.role === Role.RIDE)) this.resupply(i, dt);
        }
        for (const i of roster) if (men[i].puller >= 0) this.haul(i, dt);
        this.judge(dt);
    }

    /** 車子移動之後，乘客跟到駕駛的位置。 */
    settleRiders() {
        const { carts, roster } = this.match;
        for (const i of roster) {
            const c = carts[i];
            if (c.role !== Role.RIDE) continue;
            const h = carts[this.men[i].host];
            c.x = h.x;
            c.y = h.y;
            c.z = h.z;
            c.at = h.at;
            c.heading = h.heading;
        }
    }

    /** 輕微翻車自動扶正，但會把乘客甩下去；嚴重翻車整台解體。合著車時有隊友穩住，不會解體。 */
    private flipped(i: number, paired: boolean) {
        const { flipFrom } = this.match.carts[i];
        if (!paired && flipFrom > TUNE.wreckSpeed) this.wreck(i, flipFrom);
        else this.shake(i);
    }

    /** 把車上的乘客都甩下去。 */
    private shake(i: number) {
        const { match } = this, c = match.carts[i];
        this.riders(i).forEach((j, k) => { if (match.carts[j].role === Role.RIDE) this.dismount(j, c.vx * 0.9 + (k % 2 ? -2 : 2), 7, c.vz * 0.9 + k, TUNE.hangTime); });
    }

    /** 車子整台解體，人飛出去徒步。speed 是起煞或被打中時的速度。 */
    wreck(i: number, speed: number) {
        const { match } = this, c = match.carts[i];
        this.shake(i);
        match.fx(Fx.WRECK, i, -1, 0, speed, c.x, c.y + 1, c.z, 0.9);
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

    /** 掉出路面，底下也沒有地方可以落腳。 */
    falling(i: number) {
        const { course, carts } = this.match, c = carts[i];
        return c.vy <= 0 && c.y < Math.min(this.men[i].safeY, course.floor(c.at)) - 1.1 && course.ground(c.x, c.y + 0.5, c.z, 12, c.at) === null;
    }

    /** 半個車身掉出路邊，卡在橋和下一塊路面的夾角裡：開不動也掉不下去。卡一下子就算掉出去，換人來拉。 */
    private wedged(i: number, dt: number) {
        const { course, carts } = this.match, c = carts[i], m = this.men[i];
        m.stuck = c.speed < 1.2 && Math.abs(c.vy) < 1.2 && course.ground(c.x, c.y + 0.5, c.z, 12, c.at) === null ? m.stuck + dt : 0;
        return m.stuck > 0.8;
    }

    /** 掉出去了：跟著崩落的路掉下去就回到橋頭重來，其他地方掛在崖邊等人拉。 */
    private tumble(i: number) {
        const { match } = this, k = match.sunk(match.carts[i].at);
        if (k < 0) { this.hang(i); return; }
        const { x, y, z } = match.carts[i], lane = match.roster.indexOf(i) - (match.roster.length - 1) / 2;
        match.slides[k].fails++;
        match.team.falls++;
        match.hooks.cut(i);
        this.back(i, match.route.falls[k].s0 - TUNE.dashBack, lane * 2.4);
        match.fx(Fx.SUNK, i, -1, k, 0, x, y + 1, z, 0.4);
    }

    /** 掛到最近的崖邊。 */
    private hang(i: number) {
        const { match } = this, { course } = match, c = match.carts[i], m = this.men[i], { vx, vy, vz } = c;
        const low = course.floor(c.at), top = Math.max(m.safeY, low) + 1.6, deep = top - Math.min(m.safeY, low) + 1.8, floor = (x: number, z: number) => course.ground(x, top, z, deep, c.at), turn = Math.PI / 8;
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
        m.hang = match.route.nets.some((n) => c.at > n.from - 2 && c.at < n.to + 2) ? TUNE.netTime : TUNE.hangTime;
        m.rope = m.fresh = m.pull = m.stuck = 0;
        m.puller = -1;
        this.release(i);
        c.freeze(true);
        c.role = Role.HANG;
        c.grounded = false;
        c.swing = 0;
        c.face(Math.atan2(-m.outX, m.outZ)); // 車頭轉回來面向崖邊
        c.mode = Mode.HELP;
        match.team.falls++;
        match.fx(Fx.HANG, i);
        const partner = match.hooks.partner(i), q = match.carts[partner];
        match.hooks.cut(i);
        if (q?.grounded && Math.hypot(q.x - c.x, q.z - c.z) < TUNE.rescueRange + 1.5) this.hold(partner, i); // 正好用拖曳鉤連著：直接變成拉人
        for (const j of this.riders(i)) if (match.carts[j].role === Role.RIDE) this.bail(j, i);
        if (match.work.tied) match.tie.drop(i, vx, vy, vz);
    }

    /** 串著共用安全繩時，繩子上相鄰的人自動拉住掉下去的人，不必按鍵。兩邊都有人就由近的那個主拉，另一個幫忙撐。 */
    private belay(i: number) {
        const { match, men } = this, { carts } = match, m = men[i], far = (j: number) => Math.hypot(carts[j].x - carts[i].x, carts[j].z - carts[i].z);
        if (!match.work.tied || m.puller >= 0 || m.hang <= 0) return;
        const list = match.tie.holders(i).filter((j) => this.pulling(j) < 0).sort((a, b) => far(a) - far(b) || a - b);
        if (list.length) this.hold(list[0], i);
    }

    /** 第 i 位開始拉掛在崖邊的第 j 位。 */
    private hold(i: number, j: number) {
        this.men[j].puller = i;
        this.men[j].pull = 0;
        this.match.fx(Fx.GRAB, i, j);
    }

    private dangle(i: number, dt: number) {
        const c = this.match.carts[i], m = this.men[i], t = m.hang, k = 1 - Math.exp(-12 * dt);
        if (this.match.work.tied && this.match.tie.knots[i].loose) { this.match.tie.fall(c, m.outX, m.outZ, dt); return; }
        c.x += (m.edgeX + m.outX * OUTWARD + Math.sin(t * 4.3) * 0.1 - c.x) * k;
        c.y += (m.edgeY - DROP + m.pull * 0.5 + Math.sin(t * 9) * 0.05 - c.y) * k;
        c.z += (m.edgeZ + m.outZ * OUTWARD - c.z) * k;
        c.speed = 0;
        if (m.puller >= 0) return; // 有人在拉就不倒數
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
        if (m.rope <= 0 || this.pulling(i) >= 0) return;
        m.rope = Math.max(0.01, m.rope - dt);
        const host = m.rope > 0.01 || this.match.carts[i].bounced > 0 ? -1 : this.driver(i);
        if (host < 0) return;
        this.climb(i, host, 0.8, 2.6);
        this.match.fx(Fx.ROPED, i, host);
    }

    /** 離第 i 位最近、正在開車的隊友；已經載很多人的排後面。沒有就 -1。 */
    driver(i: number) {
        const { carts, roster } = this.match, c = carts[i];
        let best = Infinity, found = -1;
        for (const j of roster) {
            const q = carts[j];
            if (j === i || q.role !== Role.DRIVE) continue;
            const cost = Math.hypot(q.x - c.x, q.y - c.y, q.z - c.z) + this.riders(j).length * 6;
            if (cost < best) { best = cost; found = j; }
        }
        return found;
    }

    /** 拉起第 i 位：救援者會被往崖邊拖，踩煞車頂住；往反方向開會拉得更快。串著共用安全繩時怎麼拖在 Tie，而且不會脫手。 */
    private haul(i: number, dt: number) {
        const { match } = this, { tied } = match.work, m = this.men[i], j = m.puller, by = match.carts[j], target = match.carts[i], dx = target.x - by.x, dz = target.z - by.z, d = Math.max(0.01, Math.hypot(dx, dz)), x = dx / d, z = dz / d, upset = by.bounced > 0 || by.flip > 0;
        if (target.role !== Role.HANG || !by.here || by.role !== Role.DRIVE && by.role !== Role.FOOT || !tied && (upset || d > TUNE.rescueRange + 2.2)) {
            m.puller = -1;
            m.pull = 0;
            if (target.role === Role.HANG && !tied) match.fx(Fx.SLACK, j, i);
            return;
        }
        by.braced = true;
        if (tied && (upset || !match.tie.firm(i))) return;
        const toward = by.vx * x + by.vz * z, away = Math.max(0, -(by.wishX * x + by.wishZ * z));
        if (!tied && by.role === Role.DRIVE && !by.wantBrake && toward < TUNE.dragSpeed) {
            const add = Math.min(TUNE.dragSpeed - toward, (TUNE.pullDrag + TUNE.coastDeceleration) * dt);
            by.vx += x * add;
            by.vz += z * add;
        }
        m.pull += dt / ((tied ? TUNE.tieTime : TUNE.pullTime) * (by.role === Role.FOOT ? 1.5 : 1)) * (1 + away * 0.5);
        if (m.pull < 1) return;
        const left = m.hang;
        m.puller = -1;
        m.pull = 0;
        match.team.saves++;
        this.men[j].saved++;
        if (!target.hasCart && by.role === Role.DRIVE) {
            this.climb(i, j, 0.5, 1.8);
            match.fx(Fx.FISHED, j, i, 0, left);
            return;
        }
        this.fly(i, 0.62, 2.1, this.clearing(i, by, tied ? match.tie.berth(i, j) : target) ?? this.ashore(i), target.hasCart);
        target.face(match.spots[j].yaw); // 飛回來的途中車頭轉回道路方向
        match.fx(Fx.SAVED, j, i, 0, left);
    }

    /** 抓上隊友的車，或由安全繩送上去；離得越遠飛越久，最多 most 秒。 */
    private climb(i: number, host: number, time: number, height: number, most = 1.5) {
        const { carts } = this.match, c = carts[i], h = carts[host], m = this.men[i], taken = this.riders(host).filter((j) => j !== i).map((j) => this.men[j].seat);
        m.seat = Math.max(0, SEATS_AT.findIndex((_, k) => taken.indexOf(k) < 0));
        m.host = host;
        m.rope = 0;
        this.release(i);
        this.fly(i, clamp(Math.hypot(c.x - h.x, c.y - h.y, c.z - h.z) / (most > 1.5 ? 45 : 24), time, most), height, null, false);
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
            const at = this.place(m.host, m.seat);
            c.x = at.x;
            c.y += 0.6;
            c.z = at.z;
        }
        m.host = -1;
        m.flight = NONE;
        c.heave = 0;
        m.rope = rope;
        this.release(i);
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

    private follow(i: number, dt: number) {
        const c = this.match.carts[i], h = this.match.carts[this.men[i].host];
        this.men[i].rode += dt;
        c.x = h.x; c.y = h.y; c.z = h.z;
        c.vx = h.vx; c.vy = h.vy; c.vz = h.vz;
        c.at = h.at;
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
        const { carts, course } = this.match, c = carts[i], m = this.men[i], seat = m.flight === SEAT ? this.place(m.host, m.seat) : null;
        m.t = Math.min(1, m.t + dt / m.span);
        c.x = m.fromX + ((seat ? seat.x : m.toX) - m.fromX) * m.t;
        c.y = m.fromY + ((seat ? seat.y + SEAT_RISE : m.toY) - m.fromY) * m.t + m.arc * 4 * m.t * (1 - m.t);
        c.z = m.fromZ + ((seat ? seat.z : m.toZ) - m.fromZ) * m.t;
        if (!seat) course.track(c);
        else c.at += (carts[m.host].at - c.at) * Math.min(1, dt / (m.span * (1 - m.t) + dt)); // 可能一口氣飛過好幾個彎，里程直接照比例算
        if (m.t < 1) return;
        m.flight = NONE;
        if (!seat) { this.stand(i); return; }
        const h = carts[m.host];
        if (h.role === Role.HANG) this.bail(i, m.host); // 飛到一半，隊友也掉下去了
        else if (h.role !== Role.DRIVE) this.dismount(i, 0, 3, 0, TUNE.hangTime);
        else { c.role = Role.RIDE; c.face(null); this.follow(i, 0); }
    }

    /** 沒有車的人站的地方能不能領車：存點圈是整條路寬，維修站是一個圈。 */
    private supplied(i: number) {
        const { route, spots } = this.match, { s, d } = spots[i];
        return route.stops.some((r, k) => k > 0 && Math.abs(r.s - s) < TUNE.ringRadius) || route.depots.some((r) => Math.hypot(r.s - s, r.d - d) < TUNE.ringRadius + 0.8);
    }

    /** 到存點圈或維修站，或沒車滿時間，就在安全的地方補一台：先選好位置，過了前搖才出現。正在拉人就等拉完，不然繩子會脫手。 */
    private resupply(i: number, dt: number) {
        const { match } = this, c = match.carts[i], m = this.men[i], pulling = this.pulling(i) >= 0;
        if (m.fresh <= 0) {
            if (m.cartless < 1.5 || !c.grounded || c.bounced > 0 || pulling || m.cartless < TUNE.newCartTime && !this.supplied(i)) return;
            const s = this.clearing(i, c, { x: c.x + Math.cos(c.heading) * 3, y: c.y, z: c.z + Math.sin(c.heading) * 3 }, c.role === Role.FOOT);
            if (!s) return; // 旁邊沒有空位，晚一點再補
            m.toX = s.x; m.toY = s.y; m.toZ = s.z;
            m.fresh = match.pace.wind;
        }
        if ((m.fresh -= dt) >= 1e-6) return;
        m.fresh = 0;
        if (pulling) return;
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
    private clearing(i: number, p: Cart, near: Point, here = false): Point | null {
        const { carts, course, roster } = this.match, solid = (x: number, z: number) => course.ground(x, p.y + 1.4, z, 2.6, p.at);
        const level = (x: number, z: number, y: number) => GRID.every((u) => GRID.every((w) => { const h = solid(x + u, z + w); return h !== null && Math.abs(h - y) < 0.45; })); // 底下要夠平，木箱上不算
        const free = (x: number, z: number) => !roster.some((j) => { const c = carts[j]; return j !== i && (c.role === Role.DRIVE || c.role === Role.FOOT) && Math.hypot(c.x - x, c.z - z) < 2.6; });
        const middle = here && free(p.x, p.z) ? solid(p.x, p.z) : null;
        if (middle !== null && level(p.x, p.z, middle)) return { x: p.x, y: middle, z: p.z };
        let best = Infinity, spot: Point | null = null;
        for (let k = 0; k < 16; k++) {
            const a = k * Math.PI / 8, dx = Math.cos(a), dz = Math.sin(a), x = p.x + dx * 2.9, z = p.z + dz * 2.9, y = solid(x, z), d = Math.hypot(x - near.x, z - near.z);
            if (y === null || Math.abs(y - p.y) > 0.7 || d >= best || !free(x, z) || !level(x, z, y)) continue;
            const rise = (y - p.y) / 2.9, l = Math.hypot(1, rise);
            if (course.cast(p.x, p.y + 0.6, p.z, dx / l, rise / l, dz / l, 4.2, p.at) >= 0) continue; // 中間隔著牆或木箱
            best = d;
            spot = { x, y, z };
        }
        return spot;
    }

    /** 崖邊往內的落腳點；那裡沒有地面就回到他最後站穩的位置。 */
    private ashore(i: number): Point {
        const m = this.men[i], x = m.edgeX - m.outX * INLAND, z = m.edgeZ - m.outZ * INLAND, y = this.match.course.ground(x, m.edgeY + 1.4, z, 2.6, this.match.carts[i].at);
        return y === null ? { x: m.safeX, y: m.safeY, z: m.safeZ } : { x, y, z };
    }

    /** 第 host 位車上第 seat 個位子在世界中的位置。 */
    place(host: number, seat: number): Point {
        const h = this.match.carts[host], [x, y, z] = SEATS_AT[seat], s = Math.sin(h.heading), c = Math.cos(h.heading);
        return { x: h.x + c * x - s * z, y: h.y + y, z: h.z + s * x + c * z };
    }

    /** 還有車能開，或還有人能把掛著的車拉回來，就繼續；否則全隊回共同存點。 */
    private judge(dt: number) {
        const { match, men } = this, { carts, team, roster } = match, drivable = roster.some((i) => carts[i].role === Role.DRIVE || men[i].flight !== NONE && men[i].keepsCart);
        const savable = roster.some((i) => carts[i].hasCart && men[i].hang > 0) && roster.some((i) => carts[i].role === Role.FOOT || carts[i].role === Role.FLY);
        if (!roster.length || drivable || savable) { team.doom = 0; return; }
        if (team.doom === 0) match.fx(Fx.STRANDED);
        team.doom += dt;
        if (team.doom > 1.4) match.regroup(RESET_ALL);
    }
}
