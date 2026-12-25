import { Cart, clamp, Drive, Footing, Role, wrap } from './Cart';
import { CART_RADIUS, Course, Prop, Slab } from './Course';
import { Fx, GameEvent, RESET_ASKED, RESET_FELL } from './Events';
import { Hooks } from './Hook';
import { GongGame } from './Gong';
import { Blast, Current, Flow, Harm, Plate, Route } from './Layout';
import { Spot } from './Path';
import { Rescue } from './Rescue';
import { load, save, sizeOf, wipe } from './State';
import { Tie } from './Tie';
import { Tower } from './Tower';
import { DT, TUNE } from './Tuning';
import { Work } from './Work';

/** 一間房最多幾個人；兩台車扣成一組，最多三組 */
export const SEATS = 6, PAIRS = SEATS / 2;
/** 兩車中心近於這個距離就算碰到 m（碰撞殼半徑 1.1 的兩倍） */
const TOUCH = CART_RADIUS * 2;
/** 合車後兩車中心的距離；大於碰撞殼直徑，兩台車不會互相推擠。拉扯到快彈開時每台再往外多拉 STRETCH */
const SPACING = 2.36, STRETCH = 0.62;
/** 有人按重來之後，其他人幾秒內也按才算全隊同意 */
const RETRY_TIME = 8;
/** 沿路每幾公尺一格，記下附近的踏板、危險與會動的地面 */
const ZONE = 16;
/** 停車區每幾公尺一格 */
const QUIET = 4;
/** 水流在邊緣幾公尺內慢慢變強 */
const SHALLOW = 3;
/** 壓碎機落下的這段時間內，底下的人會被壓飛；之後就只是擋路 s */
const SMASH = 0.22;
/** 互撞之後幾秒內又有人撞上，算同一串連環撞 */
const CHAIN = 2;
/** 後面的人落後幾公尺，帶頭的人停下來才算在等人 */
const WAITING = 8;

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
    /** 已經反向拉扯的秒數；兩台都沒著地幾秒了 */
    tug = 0;
    air = 0;
    /** 是被磁力合車區吸在一起的：開出去就自動分開 */
    magnet = false;
    age = 0;
    /** 有人按了鬆鉤：age 到幾秒就分開、是第幾位按的（從 1 算起）；都是 0 就是還沒有人按 */
    free = 0;
    by = 0;
    /** 整台雙人車的車速；兩台車各自的速度還含有拉回並排的修正量 */
    speed = 0;

    /** 車鉤扣住了，不是還在吸過去 */
    get locked() {
        return this.on && this.latch <= 0;
    }
}

/** 自動滑行：關閉、只在試車道、全程。 */
export enum Cruise { OFF, TRIAL, ALL }

/** 這一場的設定，跟著快照傳給每台電腦；重來時保留。 */
export class Pace {
    /** 現在的前搖秒數，由伺服器依房間的延遲決定 */
    wind = TUNE.windup;
    /** 自動滑行（Cruise） */
    cruise = Cruise.TRIAL;
}

/** 全隊共用的計時與統計，過關畫面用。 */
export class Team {
    time = 0;
    crashes = 0;
    /** 最長的一串連環撞、現在這一串撞了幾次、幾秒內再撞才算接著 */
    chain = 0;
    streak = 0;
    hot = 0;
    saves = 0;
    falls = 0;
    resets = 0;
    /** 大家都沒有車之後過了幾秒；剛有人的空車出發，幾秒後才輪到下一台 */
    doom = 0;
    gap = 0;
    /** 試玩要看的：平均每個人被安全繩綁著幾秒、在合作機關裡幾秒，其他時間都是自由開車 */
    roped = 0;
    joint = 0;
    /** 帶頭的人第一次停下來等後面、第一次有人拉住朋友，各在哪個里程；0 是還沒有。帶頭的人已經停了幾秒 */
    waited = 0;
    helped = 0;
    still = 0;
}

/** 礦坑裡會動的東西。 */
export class Mine {
    /** 完成了幾道機關；升起了哪些橋的護欄（位元） */
    done = 0;
    raised = 0;
    /** 搖晃的橋來回的時間 */
    clock = 0;
}

/** 一組線路：踩著踏板時，這一組的機器停下來、橋伸出來。沒有人踩過就全部是 0，不佔傳輸量。 */
export class Gang {
    /** 一共停過幾秒：機器的進度是礦坑的時間減掉它 */
    lag = 0;
    /** 停下來多少 0～1；過半就算停機、通電 */
    stop = 0;
    /** 還要停幾秒 */
    halt = 0;
}

/** 一段會崩落的路：開始之後過了幾秒，0 是還沒有人來；門前全員到齊、倒數了幾秒；掉下去過幾個人。 */
export class Slide {
    t = 0;
    ready = 0;
    fails = 0;
}

/** 一座雙人動力門：先通過的是第幾位（從 1 算起，0 是沒有）、還會等第二個人幾秒。 */
export class Pairing {
    first = 0;
    t = 0;
}

/** 一座天秤橋：往右歪多少（弧度）。 */
export class Scale {
    tilt = 0;
}

/** 一台失控的巨型礦車：從 s0 滾了幾公尺；0 是還沒出現。 */
export class Runner {
    far = 0;
}

/** 一次出手打中了誰，要讓他們的速度變多少。 */
interface Blow { i: number; j: number; hit: Cart[]; push: { x: number; z: number }[]; up: number; back: number; force: number; ram: boolean; dir: number }

