import { Cart, clamp, Drive, Role, wrap } from './Cart';
import { Course } from './Course';
import { Fx, GameEvent, RESET_ASKED, RESET_FELL } from './Events';
import { Spot } from './Path';
import { Rescue } from './Rescue';
import type { Route } from './Route';
import { load, save, sizeOf, wipe } from './State';
import { DT, TUNE } from './Tuning';
import { Work } from './Work';

/** 一間房最多幾個人；兩台車扣成一組，最多三組 */
export const SEATS = 6, PAIRS = SEATS / 2;
/** 兩車中心近於這個距離就算碰到 m（碰撞殼半徑 1.1 的兩倍） */
const TOUCH = 2.2;
/** 合車後兩車中心的距離；大於碰撞殼直徑，兩台車不會互相推擠。拉扯到快彈開時每台再往外多拉 STRETCH */
const SPACING = 2.36, STRETCH = 0.62;
/** 有人按重來之後，其他人幾秒內也按才算全隊同意 */
const RETRY_TIME = 8;

/**
 * 車鉤：兩台車並排扣成雙人車。兩台仍各自受重力與碰撞，用同一組合力推動，
 * 再用位置修正拉回並排，所以過坡、擦護欄、單邊懸空都自然成立。
 */
export class Bond {
    on = false;
    /** 左邊、右邊那台是第幾位 */
    left = 0;
    right = 0;
    yaw = 0;
    /** 輕輕靠上時，還有幾秒才扣住；這段時間兩台車先慢慢吸在一起 */
    latch = 0;
    /** 已經反向拉扯的秒數 */
    tug = 0;
    age = 0;
    /** 整台雙人車的車速；兩台車各自的速度還含有拉回並排的修正量 */
    speed = 0;

    /** 車鉤扣住了，不是還在吸過去 */
    get locked() {
        return this.on && this.latch <= 0;
    }
}

/** 由伺服器依房間的延遲決定，跟著快照傳給每台電腦；重來時保留。 */
export class Pace {
    /** 現在的前搖秒數 */
    wind = TUNE.windup;
}

/** 全隊共用的計時與統計，過關畫面用。 */
export class Team {
    time = 0;
    crashes = 0;
    saves = 0;
    falls = 0;
    resets = 0;
    /** 大家都沒有車之後過了幾秒 */
    doom = 0;
}

/** 礦坑裡會動的東西。 */
export class Mine {
    /** 完成了幾道機關；升起了哪些橋的護欄（位元） */
    done = 0;
    raised = 0;
    /** 搖晃的橋來回的時間 */
    clock = 0;
}

/** 一組採礦機：動作進度（秒）、快慢 0～1、還要停幾秒。 */
export class Gang {
    phase = 0;
    rate = 1;
    halt = 0;
}

/**
 * 多人互動的唯一裁判：每一步依固定順序推進每台車，判定撥人、追撞、合車、拉扯分離、採礦機與存點；墜落救援與搭便車在 Rescue，全員合作的機關在 Work。
 * 不碰引擎、瀏覽器與網路：伺服器用它判定，每台電腦用同一份先算出畫面，再依伺服器的快照校正。
 */
export class Match {
    readonly course: Course;
    readonly carts = Array.from({ length: SEATS }, () => new Cart());
    readonly bonds = Array.from({ length: PAIRS }, () => new Bond());
    readonly team = new Team();
    readonly pace = new Pace();
    readonly mine = new Mine();
    readonly gangs: Gang[];
    readonly crew = new Rescue(this);
    readonly work: Work;
    /** 這一步發生的事，下一步開始時清掉 */
    readonly events: GameEvent[] = [];
    /** 在玩的是哪幾位，由小到大 */
    roster: number[] = [];
    /** 每台車所在的里程、左右位置、道路方向與坡度；每一步重算，不用存 */
    readonly spots = this.carts.map(() => new Spot());
    private readonly parts: object[];
    readonly size: number;

    constructor(readonly route: Route) {
        this.course = new Course(route);
        this.gangs = Array.from({ length: Math.max(0, ...route.sweepers.map((s) => s.group + 1)) }, () => new Gang());
        this.work = new Work(this);
        this.parts = [...this.carts, ...this.crew.men, ...this.work.hands, ...this.bonds, ...this.gangs, this.work.state, this.mine, this.team, this.pace];
        this.size = sizeOf(this.parts);
        this.begin([]);
    }

    save(out: Float32Array | Float64Array) {
        return save(this.parts, out);
    }

    load(from: ArrayLike<number>) {
        load(this.parts, from);
        this.muster();
    }

    fx(type: Fx, a = -1, b = -1, p = 0, q = 0, x = 0, y = 0, z = 0, power = -1) {
        this.events.push({ type, a, b, p, q, x, y, z, power });
    }

    /** 點名，並把機關與會動的東西的狀態交給碰撞。 */
    private muster() {
        const { course, mine } = this;
        this.roster = this.carts.map((_, i) => i).filter((i) => this.carts[i].here);
        course.done = mine.done;
        course.raised = mine.raised;
        course.clock = mine.clock;
        for (const i of this.roster) this.locate(i);
    }

    private locate(i: number) {
        const { x, z, at } = this.carts[i];
        return this.course.path.find(x, z, at, this.spots[i]);
    }

    // ---------- 進出與存點 ----------

    get last() {
        return this.route.stops.length - 1;
    }

    /** 全隊都通過的存點才算共同存點。 */
    get shared() {
        return this.roster.length ? Math.min(...this.roster.map((i) => this.carts[i].checkpoint)) : 0;
    }

    /** 開始新的一輪：seats 是哪幾位要玩，stop 是從第幾個存點出發（之前的機關都當作已經完成）。 */
    begin(seats: readonly number[] = this.roster, stop = 0) {
        const list = [...seats];
        this.carts.forEach((c, i) => {
            wipe(c);
            wipe(this.crew.men[i]);
            wipe(this.work.hands[i]);
            c.here = list.indexOf(i) >= 0;
            if (c.here) c.checkpoint = stop;
        });
        Object.assign(this.team, new Team());
        Object.assign(this.mine, new Mine());
        this.mine.done = this.route.tasks.filter((t) => t.to < this.route.stops[stop].s).length;
        for (const p of this.route.plates) if (p.guard >= 0 && p.s < this.route.stops[stop].s) this.mine.raised |= 1 << p.guard;
        for (const g of this.gangs) Object.assign(g, new Gang());
        this.muster();
        this.regroup(RESET_ASKED);
        this.team.resets = 0;
    }

    /** 重試：回共同存點；已經在終點就從頭來。 */
    restart() {
        if (this.shared === this.last) this.begin();
        else this.regroup(RESET_ASKED);
    }

    /** 在存點排成一橫排：往右幾公尺。排成兩排的話，後排的車會擋住前排的鏡頭。 */
    private slot(k: number) {
        const n = this.roster.length;
        return (k - (n - 1) / 2) * Math.min(3.8, 13.6 / Math.max(1, n - 1));
    }

    /** 把第 i 位連同新車放到路上某個地方。 */
    put(i: number, s: number, d: number) {
        const { course, carts } = this, top = course.top(s, d), at = course.path.at(s), yaw = at.yaw, p = course.path.place(s, d, top === null ? 0 : top - at.y);
        carts[i].respawn(p.x, p.y, p.z, yaw);
        carts[i].at = s;
        this.locate(i);
    }

    /** 全隊回共同存點，每人一台新車。 */
    regroup(reason: number) {
        const { shared, route, mine } = this;
        for (const b of this.bonds) this.unlink(b);
        for (const p of route.plates) if (p.guard >= 0 && p.s > route.stops[shared].s) mine.raised &= ~(1 << p.guard);
        this.roster.forEach((i, k) => {
            const c = this.carts[i];
            this.put(i, route.stops[shared].s, this.slot(k));
            c.cooldown = c.retry = 0;
            c.immune = 0.6;
        });
        this.crew.reset();
        this.work.reset();
        this.team.resets++;
        this.fx(Fx.RESET, -1, -1, reason);
        this.muster();
    }