/** 沿路某一格附近有什麼：在路線裡是第幾個。 */
interface Zone { plates: Plate[]; sweepers: number[]; blasts: number[]; currents: Current[] }
const EMPTY: Zone = { plates: [], sweepers: [], blasts: [], currents: [] };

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
    readonly slides: Slide[];
    readonly scales: Scale[];
    readonly runners: Runner[];
    readonly pairings: Pairing[];
    readonly gongs: GongGame[];
    readonly hooks = new Hooks(this);
    readonly crew = new Rescue(this);
    readonly tower = new Tower(this);
    readonly tie = new Tie(this);
    readonly work: Work;
    /** 這一步發生的事，下一步開始時清掉 */
    readonly events: GameEvent[] = [];
    /** 在玩的是哪幾位，由小到大 */
    roster: number[] = [];
    /** 每台車所在的里程、左右位置、道路方向與坡度；每一步重算，不用存 */
    readonly spots = this.carts.map(() => new Spot());
    /** 每台車輪子下面是哪一塊路面；騰空或踩在障礙上是 null。每一步重算，不用存 */
    readonly under: (Slab | null)[] = this.carts.map(() => null);
    private readonly zones: Zone[] = [];
    /** 可以完全停下來的地方 */
    private readonly quiet: boolean[] = [];
    private readonly road: Footing = { down: 0, boost: 1, wind: 0, ice: 0, hold: 1, safe: false, cruise: false, towed: false, fx: 0, fz: -1 };
    private readonly parts: object[];
    readonly size: number;

    constructor(readonly route: Route) {
        this.course = new Course(route);
        this.gangs = route.groups.map(() => new Gang());
        this.slides = route.falls.map(() => new Slide());
        this.scales = Array.from({ length: route.scales }, () => new Scale());
        this.runners = route.giants.map(() => new Runner());
        this.pairings = route.duos.map(() => new Pairing());
        this.gongs = route.gongs.map((q) => new GongGame(q, this));
        this.chart();
        this.work = new Work(this);
        this.parts = [...this.carts, ...this.crew.men, ...this.tower.sways, ...this.work.hands, ...this.bonds, ...this.hooks.ropes, ...this.tie.knots, ...this.gangs, ...this.slides, ...this.scales, ...this.runners, ...this.pairings, this.work.state, this.mine, this.team, this.pace];
        for (const game of this.gongs) this.parts.push(game.lights, ...game.shots);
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

    /** 把踏板、危險與會動的地面依里程分格，每台車只看附近的。 */
    private chart() {
        const { route, zones } = this, into = (from: number, to: number, put: (z: Zone) => void) => { for (let k = Math.max(0, Math.floor(from / ZONE)); k <= Math.floor(to / ZONE); k++) put(zones[k] ??= { plates: [], sweepers: [], blasts: [], currents: [] }); };
        for (const p of route.plates) into(p.s - TUNE.plateRadius, p.s + TUNE.plateRadius, (z) => z.plates.push(p));
        route.sweepers.forEach((q, k) => into(q.s - q.long - 1, q.s + q.long + 1, (z) => z.sweepers.push(k)));
        route.blasts.forEach((q, k) => into(q.s - q.long - 1, q.s + q.long + 1, (z) => z.blasts.push(k)));
        for (const q of route.currents) into(q.s0, q.s1, (z) => z.currents.push(q));
        const calm = (from: number, to: number) => { for (let k = Math.max(0, Math.floor(from / QUIET)); k <= Math.floor(to / QUIET); k++) this.quiet[k] = true; };
        for (const q of route.stops) calm(q.s - 30, q.s + 12);
        for (const q of route.depots) calm(q.s - 10, q.s + 6);
        for (const q of route.tasks) calm(q.from - 24, q.to + 12);
        for (const q of route.plates) calm(q.s - 10, q.s + 6);
        for (const q of route.sweepers) calm(q.s - 18, q.s + 3);
        for (const q of route.blasts) if (q.kind !== Harm.ROLLER) calm(q.s - q.long - 16, q.s + q.long + 2);
        for (const q of route.falls) calm(q.s0 - Math.max(26, q.gather + 8), q.s0);
        for (const q of route.duos) calm(q.s - 40, q.s + 30);
        for (const q of route.gongs) calm(q.s - q.long - 14, q.s);
        for (const q of route.leashes) calm(q.from - 16, q.start + 4);
        for (const q of route.slabs) if (q.reach > 0 || q.power >= 0 || q.lean >= 0) calm(q.s0 - 16, q.s1);
    }

    /** 里程 s 是停車區：存點、維修站、機關、定時的危險與會動的路前面。自動滑行時，只有這裡能完全停下來。 */
    parking(s: number) {
        return !!this.quiet[Math.max(0, Math.floor(s / QUIET))];
    }

    /** 第 i 位現在會自動往前滑：開在一般道路上，附近沒有人等著救。 */
    rolls(i: number) {
        const { spots, carts, crew, roster, pace, route, work, tie } = this, { s } = spots[i];
        return pace.cruise > Cruise.OFF && (pace.cruise === Cruise.ALL || s < route.trial) && !this.parking(s) && !tie.on(i) && !work.calm(carts[i]) && crew.pulling(i) < 0 && !roster.some((j) => carts[j].role === Role.HANG && Math.abs(spots[j].s - s) < 30);
    }

    /** 第 i 位腳下的路。回傳的是同一個物件，下一次呼叫就會被蓋掉。 */
    private footing(i: number) {
        const { road } = this, at = this.spots[i];
        road.down = this.down(i);
        road.boost = this.boost(i);
        road.wind = this.pace.wind;
        road.ice = this.under[i]?.ice ?? 0;
        road.towed = this.hooks.front(i) >= 0;
        road.hold = 1 - Math.max(...this.body(i).map((c) => c.loose)) * (1 - road.ice);
        road.safe = this.work.calm(this.carts[i]);
        road.cruise = this.rolls(i);
        road.fx = at.fx;
        road.fz = at.fz;
        return road;
    }

    /** 里程 s 附近有什麼。 */
    zone(s: number) {
        return this.zones[Math.max(0, Math.floor(s / ZONE))] ?? EMPTY;
    }

    /** 點名，並把機關與會動的東西的狀態交給碰撞。 */
    private muster() {
        const { course, mine, gangs, route } = this;
        this.roster = this.carts.map((_, i) => i).filter((i) => this.carts[i].here);
        course.done = mine.done;
        course.raised = mine.raised;
        course.clock = mine.clock;
        course.open = this.work.open;
        gangs.forEach((g, k) => { course.live[k] = g.stop > 0.5; });
        this.slides.forEach((f, k) => { const q = route.falls[k]; course.begun[k] = f.t > 0; course.fronts[k] = q.s0 + Math.max(0, f.t - this.grace(k)) * this.sinking(k); });
        this.scales.forEach((c, k) => { course.leans[k] = c.tilt; });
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
        this.mine.done = this.passed(this.route.stops[stop].s).done;
        for (const p of this.route.plates) if (p.guard >= 0 && p.s < this.route.stops[stop].s) this.mine.raised |= 1 << p.guard;
        for (const part of [...this.gangs, ...this.slides, ...this.scales, ...this.runners, ...this.pairings]) wipe(part);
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
        for (const g of this.gongs) g.reset(route.stops[shared].s);
        for (const b of this.bonds) this.unlink(b);
        for (const p of route.plates) if (p.guard >= 0 && p.s > route.stops[shared].s) mine.raised &= ~(1 << p.guard);
        for (const part of [...this.slides, ...this.scales, ...this.runners, ...this.pairings, ...this.hooks.ropes]) wipe(part);
        this.muster();
        this.roster.forEach((i, k) => {
            const c = this.carts[i];
            const s = route.stops[shared].s, mid = Math.floor((this.roster.length - 1) / 2);
            // 直接練雙鑼時由中央往兩邊排，第一對能各往一側出拳。
            const rank = this.gongs.some((g) => g.near(s)) ? mid + (k % 2 ? (k + 1) / 2 : -k / 2) : k;
            this.put(i, s, this.slot(rank));
            c.cooldown = c.retry = 0;
            c.immune = 0.6;
        });
        this.crew.reset();
        this.work.reset();
        this.tie.loosen(true);
        this.team.resets++;
        this.fx(Fx.RESET, -1, -1, reason);
        this.muster();
    }

    /** 里程 s 之前走過的最後一個存點，以及已經完成幾道機關。 */
    private passed(s: number) {
        return { stop: Math.max(0, this.route.stops.filter((q) => q.s <= s).length - 1), done: this.route.tasks.filter((t) => t.to < s).length };
    }

    /** 練習：把在玩的車擺到指定的里程與左右位置，存點與機關的進度也跳到那裡。 */
    place(list: { s: number; d: number }[], checkpoint = this.passed(Math.min(...list.map(({ s }) => s))).stop, done = this.passed(Math.min(...list.map(({ s }) => s))).done) {
        for (const b of this.bonds) this.unlink(b);
        for (const r of this.hooks.ropes) wipe(r);
        this.mine.done = done;
        for (const g of this.gongs) g.reset(Math.min(...list.map((q) => q.s)));
        this.muster();
        this.roster.forEach((i, k) => {
            const c = this.carts[i], { s, d } = list[k] ?? list[list.length - 1];
            c.checkpoint = checkpoint;
            this.put(i, s, d);
            c.cooldown = c.immune = 0;
        });
        this.crew.reset();
        this.work.reset();
        this.tie.loosen(true);
    }

    /** 中途加入：由安全繩送到隊友的頭上，和復活一樣等一下就有自己的車。 */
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
        this.hooks.drop(i);
        wipe(this.hooks.ropes[i]);
        wipe(this.tie.knots[i]);
        this.crew.forget(i);
        for (const g of this.gongs) g.forget(i);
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
        this.tower.mark();
        team.time += dt;
        team.hot = Math.max(0, team.hot - dt);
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
        const thrown = men.filter((i) => carts[i].swing > 0 && (carts[i].swing -= dt) < 1e-6);
        for (const i of thrown) if (carts[i].role === Role.RIDE) crew.knock(i);
        this.strike(thrown.filter((i) => carts[i].role === Role.DRIVE));
        for (const i of men) {
            const c = carts[i];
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
            c.shield = Math.max(0, c.shield - dt);
            if (c.shy > 0 && (c.shy = Math.max(0, c.shy - dt)) === 0) c.ex = 0;
            this.under[i] = null;
            if (!free(c)) continue;
            c.sense(course.ground(c.x, c.y + 0.5, c.z, 2.5, c.at));
            if (c.grounded) this.under[i] = course.under;
        }
        this.machines(dt);
        for (const g of this.gongs) g.step();
        this.slipstream(dt);
        if (!work.carrying) {
            for (const b of this.bonds) if (b.on) {
                const { left, right } = b, stuck = b.speed < 0.6 && [left, right].some((i) => Math.hypot(carts[i].wishX, carts[i].wishZ) > 0.3);
                b.air = Math.max(0, b.air + (!carts[left].grounded && !carts[right].grounded ? dt : stuck ? dt * 0.4 : -dt * 0.6)); // 吊橋會晃，卡在縫裡時偶爾也碰得到地，所以慢慢扣、不直接歸零
                if (!b.magnet && this.magnetic(left) && this.magnetic(right)) { b.magnet = true; b.free = b.by = 0; } // 開進磁力區，就由磁力決定什麼時候分開
                if (b.magnet && b.age > 1 && !this.magnetic(b.left) && !this.magnetic(b.right)) this.part(b);
                else if (b.air > 1.6) this.part(b, 2); // 卡在兩條路中間的縫
                else if (this.dropped(b)) this.unlink(b); // 整台掉下去就鬆開，兩個人各自抓繩
                else if (this.due(b)) this.release(b);
                else if (this.tow(b, dt)) this.snap(b);
            }
            crew.assist(dt);
            for (const i of men) if (free(carts[i]) && !this.pair(i)) this.drive(i, dt);
            this.contact(dt);
            this.hooks.step(dt);
            this.tie.step(dt);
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
            if (c.bounced > 0 || c.flight > 0 && !c.grounded) c.flight += c.speed * dt; // 被撞飛到再次著地，一共飛了多遠
            else if (c.flight > 0) { c.farthest = Math.max(c.farthest, c.flight); c.flight = 0; }
        }
        for (const i of men) { // 沒有繩子連著的人掉進深谷：由安全繩帶到隊友頭上，沒有人能帶就全隊重來
            const c = carts[i];
            if (free(c) && (crew.gone(i) || c.y < course.floor(c.at) + TUNE.killHeight) && !crew.retrieve(i)) { this.regroup(RESET_FELL); break; }
        }
        for (const i of this.roster) {
            const c = carts[i];
            if (c.role !== Role.RIDE) c.steer(dt);
            if (free(c)) {
                course.pass = this.tie.passes(i);
                course.move(c, dt);
                course.pass = -1;
                if (course.sprung) this.spring(i);
                else if (c.role === Role.DRIVE && c.flip <= 0 && (course.impact > TUNE.bonkSpeed || course.impact > 1.5 && course.struck?.look === Prop.FLAP || course.impact > TUNE.ramSpeed && course.struck?.look === Prop.BRICK)) this.bonk(i);
            } else if (c.role === Role.HANG) course.track(c);
        }
        crew.settleRiders();
        this.tower.step(dt);
        this.watch(dt);
    }

    /** 記下試玩要看的事：綁了多久、合作了多久、帶頭的人第一次在哪裡停下來等。 */
    private watch(dt: number) {
        const { roster, carts, spots, team, tie, work } = this, share = dt / Math.max(1, roster.length);
        for (const i of roster) if (tie.on(i)) team.roped += share; else if (work.within(carts[i])) team.joint += share;
        if (team.waited || !roster.length) return;
        const lead = roster.reduce((a, b) => (spots[b].s > spots[a].s ? b : a)), c = carts[lead], { s } = spots[lead];
        team.still = c.role === Role.DRIVE && c.speed < 2.5 && c.bounced <= 0 && c.flip <= 0 && !work.calm(c) && s > this.route.stops[0].s + 20 && roster.some((j) => carts[j].role !== Role.RIDE && spots[j].s < s - WAITING) ? team.still + dt : 0;
        if (team.still < 1) return;
        team.waited = s;
        team.still = 0;
    }

    /** 腳下的地面往哪裡動（世界座標的速度）：輸送帶、水流、轉盤，還有左右漂的台子。正在拉人的車勾住地面，只有台子帶得動，才不會拉到一半自己也被送下去。 */
    carried(i: number) {
        const at = this.spots[i], slab = this.under[i];
        let along = 0, side = slab ? this.course.glide(slab) : 0;
        if (slab && !this.carts[i].braced) for (const q of this.zone(at.s).currents) {
            if (q.kind === Flow.BOOST || at.s < q.s0 || at.s > q.s1 || at.d < q.l || at.d > q.r) continue;
            const on = q.group < 0 ? 1 : 1 - this.gangs[q.group].stop;
            if (q.kind === Flow.SPIN) {
                const ds = at.s - (q.s0 + q.s1) / 2, dd = at.d - (q.l + q.r) / 2, far = Math.hypot(ds, dd), size = (q.r - q.l) / 2;
                if (far > size) continue;
                along -= q.side * dd * on;
                side += q.side * ds * on;
                continue;
            }
            const k = q.kind === Flow.STREAM ? on * clamp(Math.min(at.s - q.s0, q.s1 - at.s) / SHALLOW, 0, 1) : on;
            along += q.along * k;
            side += q.side * k;
        }
        return { x: at.fx * along + at.rx * side, z: at.fz * along + at.rz * side };
    }

    /** 自己開的一步：地面會動的話，先換成跟著地面走的座標再算油門、煞車與抓地。最後加上加速地板。 */
    private drive(i: number, dt: number) {
        const c = this.carts[i];
        this.ignite(c, c.wantTurbo);
        this.afloat(i, [c], () => c.drive(dt, this.footing(i)));
        this.launch(i, [c], dt);
    }

    /** 這一步要不要超載：在工作區、落後被拉的繩子上都一樣可以，只有操作機關時不行。滿熱時大家都看得到暴衝。 */
    private ignite(c: Cart, want: boolean) {
        c.turbo = want && c.role === Role.DRIVE && !this.work.calm(c);
        if (c.turbo && c.heat < 1 && c.heat + DT / TUNE.heatTime >= 1 && c.surge <= 0 && c.stall <= 0) this.fx(Fx.SURGE, this.carts.indexOf(c), -1, 0, 0, c.x, c.y + 0.6, c.z, 0);
    }

    private afloat(i: number, carts: Cart[], work: () => void) {
        const { x, z } = this.carried(i), still = x === 0 && z === 0;
        if (!still) for (const c of carts) { c.vx -= x; c.vz -= z; c.measure(); }
        work();
        if (!still) for (const c of carts) { c.vx += x; c.vz += z; c.measure(); }
    }

    /** 加速地板：沿著箭頭的方向把車子推快。要通電的只有通電時才有用。 */
    private launch(i: number, carts: Cart[], dt: number) {
        const at = this.spots[i], c = carts[0];
        if (!this.under[i] || c.role !== Role.DRIVE || c.flip > 0) return;
        for (const q of this.zone(at.s).currents) {
            if (q.kind !== Flow.BOOST || at.s < q.s0 || at.s > q.s1 || at.d < q.l || at.d > q.r || q.group >= 0 && this.gangs[q.group].stop <= 0.5) continue;
            const add = clamp(q.along - c.vx * at.fx - c.vz * at.fz, 0, TUNE.boostPush * dt), side = q.side && clamp(q.side - c.vx * at.rx - c.vz * at.rz, -TUNE.boostPush * dt, TUNE.boostPush * dt);
            for (const p of carts) { p.vx += at.fx * add + at.rx * side; p.vz += at.fz * add + at.rz * side; p.measure(); }
        }
    }

    /** 撞上彈射水晶：彈開，合著的車也會被撞散。 */
    private spring(i: number) {
        const c = this.carts[i], bond = this.pair(i);
        if (bond) this.unlink(bond);
        if (c.role === Role.DRIVE) c.knock(0.2, 0.36, 0.45);
        c.measure();
        this.fx(Fx.SPRING, i, -1, 0, 0, c.x, c.y + 1, c.z, 0.5);
    }

    /** 正面撞上路障、岩柱或牆：彈回來；全速撞上去整台車就解體。撞得開的閘門與要合力撞垮的牆另外算。 */
    private bonk(i: number) {
        const c = this.carts[i], { impact, struck, awayX, awayZ } = this.course, bond = this.pair(i);
        if (struck?.look === Prop.FLAP) {
            const g = this.gangs[struck.power];
            if (g.halt <= 0) this.fx(Fx.FLAP, i, -1, struck.power, impact, c.x - awayX, c.y + 1, c.z - awayZ, 0.4);
            g.halt = this.route.groups[struck.power];
            return;
        }
        if (struck?.look === Prop.BRICK) this.work.ram(i);
        if (impact <= TUNE.bonkSpeed) return;
        if (bond) this.unlink(bond);
        c.vx += awayX * impact * TUNE.bonkBack;
        c.vz += awayZ * impact * TUNE.bonkBack;
        c.vy = Math.max(c.vy, 2);
        const padded = struck?.look === Prop.SHUTTER && this.gongs.some((g) => g.gate.group === struck.power);
        if (impact > TUNE.smashSpeed && !padded && !this.work.calm(c) && struck?.look !== Prop.BRICK) { this.crew.wreck(i, impact); return; }
        c.knock(0.3, 0.45, 0.35, false);
        c.measure();
        this.fx(Fx.BONK, i, -1, 0, impact, c.x - awayX, c.y + 0.8, c.z - awayZ, clamp(impact / 14, 0, 1));
    }

    /** 往目前前進的方向，路面每公尺下降多少；上坡是負的。 */
    private down(i: number) {
        const c = this.carts[i], { grade, fx, fz } = this.spots[i], moving = c.speed > 0.5, x = moving ? c.vx / c.speed : c.wishX, z = moving ? c.vz / c.speed : c.wishZ;
        return -grade * (x * fx + z * fz);
    }

    /** 第 i 位看得到第 j 位：高度差不多，中間沒有牆或支架，也沒有隔著斷開的路。尾流、拳套、鉤子都要看得到才有用。 */
    sees(i: number, j: number) {
        const { carts, course } = this, p = carts[i], q = carts[j], dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, l = Math.hypot(dx, dy, dz) || 1;
        return Math.abs(dy) < 1.9 && course.cast(p.x, p.y + 1, p.z, dx / l, dy / l, dz / l, l, p.at) < 0;
    }

    /** 尾流：緊跟在別人後面會被吸過去，帶頭的人沒有。滿速因此不是固定的，跟著跑一段就追得上、撞得到。 */
    private slipstream(dt: number) {
        const { carts, spots, roster } = this;
        for (const i of roster) {
            const c = carts[i], at = spots[i], free = c.role === Role.DRIVE && c.speed > 5 && c.bounced <= 0 && !this.work.calm(c);
            const pulled = free && roster.some((j) => {
                const q = carts[j], ds = spots[j].s - at.s;
                return j !== i && q.role === Role.DRIVE && q.speed > 5 && ds > TUNE.draftNear && ds < TUNE.draftFar && Math.abs(spots[j].d - at.d) < TUNE.draftSide && this.mate(i) !== j && this.sees(i, j);
            });
            c.draft = clamp(c.draft + (pulled ? dt / TUNE.draftTime : -dt / TUNE.draftFade), 0, 1);
        }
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
        return q.here && q.flip <= 0 && q.bounced <= 0 && q.shield <= 0 && (q.role === Role.DRIVE || q.role === Role.FOOT) && !this.work.calm(q);
    }

    /** 找離第 i 位最近、又符合條件的人；沒有就 -1。forward、side 是在他視角裡的前方、右方幾公尺。 */
    private nearest(i: number, ok: (forward: number, side: number, far: number) => boolean) {
        const p = this.carts[i], fx = Math.sin(p.look), fz = -Math.cos(p.look), mate = this.mate(i);
        let best = Infinity, found = -1;
        for (const j of this.roster) {
            const q = this.carts[j], dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
            if (j === i || j === mate || d >= best || !ok(dx * fx + dz * fz, dz * fx - dx * fz, d) || !this.hittable(q) || !this.sees(i, j)) continue;
            best = d;
            found = j;
        }
        return found;
    }

    /** 往前撥會打中誰；沒有就 -1。介面也用它顯示提示。 */
    aim(i: number) {
        return this.nearest(i, (forward, side, far) => forward > 0.65 && far <= TUNE.punchRange && Math.abs(side) < TUNE.punchWidth);
    }

    /** dir 那一側並排的是誰，按下去會側撞他；沒有就 -1。 */
    beside(i: number, dir: number) {
        return this.nearest(i, (forward, side) => Math.abs(forward) <= TUNE.ramLong && side * dir > 0.3 && side * dir <= TUNE.ramSide);
    }

    /** dir：-1 左、1 右（以揮拳者的視角）。那一側有車並排就側撞，沒有才往前撥。 */
    private punch(i: number, dir: number) {
        const c = this.carts[i];
        if (c.role === Role.RIDE) { this.crew.slap(i, dir); return; }
        if (c.role !== Role.DRIVE || c.flip > 0 || c.bounced > 0) return;
        const bond = this.pair(i);
        if (bond) { // 合著的時候按一下是鬆鉤，不會打到人；磁力區裡要開出去才分得開
            if (bond.magnet) this.fx(Fx.COUPLED, i);
            else if (!bond.free) { bond.free = bond.age + this.pace.wind; bond.by = i + 1; }
            return;
        }
        if (this.work.calm(c)) { this.fx(Fx.PEACE, i); return; }
        if (c.cooldown > 0) return;
        c.cooldown = TUNE.punchCooldown;
        c.swingAt = this.beside(i, dir);
        c.ram = c.swingAt >= 0;
        if (!c.ram) c.swingAt = this.aim(i);
        c.swingDir = dir;
        c.swingYaw = c.look;
        c.swing = c.swingAt < 0 ? 0 : this.pace.wind;
        this.fx(Fx.SWING, i, c.swingAt, dir, c.look);
        if (c.swingAt < 0) this.fx(Fx.MISS, i);
    }

    /** 拳套伸到底、車身頂到底：目標還搆得到才算打中。同一步有好幾個人出手就先全部算好再一起生效，誰坐第幾位都一樣。 */
    private strike(list: readonly number[]) {
        const blows = list.map((i) => this.blow(i));
        for (const b of blows) {
            if (!b) continue;
            const { i, j, hit, push, up, back, force, ram, dir } = b, c = this.carts[i], q = this.carts[j], fx = Math.sin(c.swingYaw), fz = -Math.cos(c.swingYaw), k = 1 / hit.length;
            hit.forEach((p, n) => {
                p.vx += push[n].x;
                p.vz += push[n].z;
                p.vy = Math.max(p.vy, up * k);
                p.knock((ram ? 0.24 : 0.31) * k, (ram ? 0.4 : 0.47) * k, 0.5 * k);
                p.immune = 0.57;
                p.shield = TUNE.shieldTime;
            });
            c.vx += dir * fz * back;
            c.vz -= dir * fx * back;
            this.protect(i, 0.43);
            c.punches++;
            for (const g of this.gongs) g.launch(i, j);
            this.fx(ram ? Fx.RAM : Fx.HIT, i, j, dir, force, q.x - fx * 0.7 + dir * fz * 0.7, q.y + 1.3, q.z - fz * 0.7 - dir * fx * 0.7, ram ? 0.5 : 0.35);
        }
    }

    /** 第 i 位這一下打中了誰、要推多少；打不到就是 null。打中雙人車時兩台一起被推開，效果打折。 */
    private blow(i: number): Blow | null {
        const c = this.carts[i], { swingDir: dir, ram, swingAt: j } = c, fx = Math.sin(c.swingYaw), fz = -Math.cos(c.swingYaw), q = this.carts[j];
        c.swing = 0;
        if (this.pair(i) || !this.hittable(q) || Math.hypot(q.x - c.x, q.z - c.z) > (ram ? TUNE.ramSide : TUNE.punchRange) + 1) { this.fx(Fx.MISS, i); return null; }
        const force = ram ? TUNE.ramForce : TUNE.punchForce + Math.min(2.5, c.speed * 0.2), carry = clamp((q.vx * fx + q.vz * fz) * 0.55 + 5.8, 4, 11), hit = this.body(j), k = 1 / hit.length;
        const push = hit.map((p) => {
            if (!ram) return { x: (fx * carry - dir * fz * force - p.vx) * k, z: (fz * carry + dir * fx * force - p.vz) * k };
            const add = Math.max(0, force - (p.vz * fx - p.vx * fz) * dir) * k; // 側撞只改橫向，往前的速度留著
            return { x: -dir * fz * add, z: dir * fx * add };
        });
        return { i, j, hit, push, up: ram ? 2.8 : 4.5, back: ram ? TUNE.ramBack : 0, force, ram, dir };
    }

    // ---------- 碰撞、合車、分離 ----------

    private contact(dt: number) {
        const { roster, carts } = this;
        this.attract(dt);
        for (let m = 0; m < roster.length; m++) for (let n = m + 1; n < roster.length; n++) {
            const i = roster[m], j = roster[n], a = carts[i], b = carts[j], dx = b.x - a.x, dz = b.z - a.z, h = Math.max(0.01, Math.hypot(dx, dz));
            if (h > TOUCH + 1.5 || Math.abs(b.y - a.y) > 1.8) continue;
            const nx = dx / h, nz = dz / h;
            if (a.role === Role.DRIVE && b.role === Role.DRIVE) this.bump(i, j, nx, nz, h, dt);
            else if (a.role === Role.FOOT && b.role === Role.DRIVE) this.bowl(i, j, nx, nz, h);
            else if (b.role === Role.FOOT && a.role === Role.DRIVE) this.bowl(j, i, -nx, -nz, h);
        }
    }

    /** 第 i 位在磁力合車區裡。 */
    magnetic(i: number) {
        const { s, d } = this.spots[i];
        return !!this.under[i] && this.zone(s).currents.some((q) => q.kind === Flow.MAGNET && s >= q.s0 && s <= q.s1 && d >= q.l && d <= q.r);
    }

    /** 磁力合車區：每台車只被最近的那台吸過去，輕輕碰到就會合車。落單的人不受影響。 */
    private attract(dt: number) {
        const { carts, roster } = this, list = roster.filter((i) => carts[i].role === Role.DRIVE && carts[i].flip <= 0 && carts[i].bounced <= 0 && !this.pair(i) && this.magnetic(i));
        const far = (i: number, j: number) => Math.hypot(carts[i].x - carts[j].x, carts[i].z - carts[j].z), closest = (i: number) => list.filter((j) => j !== i).sort((m, n) => far(i, m) - far(i, n))[0];
        for (const i of list) {
            const j = closest(i);
            if (j === undefined || j < i || closest(j) !== i || far(i, j) > TUNE.magnetRange || this.estranged(i, j)) continue;
            const a = carts[i], b = carts[j], d = far(i, j) || 1, nx = (b.x - a.x) / d, nz = (b.z - a.z) / d, closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz, push = clamp(3.2 - closing, -TUNE.magnetPull * dt, TUNE.magnetPull * dt) / 2;
            a.vx += nx * push; a.vz += nz * push;
            b.vx -= nx * push; b.vz -= nz * push;
        }
    }

    private bump(i: number, j: number, nx: number, nz: number, h: number, dt: number) {
        const { carts, work } = this, a = carts[i], b = carts[j], one = this.pair(i), two = this.pair(j);
        if (one && one === two) return;
        const u = a.vx * nx + a.vz * nz, v = b.vx * nx + b.vz * nz, closing = u - v;
        if (h > TOUCH + Math.max(0, closing) * dt) return;
        const headOn = u > 2.2 && v < -2.2, paired = !!(one || two), ex = this.estranged(i, j) || this.gongs.some((g) => g.near(a.at) || g.near(b.at)), still = a.immune > 0 || b.immune > 0 || work.calm(a) || work.calm(b) || this.hooks.joined(i, j);
        const scrape = !still && !paired && closing < TUNE.scrapeSpeed && !(this.magnetic(i) && this.magnetic(j)); // 磁力區裡輕輕碰到也會吸上
        if (still || (paired || ex || scrape) && closing <= TUNE.crashSpeed) { // 剛互動完、在工作區、用車鉤接在同一列、輕輕碰到雙人車，或只是擦到：補到剛好能分開的速度就停，不會越推越快
            const push = Math.max(0, closing + Math.min(5, Math.max(0, TOUCH - h) * 8) + (scrape ? TUNE.scrapePush : 0)) / 2;
            a.vx -= nx * push; a.vz -= nz * push;
            b.vx += nx * push; b.vz += nz * push;
            return;
        }
        if (closing > TUNE.crashSpeed && (paired || ex || !headOn)) this.crash(i, j, nx, nz, closing, u > -v ? 0 : 1);
        else this.join(i, j, closing, headOn);
    }

    /** 這兩位剛剛才平順分開：這段時間碰到只會滑開或撞飛，不會又黏上。 */
    private estranged(i: number, j: number) {
        const { carts } = this;
        return carts[i].ex === j + 1 || carts[j].ex === i + 1;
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
        for (const [group, other, way] of [[first, second, -1], [second, first, 1]] as const) {
            const add = way * k * other.length * (group === hit ? TUNE.crashThrow : 1);
            for (const c of group) { c.vx += nx * add; c.vz += nz * add; }
        }
        for (const c of hit) {
            c.vy = (3.9 + power * 4.5) * share;
            c.knock((0.23 + power * 0.28) * share, (0.39 + power * 0.44) * share, power * share);
        }
        for (const c of from ? second : first) { c.vy = 1.8; c.kick = 0.15; }
        for (const c of [...first, ...second]) c.immune = 0.75;
        this.team.crashes++;
        for (const g of this.gongs) g.launch(from ? j : i, from ? i : j);
        this.team.streak = this.team.hot > 0 ? this.team.streak + 1 : 1;
        this.team.chain = Math.max(this.team.chain, this.team.streak);
        this.team.hot = CHAIN;
        this.fx(behind ? Fx.CRASH : Fx.SWIPE, from ? j : i, from ? i : j, closing, Math.hypot(target.vx, target.vz), (a.x + b.x) / 2, (a.y + b.y) / 2 + 1.2, (source.z + target.z) / 2, power);
    }

    /** 雙人車大致面向道路：斜著開會轉一點，純橫移或倒車時車頭不亂轉。 */
    private face(road: number, vx: number, vz: number) {
        return Math.hypot(vx, vz) > 1 ? wrap(road + 0.5 * Math.sin(2 * (Math.atan2(vx, -vz) - road))) : road;
    }

    /** 靠上去或迎頭互撞：兩台車變成雙人車。輕輕靠上只差幾公分，兩台電腦可能算得不同，所以先吸住，過了前搖才扣上。 */
    private join(i: number, j: number, closing: number, headOn: boolean) {
        const bond = this.bonds.find((b) => !b.on), a = this.carts[i], b = this.carts[j], vx = (a.vx + b.vx) / 2, vz = (a.vz + b.vz) / 2;
        if (!bond) return;
        Object.assign(bond, new Bond());
        bond.on = true;
        bond.magnet = this.magnetic(i) && this.magnetic(j);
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
        const oppose = a.wishX * b.wishX + a.wishZ * b.wishZ < -0.6, own = a.wishX * rx + a.wishZ * rz, other = b.wishX * rx + b.wishZ * rz, most = TUNE.tugWish, apart = own < -most && other > most, inward = own > most && other < -most;
        bond.tug = apart || oppose && !inward || bond.tug >= limit - pace.wind ? bond.tug + dt : Math.max(0, bond.tug - dt * 3);
        if (bond.tug >= limit) return true;

        // 合力：同向滿油門才有完整加速，只有一人踩就慢一半；任何一人煞車整台都煞
        const { wishX, wishZ, wantBrake, grounded, stickX } = a, l = Math.max(1, Math.hypot(wishX + b.wishX, wishZ + b.wishZ) * 0.55);
        a.vx = (a.vx + b.vx) / 2;
        a.vz = (a.vz + b.vz) / 2;
        a.measure();
        a.grounded = grounded || b.grounded;
        a.wantBrake = wantBrake || b.wantBrake;
        a.stickX = Math.abs(b.stickX) > Math.abs(stickX) ? b.stickX : stickX;
        a.wishX = (wishX + b.wishX) * 0.55 / l;
        a.wishZ = (wishZ + b.wishZ) * 0.55 / l;
        a.braced ||= b.braced;
        a.draft = Math.max(a.draft, b.draft);
        this.ignite(a, a.wantTurbo || b.wantTurbo);
        this.afloat(bond.left, [a], () => a.drive(dt, this.footing(bond.left)));
        this.launch(bond.left, [a], dt);
        a.wishX = wishX;
        a.wishZ = wishZ;
        a.wantBrake = wantBrake;
        a.stickX = stickX;
        a.grounded = grounded;
        b.flip = a.flip;
        b.lean = a.lean;
        b.risk = a.risk;
        b.tip = a.tip;
        b.hold = a.hold;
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

    /** 可以平順分開了：有人按了鬆鉤，或時間到了。兩台都要著地，懸空的那台才不會被丟進坑裡；正在互相拉扯就先讓他們拉完。 */
    private due({ left, right, magnet, locked, age, free, tug }: Bond) {
        const { carts, pace } = this;
        return !magnet && locked && carts[left].grounded && carts[right].grounded && (free > 0 ? age >= free && tug < TUNE.tugTime - pace.wind : age >= TUNE.holdTime && tug === 0);
    }

    /** 第 i 位往外側被輕推一下，還會在路上。已經在往外滑的，要留更多空間。 */
    private roomy(i: number) {
        const { s, d, fx, fz, rx, rz } = this.spots[i], c = this.carts[i], out = this.outward(i), far = TUNE.partRoom + Math.max(0, c.vx * out.x + c.vz * out.z) * 0.35, side = (out.x * rx + out.z * rz) * far, along = (out.x * fx + out.z * fz) * far, ahead = c.speed * 0.35;
        return this.course.top(s + along, d + side) !== null && this.course.top(s + along + ahead, d + side) !== null;
    }

    /** 平順分開：車速照舊，各往外輕輕推開，人不會失控；外側沒有路的那台不推。幾秒內同一對不會又黏上，但還是撞得到別人。 */
    private release(bond: Bond) {
        const { left, right, by } = bond, a = this.carts[left], b = this.carts[right], vx = (a.vx + b.vx) / 2, vz = (a.vz + b.vz) / 2, both = [left, right], push = both.map((i) => (this.roomy(i) ? TUNE.partPush : 0));
        both.forEach((i, k) => {
            const c = this.carts[i], out = this.outward(i);
            c.vx = vx + out.x * push[k];
            c.vz = vz + out.z * push[k];
            c.ex = both[1 - k] + 1;
            c.shy = TUNE.partRest;
            c.measure();
        });
        this.unlink(bond);
        this.fx(Fx.PART, left, right, by, 0, (a.x + b.x) / 2, (a.y + b.y) / 2 + 1.2, (a.z + b.z) / 2, 0);
    }

    /** 出了磁力合車區，或整台卡住：兩台車各往外推開一點，不會彈飛；幾秒內不會又黏回去。 */
    private part(bond: Bond, seconds = 0.6) {
        for (const i of [bond.left, bond.right]) {
            const c = this.carts[i], out = this.outward(i);
            c.vx += out.x * 3;
            c.vz += out.z * 3;
            c.measure();
        }
        this.protect(bond.left, seconds);
        this.protect(bond.right, seconds);
        this.unlink(bond);
    }

    /** 鬆開車鉤。 */
    unlink(bond: Bond) {
        if (!bond.on) return;
        bond.on = false;
        for (const i of [bond.left, bond.right]) this.carts[i].face(null);
    }

    // ---------- 機器與踏板 ----------

    /** 踏板、每一組機器、崩落的路與天秤橋的進度。 */
    private machines(dt: number) {
        const { route, mine, gangs, spots, carts, under } = this;
        for (const i of this.roster) {
            const c = carts[i], at = spots[i];
            if (c.role !== Role.DRIVE || !c.grounded) continue;
            for (const p of this.zone(at.s).plates) {
                if (Math.hypot(at.s - p.s, at.d - p.d) >= TUNE.plateRadius) continue;
                if (p.group >= 0) {
                    if (gangs[p.group].halt <= 0) this.fx(Fx.HALT, i, -1, p.group);
                    gangs[p.group].halt = route.groups[p.group];
                } else if (!(mine.raised >> p.guard & 1)) {
                    mine.raised |= 1 << p.guard;
                    this.fx(Fx.RAILS, i, -1, p.guard);
                }
            }
        }
        for (const g of gangs) {
            g.halt = Math.max(0, g.halt - dt);
            g.stop = clamp(g.stop + (g.halt > 0 ? 3 : -1.5) * dt, 0, 1);
            g.lag += g.stop * dt;
        }
        this.slides.forEach((f, k) => {
            const { s0, s1, back, gather } = route.falls[k];
            if (f.t > 0) { f.t = f.t > this.grace(k) + (s1 - s0) / this.sinking(k) + back ? 0 : f.t + dt; return; }
            if (gather) {
                const left = this.roster.filter((i) => spots[i].s < s1); // 還沒過去的人都到門前，才開始倒數
                if (!left.length || !left.every((i) => spots[i].s > s0 - gather && spots[i].s < s0 && carts[i].role !== Role.HANG && carts[i].role !== Role.FLY)) { f.ready = 0; return; }
                if (left.some((i) => carts[i].bounced > 0 || carts[i].role !== Role.RIDE && !carts[i].grounded)) { f.ready = Math.min(f.ready, TUNE.dashCount - TUNE.dashLand); return; } // 有人被撞飛：先停著等他落地，不必整個重數
                if (f.ready === 0) this.fx(Fx.READY, -1, -1, k);
                if ((f.ready += dt) < TUNE.dashCount) return;
                f.ready = 0;
            } else if (!this.roster.some((i) => carts[i].grounded && spots[i].s > s0 + 1 && spots[i].s < s1)) return;
            f.t = dt;
            this.fx(Fx.CRUMBLE, -1, -1, k);
        });
        this.pairings.forEach((u, k) => {
            const { s, group } = route.duos[k];
            if (gangs[group].halt > 0) return;
            if ((u.t = Math.max(0, u.t - dt)) === 0) u.first = 0;
            for (const i of this.roster) {
                const c = carts[i];
                if (c.role !== Role.DRIVE || !c.grounded || c.speed < TUNE.duoSpeed || spots[i].s < s || spots[i].s > s + TUNE.duoLong || u.first === i + 1) continue;
                const other = u.first ? u.first - 1 : this.crew.riders(i).find((j) => carts[j].role === Role.RIDE) ?? -1; // 頭上坐著人就算兩個人
                if (other < 0) {
                    this.fx(Fx.FIRST, i, -1, k);
                    u.first = i + 1;
                    u.t = TUNE.duoTime;
                    continue;
                }
                gangs[group].halt = route.groups[group];
                u.first = u.t = 0;
                this.fx(Fx.OPENED, i, other, k);
                break;
            }
        });
        this.runners.forEach((r, k) => {
            const { s0, s1, lead, speed, group } = route.giants[k], inside = (i: number) => spots[i].s > s0 && spots[i].s < s1;
            if (r.far > 0) {
                r.far += speed * (group < 0 ? 1 : 1 - (1 - TUNE.giantSlow) * gangs[group].stop) * dt;
                if (r.far > s1 - s0 + 30 && !this.roster.some(inside)) r.far = 0; // 滾出去之後，等大家都離開才會再來一台
            } else if (this.roster.some((i) => carts[i].grounded && spots[i].s > s0 + lead && spots[i].s < s0 + lead + 40)) {
                r.far = 0.01;
                this.fx(Fx.GIANT, -1, -1, k);
            }
        });
        this.scales.forEach((q, k) => { // 照全隊的平均位置傾斜；大家分站兩邊就會平
            let sum = 0;
            for (const i of this.roster) { const b = under[i]; if (b && b.lean === k) sum += spots[i].d / Math.max(1, b.r0); }
            q.tilt += (clamp(sum / this.roster.length * 1.5, -1, 1) * TUNE.leanMost - q.tilt) * (1 - Math.exp(-TUNE.leanRate * dt));
            if (Math.abs(q.tilt) < 1e-4) q.tilt = 0;
        });
    }

    /** 第 k 段路開始之後過幾秒才崩。沒有集合的，人越多拖得越長，就晚一點。 */
    grace(k: number) {
        const { delay, gather } = this.route.falls[k];
        return gather ? delay : delay + Math.max(0, this.roster.length - 2) * 0.6;
    }

    /** 第 k 段路往前崩多快；掉下去太多次之後會慢一點。 */
    sinking(k: number) {
        return this.route.falls[k].speed * (this.slides[k].fails >= TUNE.easeAfter ? TUNE.dashEase : 1);
    }

    /** 里程 s 是正在崩、而且已經崩到這裡的路：回傳第幾段，不是就 -1。 */
    sunk(s: number) {
        return this.route.falls.findIndex((q, k) => this.slides[k].t > 0 && s > q.s0 - 1.5 && s < Math.min(q.s1 + 1.5, this.course.fronts[k] + 4));
    }

    /** 第 k 台採礦機離中心線多遠、往右移動多快。later 是看幾秒以後。 */
    sweeper(k: number, later = 0) {
        const { reach, phase, time, group } = this.route.sweepers[k], g = this.gangs[group], turn = ((this.mine.clock + later * (1 - g.stop) - g.lag) / time + phase) * Math.PI * 2;
        return { d: reach * Math.sin(turn), v: reach * Math.cos(turn) * (1 - g.stop) * Math.PI * 2 / time };
    }

    /** 定時的危險發作幾秒了；還沒發作是負的，代表還有幾秒。later 是看幾秒以後。 */
    blast(q: Blast, later = 0) {
        const g = q.group < 0 ? null : this.gangs[q.group], t = (((this.mine.clock + later - (g ? g.lag : 0)) / q.period + q.phase) % 1 + 1) % 1 * q.period;
        return g && g.stop > 0.5 ? -q.period : t < q.live ? t : t - q.period;
    }

    /** 第 k 台巨型礦車現在在哪個里程；沒有出來是 -1。 */
    giant(k: number) {
        const { s0, s1 } = this.route.giants[k], { far } = this.runners[k];
        return far > 0 && far < s1 - s0 ? s0 + far : -1;
    }

    /** 被採礦機掃到、被岩漿噴到就飛出去；停著的機器只是擋路。 */
    private hazards() {
        const { carts, spots, route } = this;
        for (const i of this.roster) {
            const c = carts[i], at = spots[i], { sweepers, blasts } = this.zone(at.s);
            if (c.role !== Role.DRIVE && c.role !== Role.FOOT || c.y - at.y > 2.6 || c.y < at.y - 1) continue;
            for (const k of sweepers) {
                const q = route.sweepers[k], ds = at.s - q.s, deep = q.long + 0.95 - Math.abs(ds);
                if (deep <= 0) continue;
                const { d, v } = this.sweeper(k), off = at.d - d, wide = q.wide + 0.95 - Math.abs(off);
                if (wide <= 0) continue;
                if (Math.abs(v) <= 1.2) this.shove(i, ds, off, deep, wide);
                else if (c.immune <= 0) this.toss(i, ds < 0 ? -1 : 1, Math.sign(v), TUNE.sweepBack, TUNE.sweepSide, TUNE.sweepUp, Fx.SWEPT, Math.sign(v));
            }
            for (const k of blasts) {
                const q = route.blasts[k], ds = at.s - q.s, off = at.d - q.d, deep = q.long + 0.75 - Math.abs(ds), wide = q.wide + 0.75 - Math.abs(off);
                if (deep <= 0 || wide <= 0) continue;
                if (q.kind === Harm.ROLLER) { // 減速滾輪：只是把車拖慢
                    if (this.blast(q) >= 0 && c.grounded && c.speed > TUNE.rollerSpeed && deep > 0.75 && wide > 0.75) {
                        const left = Math.max(TUNE.rollerSpeed / c.speed, 1 - TUNE.rollerDrag * DT / c.speed);
                        c.vx *= left;
                        c.vz *= left;
                    }
                    continue;
                }
                const t = this.blast(q), solid = q.kind === Harm.CRUSHER, brief = solid || q.kind === Harm.ICICLE || q.kind === Harm.ROCK;
                if (t < 0) continue;
                if (!brief || t < SMASH) {
                    if (c.immune > 0) continue;
                    if (solid && c.role === Role.DRIVE && c.hasCart) this.crew.wreck(i, c.speed); // 被壓碎機壓到，車子就沒了
                    if (c.role !== Role.DRIVE && c.role !== Role.FOOT) this.fx(Fx.BLAST, i, -1, q.kind, 0, c.x, c.y + 1.2, c.z, 0.8); // 已經彈到隊友頭上
                    else this.toss(i, ds < 0 || brief ? -1 : 1, Math.sign(off || 1), TUNE.blastBack, TUNE.blastSide, TUNE.blastUp, Fx.BLAST, q.kind);
                } else if (solid) this.shove(i, ds, off, deep, wide);
            }
            for (let k = 0; k < route.giants.length; k++) {
                const from = this.giant(k);
                if (from < 0 || Math.abs(at.s - from) > TUNE.giantLong + 1 || Math.abs(at.d) > TUNE.giantWide + 0.9 || c.immune > 0) continue;
                this.toss(i, 1, Math.sign(at.d || 1), TUNE.giantPush, 2, 7.5, Fx.ROLLED, k);
                c.immune = 1.4;
            }
        }
    }

    /** 被機器打飛：front 是往前還是往後，side 是往哪一邊。 */
    private toss(i: number, front: number, side: number, along: number, across: number, up: number, type: Fx, p: number) {
        const c = this.carts[i], at = this.spots[i], bond = this.pair(i);
        if (bond) this.unlink(bond);
        c.vx = at.rx * side * across + at.fx * front * along;
        c.vz = at.rz * side * across + at.fz * front * along;
        c.vy = up;
        c.knock(0.45, 0.8, 0.9);
        c.immune = 1.1;
        this.fx(type, i, -1, p, 0, c.x, c.y + 1.2, c.z, 0.8);
    }

    /** 停著的機器擋路：從近的那一面推出去。 */
    private shove(i: number, ds: number, off: number, deep: number, wide: number) {
        const c = this.carts[i], at = this.spots[i], front = ds < 0 ? -1 : 1, near = deep < wide, x = near ? at.fx * front : at.rx * Math.sign(off || 1), z = near ? at.fz * front : at.rz * Math.sign(off || 1), into = c.vx * x + c.vz * z, push = Math.max(0, Math.min(deep, wide) * 8 - into);
        c.vx += x * push;
        c.vz += z * push;
    }
}