    /** 單機練習：把在玩的車擺到指定的里程與左右位置，其他進度也跳到那裡。 */
    place(list: { s: number; d: number }[], checkpoint: number, done: number) {
        for (const b of this.bonds) this.unlink(b);
        this.mine.done = done;
        this.muster();
        this.roster.forEach((i, k) => {
            const c = this.carts[i], { s, d } = list[k] ?? list[list.length - 1];
            c.checkpoint = checkpoint;
            this.put(i, s, d);
            c.cooldown = c.immune = 0;
        });
        this.crew.reset();
        this.work.reset();
    }

    /** 中途加入：由安全繩送上隊友的車，到下一個存點圈就有自己的車。 */
    enter(i: number) {
        const c = this.carts[i], { shared } = this;
        if (c.here) return;
        this.work.abort(); // 人數變了，分組要重來
        wipe(c);
        wipe(this.crew.men[i]);
        wipe(this.work.hands[i]);
        c.here = true;
        c.checkpoint = shared;
        this.muster();
        this.put(i, this.route.stops[shared].s, 0);
        this.crew.arrive(i);
        this.fx(Fx.ENTER, i);
    }

    /** 離開：放開跟他有關的車鉤、繩子和座位，座位清空。 */
    leave(i: number) {
        const c = this.carts[i], bond = this.pair(i);
        if (!c.here) return;
        this.work.abort();
        if (bond) this.unlink(bond);
        this.crew.forget(i);
        for (const q of this.carts) if (q.swing > 0 && q.swingAt === i) q.swing = 0;
        wipe(c);
        wipe(this.crew.men[i]);
        wipe(this.work.hands[i]);
        this.muster();
        this.fx(Fx.LEAVE, i);
    }

    /** 剛落地、剛領車時短暫不參與碰撞與合車。 */
    protect(i: number, seconds: number) {
        this.carts[i].immune = Math.max(this.carts[i].immune, seconds);
    }

    // ---------- 每一步 ----------

    step(inputs: readonly Drive[], dt = DT) {
        const { carts, crew, course, work, team, mine } = this;
        this.events.length = 0;
        team.time += dt;
        mine.clock += dt;
        this.muster();
        let votes = 0;
        for (const i of this.roster) {
            const c = carts[i];
            c.take(inputs[i]);
            c.retry = inputs[i].retry ? RETRY_TIME : Math.max(0, c.retry - dt);
            if (c.retry > 0) votes++;
        }
        if (this.roster.length && votes > this.roster.length / 2) this.restart(); // 超過一半的人同意；兩個人時就是兩個都要
        const men = this.roster;
        for (const i of men) {
            const c = carts[i];
            if (c.swing > 0 && (c.swing -= dt) < 1e-6) this.strike(i);
            if (c.reach > 0 && (c.reach -= dt) < 1e-6) crew.grasp(i);
        }
        for (const i of men) {
            if (inputs[i].punch) this.punch(i, inputs[i].punch < 0 ? -1 : 1);
            if (inputs[i].act) crew.act(i);
        }
        const free = (c: Cart) => !work.carrying && (c.role === Role.DRIVE || c.role === Role.FOOT);
        for (const i of men) {
            const c = carts[i];
            c.cooldown = Math.max(0, c.cooldown - dt);
            c.immune = Math.max(0, c.immune - dt);
            if (free(c)) c.sense(course.ground(c.x, c.y + 0.5, c.z, 2.5, c.at));
        }
        this.sweep(dt);
        if (!work.carrying) {
            for (const b of this.bonds) if (b.on) {
                if (this.dropped(b)) this.unlink(b); // 整台掉下去就鬆開，兩個人各自抓繩
                else if (this.tow(b, dt)) this.snap(b);
            }
            crew.assist(dt);
            for (const i of men) if (free(carts[i]) && !this.pair(i)) carts[i].drive(dt, this.down(i), this.boost(i), this.pace.wind);
            this.contact(dt);
            this.hazards();
        }
        work.step(dt);
        crew.step(dt);
        for (const i of men) {
            const c = carts[i], bond = this.pair(i);
            if (c.role === Role.HANG || c.role === Role.FLY) continue;
            if (c.role !== Role.RIDE) c.measure();
            if (bond) c.speed = bond.speed;
            const next = this.route.stops[c.checkpoint + 1];
            if (next && c.grounded && c.at >= next.s) c.checkpoint++;
        }
        for (const i of men) { // 掉落由 Rescue 掛到崖邊；萬一沒掛住，由安全繩帶回來，沒有人能帶就全隊重來
            const c = carts[i];
            if (free(c) && c.y < course.floor(c.at) + TUNE.killHeight && !crew.retrieve(i)) { this.regroup(RESET_FELL); break; }
        }
        for (const i of this.roster) {
            const c = carts[i];
            if (c.role !== Role.RIDE) c.steer(dt);
            if (free(c)) course.move(c, dt);
            else if (c.role === Role.HANG) course.track(c);
        }
        crew.settleRiders();
    }

    /** 往目前前進的方向，路面每公尺下降多少；上坡是負的。 */
    private down(i: number) {
        const c = this.carts[i], { grade, fx, fz } = this.spots[i], moving = c.speed > 0.5, x = moving ? c.vx / c.speed : c.wishX, z = moving ? c.vz / c.speed : c.wishZ;
        return -grade * (x * fx + z * fz);
    }

    /** 離最前面的人太遠時的追趕加成。 */
    private boost(i: number) {
        const lead = Math.max(...this.roster.map((j) => this.carts[j].at)) - this.carts[i].at;
        return 1 + TUNE.chaseBoost * clamp((lead - TUNE.chaseFrom) / (TUNE.chaseFull - TUNE.chaseFrom), 0, 1);
    }

    // ---------- 雙人車是誰 ----------

    /** 第 i 位所在的雙人車；沒有合車是 null。 */
    pair(i: number): Bond | null {
        for (const b of this.bonds) if (b.on && (b.left === i || b.right === i)) return b;
        return null;
    }

    /** 和第 i 位合車的人；沒有是 -1。 */
    mate(i: number) {
        const b = this.pair(i);
        return !b ? -1 : b.left === i ? b.right : b.left;
    }

    /** 這台車，加上和它扣在一起的那台。 */
    private body(i: number) {
        const j = this.mate(i);
        return j < 0 ? [this.carts[i]] : [this.carts[i], this.carts[j]];
    }

    // ---------- 撥人 ----------

    private hittable(q: Cart) {
        return q.here && q.flip <= 0 && q.bounced <= 0 && (q.role === Role.DRIVE || q.role === Role.FOOT) && !this.work.calm(q);
    }

    /** 現在揮拳會打中誰，前面有好幾個人就打最近的；沒有就 -1。介面也用它顯示提示。 */
    aim(i: number) {
        const p = this.carts[i], fx = Math.sin(p.look), fz = -Math.cos(p.look), mate = this.mate(i);
        let best = Infinity, found = -1;
        for (const j of this.roster) {
            const q = this.carts[j], dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz), forward = dx * fx + dz * fz, side = dz * fx - dx * fz;
            if (j === i || j === mate || d >= best || forward <= 0.65 || d > TUNE.punchRange || Math.abs(side) >= TUNE.punchWidth || Math.abs(q.y - p.y) >= 1.9 || !this.hittable(q)) continue;
            const dy = q.y - p.y, l = Math.hypot(d, dy);
            if (this.course.cast(p.x, p.y + 1, p.z, dx / l, dy / l, dz / l, l, p.at) >= 0) continue; // 中間有牆或支架就打不到
            best = d;
            found = j;
        }
        return found;
    }

    /** dir：-1 往左前撥、1 往右前撥（以揮拳者的視角）。 */
    private punch(i: number, dir: number) {
        const c = this.carts[i];
        if (c.role !== Role.DRIVE || c.flip > 0 || c.bounced > 0) return;
        if (this.pair(i)) { this.fx(Fx.COUPLED, i); return; }
        if (this.work.calm(c)) { this.fx(Fx.PEACE, i); return; }
        if (c.cooldown > 0) return;
        c.cooldown = TUNE.punchCooldown;
        c.swingAt = this.aim(i);
        c.swingDir = dir;
        c.swingYaw = c.look;
        c.swing = c.swingAt < 0 ? 0 : this.pace.wind;
        this.fx(Fx.SWING, i, c.swingAt, dir, c.look);
        if (c.swingAt < 0) this.fx(Fx.MISS, i);
    }

    /** 拳套伸到底：目標還搆得到才算打中。打中雙人車時兩台一起被推開，效果打折。 */
    private strike(i: number) {
        const c = this.carts[i], dir = c.swingDir, fx = Math.sin(c.swingYaw), fz = -Math.cos(c.swingYaw), q = this.carts[c.swingAt];
        c.swing = 0;
        if (this.pair(i) || !this.hittable(q) || Math.hypot(q.x - c.x, q.z - c.z) > TUNE.punchRange + 1) { this.fx(Fx.MISS, i); return; }
        const force = TUNE.punchForce + Math.min(2.5, c.speed * 0.2), carry = clamp((q.vx * fx + q.vz * fz) * 0.55 + 5.8, 4, 11), hit = this.body(c.swingAt), k = 1 / hit.length;
        for (const p of hit) {
            p.vx += (fx * carry - dir * fz * force - p.vx) * k;
            p.vz += (fz * carry + dir * fx * force - p.vz) * k;
            p.vy = 4.5 * k;
            p.knock(0.31 * k, 0.47 * k, 0.5 * k);
            p.immune = 0.57;
        }
        this.protect(i, 0.43);
        c.punches++;
        this.fx(Fx.HIT, i, c.swingAt, dir, force, q.x - fx * 0.7 + dir * fz * 0.7, q.y + 1.3, q.z - fz * 0.7 - dir * fx * 0.7, 0.35);
    }

    // ---------- 碰撞、合車、分離 ----------

    private contact(dt: number) {
        const { roster, carts } = this;
        for (let m = 0; m < roster.length; m++) for (let n = m + 1; n < roster.length; n++) {
            const i = roster[m], j = roster[n], a = carts[i], b = carts[j], dx = b.x - a.x, dz = b.z - a.z, h = Math.max(0.01, Math.hypot(dx, dz));
            if (h > TOUCH + 1.5 || Math.abs(b.y - a.y) > 1.8) continue;
            const nx = dx / h, nz = dz / h;
            if (a.role === Role.DRIVE && b.role === Role.DRIVE) this.bump(i, j, nx, nz, h, dt);
            else if (a.role === Role.FOOT && b.role === Role.DRIVE) this.bowl(i, j, nx, nz, h);
            else if (b.role === Role.FOOT && a.role === Role.DRIVE) this.bowl(j, i, -nx, -nz, h);
        }
    }

    private bump(i: number, j: number, nx: number, nz: number, h: number, dt: number) {
        const { carts, work } = this, a = carts[i], b = carts[j], one = this.pair(i), two = this.pair(j);
        if (one && one === two) return;
        const u = a.vx * nx + a.vz * nz, v = b.vx * nx + b.vz * nz, closing = u - v;
        if (h > TOUCH + Math.max(0, closing) * dt) return;
        const headOn = u > 2.2 && v < -2.2, paired = !!(one || two);
        if (a.immune > 0 || b.immune > 0 || work.calm(a) || work.calm(b) || paired && closing <= TUNE.crashSpeed) { // 剛互動完、在工作區，或輕輕碰到雙人車：補到剛好能分開的速度就停，不會越推越快
            const push = Math.max(0, closing + Math.min(5, Math.max(0, TOUCH - h) * 8)) / 2;
            a.vx -= nx * push; a.vz -= nz * push;
            b.vx += nx * push; b.vz += nz * push;
            return;
        }
        if (closing > TUNE.crashSpeed && (paired || !headOn)) this.crash(i, j, nx, nz, closing, u > -v ? 0 : 1);
        else this.join(i, j, closing, headOn);
    }

    /** 車子碰到徒步的隊友：車慢就推開，車快就撞飛；人自己跑去撞停著的車、或跟車同方向跑都不算。nx、nz 從人指向車。 */
    private bowl(i: number, j: number, nx: number, nz: number, h: number) {
        const man = this.carts[i], cart = this.carts[j], toward = man.vx * nx + man.vz * nz, own = -(cart.vx * nx + cart.vz * nz);
        if (h > 1.75 || man.immune > 0) return;
        if (Math.min(own, own + toward) < TUNE.crashSpeed || this.work.calm(man)) {
            const push = Math.max(0, toward) + (1.75 - h) * 9;
            man.vx -= nx * push;
            man.vz -= nz * push;
            return;
        }
        man.vx = cart.vx * 0.85 - nx * 2;
        man.vy = 6.5;
        man.vz = cart.vz * 0.85 - nz * 2;
        man.knock(0.35, 0.6, 0.6);
        man.immune = 0.9;
        this.fx(Fx.BOWL, i, j, 0, 0, man.x, man.y + 0.8, man.z, 0.4);
    }

    /** 高速追撞或側撞：前車飛出去，後車急減速。撞到雙人車時，兩台一起分攤。 */
    private crash(i: number, j: number, nx: number, nz: number, closing: number, from: 0 | 1) {
        const { carts } = this, a = carts[i], b = carts[j], first = this.body(i), second = this.body(j), power = clamp(closing / 12.9, 0.35, 1), k = TUNE.crashImpulse * closing * 2 / (first.length + second.length);
        const source = from ? b : a, target = from ? a : b, hit = from ? first : second, share = 1 / hit.length;
        const behind = Math.abs(nx * Math.sin(target.heading) - nz * Math.cos(target.heading)) > 0.7;
        for (const c of first) { c.vx -= nx * k * second.length; c.vz -= nz * k * second.length; }
        for (const c of second) { c.vx += nx * k * first.length; c.vz += nz * k * first.length; }
        for (const c of hit) {
            c.vy = (3.9 + power * 4.5) * share;
            c.knock((0.23 + power * 0.28) * share, (0.39 + power * 0.44) * share, power * share);
        }
        for (const c of from ? second : first) { c.vy = 1.8; c.kick = 0.15; }
        for (const c of [...first, ...second]) c.immune = 0.75;
        this.team.crashes++;
        this.fx(behind ? Fx.CRASH : Fx.SWIPE, from ? j : i, from ? i : j, closing, Math.hypot(target.vx, target.vz), (a.x + b.x) / 2, (a.y + b.y) / 2 + 1.2, (source.z + target.z) / 2, power);
    }

    /** 雙人車大致面向道路：斜著開會轉一點，純橫移或倒車時車頭不亂轉。 */
    private face(road: number, vx: number, vz: number) {
        return Math.hypot(vx, vz) > 1 ? wrap(road + 0.5 * Math.sin(2 * (Math.atan2(vx, -vz) - road))) : road;
    }

    /** 低速接觸或迎頭互撞：兩台車變成雙人車。輕輕靠上只差幾公分，兩台電腦可能算得不同，所以先吸住，過了前搖才扣上。 */
    private join(i: number, j: number, closing: number, headOn: boolean) {
        const bond = this.bonds.find((b) => !b.on), a = this.carts[i], b = this.carts[j], vx = (a.vx + b.vx) / 2, vz = (a.vz + b.vz) / 2;
        if (!bond) return;
        Object.assign(bond, new Bond());
        bond.on = true;
        bond.yaw = this.face(this.spots[i].yaw, vx, vz);
        const first = (b.x - a.x) * Math.cos(bond.yaw) + (b.z - a.z) * Math.sin(bond.yaw) >= 0;
        bond.left = first ? i : j;
        bond.right = first ? j : i;
        for (const c of [a, b]) {
            c.vx = vx;
            c.vz = vz;
            c.bounced = c.flip = c.swing = 0;
        }
        if (headOn) this.lock(bond, closing, true);
        else bond.latch = this.pace.wind;
    }

    /** 車鉤扣上：一起小跳一下。 */
    private lock(bond: Bond, closing: number, headOn: boolean) {
        const a = this.carts[bond.left], b = this.carts[bond.right];
        for (const c of [a, b]) {
            c.vy = 3;
            c.kick = 0.2;
        }
        bond.latch = 0;
        this.fx(Fx.JOIN, bond.left, bond.right, headOn ? 1 : 0, closing, (a.x + b.x) / 2, (a.y + b.y) / 2 + 1.4, (a.z + b.z) / 2, headOn ? 0.8 : 0.1);
    }

    /** 合車時，從第 i 位指向外側（遠離隊友）的單位方向。 */
    outward(i: number) {
        const b = this.pair(i), s = b && b.left === i ? -1 : 1, yaw = b?.yaw ?? 0;
        return { x: Math.cos(yaw) * s, z: Math.sin(yaw) * s };
    }

    /** 雙人車整台掉出路面。 */
    private dropped(b: Bond) {
        return [b.left, b.right].every((i) => { const c = this.carts[i]; return !c.grounded && this.crew.falling(i); });
    }

    /** 推進雙人車一步；反向拉滿時間回傳 true，由呼叫的人負責彈開。快拉滿的最後一段（前搖）鬆手也來不及了，兩台電腦才會同時看到彈開。 */
    private tow(bond: Bond, dt: number) {
        const { pace } = this, a = this.carts[bond.left], b = this.carts[bond.right], road = this.spots[bond.left].yaw, limit = TUNE.tugTime;
        bond.age += dt;
        if (bond.latch > 0 && (bond.latch -= dt) < 1e-6) this.lock(bond, 0, false);
        let rx = Math.cos(bond.yaw), rz = Math.sin(bond.yaw);
        const oppose = a.wishX * b.wishX + a.wishZ * b.wishZ < -0.6, inward = a.wishX * rx + a.wishZ * rz > 0.5 && b.wishX * rx + b.wishZ * rz < -0.5;
        bond.tug = oppose && !inward || bond.tug >= limit - pace.wind ? bond.tug + dt : Math.max(0, bond.tug - dt * 3);
        if (bond.tug >= limit) return true;

        // 合力：同向滿油門才有完整加速，只有一人踩就慢一半；任何一人煞車整台都煞
        const { wishX, wishZ, wantBrake, grounded } = a, l = Math.max(1, Math.hypot(wishX + b.wishX, wishZ + b.wishZ) * 0.55);
        a.vx = (a.vx + b.vx) / 2;
        a.vz = (a.vz + b.vz) / 2;
        a.measure();
        a.grounded = grounded || b.grounded;
        a.wantBrake = wantBrake || b.wantBrake;
        a.wishX = (wishX + b.wishX) * 0.55 / l;
        a.wishZ = (wishZ + b.wishZ) * 0.55 / l;
        a.braced ||= b.braced;
        a.drive(dt, this.down(bond.left), this.boost(bond.left), pace.wind);
        a.wishX = wishX;
        a.wishZ = wishZ;
        a.wantBrake = wantBrake;
        a.grounded = grounded;
        b.flip = a.flip;
        b.kick = a.kick;
        b.bounced = Math.max(0, b.bounced - dt);
        b.braking = a.braking;
        b.mode = a.mode;
        bond.speed = a.speed;
        const { vx, vz } = a;
        if (bond.speed > 1 && a.flip === 0) {
            const turn = wrap(this.face(road, vx, vz) - bond.yaw);
            bond.yaw = wrap(bond.yaw + clamp(turn * (1 - Math.exp(-5 * dt)), -2.6 * dt, 2.6 * dt));
            rx = Math.cos(bond.yaw);
            rz = Math.sin(bond.yaw);
        }
        a.face(bond.yaw);
        b.face(bond.yaw);

        const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2, pull = bond.tug / limit, half = SPACING / 2 + STRETCH * pull + Math.sin(bond.age * 70) * 0.03 * pull, grip = 1 - Math.min(1, bond.latch / pace.wind);
        const hold = (c: Cart, dx: number, dz: number) => {
            const far = Math.hypot(dx, dz) * 14, k = (far > 7 ? 7 / far * 14 : 14) * grip;
            c.vx = vx + dx * k;
            c.vz = vz + dz * k;
        };
        hold(a, cx - rx * half - a.x, cz - rz * half - a.z);
        hold(b, cx + rx * half - b.x, cz + rz * half - b.z);
        const carry = (low: Cart, high: Cart) => { // 一台懸空、比隊友低時，由車鉤吊住
            const dy = high.y - low.y;
            if (!low.grounded && dy > 0.2) low.vy = Math.max(low.vy, high.vy + dy * 8);
        };
        carry(a, b);
        carry(b, a);
        return false;
    }

    /** 反向拉滿時間：各自往自己拉的方向彈開。 */
    private snap(bond: Bond) {
        const { left, right } = bond, a = this.carts[left], b = this.carts[right];
        for (const i of [left, right]) {
            const c = this.carts[i], out = this.outward(i), add = Math.max(0, 0.45 - (c.wishX * out.x + c.wishZ * out.z)) * 9; // 前後對拉也要往外分開
            c.vx = c.wishX * 9 + out.x * add;
            c.vy = 6;
            c.vz = c.wishZ * 9 + out.z * add;
            c.knock(0.46, 0.55, 0.5);
            c.immune = 0.92;
        }
        this.unlink(bond);
        this.fx(Fx.SNAP, left, right, 0, 0, (a.x + b.x) / 2, (a.y + b.y) / 2 + 1.3, (a.z + b.z) / 2, 0.5);
    }

    /** 鬆開車鉤。 */
    unlink(bond: Bond) {
        if (!bond.on) return;
        bond.on = false;
        for (const i of [bond.left, bond.right]) this.carts[i].face(null);
    }

    // ---------- 採礦機與踏板 ----------

    /** 採礦機的進度；有人踩著踏板，那一組就慢慢停下來。 */
    private sweep(dt: number) {
        const { route, mine } = this;
        for (const p of route.plates) {
            const foot = this.roster.find((i) => { const c = this.carts[i]; return c.role === Role.DRIVE && c.grounded && Math.hypot(this.spots[i].s - p.s, this.spots[i].d - p.d) < TUNE.plateRadius; });
            if (foot === undefined) continue;
            if (p.group >= 0) {
                if (this.gangs[p.group].halt <= 0) this.fx(Fx.HALT, foot, -1, p.group);
                this.gangs[p.group].halt = TUNE.haltTime;
            } else if (!(mine.raised >> p.guard & 1)) {
                mine.raised |= 1 << p.guard;
                this.fx(Fx.RAILS, foot, -1, p.guard);
            }
        }
        for (const g of this.gangs) {
            g.halt = Math.max(0, g.halt - dt);
            g.rate = clamp(g.rate + (g.halt > 0 ? -3 : 1.5) * dt, 0, 1);
            g.phase += g.rate * dt;
        }
    }

    /** 第 k 台採礦機現在離中心線多遠、往右移動多快。 */
    sweeper(k: number) {
        const { reach, phase, group } = this.route.sweepers[k], g = this.gangs[group], turn = (g.phase / TUNE.sweepTime + phase) * Math.PI * 2;
        return { d: reach * Math.sin(turn), v: reach * Math.cos(turn) * g.rate * Math.PI * 2 / TUNE.sweepTime };
    }

    /** 被採礦機掃到就飛出去；停著的採礦機只是擋路。 */
    private hazards() {
        const { carts, route } = this;
        route.sweepers.forEach((q, k) => {
            for (const i of this.roster) {
                const c = carts[i], at = this.spots[i], ds = at.s - q.s, deep = q.long + 0.95 - Math.abs(ds);
                if (deep <= 0 || c.role !== Role.DRIVE && c.role !== Role.FOOT || c.y - at.y > 2.6 || c.y < at.y - 1) continue;
                const { d, v } = this.sweeper(k), off = at.d - d, wide = q.wide + 0.95 - Math.abs(off);
                if (wide <= 0) continue;
                const front = ds < 0 ? -1 : 1;
                if (Math.abs(v) > 1.2 && c.immune <= 0) {
                    const side = Math.sign(v), bond = this.pair(i);
                    if (bond) this.unlink(bond);
                    c.vx = at.rx * side * TUNE.sweepSide + at.fx * front * TUNE.sweepBack;
                    c.vz = at.rz * side * TUNE.sweepSide + at.fz * front * TUNE.sweepBack;
                    c.vy = TUNE.sweepUp;
                    c.knock(0.45, 0.8, 0.9);
                    c.immune = 1.1;
                    this.fx(Fx.SWEPT, i, -1, side, 0, c.x, c.y + 1.2, c.z, 0.8);
                } else if (Math.abs(v) <= 1.2) { // 停著或正要回頭：從近的那一面推出去
                    const x = deep < wide ? at.fx * front : at.rx * Math.sign(off || 1), z = deep < wide ? at.fz * front : at.rz * Math.sign(off || 1), into = c.vx * x + c.vz * z, push = Math.max(0, Math.min(deep, wide) * 8 - into);
                    c.vx += x * push;
                    c.vz += z * push;
                }
            }
        });
    }
}
