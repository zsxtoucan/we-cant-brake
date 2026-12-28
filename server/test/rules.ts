import { gateNote } from '../../assets/mine/scripts/GateNote';
import { Titles } from '../../assets/mine/scripts/Guide';
import { areaAt, chaser, gapAhead, gathering, segmentAt } from '../../assets/mine/scripts/Lookout';
import { narrate } from '../../assets/mine/scripts/Narrator';
import { DRILLS, Practice } from '../../assets/mine/scripts/net/Practice';
import { Bot, Guide, ROW } from '../../assets/mine/scripts/sim/Bot';
import { Drive, IDLE, Role } from '../../assets/mine/scripts/sim/Cart';
import { Course, Look, Prop } from '../../assets/mine/scripts/sim/Course';
import { Fx } from '../../assets/mine/scripts/sim/Events';
import { Pull } from '../../assets/mine/scripts/sim/Grapple';
import { Match, SEATS } from '../../assets/mine/scripts/sim/Match';
import { Refuse } from '../../assets/mine/scripts/sim/Hook';
import { Arm, Flow, Harm, Job, Route } from '../../assets/mine/scripts/sim/Layout';
import { OWN } from '../../assets/mine/scripts/sim/Rescue';
import { ROUTES } from '../../assets/mine/scripts/sim/Route';
import { DT, TUNE } from '../../assets/mine/scripts/sim/Tuning';
import { Phase } from '../../assets/mine/scripts/sim/Work';
import { packInputs, snapDrive, unpackInputs } from '../../assets/mine/scripts/net/Protocol';
import { dice } from './world';

// 2～6 人的規則測試，不經過網路：node build/rules.mjs [只跑名稱含這些字的，用逗號隔開；前面加 ! 是不跑]
// 環境變數 SEED=幾：「亂開」換一批亂數來跑，平常是 0
const EXTRA = Number(process.env.SEED ?? 0);

function check(what: string, ok: unknown) {
    if (!ok) throw new Error(what);
}

/** 拿掉沿路補上的陷阱（thorns 是只留刺排，其他會動的、會噴的全部拿掉）：單獨測一件事的時候，場地要是空的。走完全程、亂開的測試用原本的 ROUTES。 */
const bare = (r: Route, thorns = false): Route => ({ ...r, version: `${r.version}-${thorns ? '刺' : '空'}`, sweepers: r.sweepers.filter((q) => !thorns && q.look < Arm.LOG), blasts: r.blasts.filter((q) => (thorns ? q.kind === Harm.THORN : q.kind < Harm.SPIKE)), hops: r.hops.filter((h) => thorns || h.high !== 0.1) });
const [ROUTE, TRIAL, HIGHS] = ROUTES.map((r) => bare(r)), [MAIN, SHORT, TALL] = ROUTES;

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const stop = (name: string) => ROUTE.stops.findIndex((s) => s.name === name);
/** 某一段的第幾公尺在整條路的哪裡 */
const spot = (name: string, at = 0) => { const q = ROUTE.segments.find((s) => s.name === name); if (!q) throw new Error(`沒有「${name}」這一段`); return q.s + at; };
const job = (name: string) => ROUTE.tasks.findIndex((t) => t.name === name);
/** 又直又平又空的一段路：往前 28 公尺、往後 48 公尺都沒有東西 */
const FLAT = spot('漂浮冰塊');
/** 主路線唯一有護網的地方，兩側都空著 */
const NET = ROUTE.nets[0].from + 24;
type Hands = (i: number, t: number) => Partial<Drive>;

/** 一場 n 個人的遊戲，操作由測試決定。 */
class Stage {
    readonly match: Match;
    /** 發生過的事，照順序 */
    readonly log: { type: Fx; a: number; b: number; p: number; q: number; t: number }[] = [];
    readonly bots = range(SEATS).map((i) => new Bot(i, [0, -0.6, 0.6, -0.3, 0.3, 0.85][i], 15.1 - i * 0.3));
    t = 0;

    constructor(n: number, from = 0, route = ROUTE) {
        this.match = new Match(route);
        this.match.begin(range(n), from);
    }

    /** 把大家擺到指定的地方，之前的機關都當作完成。 */
    put(...list: [number, number][]) {
        const s = Math.max(...list.map(([at]) => at)), { stops, tasks } = this.match.route;
        this.match.place(list.map(([at, d]) => ({ s: at, d })), Math.max(0, stops.filter((c) => c.s <= s).length - 1), tasks.filter((k) => k.to < s).length);
        this.run(0.3);
        return this;
    }

    step(hands: Hands = () => ({})) {
        const { match } = this;
        match.step(range(SEATS).map((i) => ({ ...IDLE, yaw: match.spots[i].yaw, ...hands(i, this.t) })));
        this.t += DT;
        for (const { type, a, b, p, q } of match.events) this.log.push({ type, a, b, p, q, t: this.t });
        const roster = match.roster;
        match.carts.forEach((c, i) => {
            if (!roster.includes(i)) { check(`空位 ${i} 留著資料`, !Object.values(c).some(Boolean) && !Object.values(match.crew.men[i]).some(Boolean) && !Object.values(match.work.hands[i]).some(Boolean) && !Object.values(match.grapple.lines[i]).some(Boolean)); return; }
            const at = match.course.path.find(c.x, c.z, c.at, match.spots[i]);
            check(`${i} 的數字壞掉`, [c.x, c.y, c.z, c.vx, c.vy, c.vz, c.heading].every(Number.isFinite));
            check(`${i} 跑到 ${at.s.toFixed(0)} 公尺旁邊 ${at.d.toFixed(0)} 公尺、低 ${(at.y - c.y).toFixed(0)} 公尺的地方`, c.role === Role.FLY || match.work.carrying || !roster.some((j) => match.carts[j].role === Role.DRIVE) || Math.abs(at.d) < 45 && c.y > at.y - 25);
            if (c.role !== Role.RIDE) return;
            const { host, seat } = match.crew.men[i], h = match.carts[host];
            check(`${i} 坐在沒有車的 ${host} 頭上`, h.role === Role.HANG || h.role === Role.DIP || h.hasCart && (h.role === Role.DRIVE || h.role === Role.FLY && match.crew.men[host].keepsCart)); // 掛著的駕駛車掉了，暫時沒有人能載，就先一起等
            check(`${i} 和別人坐在同一層`, !roster.some((j) => j !== i && match.carts[j].role === Role.RIDE && match.crew.men[j].host === host && match.crew.men[j].seat === seat));
        });
        return this;
    }

    run(seconds: number, hands?: Hands) {
        for (let n = Math.round(seconds / DT); n > 0; n--) this.step(hands);
        return this;
    }

    /** 一直跑到條件成立，回傳花了幾秒。 */
    until(what: string, ok: () => unknown, seconds: number, hands?: Hands) {
        const from = this.t;
        while (!ok()) {
            if (this.t - from > seconds) throw new Error(`${seconds} 秒內等不到：${what}（${this.where()}）`);
            this.step(hands);
        }
        return this.t - from;
    }

    think(i: number): Drive {
        return this.bots[i].think(this.match, DT);
    }

    count(type: Fx) {
        return this.log.filter((e) => e.type === type).length;
    }

    /** 讓第 i 位馬上以這個速度沿著路往前。 */
    speed(i: number, v: number) {
        const { match } = this, c = match.carts[i], at = match.spots[i];
        c.vx = at.fx * v;
        c.vz = at.fz * v;
        c.measure();
        return this;
    }

    /** 讓第 i 位馬上再多往右這麼快（負的是往左）。 */
    nudge(i: number, v: number) {
        const { match } = this, c = match.carts[i], at = match.spots[i];
        c.vx += at.rx * v;
        c.vz += at.rz * v;
        c.measure();
        return this;
    }

    /** 左邊的第 i 位和右邊的第 j 位並排著，用剛好會合車的速度靠過去。 */
    couple(i: number, j: number) {
        this.nudge(i, 1.5).nudge(j, -1.5);
        this.until('合車', () => this.match.pair(i)?.locked && this.match.mate(i) === j, 1);
        return this;
    }

    /** 事情發生在第幾秒；沒發生過就是 -1。 */
    when(type: Fx) {
        return this.log.find((e) => e.type === type)?.t ?? -1;
    }

    where() {
        const { match } = this;
        return match.roster.map((i) => `${i}:${Role[match.carts[i].role]}@${match.carts[i].at.toFixed(0)}/${match.spots[i].d.toFixed(1)}`).join(' ') + ` 機關 ${match.mine.done} ${Phase[match.work.state.phase]}`;
    }
}

const AT_WINCH = job('雙絞盤開橋'), AT_FERRY = job('配重渡台'), AT_LIFT = job('水晶升降機'), WINCH = ROUTE.tasks[AT_WINCH], FERRY = ROUTE.tasks[AT_FERRY], LIFT = ROUTE.tasks[AT_LIFT];

/** n 個人都停在第 k 道絞盤的工作位上。 */
function atWinch(n: number, k = AT_WINCH) {
    const g = new Stage(n), task = ROUTE.tasks[k];
    g.match.place(range(n).map((i) => ({ s: task.s - (i >> 1) * 5.4, d: (i % 2 ? 1 : -1) * task.side })), ROUTE.stops.filter((c) => c.s <= task.from + 10).length - 1, k);
    return g.run(0.5);
}

/** n 個人都開上第 k 道渡台。 */
function onFerry(n: number, k = AT_FERRY) {
    const g = new Stage(n), task = ROUTE.tasks[k];
    g.match.place(range(n).map((i) => ({ s: task.start + ((Math.ceil(n / 2) - 1) / 2 - (i >> 1)) * 4.3, d: (i % 2 ? 1 : -1) * 3.4 })), ROUTE.stops.filter((c) => c.s <= task.start).length - 1, k);
    return g;
}

/** 大家扣著共用安全繩停在第一座吊橋上（寬 6.8 公尺、沒有護欄）；list 是每個人離橋頭幾公尺、離右邊的橋邊幾公尺。 */
function onRope(...list: [number, number][]) {
    const k = job('生命繩'), task = ROUTE.tasks[k], g = new Stage(list.length), { match } = g;
    match.place(list.map(([at, edge]) => ({ s: task.start + at, d: 3.4 - edge })), ROUTE.stops.filter((c) => c.s <= task.start).length - 1, k);
    match.work.state.phase = Phase.DROP;
    match.tie.fasten();
    for (const i of match.roster) match.tie.knots[i].age = 9; // 早就收緊了
    return g;
}

const [LEASH, BALL] = TRIAL.leashes;
/** 試玩路線的第一座彎橋：n 個人，還在停車區外面。 */
const onTrial = (...list: [number, number][]) => new Stage(list.length, 0, TRIAL).put(...list);
/** 每條繩子上是誰，由前到後 */
const ropes = (g: Stage) => g.match.tie.lines.map((line) => line.join('')).sort().join(' ');

/** 把第 i 位以 v m/s 往右邊的橋外撞飛，等到他掛在外面。 */
function fling(g: Stage, i: number, v: number, hands: Hands = () => ({ brake: true })) {
    const c = g.match.carts[i], at = g.match.spots[i];
    c.vx = at.rx * v;
    c.vz = at.rz * v;
    c.measure();
    g.until('掉出橋外', () => c.role === Role.HANG, 3, hands);
    return g;
}

/** 有時候亂開，中間隨機有人離開或加入（每一步的機率是 swap）：從第 from 個存點玩到大家都過了里程 last。存點不能倒退，也不能卡死。回傳花了幾秒。 */
function stress(seed: number, players: number, from: number, last: number, swap: number, route = ROUTE) {
    const rnd = dice(seed), g = new Stage(players, from, route), { match } = g, { tie } = match, mood = range(SEATS).map(() => ({ until: 0, wild: false, d: { ...IDLE } }));
    let mark = 0, best = 0;
    while (match.shared < match.last && Math.min(...match.roster.map((i) => match.carts[i].at)) < last) {
        g.step((i, t) => {
            const m = mood[i];
            if (!match.carts[i].here) return IDLE;
            if (t > m.until) Object.assign(m, { wild: rnd() < 0.35 && t - mark < 120 && !match.work.calm(match.carts[i]), until: t + 0.3 + rnd() * 3, d: { ...IDLE, x: rnd() < 0.5 ? 0 : rnd() * 2 - 1, y: rnd() < 0.7 ? 1 : -1, yaw: match.spots[i].yaw + rnd() * 2 - 1, brake: rnd() < 0.2, hold: rnd() < 0.2 } });
            const road = g.think(i);
            return m.wild ? { ...m.d, punch: rnd() < 0.05 ? (rnd() < 0.5 ? -1 : 1) : 0, act: rnd() < 0.05 } : road;
        });
        check(`繩子上只剩一個人（${g.where()}）`, tie.lines.every((line) => line.length > 1));
        if (rnd() < swap) {
            const { roster } = match, out = roster.length > 2 && rnd() < 0.5, i = out ? roster[Math.floor(rnd() * roster.length)] : range(SEATS).find((k) => !match.carts[k].here);
            if (out) match.leave(i!);
            else if (i !== undefined) match.enter(i);
            check('進出之後人數正確', match.roster.includes(i!) !== out || i === undefined);
        }
        check('共同存點不會倒退', match.shared >= best);
        if (match.shared > best) { best = match.shared; mark = g.t; }
        check(`第 ${seed} 場卡住 4 分鐘（${g.where()}）`, g.t - mark < 240); // 亂開兩分鐘還過不去就改成好好開，再兩分鐘還過不去才是真的卡死
    }
    return g.t;
}

const CASES: Record<string, () => string | void> = {
    踩球跳躍() {
        const s = FLAT - 42, g = new Stage(2).put([s, -4], [s, 4]).speed(0, 12);
        const { match } = g, [a, b] = match.carts, start = a.y;
        check('平地可以跳', match.crew.option(0)?.kind === 'leap');
        g.step((i) => ({ act: !i }));
        check('先蹲一下', a.reach > 0 && a.grounded);
        g.run(TUNE.jumpWind);
        check('跳起來保有慣性，旁邊的人不會跳', a.vy > 5 && !a.grounded && a.speed > 11 && b.grounded && !b.jumpWait);
        const top = (keep: number) => { let y = 0; g.until('著地', () => { y = Math.max(y, a.y - start); return a.grounded; }, 2, (i) => ({ hold: !i && (keep -= DT) > 0 })); return y; }, tap = top(0.05);
        check(`輕點一下跳得低（${tap.toFixed(2)} 公尺）`, tap > 0.8 && tap < 1.25);
        check('著地之後稍等才能再跳', a.jumpWait > 0 && match.crew.option(0)?.kind !== 'leap');
        const again = (keep: number) => { g.run(TUNE.jumpRest + DT).step((i) => ({ act: !i, hold: !i })).run(TUNE.jumpWind, (i) => ({ hold: !i })); check('稍等之後可以再跳', a.vy > 5); return top(keep); }, full = again(2), half = again(0.2);
        check(`按住跳得高（${full.toFixed(2)} 公尺），中途放開在兩者之間（${half.toFixed(2)}）`, full > 1.85 && full < 2.2 && half > tap + 0.25 && half < full - 0.2);
        g.run(TUNE.jumpRest + DT).step((i) => ({ act: !i })).run(0.2, (i) => ({ hold: !i }));
        const vy = a.vy;
        g.step((i) => ({ act: !i, hold: !i }));
        check('半空不能二段跳', a.vy < vy);
        g.until('著地', () => a.grounded, 2);
        // 蹲下去的那一瞬間衝出邊緣也還跳得起來
        const gap = HIGHS.hops.find((h) => h.long >= 6)!, edge = new Stage(1, 0, HIGHS).put([gap.s - 0.5, (gap.l + gap.r) / 2]).speed(0, 16);
        edge.step(() => ({ act: true })).run(TUNE.jumpWind + DT);
        check('踩著邊緣起跳', edge.match.carts[0].vy > 5 && edge.match.spots[0].s > gap.s);
        return `輕點 ${tap.toFixed(1)} 公尺、按住 ${full.toFixed(1)} 公尺`;
    },

    大球一起跳() {
        for (const who of [0, 1, 2]) {
            const s = FLAT - 42, g = new Stage(2).put([s, -1.2], [s, 1.2]).couple(0, 1).run(0.45);
            const [a, b] = g.match.carts;
            g.step((i) => ({ act: i === who || who === 2 })).run(TUNE.jumpWind);
            check('任一人或兩人一起按，兩邊只跳一次', a.vy > 5 && a.vy <= TUNE.jumpSpeed && Math.abs(a.vy - b.vy) < 0.02 && b.jumpWait === a.jumpWait);
            const from = a.y;
            g.run(0.4, (i) => ({ hold: i === who })); // 只要有一個人按著就跳得高
            check('大球一起騰空', !a.grounded && !b.grounded && g.match.pair(0)?.locked && (who === 2 ? a.y - from < 1.1 : a.y - from > 1.5));
            g.run(0.6);
            check('大球一起落地，維持合體', a.grounded && b.grounded && g.match.pair(0)?.locked);
        }
    },

    大球依站位分工() {
        for (const left of [0, 1]) {
            const run = (who: number, x: number) => {
                const s = FLAT - 44, g = new Stage(2).put([s, left ? 1.2 : -1.2], [s, left ? -1.2 : 1.2]).couple(left, 1 - left);
                const bond = g.match.pair(0)!, yaw = bond.yaw;
                check('依接觸時的站位決定左右', bond.left === left);
                g.run(0.65, (i) => ({ wheel: true, y: 1, x: i === who ? x : 0 }));
                check('轉向時仍在同一顆球上', bond.locked);
                return Math.sin(bond.yaw - yaw);
            };
            const straight = run(left, 0);
            check('左邊只能左轉', run(left, -1) < straight - 0.08 && run(left, 1) === straight);
            check('右邊只能右轉', run(1 - left, 1) > straight + 0.08 && run(1 - left, -1) === straight);
        }
    },

    起跑分組與解扣() {
        for (const route of ROUTES.map((r) => bare(r))) for (const n of [2, 3, 4, 5, 6]) {
            const g = new Stage(n, 0, route), { match } = g, groups = ['', '', '01', '012', '01 23', '01 234', '01 23 45'][n];
            check('出發直接扣好 ' + n, ropes(g) === groups);
            g.until('每組都離開起跑繩 ' + n, () => !match.tie.lines.length && match.roster.every((i) => match.spots[i].s > TUNE.startFree), 32, (i) => g.think(i));
            check(`${route.name} ${n} 人：過線解扣 ${g.count(Fx.FREED)}，或途中搭上別人的車`, g.count(Fx.FREED) + match.roster.filter((i) => match.carts[i].role === Role.RIDE).length >= Math.floor(n / 2));
            match.begin(range(n), 0);
            check('起點重來重新扣上', ropes(g) === groups);
            match.begin(range(n), 1);
            check('後段存點不會強制起跑繩', !match.tie.lines.length);
        }
        const pair = new Stage(2);
        pair.match.leave(1);
        pair.step();
        check('落單時立即鬆開', !pair.match.tie.on(0));
    },

    起跑黃鉤與煞車() {
        const pin = TUNE.startPost - TUNE.hookOffset;
        const split = new Stage(2).put([pin, -3], [pin, 3]), { match } = split;
        match.tie.start();
        split.speed(0, 12).speed(1, 12).step();
        const hooked = match.tie.knots.find((k) => k.across);
        check('分開走鉤住繩子', hooked && hooked.snag > 0 && split.count(Fx.YANK) === 2);
        const copy = new Stage(2);
        copy.match.load(match.save(new Float64Array(match.size)));
        split.run(1.2);
        copy.run(1.2);
        const resumed = copy.match.save(new Float64Array(match.size));
        check('快照恢復後拉扯結果相同', match.save(new Float64Array(match.size)).every((v, k) => v === resumed[k]));
        check('鬆鉤不鬆車隊的繩', hooked!.snag < 0 && match.tie.line(0).includes(1));
        const near = (brake: boolean) => {
            const g = new Stage(2).put([pin + 1.1, 3.1], [pin + 1.1, 6.2]);
            g.match.tie.start();
            g.speed(0, 11).step((i) => ({ brake: brake && i === 1 }));
            const jerk = g.log.find((e) => e.type === Fx.YANK && e.b === 1);
            check('鉤到車，另一位受到拉扯', g.match.tie.knots[0].snag > 0 && !g.match.tie.knots[0].across && jerk && jerk.p > 0);
            const speed = g.match.carts[1].speed;
            const time = g.until('自動鬆鉤', () => g.match.tie.knots[0].snag <= 0, 1, (i) => ({ brake: brake && i === 1 }));
            return { speed, time };
        };
        const coast = near(false), brake = near(true);
        check('踩煞車能穩住，也更快脫困', brake.speed < coast.speed * 0.5 && brake.time < coast.time * 0.6);
        const safe = new Stage(2).put([pin - 1, -7], [pin - 1, -4.5]);
        safe.match.tie.start();
        safe.speed(0, 10).speed(1, 10).run(0.6);
        check('兩台同側繞開不會被鉤', !safe.count(Fx.YANK));
        return `被扯的速度 ${coast.speed.toFixed(1)} → ${brake.speed.toFixed(1)} m/s，脫鉤 ${coast.time.toFixed(2)} → ${brake.time.toFixed(2)} 秒`;
    },

    擺錘打中間一台只有他沒命() {
        const q = TRIAL.sweepers[0], g = onTrial([q.s + 5, 0], [q.s - 3, 0], [q.s - 5, 0]);
        const { match } = g;
        match.put(1, q.s, 0);
        match.carts[1].immune = 0;
        match.tie.fasten();
        match.mine.clock = (1 - q.phase) * q.time;
        g.step((i) => ({ brake: i === 0 }));
        const yanks = g.log.filter((e) => e.type === Fx.YANK && e.a === 1);
        check(`只有中間沒命（扯到 ${yanks.length} 人）`, g.count(Fx.SWEPT) === 1 && g.count(Fx.WRECK) === 1 && !match.carts[1].hasCart && [0, 2].every((i) => match.carts[i].hasCart && match.carts[i].speed < 3));
        g.run(2, () => ({ brake: true }));
        check('沒命的人疊到隊友頭上，兩邊都沒有被拖下去', match.carts[1].role === Role.RIDE && [0, 2].every((i) => match.carts[i].role === Role.DRIVE && match.carts[i].hasCart));
    },

    起跑左右鉤不重複連接() {
        const g = new Stage(4).put([22, -2], [28, -1], [30, 2], [30, 5]);
        const { tie, grapple } = g.match;
        tie.start();
        check('可瞄準另一組', grapple.aim(0, 1) === 2);
        grapple.launch(0, 1);
        g.run(0.6, () => ({ pull: true }));
        check('另一組可連，原有兩組都保留', grapple.front(0) === 2 && tie.line(0).includes(1) && tie.line(2).includes(3));
        g.run(0.5);
        check('放開只收手動鉤子', grapple.front(0) < 0 && tie.lines.length === 2);
        const pair = new Stage(2).put([24, 0], [29, -1]);
        pair.match.tie.start();
        check('同一組不重複鉤', pair.match.grapple.aim(0, -1) < 0);
    },

    ...Object.fromEntries(range(SEATS - 1).map((k) => [`${k + 2} 人走完全程`, () => {
        const g = new Stage(k + 2, 0, MAIN), { match } = g;
        const took = g.until('走到終點', () => match.shared === match.last, 5400, (i) => (match.carts[i].here ? g.think(i) : IDLE)), many = (q: Job) => ROUTE.tasks.filter((t) => t.job === q).length;
        check('每一道機關都完成', match.mine.done === ROUTE.tasks.length && g.count(Fx.BRIDGE) === many(Job.WINCH) && g.count(Fx.DOCK) === many(Job.FERRY) && g.count(Fx.BREAK) === many(Job.RAM));
        return `${(took / 60).toFixed(1)} 分鐘，掉下去 ${match.team.falls} 次、救援 ${match.team.saves} 次、撞擊 ${match.team.crashes} 次、全隊重來 ${match.team.resets} 次`;
    }])),

    ...Object.fromEntries(range(3).map((part) => [`亂開加上隨機進出（${part + 1}）`, () => {
        let minutes = 0;
        for (let seed = part * 100 + 1 + EXTRA; seed <= part * 100 + 5 + EXTRA; seed++) {
            const area = seed * 5 % ROUTE.areas.length, last = ROUTE.areas[area + 2]?.s ?? ROUTE.stops[ROUTE.stops.length - 1].s - 1, from = ROUTE.stops.findIndex((q) => q.s > ROUTE.areas[area].s - 20); // 每場玩兩個礦區
            minutes += stress(seed, 2 + seed % 5, area ? from : 0, last, 0.0003, MAIN) / 60; // 平均不到一分鐘就有人離開或加入
        }
        return `5 場都走完，共 ${minutes.toFixed(0)} 分鐘`;
    }])),

    方向盤() {
        const deg = Math.PI / 180, wheel = { wheel: true }, lone = (at = 0) => { const g = new Stage(1).put([FLAT - 40 + at, 0]); g.match.carts[0].heading = g.match.spots[0].yaw; return g; }, faces = (g: Stage) => (g.match.carts[0].heading - g.match.spots[0].yaw) / deg;
        // 不管鏡頭看哪裡，W 都是往車頭方向，而且每一步都一樣
        const [ahead, ...rest] = [() => 0, () => 90 * deg, () => 180 * deg, (t: number) => t * 9].map((yaw) => { const g = lone().run(2, (_, t) => ({ ...wheel, y: 1, yaw: yaw(t) })), c = g.match.carts[0]; return { x: c.x, z: c.z, far: g.match.spots[0].s - FLAT + 40, d: g.match.spots[0].d }; });
        check('轉鏡頭不影響行駛', rest.every((r) => r.x === ahead.x && r.z === ahead.z));
        check(`W 直走（${ahead.far.toFixed(0)} 公尺，偏 ${ahead.d.toFixed(2)}）`, ahead.far > 25 && Math.abs(ahead.d) < 0.1);
        const skew = lone().run(0.02), nose = skew.match.carts[0];
        nose.heading += 40 * deg;
        skew.run(0.5, () => ({ ...wheel, y: 1 }));
        check('車頭斜著就往斜的方向開', Math.abs(Math.atan2(nose.vx, -nose.vz) - nose.heading) < 0.02 && faces(skew) > 36);
        // 左右是方向盤：打著就一直轉，踩著油門就不掉速；放開油門打方向不會加速
        const turn = lone(), c = turn.speed(0, TUNE.maxSpeed).match.carts[0], first = faces(turn);
        turn.run(0.5, () => ({ ...wheel, x: 1, y: 1 }));
        const half = faces(turn), fast = c.speed;
        check(`全速打方向半秒轉 ${(half - first).toFixed(0)} 度、剩 ${fast.toFixed(1)}`, half - first > 22 && half - first < 38 && fast > TUNE.maxSpeed * 0.995);
        turn.run(0.5, () => ({ ...wheel, x: -1, y: 1 }));
        check(`馬上往回打也不掉速（剩 ${c.speed.toFixed(1)}）`, c.speed > TUNE.maxSpeed * 0.995);
        const boost = lone().speed(0, TUNE.maxSpeed * 1.4), plain = lone().speed(0, TUNE.maxSpeed * 1.4), swing = boost.match.carts[0];
        boost.run(0.6, (_, t) => ({ ...wheel, x: t < 0.3 ? 1 : -1, y: 1, turbo: true }));
        plain.run(0.6, () => ({ ...wheel, y: 1, turbo: true }));
        check(`超載時左右打（剩 ${swing.speed.toFixed(1)}）和直走（${plain.match.carts[0].speed.toFixed(1)}）一樣快`, swing.speed > plain.match.carts[0].speed - 0.3);
        const free = [0, 1].map((x) => { const g = lone().speed(0, TUNE.maxSpeed); g.run(0.6, () => ({ ...wheel, x })); return g.match.carts[0].speed; });
        check(`放開油門打方向（剩 ${free[1].toFixed(1)}）和直直滑行（${free[0].toFixed(1)}）一樣`, Math.abs(free[1] - free[0]) < 0.2);
        const slow = lone().run(1, () => ({ ...wheel, x: -1 }));
        check(`停著打方向，原地轉 ${faces(slow).toFixed(0)} 度`, slow.match.carts[0].speed < 0.3 && faces(slow) < -40);
        const roll = lone().speed(0, 10);
        roll.run(0.5, () => ({ ...wheel, x: 1 }));
        check('滑行時打方向會轉、不會加速', faces(roll) > 20 && roll.match.carts[0].speed < 9);
        // S 先煞停再倒車，倒車打右邊車尾往右；倒車有上限
        const back = lone().speed(0, 10);
        back.run(0.3, () => ({ ...wheel, y: -1 }));
        check('S 先煞車', back.match.carts[0].braking);
        back.run(3, () => ({ ...wheel, y: -1 }));
        const { carts, spots } = back.match, away = () => -(carts[0].vx * spots[0].fx + carts[0].vz * spots[0].fz);
        check(`再倒車（${away().toFixed(1)}）、車頭不轉過去`, away() > 5 && away() < TUNE.backSpeed + 0.1 && Math.abs(faces(back)) < 1);
        back.run(0.4, () => ({ ...wheel, y: -1, x: 1 }));
        check('倒車打右邊，車頭往左', faces(back) < -10);
        // 沒打方向時車頭慢慢擺回路的方向，偏太多就不管
        const near = lone(), wide = lone();
        near.match.carts[0].heading += 10 * deg;
        wide.match.carts[0].heading += 35 * deg;
        near.run(1.5, () => ({ ...wheel, y: 1 }));
        wide.run(0.6, () => ({ ...wheel, y: 1 }));
        check(`輕微歪掉會擺正（剩 ${faces(near).toFixed(1)} 度），故意斜著開不會（${faces(wide).toFixed(0)} 度）`, faces(near) < 6 && faces(near) > 0 && faces(wide) > 32);
        // 合車、坐在頭上也一樣；徒步才看鏡頭
        const duo = [0, 90 * deg].map((yaw) => { const g = new Stage(2).put([FLAT - 40, -1.2], [FLAT - 40, 1.2]).couple(0, 1); g.run(1, () => ({ ...wheel, y: 1, yaw })); return g.match.carts[0]; });
        check('合車時 W 也不看鏡頭', duo[0].x === duo[1].x && duo[0].z === duo[1].z && duo[0].speed > 8);
        const twin = [0, 1].map((x) => { const g = new Stage(2).put([FLAT - 44, -1.2], [FLAT - 44, 1.2]).couple(0, 1).speed(0, TUNE.maxSpeed).speed(1, TUNE.maxSpeed); g.run(0.6, () => ({ ...wheel, y: 1, x })); return { g, v: g.match.carts[0].speed, to: faces(g) }; });
        check(`合車一起打右（轉 ${twin[1].to.toFixed(0)} 度、剩 ${twin[1].v.toFixed(1)}）和直走（${twin[0].v.toFixed(1)}）一樣快`, twin.every(({ g }) => !!g.match.pair(0)) && twin[1].to > 8 && twin[1].v > twin[0].v - 0.2);
        // 傳到伺服器再讀出來一樣
        const sent = [{ ...IDLE, wheel: true, yaw: 6.28, x: 1, y: -1 }, { ...IDLE, yaw: 3.2 }, { ...IDLE, wheel: true, yaw: -0.4 }].map(snapDrive), got = unpackInputs(packInputs(1, 1, sent))!.list;
        check('傳送之後操作一樣', JSON.stringify(got) === JSON.stringify(sent.map(({ x, y, yaw, wheel, brake, punch, act, retry, hold, turbo, pull }) => ({ x, y, yaw, wheel, brake, punch, act, retry, hold, turbo, pull }))));
        return `全速半秒轉 ${(half - first).toFixed(0)} 度，剩 ${(fast * 3.6).toFixed(0)} km/h`;
    },

    試玩路線亂開加上隨機進出() {
        const games = 24, took = range(games).map((k) => stress(500 + k + EXTRA, 2 + k % 5, 0, Infinity, 0.002, SHORT)); // 平均八秒就有人離開或加入
        return `${games} 場都走完，共 ${(took.reduce((a, b) => a + b) / 60).toFixed(0)} 分鐘`;
    },

    高低礦坑亂開加上隨機進出() {
        const games = 12, took = range(games).map((k) => stress(800 + k + EXTRA, 2 + k % 5, 0, Infinity, 0.001, TALL)); // 平均十幾秒就有人離開或加入
        return `${games} 場都走完，共 ${(took.reduce((a, b) => a + b) / 60).toFixed(0)} 分鐘`;
    },

    高低礦坑走完() {
        return [2, 3, 4, 5, 6].map((n) => {
            const g = new Stage(n, 0, TALL), { match } = g, took = g.until(`${n} 個人走完`, () => match.shared === match.last, 600, (i) => g.think(i));
            check(`${n} 人時機關都完成，全隊重來 ${match.team.resets} 次`, match.mine.done === HIGHS.tasks.length && match.team.resets < (n > 2 ? 5 : 9));
            return `${n} 人 ${(took / 60).toFixed(1)} 分（掉 ${match.team.falls}）`;
        }).join('、');
    },

    障礙和台階之間塞得過一顆球() {
        const tight: string[] = [];
        for (const route of ROUTES) {
            const { course } = new Match(route), solid = [Prop.CRATE, Prop.BARRIER, Prop.HURDLE, Prop.PILLAR, Prop.SPRING];
            for (const b of route.blocks) if (solid.includes(b.look)) for (const way of [-1, 1]) for (const d of [b.d - b.wide + 0.6, b.d, b.d + b.wide - 0.6]) {
                const here = course.top(b.s + way * (b.long + 0.1), d);
                for (let far = 0.3; here !== null && far < 2.6; far += 0.2) {
                    const top = course.top(b.s + way * (b.long + far), d);
                    if (top !== null && top - here > 0.6) { tight.push(`${route.name} ${b.s.toFixed(0)}/${d.toFixed(1)}`); break; }
                }
            }
        }
        check(`會卡住球的地方：${[...new Set(tight)].join('、')}`, !tight.length);
    },

    台階與斷口() {
        const hop = (long: number, from: number, to = Infinity) => HIGHS.hops.find((h) => (long ? h.long > 0 : !h.long && h.high === from) && h.s > (long ? from : 0) && h.s < to)!;
        const go = (s: number, d: number, back: number, v: number, jump: (at: number) => boolean, sec = 1.6) => { // 從前面 back 公尺用這個速度衝過去，第一次到起跳點就跳
            const g = new Stage(1, 0, HIGHS), { match } = g;
            let done = false;
            g.put([s - back, d]).speed(0, v);
            while (g.t < sec && (match.spots[0].s < s + 12 || sec > 2)) g.step(() => { const act = !done && jump(match.spots[0].s - s); done ||= act; return { y: 1, act, hold: done }; });
            return { g, c: match.carts[0], s: match.spots[0].s - s };
        };
        const up = hop(0, 1.2), mid = (up.l + up.r) / 2, never = () => false, wall = go(up.s, mid, 12, 14, never), over = go(up.s, mid, 12, 14, (at) => at > -5);
        check(`台階沒跳會被擋下來，但不會解體（停在 ${wall.s.toFixed(1)}）`, wall.g.count(Fx.BONK) > 0 && !wall.g.count(Fx.WRECK) && wall.s < 0 && wall.c.hasCart);
        check(`跳上去（到 ${over.s.toFixed(1)}，${over.c.speed.toFixed(1)} m/s）`, over.s > 8 && over.c.speed > 11 && !over.g.count(Fx.BONK));
        const slow = go(up.s, mid, 1.6, 0, (at) => at > -1.5);
        check(`貼著台階原地跳也上得去（到 ${slow.s.toFixed(1)}）`, slow.s > 2);
        const ramp = go(up.s, up.r + 2.5, 12, 14, never);
        check(`旁邊的斜坡不用跳（到 ${ramp.s.toFixed(1)}）`, ramp.s > 8 && !ramp.g.count(Fx.BONK));
        const bar = hop(0, 0.6), hit = go(bar.s, 0, 12, 14, never), leap = go(bar.s, 0, 12, 14, (at) => at > -5);
        check('矮欄沒跳會彈回來，不會解體', hit.g.count(Fx.BONK) > 0 && !hit.g.count(Fx.WRECK) && hit.s < 0);
        check(`跳過矮欄（到 ${leap.s.toFixed(1)}）`, leap.s > 8 && !leap.g.count(Fx.BONK) && leap.c.speed > 11);
        const gap = HIGHS.hops.find((h) => h.long >= 6)!, d = (gap.l + gap.r) / 2, fall = go(gap.s, d, 12, 16, never, 3), fly = go(gap.s, d, 12, 16, (at) => at > -2.6);
        check(`大斷口不跳會掉下去（低 ${(fly.c.y - fall.c.y).toFixed(1)} 公尺）`, fall.g.count(Fx.PLUNGE) > 0 || fly.c.y - fall.c.y > 2);
        check(`跳得過去（到 ${fly.s.toFixed(1)}，要過 ${gap.long}）`, fly.s > gap.long + 4 && !fly.g.count(Fx.PLUNGE) && !fly.g.count(Fx.BONK) && fly.c.hasCart);
        // 往下的台階衝出去會騰空，落地不會壞
        const down = HIGHS.segments[1].s + 20, dive = go(down, 0, 14, 15, never);
        check(`往下衝會飛起來，不會壞（到 ${dive.s.toFixed(1)}）`, dive.s > 6 && !dive.g.count(Fx.WRECK) && !dive.c.flip && dive.c.hasCart);
        return `跳上 1.2 公尺的台階還有 ${over.c.speed.toFixed(0)} m/s、跳過 ${gap.long} 公尺的斷口`;
    },

    每一處落差都跳得過() {
        let fronts = 0, sides = 0;
        const bad: string[] = [];
        for (const route of ROUTES.map((r) => bare(r, true))) {
            const g = new Stage(1, 0, route), { match } = g, { course } = match, [c] = match.carts, [at] = match.spots, end = route.stops[route.stops.length - 1].s;
            /** 從 (s, d) 用這個速度出發，到了 when 就按住空白鍵跳，朝同一個方向一直開到著地。 */
            const go = (s: number, d: number, vs: number, vd: number, when: () => boolean) => {
                g.put([s, d]).speed(0, vs).nudge(0, vd);
                const v = Math.hypot(vs, vd), from = g.t;
                let done = false;
                while (g.t - from < 3 && !(done && g.t - from > 0.7 && c.grounded)) g.step(() => { const act = !done && when(); done ||= act; return { x: vd / v, y: vs / v, act, hold: done }; });
            };
            for (const h of route.hops) {
                go(h.s - 9, (h.l + h.r) / 2, 13, 0, () => at.s > h.s - (h.long ? 2.2 : 4));
                fronts++;
                if (!c.grounded || !c.hasCart || at.s < h.s + h.long + 0.5) bad.push(`${route.name} ${h.s.toFixed(0)} 正面，只到 ${(at.s - h.s).toFixed(1)}`);
            }

            for (let s = 4; s < end; s += 4) for (let d = -14; d < 14; d += 0.5) { // 左右兩邊一高一低，中間沒有護欄：從低的那邊跳上去
                course.done = route.tasks.filter((k) => k.to < s).length;
                const a = course.top(s, d), b = course.top(s, d + 0.5);
                if (a === null || b === null || Math.abs(a - b) < 0.5) continue;
                const way = b > a ? 1 : -1, edge = d + 0.25, low = Math.min(a, b), high = Math.max(a, b), foot = course.top(s, edge - way * 2.6), beyond = [2, 4, 6].map((far) => course.top(s + far, edge + way * 0.8));
                if (foot === null || Math.abs(foot - low) > 0.5 || beyond.some((y) => y === null || y < high - 0.5)) continue; // 前面就是斷口或台階的盡頭
                if (route.slabs.some((q) => s > q.s0 && s < q.s1 && (Math.abs(q.l0 - edge) < 0.6 && q.left || Math.abs(q.r0 - edge) < 0.6 && q.right)) || route.sweepers.some((q) => Math.abs(q.s - s) < q.long + 6) || route.blocks.some((q) => Math.abs(q.s - s) < q.long + 3)) continue;
                go(s, edge - way * 2.6, 2, way * 5, () => true);
                sides++;
                if (!c.grounded || !c.hasCart || (at.d - edge) * way < 0 && c.y < course.path.at(at.s).y - course.path.at(s).y + low + (high - low) * 0.8) bad.push(`${route.name} ${s} 側面 ${edge}，高 ${(high - low).toFixed(1)}`);
            }
        }
        check(`跳不過去的地方：${bad.join('、')}`, !bad.length);
        return `正面 ${fronts} 處、側面 ${sides} 處`;
    },

    用跳的闖不過機關() {
        let tried = 0;
        const hit: string[] = [];
        for (const route of ROUTES) {
            const g = new Stage(2, 0, route), { match } = g, { course } = match, [c] = match.carts, [at] = match.spots;
            /** 在 s 前面 lead 公尺起跳，站到了 past 公尺後面就是闖過去了。 */
            const go = (s: number, d: number, v: number, lead: number, past: number, done: number, open: () => boolean) => {
                const from = s - lead - v * TUNE.jumpWind - 1.5;
                if (course.top(from, d) === null) return false;
                match.place([{ s: from, d }, { s: from - 45, d: 0 }], Math.max(0, route.stops.filter((q) => q.s <= from).length - 1), done);
                g.run(0.1).speed(0, v);
                tried++;
                let jumped = false;
                for (let n = 0; n < 130 && c.role === Role.DRIVE && !open(); n++) {
                    g.step((i) => { const act = !i && !jumped && at.s > s - lead - v * TUNE.jumpWind; jumped ||= act; return i ? { brake: true } : { y: 1, act, hold: jumped }; });
                    if (jumped && n > 30 && c.grounded && at.s > s + past) return !open();
                }
                return false;
            };
            const all = (name: string, s: number, ds: number[], past: number, done: number, open: () => boolean) => { if ([14, 20, 27].some((v) => [0.6, 2.5, 5, 8].some((lead) => ds.some((d) => go(s, d, v, lead, past, done, open))))) hit.push(`${route.name} ${name} ${s.toFixed(0)}`); };
            for (const b of route.blocks) if ([Prop.SHUTTER, Prop.FLAP, Prop.BRICK].includes(b.look)) all(Prop[b.look], b.s, [b.d, b.d + b.wide * 0.7], b.long + 1.5, b.until >= 0 ? b.until : route.tasks.filter((k) => k.to < b.s).length, () => !course.blocks(b));
            route.tasks.forEach((k, n) => { // 橋還沒放下來、渡台還沒過去的缺口
                const solid = (s: number) => range(29).some((d) => course.top(s, d - 14) !== null);
                for (let s = k.from; s < Math.max(k.to, k.end) + 10; s += 0.5) {
                    course.done = n;
                    if (!solid(s) || solid(s + 0.5)) continue;
                    let far = 0.5;
                    while (far < 80 && !solid(s + far)) far += 0.5;
                    all(k.name, s + 0.25, [-3, 3], far, n, () => match.mine.done > n);
                    s += far;
                }
            });
        }
        check(`闖得過去的地方：${hit.join('、')}`, !hit.length);
        return `試了 ${tried} 次`;
    },

    絞盤要每個人都拉緊() {
        for (let n = 2; n <= SEATS; n++) for (const lazy of range(n)) {
            const g = atWinch(n);
            g.run(6, (i) => ({ hold: i !== lazy }));
            check(`${n} 人時少了第 ${lazy} 位也打開了`, g.match.mine.done === AT_WINCH && g.match.work.state.hold === 0);
            const took = g.until('橋放下', () => g.match.mine.done === AT_WINCH + 1, 4, () => ({ hold: true }));
            check(`要一起撐滿 2 秒（${took.toFixed(2)}）`, took > TUNE.winchHold && took < TUNE.winchHold + TUNE.winchDrop + 0.6);
        }
    },

    絞盤中途放手要重新撐滿兩秒() {
        const g = atWinch(4);
        g.run(1.9, () => ({ hold: true }));
        const { state } = g.match.work, half = state.drop;
        g.run(0.6, (i) => ({ hold: i !== 2 }));
        check('放手就重新計時', state.hold === 0 && g.count(Fx.LOOSE) === 1);
        check('橋只慢慢回落', state.drop < half + 0.05 && state.drop > half - 0.15);
        g.run(1.9, () => ({ hold: true }));
        check('還沒撐滿', g.match.mine.done === AT_WINCH);
        g.until('撐滿後放下', () => g.match.mine.done === AT_WINCH + 1, 1.6, () => ({ hold: true }));
    },

    一個人輪流跑兩邊過不了() {
        const g = atWinch(2), { match } = g;
        g.run(25, (i, t) => { // 第 1 位不動；第 0 位拉一下左邊就跑去右邊拉，來回跑
            if (i) return {};
            const at = match.spots[0], side = Math.floor(t / 4) % 2 ? 1 : -1, off = side * WINCH.side - at.d;
            return Math.abs(off) < 2 ? { hold: true } : { x: Math.sign(off) };
        });
        check('橋沒有放下', match.mine.done === AT_WINCH);
    },

    搭便車的人也有自己的繩子() {
        const g = new Stage(4), { match } = g;
        g.put([WINCH.s - 12, -3], [WINCH.s - 12, 3], [WINCH.s - 12, -5], [WINCH.s - 12, 5]); // 已經過了存點圈，不會路過就領到新車
        for (const [rider, host] of [[2, 0], [3, 1]]) { match.carts[rider].hasCart = false; match.carts[rider].role = Role.FOOT; match.carts[rider].x = match.carts[host].x + 1.5; match.carts[rider].z = match.carts[host].z; }
        g.until('兩個人都上車', () => match.carts[2].role === Role.RIDE && match.carts[3].role === Role.RIDE, 3, (i, t) => ({ act: i > 1 && t % 0.5 < DT }));
        g.until('開到工作位', () => match.work.ready(0) && match.work.ready(1), 12, (i) => (i < 2 ? g.think(i) : {}));
        check('乘客跟著就位', match.work.ready(2) && match.work.ready(3));
        g.run(3, (i) => ({ hold: i !== 3 }));
        check('乘客不拉就不會開', match.mine.done === AT_WINCH && match.carts[2].role === Role.RIDE);
        g.until('四個人一起拉就開', () => match.mine.done === AT_WINCH + 1, 4, () => ({ hold: true }));
        check('按空白鍵沒有變成跳車', match.carts[2].role === Role.RIDE && match.carts[3].role === Role.RIDE);
    },

    機關沒完成就過不去() {
        for (const [k, task] of ROUTE.tasks.entries()) {
            if (task.job === Job.ROPE || task.job === Job.RAM) continue; // 這兩種本來就是衝過去的，另外測
            const g = new Stage(2), { match } = g, edge = task.job === Job.WINCH ? task.to : task.start + task.long / 2;
            match.place([{ s: edge - 26, d: 0 }, { s: edge - 34, d: 2 }], 0, k);
            for (let n = 0; n < 5; n++) { // 全速衝、從後面撞飛都一樣
                g.run(5, (i, t) => ({ y: 1, punch: i && t % 1.2 < DT ? 1 : 0 }));
                check(`${task.name} 衝過去了（${g.where()}）`, match.mine.done === k && match.roster.every((i) => match.carts[i].at < edge + 1));
            }
        }
    },

    渡台要全員上台而且每個人都有做事() {
        const g = onFerry(4), { match } = g, { work } = match;
        match.put(3, FERRY.start - 25, 0);
        g.run(4, () => ({ hold: true }));
        check('少一個人不會開', !work.carrying);
        match.put(3, FERRY.start - 2, 3.4);
        g.until('到齊就出發', () => work.carrying, 2);
        g.run(8, (i) => (work.pulls(i) ? { hold: true } : {}));
        check('配重沒有人動就不會走', work.state.leg === 0 && work.state.run === 0);
        g.run(1, (i) => ({ punch: i ? -1 : 1 }));
        check('台上不能丟鉤子', g.count(Fx.THROW) === 0 && g.count(Fx.PEACE) > 0);
        g.run(8, (i) => (work.pulls(i) ? {} : g.think(i)));
        check('沒有人拉繩也不會走', work.state.leg === 0 && work.state.run === 0);
        const took = g.until('靠岸', () => match.mine.done === AT_FERRY + 1, 40, (i) => g.think(i));
        check('大家都在對岸、都算通過', match.roster.every((i) => match.carts[i].at > FERRY.end - 7 && match.carts[i].checkpoint >= FERRY.stop && match.carts[i].role === Role.DRIVE));
        check('亮框換了兩次邊', g.count(Fx.SHIFT) === 2);
        g.run(1);
        check('站在對岸的地面上', match.roster.every((i) => match.carts[i].grounded));
        return `${took.toFixed(0)} 秒到對岸`;
    },

    失衡三秒會退回去() {
        const g = onFerry(4), { match } = g, { work } = match;
        g.until('開到第二程中間', () => work.state.leg === 1 && work.state.run > 2, 30, (i) => g.think(i));
        const before = work.travelled(FERRY);
        g.run(2.6, (i) => (i === 0 ? {} : g.think(i)));
        check('三秒內還不會退', g.count(Fx.SLIDE) === 0 && work.state.lean !== 0 && match.roster.every((i) => match.carts[i].grounded));
        g.run(3, (i) => (i === 0 ? {} : g.think(i)));
        check('退到這一程的起點', g.count(Fx.SLIDE) === 1 && work.state.leg === 1 && work.travelled(FERRY) < before && work.state.fails === 1);
        g.until('重新拉緊還是過得去', () => match.mine.done === AT_FERRY + 1, 40, (i) => g.think(i));
    },

    升降機兩組交換工作() {
        for (const n of [2, 3, 4, 5, 6]) {
            const g = onFerry(n, AT_LIFT), { match } = g, low = match.course.path.at(LIFT.start).y, high = match.course.path.at(LIFT.end).y - low;
            const jobs = range(n).map((i) => match.work.pulls(i));
            match.mine.done = AT_FERRY;
            check('和渡台的工作相反', range(n).every((i) => match.work.pulls(i) !== jobs[i]) && jobs.includes(true) && jobs.includes(false));
            match.mine.done = AT_LIFT;
            g.until(`${n} 人升到上面`, () => match.mine.done === AT_LIFT + 1, 40, (i) => g.think(i));
            check('升高 18 公尺', Math.abs(high - 18) < 0.1 && match.roster.every((i) => Math.abs(match.carts[i].y - low - 18) < 0.2));
        }
    },

    渡台開到一半有人離開或加入() {
        const g = onFerry(4), { match } = g;
        g.until('開到第二程', () => match.work.state.leg === 1, 30, (i) => g.think(i));
        match.leave(1);
        check('回到起點', !match.work.carrying && match.roster.every((i) => match.carts[i].role === Role.DRIVE && Math.abs(match.carts[i].at - FERRY.start) < 7));
        g.run(0.5);
        check('站在台面上', match.roster.every((i) => match.carts[i].grounded));
        g.until('三個人重新出發', () => match.work.state.leg === 1, 30, (i) => g.think(i));
        match.enter(4);
        g.until('新來的人搭上車', () => match.carts[4].role === Role.RIDE, 3);
        g.until('四個人一起到對岸', () => match.mine.done === AT_FERRY + 1, 60, (i) => (match.carts[i].here ? g.think(i) : IDLE));
        check('搭車的人也過了', match.carts[4].checkpoint >= FERRY.stop);
    },

    重來要超過一半的人同意() {
        for (const [n, need] of [[2, 2], [3, 2], [4, 3], [5, 3], [6, 4]]) for (const votes of [need - 1, need]) {
            const g = new Stage(n);
            g.run(3, () => ({ y: 1 }));
            const { resets } = g.match.team;
            g.step((i) => ({ retry: i < votes }));
            check(`${n} 人時 ${votes} 票`, g.match.team.resets - resets === (votes >= need ? 1 : 0));
        }
    },

    第三台車撞上雙人車() {
        const g = new Stage(3), { match } = g;
        const join = (far: number) => g.put([FLAT - 18, -1.2], [FLAT - 18, 1.2], [FLAT - 18 - far, 0]).couple(0, 1);
        join(6);
        g.run(2, (i) => ({ y: i === 2 ? (match.carts[2].speed < 3 ? 1 : 0) : 0 }));
        check('輕輕靠上不會三台扣在一起', match.mate(0) === 1 && !match.pair(2));
        join(16);
        const hit = g.until('撞上', () => g.log.some((e) => (e.type === Fx.CRASH || e.type === Fx.SWIPE) && e.a === 2), 4, (i) => ({ y: i === 2 ? 1 : 0 }));
        g.run(0.1);
        const [a, b, c] = match.carts;
        check(`兩台一起被推出去（${a.speed.toFixed(1)}、${b.speed.toFixed(1)}），後車慢下來（${c.speed.toFixed(1)}）`, hit > 0 && match.mate(0) === 1 && a.speed > 4 && Math.abs(a.speed - b.speed) < 1 && c.speed < 10);
        join(20);
        match.put(2, FLAT - 25, -1.1);
        g.run(0.2);
        for (const dir of [-1, 1]) check('合著的兩台車鉤不到', match.grapple.aim(2, dir) === -1);
    },

    兩組車鉤同時存在() {
        const g = new Stage(6), { match } = g;
        g.put([FLAT - 30, -8.2], [FLAT - 30, -5.8], [FLAT - 30, -1.2], [FLAT - 30, 1.2], [FLAT - 30, 5.8], [FLAT - 30, 8.2]);
        for (const i of range(6)) g.nudge(i, i % 2 ? -1.5 : 1.5);
        g.until('三組都合起來', () => match.bonds.every((b) => b.locked), 1);
        check('各自的隊友', [1, 0, 3, 2, 5, 4].every((j, i) => match.mate(i) === j));
        g.until('中間那組拉開', () => !match.pair(2), 2, (i) => ({ x: i === 2 ? -1 : i === 3 ? 1 : 0 }));
        check('別組不受影響', match.mate(0) === 1 && match.mate(4) === 5 && g.count(Fx.SNAP) === 1);
    },

    輕輕擦到只會滑開() {
        const out: string[] = [];
        for (const v of [6, 12.5]) for (const side of [0.5, 1.2, 1.9]) {
            const g = new Stage(2), { match } = g;
            g.put([FLAT - 30, -1.13], [FLAT - 30, 1.13]).speed(0, v).speed(1, v).nudge(0, side);
            let slow = 99;
            g.run(1, () => { slow = Math.min(slow, match.carts[0].speed); return { y: 1 }; });
            const [a, b] = match.spots, apart = b.d - a.d;
            check(`${v} m/s 並排、用 ${side} m/s 靠過去：沒有黏住也沒有撞飛，速度剩 ${slow.toFixed(1)}，隔 ${apart.toFixed(2)} 公尺`, g.count(Fx.JOIN) + g.count(Fx.CRASH) + g.count(Fx.SWIPE) === 0 && slow > v * 0.97 && apart > 2.3);
            out.push(apart.toFixed(1));
        }
        const g = new Stage(2);
        g.put([FLAT - 30, -1.2], [FLAT - 30, 1.2]).couple(0, 1);
        const f = new Stage(2);
        f.put([FLAT - 30, -1.2], [FLAT - 30, 1.2]).nudge(0, 6).run(0.4);
        check('快一點就合車，再快就撞飛', g.count(Fx.JOIN) === 1 && f.count(Fx.JOIN) === 0 && f.count(Fx.SWIPE) + f.count(Fx.CRASH) === 1);
        return `一秒後隔 ${out.join('、')} 公尺`;
    },

    合車之後怎麼分開() {
        const pair = (v = 0, s = FLAT - 46) => { const g = new Stage(3).put([s, -1.2], [s, 1.2], [s - 60, 0]).couple(0, 1); g.speed(0, v).speed(1, v).log.length = 0; return g; };
        const time = (g: Stage, hands: Hands, most = 4) => g.until('分開', () => !g.match.pair(0), most, hands);
        const said: string[] = [];
        for (const [name, hands] of [['各按 A、D', (i: number) => ({ x: i ? 1 : -1 })], ['邊踩油門邊往外', (i: number) => ({ x: i ? 1 : -1, y: 1 })], ['一前一後', (i: number) => ({ y: i ? -1 : 1 })]] as [string, (i: number) => Partial<Drive>][]) {
            const g = pair(), t = time(g, (i) => (i < 2 ? hands(i) : { brake: true }));
            check(`${name}：${t.toFixed(2)} 秒彈開`, t > TUNE.tugTime - 0.05 && t < TUNE.tugTime + 0.1 && g.count(Fx.SNAP) === 1);
        }
        for (const [name, who] of [['左邊按', [0]], ['右邊按', [1]], ['同一瞬間都按', [0, 1]]] as [string, number[]][]) {
            const g = pair(12), { match } = g, { fx, fz } = match.spots[0];
            g.step((i) => ({ y: 1, punch: who.includes(i) ? 1 : 0 }));
            check('一按鉤子就亮', match.pair(0)!.free > 0 && match.pair(0)!.by === who[0] + 1);
            const t = time(g, () => ({ y: 1 })), [a, b] = match.carts, ahead = [a, b].map((c) => c.vx * fx + c.vz * fz);
            check(`${name}：${t.toFixed(2)} 秒分開，前進 ${ahead.map((x) => x.toFixed(1)).join('、')}`, t < 0.45 && ahead.every((x) => x > 11.5) && a.bounced + b.bounced === 0);
            g.run(1.2, () => ({ y: 1 }));
            check(`只分開一次，也沒有丟出鉤子（${g.log.map((e) => Fx[e.type]).join(' ')}）`, g.count(Fx.PART) === 1 && g.count(Fx.SNAP) + g.count(Fx.THROW) + g.count(Fx.MISS) === 0 && g.log.find((e) => e.type === Fx.PART)!.p === who[0] + 1);
            said.push(`${name} ${t.toFixed(2)}`);
        }
        const idle = pair(8), t = time(idle, (i) => ({ y: 1, brake: i > 1 }));
        check(`沒人動手 ${t.toFixed(2)} 秒自己鬆開`, Math.abs(t + 0.5 - TUNE.holdTime) < 0.5 && idle.count(Fx.PART) === 1 && idle.log.find((e) => e.type === Fx.PART)!.p === 0);
        const busy = pair(), pulling = time(busy, (i) => ({ x: i ? 1 : -1, y: 1, punch: i === 0 && busy.match.pair(0)!.tug > 0.68 ? 1 : 0 }));
        check(`快彈開的時候再按也只會彈開（${pulling.toFixed(2)}）`, busy.count(Fx.SNAP) === 1 && busy.count(Fx.PART) === 0);
        return `${said.join('、')} 秒；沒人動手 ${t.toFixed(1)} 秒`;
    },

    分開之後不會馬上又黏上() {
        const g = new Stage(3), { match } = g;
        g.put([FLAT - 46, -1.2], [FLAT - 46, 1.2], [FLAT - 46, 9]).couple(0, 1);
        g.step((i) => ({ punch: i === 0 ? 1 : 0 }));
        g.until('分開', () => !match.pair(0), 1);
        const from = g.t;
        check('兩邊都記得剛和誰分開', match.carts[0].ex === 2 && match.carts[1].ex === 1 && match.carts[2].ex === 0);
        while (g.t - from < TUNE.partRest - 0.1) { match.carts[0].immune = match.carts[1].immune = 0; g.step((i) => ({ x: i === 0 ? 0.35 : i === 1 ? -0.35 : 0 })); }
        check(`${TUNE.partRest} 秒內不會又黏上`, g.count(Fx.JOIN) === 1 && !match.pair(0));
        g.run(0.3);
        check('時間到就忘了', match.carts[0].ex + match.carts[1].ex + match.carts[0].shy + match.carts[1].shy === 0);
        g.put([FLAT - 46, -1.2], [FLAT - 46, 1.2], [FLAT - 46, 9]).couple(0, 1);
        check('之後照樣合得起來', !!match.pair(0));
        g.step((i) => ({ punch: i === 0 ? 1 : 0 }));
        g.until('分開', () => !match.pair(0), 1);
        match.put(2, match.spots[1].s, match.spots[1].d + 2.4);
        const c = match.carts[2];
        c.vx = match.carts[1].vx; c.vz = match.carts[1].vz; c.measure();
        g.nudge(2, -3);
        g.until('可以馬上和別人合車', () => match.mate(1) === 2, 0.6);
    },

    合車時懸在外面的人不會被丟下去() {
        const at = ROUTE.slabs.find((q) => q.look === Look.BRIDGE && !q.left && !q.right && !q.sway && q.power < 0 && q.fall < 0 && !q.reach && q.s1 - q.s0 > 30 && q.r1 - q.l1 < 7.2)!, edge = at.r0, g = new Stage(3), { match } = g;
        g.put([at.s0 + 3, edge - 3], [at.s0 + 3, edge - 0.6], [at.s0 - 9, 0]).couple(0, 1);
        const out = () => !match.carts[1].grounded;
        g.until('右邊那台懸在橋外', out, 1.5, (i) => (i < 2 ? { x: 0.5 } : { brake: true }));
        g.step((i) => ({ punch: i === 0 ? 1 : 0 }));
        g.run(0.5, (i) => ({ brake: i > 1 }));
        check('懸空的時候按了也先不鬆', !out() || !!match.pair(0) && match.pair(0)!.free > 0);
        g.until('拉回橋上才分開', () => !match.pair(0), 3, (i) => (i < 2 ? { x: -0.7 } : { brake: true }));
        g.run(0.8, (i) => ({ brake: true }));
        check(`兩台都還在橋上（${[0, 1].map((i) => `${match.spots[i].d.toFixed(1)} ${Role[match.carts[i].role]} ${match.carts[i].grounded}`).join('、')}；${g.log.map((e) => Fx[e.type]).join(' ')}）`, g.count(Fx.HANG) + g.count(Fx.PLUNGE) === 0 && [0, 1].every((i) => match.carts[i].grounded));
        const narrow = new Stage(3);
        narrow.put([at.s0 + 3, -1.2], [at.s0 + 3, 1.2], [at.s0 - 9, 0]).couple(0, 1).speed(0, 9).speed(1, 9);
        narrow.step((i) => ({ y: 1, punch: i === 0 ? 1 : 0, brake: i > 1 }));
        narrow.run(1.4, (i) => ({ y: 0.4, brake: i > 1 }));
        check(`窄橋上鬆開不會把人推下去（${narrow.match.spots[0].d.toFixed(1)}、${narrow.match.spots[1].d.toFixed(1)}）`, narrow.count(Fx.PART) === 1 && narrow.count(Fx.HANG) + narrow.count(Fx.PLUNGE) === 0);
    },

    磁力區裡鬆不開() {
        const q = ROUTE.currents.find((c) => c.kind === Flow.MAGNET)!, g = new Stage(3), { match } = g;
        g.put([q.s0 + 2, 3.4], [q.s0 + 2, 6.2], [q.s0 - 60, 0]); // 靠右邊開才不會撞到路障
        g.until('吸在一起', () => match.pair(0)?.locked, 2);
        g.step((i) => ({ punch: i === 0 ? 1 : 0 }));
        check('只告訴他被吸住了', g.count(Fx.COUPLED) === 1 && match.pair(0)!.free === 0);
        g.run(TUNE.holdTime + 0.5, () => ({ brake: true }));
        check('時間到也不會自己鬆開', !!match.pair(0));
        g.until('開出去就分開', () => !match.pair(0), 12, (i) => (i < 2 ? { y: 0.6, x: match.spots[0].d < 3.9 ? 0.3 : 0 } : { brake: true }));
        check('是在磁力區外面分開的', match.spots[0].s > q.s1 - 1);
    },

    拉人的時候輸送帶帶不動() {
        const q = ROUTE.currents.find((c) => c.kind === Flow.BELT && Math.abs(c.side) > 4 && !c.along)!, side = Math.sign(q.side), edge = q.side < 0 ? q.l : q.r, g = new Stage(2), { match } = g, mid = (q.s0 + q.s1) / 2;
        g.put([mid, edge - side * 0.4], [mid - 3, edge - side * 2.6]);
        match.hooks.attach(1, 0);
        g.until('一個掛在輸送帶旁邊', () => match.carts[0].role === Role.HANG, 2, (i) => (i ? { x: -side } : { x: side }));
        check('車鉤連著的人馬上拉住他', match.crew.men[0].puller === 1);
        g.until('拉上來了', () => g.count(Fx.SAVED) === 1, 3, (i) => ({ brake: i === 1 }));
        check(`自己沒有被送下去（離邊 ${Math.abs(edge - match.spots[1].d).toFixed(1)} 公尺）`, match.carts[1].role === Role.DRIVE && match.carts[1].grounded && g.count(Fx.HANG) === 1);
    },

    兩個人同時掛著各自有人拉() {
        const g = new Stage(4), { match } = g, s = NET + 2;
        g.put([s, -5.4], [s + 8, 5.4], [s - 1, -3], [s + 9, 3]);
        g.until('兩個人都掛住', () => match.carts[0].role === Role.HANG && match.carts[1].role === Role.HANG, 3, (i) => ({ x: i === 0 ? -1 : i === 1 ? 1 : 0, brake: i > 1 }));
        check('護網上可以撐比較久', match.crew.men[0].hang > TUNE.hangTime + 2);
        g.step((i) => ({ act: i > 1, brake: i > 1 }));
        g.until('都丟出繩子', () => match.crew.men[0].puller >= 0 && match.crew.men[1].puller >= 0, 0.5, (i) => ({ brake: i > 1 }));
        check('一人拉一個', new Set([match.crew.men[0].puller, match.crew.men[1].puller]).size === 2);
        g.until('都拉上來', () => match.carts[0].role === Role.DRIVE && match.carts[1].role === Role.DRIVE, 3, (i) => ({ brake: i > 1 }));
        check('計分', match.team.saves === 2 && match.crew.men[2].saved === 1 && match.crew.men[3].saved === 1);
    },

    一台車載五個人() {
        const g = new Stage(6), { match } = g, [driver] = match.carts;
        g.put([FLAT - 40, 0], [FLAT - 46, 3], [FLAT - 46, -3], [FLAT - 35, 3], [FLAT - 35, -3], [FLAT - 47, 0]);
        for (const c of match.carts.slice(1)) { c.hasCart = false; c.role = Role.FOOT; }
        g.until('全部上車', () => match.carts.slice(1).every((c) => c.role === Role.RIDE), 6, (i, t) => (i ? { ...g.think(i), act: t % 0.4 < DT && match.crew.option(i)?.kind === 'board' } : {}));
        check('一層一個人', match.crew.riders(0).map((i) => match.crew.men[i].seat).join() === '0,1,2,3,4');
        let top = 0;
        g.run(4, (i) => { top = Math.max(top, driver.speed); return i || driver.at < FLAT ? { y: 1 } : { brake: true }; });
        check(`五個人一起推也不會無限加速（${top.toFixed(1)}）`, top > TUNE.maxSpeed + 1 && top <= TUNE.maxSpeed + TUNE.pushLimit + 0.5);
        g.until('大家都回到自己的車', () => match.carts.every((c) => c.role === Role.DRIVE), 40, (i) => g.think(i));
    },

    車沒了就疊到隊友頭上再回到自己的車() {
        const out: string[] = [];
        for (const n of [2, 3, 4, 5, 6]) {
            const g = new Stage(n), { match } = g, { carts, crew, hooks } = match;
            match.pace.cruise = false; // 場地不長，不要一直往前滾
            g.put(...range(n).map((i): [number, number] => [FLAT - 44 + (i >> 1) * 6, i % 2 ? 3 : -3]));
            crew.wreck(0, 20);
            const from = g.t, slow: Hands = (i) => (i ? { y: carts[i].speed < 2.4 ? 0.6 : 0 } : {});
            const up = g.until('彈到隊友頭上', () => carts[0].role === Role.RIDE, 2, slow), { host } = crew.men[0];
            g.until('自己的空車追上來', () => crew.returning(0), 8, slow);
            check('人還坐在隊友頭上', carts[0].role === Role.RIDE && !carts[0].hasCart);
            g.until('跳回自己的車', () => g.count(Fx.REJOIN) === 1, 4, slow);
            const took = g.t - from, back = g.log.find((e) => e.type === Fx.REJOIN)!, clasp = g.log.find((e) => e.type === Fx.CLASP)!;
            check(`${n} 個人：第 ${took.toFixed(2)} 秒回到自己的車`, Math.abs(took - TUNE.reviveTime) < 0.1);
            check('空車先追上來，人才跳進去', clasp.b === back.b && back.t - clasp.t > 0.6);
            check('落在隊友後面，一起往前，沒有扣著誰', carts[0].role === Role.DRIVE && carts[0].hasCart && back.b === host && !hooks.linked(0) && carts[0].at < carts[host].at && carts[0].speed > 1);
            check('剛坐好有保護', crew.men[0].reborn > 1.3 && [1, 2, 3, 4, 5].every((i) => i >= n || [-1, 1].every((dir) => match.grapple.aim(i, dir) !== 0)));
            g.run(3, slow);
            check('放著也不會被拖走、沒有合車', !hooks.linked(0) && carts[0].speed < 1 && g.count(Fx.JOIN) + g.count(Fx.CRASH) === 0);
            out.push(`${up.toFixed(1)}／${took.toFixed(1)}`);
        }
        return `2～6 人幾秒坐上去／回到車上：${out.join('、')}`;
    },

    回到自己的球上馬上能自己開() {
        const back = (mine: Partial<Drive>, host: Partial<Drive>, seconds: number) => { // 隊友一路開著走，他一落座就按 mine；回傳落座時的樣子與之後
            const g = new Stage(2), { match } = g, { carts, crew } = match;
            match.pace.cruise = false;
            g.put([FLAT - 44, 0], [FLAT - 48, 2]);
            crew.wreck(1, 20);
            g.until('回到自己的球上', () => g.count(Fx.REJOIN) === 1, 12, (i) => (i ? { wheel: true } : { brake: true }));
            const from = { v: carts[1].speed, yaw: carts[1].heading, s: match.spots[1].s };
            carts[0].vx = carts[1].vx = 9 * match.spots[1].fx; carts[0].vz = carts[1].vz = 9 * match.spots[1].fz;
            g.run(seconds, (i) => (i ? { wheel: true, ...mine } : { y: 1, ...host }));
            return { g, from, c: carts[1], match };
        };
        const stop = back({ brake: true }, {}, 1.3);
        check(`隊友往前衝，自己踩煞車停得下來（${stop.c.speed.toFixed(1)}，隊友 ${stop.match.carts[0].speed.toFixed(1)}）`, stop.c.speed < 0.5 && stop.match.carts[0].speed > 9);
        const go = back({ y: 1 }, { y: 0, brake: true }, 0.8);
        check(`自己踩油門會加速（${go.c.speed.toFixed(1)}）`, go.c.speed > 12);
        const turn = back({ y: 1, x: 1 }, {}, 0.5);
        check(`打方向會轉（${((turn.c.heading - turn.from.yaw) * 180 / Math.PI).toFixed(0)}°）`, turn.c.heading - turn.from.yaw > 0.25);
        const hop = back({ act: true, hold: true }, {}, 0.3);
        check('空白鍵是跳，不是解鉤', !hop.c.grounded && hop.g.count(Fx.UNHOOK) === 0);
        const jump = back({}, { act: true, hold: true }, 0.3);
        check('隊友的空白鍵也照樣是跳', !jump.match.carts[0].grounded && jump.g.count(Fx.UNHOOK) === 0);
        return `煞停 ${stop.c.speed.toFixed(1)}、加速 ${go.c.speed.toFixed(1)} m/s`;
    },

    同時出事的人一台一台回到車尾() {
        const g = new Stage(6), { match } = g, { carts, crew, hooks } = match;
        g.put([FLAT - 30, 0], [FLAT - 34, 3], [FLAT - 34, -3], [FLAT - 38, 3], [FLAT - 38, -3], [FLAT - 26, 3]);
        for (const i of [3, 1, 4, 2]) crew.wreck(i, 20);
        g.until('都坐到頭上', () => [1, 2, 3, 4].every((i) => carts[i].role === Role.RIDE), 2, () => ({ brake: true }));
        check(`兩台車分著載（${crew.riders(0).length}、${crew.riders(5).length}）`, crew.riders(0).length === 2 && crew.riders(5).length === 2);
        g.until('都回來了', () => g.count(Fx.REJOIN) === 4, 12, () => ({ brake: true }));
        const back = g.log.filter((e) => e.type === Fx.REJOIN), gaps = back.slice(1).map((e, k) => e.t - back[k].t);
        check(`一台一台來（隔 ${gaps.map((t) => t.toFixed(2)).join('、')} 秒）`, gaps.every((t) => t > TUNE.reviveGap - 0.05) && back.map((e) => e.a).join() === '1,2,3,4');
        check('都落在別人後面，沒有扣在一起', back.every((e) => e.b >= 0) && range(6).every((i) => !hooks.linked(i)));
        g.run(2, () => ({ brake: true }));
        check('沒有疊在一起', range(6).every((i) => range(i).every((j) => Math.hypot(carts[i].x - carts[j].x, carts[i].z - carts[j].z) > 2)));
        return `隔 ${gaps.map((t) => t.toFixed(2)).join('、')} 秒`;
    },

    只剩一台車時載著五個人一台一台回來() {
        const g = new Stage(6), { match } = g, { carts, crew, hooks } = match;
        g.put([FLAT - 10, 0], [FLAT - 14, 3], [FLAT - 14, -3], [FLAT - 18, 3], [FLAT - 18, -3], [FLAT - 22, 0]);
        for (const i of [1, 2, 3, 4, 5]) crew.wreck(i, 20);
        g.until('五個人疊在一起', () => crew.riders(0).length === 5 && carts.filter((c) => c.role === Role.RIDE).length === 5, 3, () => ({ brake: true }));
        g.until('全部回到自己的車', () => carts.every((c) => c.role === Role.DRIVE), 14, () => ({ brake: true }));
        const near = range(6).map((i) => Math.min(...range(6).filter((j) => j !== i).map((j) => Math.hypot(carts[i].x - carts[j].x, carts[i].z - carts[j].z))));
        check(`沒有疊在一起、也沒有落單（最近的隔 ${near.map((d) => d.toFixed(1)).join('、')} 公尺）`, near.every((d) => d > 2 && d < 8) && range(6).every((i) => !hooks.linked(i)));
        g.run(2, (i) => (i ? { brake: true } : { y: 0.8 }));
        check('車頭開走，其他人留在原地', carts[0].speed > 5 && range(6).slice(1).every((i) => carts[i].speed < 0.5));
        return `最近的隔 ${near.map((d) => d.toFixed(1)).join('、')} 公尺`;
    },

    敲頭只敲得到正下方的人() {
        const stack = (hit: boolean) => {
            const g = new Stage(4), { match } = g, { carts, crew } = match, press = new Set<number>();
            g.put([FLAT - 40, 0], [FLAT - 44, 3], [FLAT - 44, -3], [FLAT - 48, 0]);
            for (const i of [1, 2, 3]) crew.wreck(i, 20);
            const hands: Hands = (i) => ({ y: i ? 0 : 0.12, punch: hit && press.has(i) ? 1 : 0 });
            g.until('疊好', () => [1, 2, 3].every((i) => carts[i].role === Role.RIDE), 3, hands);
            const [low, mid, top] = crew.riders(0), slap = (i: number, seconds: number) => { press.add(i); g.step(hands); press.clear(); g.run(seconds, hands); };
            return { g, match, carts, crew, low, mid, top, hands, slap };
        };
        const { g, match, crew, low, mid, top, hands, slap } = stack(true), { men } = crew, lumps = () => [0, low, mid, top].map((i) => men[i].lump).join();
        check(`由下往上是 0 ${low} ${mid} ${top}`, crew.below(low) === 0 && crew.below(mid) === low && crew.below(top) === mid && crew.below(0) === -1);
        slap(top, 0.45); slap(low, 0.45);
        check(`各敲各的正下方（${lumps()}）`, lumps() === '1,0,1,0' && g.log.filter((e) => e.type === Fx.KNOCK).map((e) => `${e.a}>${e.b}`).join() === `${top}>${mid},${low}>0`);
        for (let k = 0; k < 6; k++) slap(mid, 0.45);
        check(`連續敲會一階一階腫起來，最多五階（${lumps()}）`, men[low].lump === 5);
        const last = g.t;
        g.until('慢慢消掉', () => men[low].lump === 0, 12, hands);
        check(`第五階停 6 秒、再 3 秒消完（${(g.t - last).toFixed(1)}）`, Math.abs(g.t - last - 9 + 0.4) < 0.2);
        // 中間的人剛好離開：這一拳不算，下一拳才輪到新的鄰居
        const h = stack(true), j = h.mid;
        h.slap(h.top, 0);
        h.crew.men[j].guest = true;
        Object.assign(h.match.carts[j], { reach: 1e-9, reachFor: 3, reachAt: 0, reachSide: 0 });
        h.g.run(0.4, h.hands);
        check('原本的人走了，那一拳就作罷', h.match.carts[j].role !== Role.RIDE && h.g.count(Fx.KNOCK) === 0 && h.crew.below(h.top) === h.low);
        h.slap(h.top, 0.4);
        check('下一拳敲到新的鄰居', h.crew.men[h.low].lump === 1);
        // 敲頭不影響車子
        const paths = [true, false].map((hit) => {
            const q = stack(hit);
            for (let k = 0; k < 6; k++) { q.slap(q.top, 0.2); q.slap(q.low, 0.2); }
            check('有敲到', q.g.count(Fx.KNOCK) > 0 === hit);
            const c = q.carts[0];
            return [c.x, c.z, c.vx, c.vz, c.heading].join();
        });
        check('敲不敲頭，車子開的路線完全一樣', paths[0] === paths[1]);
        void match;
    },

    頭上的人空白鍵只能跳一下() {
        const g = new Stage(3), { match } = g, { carts, crew, hooks } = match;
        match.pace.cruise = false;
        g.put([FLAT - 40, 0], [FLAT - 44, 3], [FLAT - 45, -3]);
        crew.wreck(1, 20);
        g.until('坐上去', () => carts[1].role === Role.RIDE, 2);
        const { host } = crew.men[1], other = host ? 0 : 2;
        check('提示是跳一下', crew.option(1)?.kind === 'hop' && crew.option(1, false, 1)?.kind === 'hop');
        g.step((i) => ({ act: i === 1 })).run(0.25);
        check('跳起來了，還在同一層', crew.men[1].hop > 0 && carts[1].role === Role.RIDE && crew.men[1].host === host && crew.men[1].seat === 0);
        const left = crew.men[1].cartless;
        for (let k = 0; k < 4; k++) g.step((i) => ({ act: i === 1 })).run(0.6);
        check('一直跳也不會提早復活', Math.abs(crew.men[1].cartless - left - 4 * (0.6 + DT)) < 0.02 && carts[1].role === Role.RIDE && g.count(Fx.JUMP) === 0);
        // 自己抓上車的人可以下車
        carts[other].hasCart = false;
        carts[other].role = Role.FOOT;
        g.until('自己跑去搭車', () => carts[other].role === Role.RIDE, 6, (i, t) => (i === other ? { ...g.think(i), act: t % 0.4 < DT && crew.option(i)?.kind === 'board' } : {}));
        check('自願搭的人是下車', crew.option(other)?.kind === 'jump' && crew.men[other].seat === (carts[1].role === Role.RIDE ? 1 : 0));
        g.step((i) => ({ act: i === other })).run(0.4);
        check('下車了', carts[other].role === Role.FOOT && g.count(Fx.JUMP) === 1);
        check('鉤子沒有被動到', hooks.ropes.every((r) => !r.on));
    },

    一整列車的解開與甩開() {
        const train = () => {
            const g = new Stage(4), { match } = g;
            g.put([FLAT - 30, 0], [FLAT - 34.2, 0], [FLAT - 38.4, 0], [FLAT - 80, 3]);
            for (const [i, j] of [[1, 0], [2, 1]]) match.hooks.attach(i, j);
            g.run(0.3);
            const linked = () => match.hooks.ropes.map((r, i) => (r.on ? `${i}→${r.to}` : '')).filter(Boolean).join(' '), press = (i: number, x = 0) => { const d = range(4).map((k) => match.spots[k].d); g.step((k) => (k === i ? { act: true, x } : {})).run(0.45); return range(4).map((k) => match.spots[k].d - d[k]); };
            check('接成一列', linked() === '1→0 2→1' && match.hooks.head(2) === 0 && match.hooks.tail(0) === 2);
            return { g, match, linked, press };
        };
        const expect = (who: string, i: number, x: number, left: string, moved = -1) => {
            const { g, linked, press } = train(), d = press(i, x);
            check(`${who}${x ? x < 0 ? '往左甩' : '往右甩' : '單按'}之後剩「${linked()}」`, linked() === left);
            if (moved >= 0) check(`${who}把 ${moved} 甩到${x < 0 ? '左' : '右'}邊 ${d[moved].toFixed(1)} 公尺`, Math.sign(d[moved]) === x && Math.abs(d[moved]) > 1.5 && g.count(Fx.FLUNG) === 1);
            else check('沒有甩人', g.count(Fx.FLUNG) === 0);
            return g;
        };
        expect('車頭', 0, 0, '2→1');
        expect('車頭', 0, -1, '2→1', 1);
        expect('車頭', 0, 1, '2→1', 1);
        expect('中間', 1, 0, '2→1');
        expect('中間', 1, -1, '1→0', 2);
        expect('中間', 1, 1, '1→0', 2);
        expect('車尾', 2, 0, '1→0');
        check('車尾按左右只有提示', expect('車尾', 2, 1, '1→0 2→1').log.some((e) => e.type === Fx.NOFLING && e.p === 1));
        // 剛復活的不能硬甩，可以平順解開；甩過一次要等一下
        const a = train();
        a.match.crew.men[1].reborn = 1.5;
        a.press(0, 1);
        check('剛復活的甩不開', a.linked() === '1→0 2→1' && a.g.log.some((e) => e.type === Fx.NOFLING && e.p === 2));
        a.press(0);
        check('平順解開可以', a.linked() === '2→1');
        const b = train();
        b.press(1, 1);
        b.match.hooks.attach(2, 1);
        b.press(1, 1);
        check('剛甩過要等一下', b.linked() === '1→0 2→1' && b.g.log.some((e) => e.type === Fx.NOFLING && e.p === 3));
        b.g.run(TUNE.flingRest);
        // 復活接上來的車隊：車尾已經有人，連接繩鉤不上去
        const c = train();
        c.match.put(3, FLAT - 37, 2.2);
        for (const dir of [-1, 1]) check('已經有後車的鉤不到', c.g.run(0.1).match.grapple.aim(3, dir) !== 0);
    },

    空白鍵一次只做一件事() {
        // 有人掛著：按著方向也是先救人，不會甩車
        const s = NET + 2, g = new Stage(3), { match } = g, { carts, crew, hooks } = match;
        g.put([s, -5.4], [s - 1, -3], [s - 5.4, -3]);
        hooks.attach(2, 1);
        g.until('掛住', () => carts[0].role === Role.HANG, 3, (i) => (i ? { brake: true } : { x: -1 }));
        check('先救人', crew.option(1, false, 1)?.kind === 'rescue');
        g.step((i) => ({ act: i === 1, x: i === 1 ? 0.8 : 0, brake: i > 0 })).run(0.3, (i) => ({ hold: i === 1, brake: i > 0 }));
        check('拉住了，鉤子還在', crew.men[0].puller === 1 && hooks.ropes[2].on && g.count(Fx.FLUNG) + g.count(Fx.UNHOOK) === 0);
        g.until('拉上來', () => carts[0].role === Role.DRIVE, 3, (i) => ({ hold: i === 1, brake: i > 0 }));
        g.run(0.6, (i) => ({ hold: i === 1, brake: true }));
        check('一直按著不會再做別的', hooks.ropes[2].on && g.count(Fx.FLUNG) + g.count(Fx.UNHOOK) + g.count(Fx.HOOK) === 0);
        // 在工作位上：按住拉繩，不會解鉤；開橋之後還按著也不會跳或解鉤
        const w = atWinch(4);
        w.until('放下橋', () => w.count(Fx.BRIDGE) === 1, 8, () => ({ hold: true }));
        w.run(1, () => ({ hold: true }));
        check('開橋後按著不放，不會做別的', w.count(Fx.UNHOOK) + w.count(Fx.HOOK) + w.count(Fx.JUMP) + w.count(Fx.CALL) === 0 && w.match.crew.men.every((m) => m.hop === 0));
    },

    駕駛掛在崖邊時整疊一起等救援() {
        const s = spot('雙線下坡與窄橋', 156), hang = (n: number) => { // 沒有護網的窄橋
            const g = new Stage(n), { match } = g, { carts, crew } = match;
            g.put([s, -2.5], ...([[s - 4, 0], [s + 6, 2], [s + 9, -2], [s - 8, 1], [s - 11, -1]] as [number, number][]).slice(0, n - 1));
            for (const i of [1, 2].slice(0, n - 1)) { match.crew.wreck(i, 20); }
            g.run(0.05);
            for (const i of [1, 2].slice(0, n - 1)) if (crew.men[i].host !== 0) { const m = crew.men[i], old = m.host; m.host = 0; m.seat = 9; void old; } // 都疊到 0 頭上
            return { g, match, carts, crew };
        };
        const a = hang(4);
        a.g.until('坐好', () => a.crew.riders(0).length === 2 && [1, 2].every((i) => a.carts[i].role === Role.RIDE), 3, () => ({ brake: true }));
        a.match.put(3, s - 4, 0);
        a.match.hooks.attach(3, 0);
        a.g.until('整疊掛著，後面連著的人拉住', () => a.carts[0].role === Role.HANG && a.crew.men[0].puller === 3, 3, (i) => (i ? { brake: true } : { x: -1 }));
        check('頭上的人還在', [1, 2].every((i) => a.carts[i].role === Role.RIDE && a.crew.men[i].host === 0));
        const before = a.crew.men[1].cartless;
        a.g.until('整疊拉上來', () => a.carts[0].role === Role.DRIVE, 3, (i) => ({ brake: i === 3 }));
        check('頭上的人跟著上來，時間照算', [1, 2].every((i) => a.carts[i].role === Role.RIDE && a.crew.men[i].host === 0) && a.crew.men[1].cartless > before + 0.2);
        const b = hang(4);
        b.g.until('坐好', () => b.crew.riders(0).length === 2 && [1, 2].every((i) => b.carts[i].role === Role.RIDE), 3, () => ({ brake: true }));
        b.g.until('整疊掉進深谷', () => b.g.count(Fx.PLUNGE) === 1, 3, (i) => (i ? { brake: true } : { x: -1 }));
        const left = b.crew.men[1].cartless, from = b.g.t;
        b.g.until('都換到 3 的頭上', () => [0, 1, 2].every((i) => b.carts[i].role === Role.RIDE && b.crew.men[i].host === 3), 12, () => ({ brake: true }));
        check('等的時間沒有重算', Math.abs(b.crew.men[1].cartless - left - (b.g.t - from)) < 0.05 && b.crew.men[0].cartless < 2.5);
        check('一層一個人', b.crew.riders(3).map((i) => b.crew.men[i].seat).join() === '0,1,2');
        const c = hang(3), { resets } = c.match.team;
        c.g.until('坐好', () => c.crew.riders(0).length === 2 && [1, 2].every((i) => c.carts[i].role === Role.RIDE), 3, () => ({ brake: true }));
        c.g.until('最後一台車也掉下去', () => c.g.count(Fx.PLUNGE) === 1, 3, (i) => (i ? { brake: true } : { x: -1 }));
        const t = c.g.until('全隊重來', () => c.match.team.resets === resets + 1, 3);
        check(`看著他掉下去就重來（${t.toFixed(2)} 秒）`, t > TUNE.plungeTime - 0.05 && t < TUNE.plungeTime + 0.1);
        check('每個人都有自己的車，頭上沒有人', c.match.roster.every((i) => c.carts[i].role === Role.DRIVE && c.carts[i].hasCart && c.crew.men[i].host === -1 && c.crew.men[i].cartless === 0 && !c.crew.returning(i)));
    },

    不管在哪裡丟車都回得來() {
        // 整條路每隔 150 公尺試一次：8 秒到的時候可能正好在缺口、彎道、橋上，落地的地方都要站得住
        const late: number[] = [];
        for (let s = 60; s < ROUTE.stops[ROUTE.stops.length - 1].s - 120; s += 150) {
            const g = new Stage(3), { match } = g, { carts, crew, course } = match, at = (from: number) => range(40).map((k) => from + k).find((k) => [-2.4, 0, 2.4].every((d) => course.top(k, d) !== null && course.top(k - 5, d) !== null));
            const from = at(s);
            if (from === undefined || ROUTE.tasks.some((k) => from > k.from - 10 && from < k.to + 10) || ROUTE.falls.some((f) => from > f.s0 - f.gather - 5 && from < f.s1 + 5)) continue;
            g.put([from, 0], [from, 2.4], [from - 5, -2.4]);
            crew.wreck(0, 20);
            const t = g.t;
            g.until(`從 ${from} 公尺丟車，回到自己的車`, () => carts[0].role === Role.DRIVE, 60, (i) => g.think(i));
            const lost = carts[0].thrown;
            check(`從 ${from} 公尺丟車，落在 ${carts[0].at.toFixed(0)} 公尺沒有路的地方`, course.top(match.spots[0].s, match.spots[0].d) !== null || g.log.some((e) => e.type === Fx.SPARE));
            g.run(0.5, (i) => g.think(i));
            check(`從 ${from} 公尺丟車，剛坐好就掉下去（${g.where()}）`, carts[0].role === Role.DRIVE || carts[0].thrown > lost);
            late.push(g.t - 0.5 - t - TUNE.reviveTime);
        }
        late.sort((a, b) => a - b);
        const slow = late.filter((t) => t > 0.2).length;
        check(`大多準時（${late.length} 次裡 ${slow} 次晚了）`, slow < late.length * 0.25);
        return `試了 ${late.length} 個地方，${slow} 次要多等，最久多等 ${late[late.length - 1].toFixed(1)} 秒`;
    },

    ...Object.fromEntries([2, 3, 4, 5, 6].map((n) => [`${n} 個人在每道機關前一直丟車也過得去`, () => {
        const took: number[] = [];
        ROUTE.tasks.forEach((task, k) => {
            const g = new Stage(n), { match } = g, { carts, crew } = match, rnd = dice(k * 10 + n);
            match.place(range(n).map((i) => ({ s: task.from - 14 - 5 * (i >> 1), d: i % 2 ? 2.2 : -2.2 })), ROUTE.stops.filter((c) => c.s <= task.from - 10).length - 1, k);
            let next = 0.5;
            took.push(g.until(`${n} 個人過第 ${k} 道機關（${task.name}）`, () => match.mine.done > k, 240, (i) => {
                if (i === 0 && g.t > next && g.t < 60 && !match.work.carrying) { // 前一分鐘每隔幾秒就有一個人丟車，不管他在哪裡；至少留一個人開車
                    const list = match.roster.filter((j) => carts[j].role === Role.DRIVE);
                    next = g.t + 3 + rnd() * 5;
                    if (list.length > 1) crew.wreck(list[Math.floor(rnd() * list.length)], 20);
                }
                return g.think(i);
            }));
        });
        return `最久 ${Math.max(...took).toFixed(0)} 秒`;
    }])),

    頭上的人越多彎道收得越慢() {
        // 同一條路線、同一套按鍵，只差頭上有幾個人：放開方向之後會多滑一小段
        const pile = (n: number, s: number) => {
            const g = new Stage(6), { carts, crew } = g.match;
            g.put([s, 0], ...range(5).map((k): [number, number] => [s - 60 - k * 5, 0]));
            for (const i of range(6).slice(1, n)) { Object.assign(carts[i], { hasCart: false, role: Role.RIDE }); Object.assign(crew.men[i], { host: 0, seat: i - 1 }); }
            return g.run(0.5);
        };
        const slide = (n: number, s = FLAT - 40) => {
            const g = pile(n, s), { match } = g, { carts } = match;
            const loose = carts[0].loose;
            g.speed(0, 12);
            g.run(0.35, (i) => (i ? {} : { x: 1, y: 0.4 }));
            const at = match.spots[0], side = () => { const c = carts[0]; return Math.abs(c.vx * at.rx + c.vz * at.rz); }, from = at.d;
            const t = g.until('不再往旁邊滑', () => side() < 0.6, 3, (i) => (i ? {} : { y: 1 }));
            return { far: Math.abs(match.spots[0].d - from), t, loose, risk: carts[0].flips };
        };
        const list = [1, 2, 3, 4, 5, 6].map((n) => slide(n)), far = list.map((q) => q.far);
        check(`滑多遠：${far.map((d) => d.toFixed(2)).join('、')}`, far.every((d, k) => k === 0 || d >= far[k - 1] - 1e-9) && far[1] === far[0] && far[5] > far[0] * 1.08 && far[5] < far[0] * 1.5);
        check('側向抓地照人數打折', list.every((q, k) => Math.abs(1 - q.loose - TUNE.stackGrip[k]) < 1e-9) && list.every((q) => q.risk === 0));
        const straight = [1, 6].map((n) => { const g = pile(n, FLAT - 40), stop = () => g.match.carts[0].speed; g.run(1.4, (i) => (i ? {} : { y: 1 })); const fast = stop(); g.run(0.5, (i) => (i ? {} : { brake: true })); return [fast, stop()].map((v) => v.toFixed(6)).join(); });
        check(`加速、煞車不變（${straight.join('、')}）`, straight[0] === straight[1]);
        const ice = ROUTE.slabs.find((q) => q.ice === 1 && q.s1 - q.s0 > 35)!, one = slide(1, ice.s0 + 8), six = slide(6, ice.s0 + 8);
        check(`冰面上不再多滑（${one.far.toFixed(2)}、${six.far.toFixed(2)}）`, Math.abs(one.far - six.far) < 0.02);
        // 上下車時慢慢變
        const g = new Stage(6), { match } = g;
        g.put(...range(6).map((k): [number, number] => [FLAT - 20 - k * 5, 0]));
        for (const i of range(6).slice(1)) { Object.assign(match.carts[i], { hasCart: false, role: Role.RIDE }); Object.assign(match.crew.men[i], { host: 0, seat: i - 1 }); }
        let last = 0, most = 0;
        const eased = g.until('抓地變完', () => match.carts[0].loose > 0.15 - 1e-9, 1, () => { most = Math.max(most, match.carts[0].loose - last); last = match.carts[0].loose; return {}; });
        check(`0.4 秒慢慢變（${eased.toFixed(2)}）`, Math.abs(eased - TUNE.stackEase) < 0.04 && most < 0.01);
        return `放開方向後往旁邊滑：1 人 ${far[0].toFixed(2)}、3 人 ${far[2].toFixed(2)}、6 人 ${far[5].toFixed(2)} 公尺`;
    },

    空車追上來時有人進出或存檔() {
        for (const what of ['離開', '駕駛離開', '前車離開', '跳到一半前車離開', '加入', '存檔', '駕駛解體', '重來']) {
            const g = new Stage(4), { match } = g, { carts, crew, hooks } = match, idle: Hands = () => ({ brake: true });
            g.put([FLAT - 30, 0], [FLAT - 34, 3], [FLAT - 34, -3], [FLAT - 20, 3]);
            crew.wreck(1, 20);
            g.until('空車追上來', () => crew.men[1].berth > 0.6, 9, idle);
            const { host, base } = crew.men[1];
            if (what === '跳到一半前車離開') g.until('跳起來', () => crew.men[1].flight === OWN && carts[1].role === Role.FLY && crew.men[1].t > 0.3, 3, idle);
            if (what === '離開') { match.leave(1); g.run(2, idle); check('空車跟著收走', !crew.returning(1) && match.roster.length === 3); continue; }
            if (what === '駕駛離開') match.leave(host);
            if (/前車/.test(what)) match.leave(base);
            if (what === '加入') match.enter(4);
            if (what === '駕駛解體') crew.wreck(host, 20);
            if (what === '重來') { match.regroup(0); check('重來就清乾淨', match.roster.every((i) => carts[i].hasCart && !crew.returning(i) && crew.men[i].host < 0 && crew.men[i].cartless === 0)); continue; }
            if (what === '存檔') {
                const copy = new Match(ROUTE), dump = (m: Match) => m.save(new Float64Array(m.size)).join();
                copy.load(match.save(new Float64Array(match.size)));
                const twin = new Stage(4);
                Object.assign(twin, { match: copy, t: g.t });
                g.run(3, idle); twin.run(3, idle);
                check('讀回來之後走得一模一樣', dump(copy) === dump(match));
                continue;
            }
            g.until(`${what}之後還是回得來`, () => match.roster.every((i) => carts[i].role === Role.DRIVE), 14, idle);
            check(`${what}之後落在隊伍附近（${g.where()}）`, Math.abs(carts[1].at - FLAT) < 60 && match.course.top(carts[1].at, match.spots[1].d) !== null);
            check('每個人最多一個前鉤、一個後鉤', match.roster.every((i) => hooks.ropes.filter((r) => r.on && r.to === i).length < 2));
        }
    },

    採礦機會掃飛人也停得下來() {
        const g = new Stage(2), { match } = g, k = ROUTE.sweepers.findIndex((s) => ROUTE.plates.some((p) => p.group === s.group)), q = ROUTE.sweepers[k];
        g.put([q.s, 0], [q.s - 20, 0]);
        g.until('被掃飛', () => g.count(Fx.SWEPT) > 0, 6);
        const plate = ROUTE.plates.find((p) => p.group === q.group)!;
        match.place([{ s: q.s - 20, d: 0 }, { s: plate.s, d: plate.d }], match.shared, match.mine.done);
        g.run(1.5, (i) => ({ brake: i === 1 }));
        const { d } = match.sweeper(k);
        g.run(3, (i) => ({ brake: i === 1 }));
        check(`有人踩著踏板就停住（${match.gangs[q.group].stop}、${d.toFixed(2)} → ${match.sweeper(k).d.toFixed(2)}、${g.where()}、踏板 ${plate.s.toFixed(0)}/${plate.d}）`, match.gangs[q.group].stop === 1 && Math.abs(match.sweeper(k).d - d) < 1e-9);
        match.put(1, plate.s + 12, 0);
        g.run(4.5);
        check('離開後過一下又開始動', match.gangs[q.group].stop < 0.5);
    },

    先過橋的人升起護欄() {
        const plate = ROUTE.plates.find((p) => p.guard >= 0)!, bridge = ROUTE.slabs.find((b) => b.guard >= 0)!, s = (bridge.s0 + bridge.s1) / 2;
        for (const raised of [false, true]) {
            const g = new Stage(3), { match } = g;
            g.put([s, 0], [s - 8, 0], [raised ? plate.s : plate.s + 8, plate.d]);
            g.run(0.5, (i) => ({ brake: i === 2 }));
            check('踩到踏板才升起', !!match.mine.raised === raised);
            g.run(2, (i) => ({ x: i === 0 ? 1 : 0, brake: i > 0 }));
            check(raised ? '有護欄就掉不下去' : '沒有護欄會掉下去', (match.carts[0].role === Role.DRIVE) === raised);
        }
    },

    落後的人追得上() {
        const g = new Stage(3), { match } = g;
        const race = (lead: number) => { g.put([FLAT - 46 + lead, -5.4], [FLAT - 46 + lead, 5.4], [FLAT - 46, 0]).speed(2, TUNE.maxSpeed); g.run(1.6, (i) => (i === 2 ? { y: 1 } : { brake: true })); return match.carts[2].speed; };
        const usual = race(8), fast = race(70);
        check(`落後時比較快（${usual.toFixed(1)}、${fast.toFixed(1)}）`, usual < TUNE.maxSpeed + 0.1 && fast > TUNE.maxSpeed * 1.08);
        g.put([FLAT - 5, 0], [FLAT - 5, 3], [FLAT - 105, 0]);
        g.step((i) => ({ act: i === 2, brake: i < 2 }));
        g.until('安全繩帶到隊友車上', () => match.carts[2].role === Role.RIDE, 4, (i) => ({ brake: i < 2 }));
        check('事件', g.count(Fx.CALL) === 1 && match.crew.men[2].host >= 0 && Math.abs(match.carts[2].at - FLAT + 5) < 5);
        return `落後時最快 ${fast.toFixed(1)} m/s（平常 ${usual.toFixed(1)}）`;
    },

    全隊都沒車才重來() {
        const g = new Stage(4), { match } = g;
        g.put([FLAT - 30, -3], [FLAT - 30, 3], [FLAT - 25, -3], [FLAT - 25, 3]);
        match.carts.slice(0, 3).forEach((c) => { c.hasCart = false; c.role = Role.FOOT; });
        const { resets } = match.team;
        g.run(3);
        check('還有一台車就繼續', match.team.resets === resets);
        match.carts[3].hasCart = false;
        match.carts[3].role = Role.FOOT;
        g.until('全隊回共同存點', () => match.team.resets === resets + 1, 3);
        const at = ROUTE.stops[match.shared].s;
        check('每個人都有新車，排在存點', match.carts.slice(0, 4).every((c) => c.role === Role.DRIVE && c.hasCart && c.at <= at + 0.1 && c.at > at - 12));
        const near = match.roster.some((i) => match.roster.some((j) => i < j && Math.hypot(match.carts[i].x - match.carts[j].x, match.carts[i].z - match.carts[j].z) < 3));
        check('沒有疊在一起', !near);
    },

    從後面的段落開始() {
        for (const [k, s] of ROUTE.stops.entries()) {
            if (!s.name || k === ROUTE.stops.length - 1) continue;
            const g = new Stage(4, k), { match } = g;
            g.run(1);
            check(`${s.name} 站得穩`, match.roster.every((i) => match.carts[i].grounded && match.carts[i].checkpoint === k));
            check(`${s.name} 之前的機關都開著`, match.mine.done === ROUTE.tasks.filter((t) => t.to < s.s).length);
        }
        check('有第 4 段', stop('第 4 段') > 0);
    },

    直線重煞不會翻() {
        const out: string[] = [];
        for (const v of [13.3, 18, 23.6]) {
            const far = (tap: boolean) => {
                const g = new Stage(2), { match } = g;
                g.put([FLAT - 46, 0], [FLAT - 80, 0]).speed(0, v);
                const from = match.spots[0].s;
                g.run(2, (i, t) => (i ? {} : { brake: !tap || t % 0.24 < 0.18 }));
                check(`時速 ${(v * 3.6).toFixed(0)} 直線煞車不翻`, match.carts[0].flips === 0 && match.carts[0].risk === 0 && match.carts[0].role === Role.DRIVE);
                g.until('停下來', () => match.carts[0].speed < 1, 4, (i, t) => (i ? {} : { brake: !tap || t % 0.24 < 0.18 }));
                return match.spots[0].s - from;
            };
            const hold = far(false), tap = far(true);
            check('點放比一直踩著短', tap < hold - 1);
            out.push(`時速 ${(v * 3.6).toFixed(0)}：一直踩 ${hold.toFixed(0)} 公尺、點放 ${tap.toFixed(0)} 公尺`);
        }
        return out.join('；');
    },

    高速急轉又重煞才會翻() {
        let wheel = false;
        const spin = (v: number, hands: (t: number) => Partial<Drive>) => {
            const g = new Stage(2), { match } = g;
            let most = 0;
            g.put([FLAT - 40, 0], [FLAT - 80, 0]).speed(0, v);
            const from = g.t;
            g.run(1.2, (i, t) => { most = Math.max(most, match.carts[0].risk); return i ? {} : { wheel, ...hands(t - from) }; });
            return { flips: match.carts[0].flips, most };
        };
        const fast = TUNE.maxSpeed * 1.34, quick = TUNE.maxSpeed * 1.2; // 吸滿尾流、下坡
        for (wheel of [true, false]) {
            const turn = [1, -1].map((x) => spin(fast, () => ({ x, brake: true })));
            check(`三件事一起就翻（${turn.map((q) => `${q.flips}/${q.most.toFixed(2)}`).join('、')}）`, turn.every((q) => q.flips === 1));
            check('只急轉不翻', spin(fast, () => ({ x: 1 })).flips === 0);
            check('平常的速度怎麼煞都不翻', spin(TUNE.maxSpeed, () => ({ x: 1, brake: true })).flips === 0);
            for (const [what, after] of [['放開煞車', { x: 1 }], ['回正', { brake: true }]] as const) {
                const { flips, most } = spin(fast, (t) => (t < (wheel ? 0.5 : 0.4) ? { x: 1, brake: true } : after)); // 方向盤打下去，車子晚一點點才甩起來
                check(`看到警告之後${what}就沒事`, flips === 0 && most > TUNE.flipWarn && most < TUNE.flipRisk);
            }
            check('亂轉鏡頭不翻', spin(quick, (t) => ({ y: 1, brake: true, yaw: Math.sin(t * 9) * 2.4 })).flips === 0 && spin(quick, (t) => ({ brake: true, yaw: t * 12 })).flips === 0);
        }
        check('冰上不翻', (() => {
            const g = new Stage(2), ice = ROUTE.slabs.find((q) => q.ice === 1 && q.s1 - q.s0 > 35)!;
            g.put([ice.s0 + 8, 0], [ice.s0 - 30, 0]).speed(0, TUNE.flipSpeed + 3.5);
            g.run(0.8, (i) => (i ? {} : { x: 1, brake: true }));
            return g.match.carts[0].flips === 0;
        })());
        const g = new Stage(2);
        g.put([FLAT - 40, -1.2], [FLAT - 40, 1.2]).couple(0, 1);
        g.run(0.6).speed(0, fast).speed(1, fast);
        g.run(0.8, (i) => (i ? { x: 1 } : { x: 1, brake: true }));
        check('雙人車一起翻', g.match.carts.slice(0, 2).every((c) => c.flips + c.thrown + +(c.role !== Role.DRIVE) > 0 || c.flip > 0));
    },

    左右急切不能當煞車用() {
        const after = (v: number, hands: (t: number) => Partial<Drive>, long = 1) => {
            const g = new Stage(2), { match } = g; // 又直又寬的平地
            g.put([FLAT - 48, 0], [FLAT - 140, 0]).speed(0, v);
            const from = g.t;
            g.run(long, (i, t) => (i ? {} : hands(t - from)));
            return { v: match.carts[0].speed * 3.6, flips: match.carts[0].flips };
        }, swap = (t: number) => (t % 0.5 < 0.25 ? -1 : 1), top = TUNE.maxSpeed, turbo = top * (1 + TUNE.turboBoost), told: string[] = [];
        for (const [name, v, on] of [['極速', top, {}], ['超載', turbo, { turbo: true }]] as [string, number, Partial<Drive>][]) {
            const gas = after(v, (t) => ({ ...on, x: swap(t), y: 1 })), roll = after(v, (t) => ({ ...on, x: swap(t) })), free = after(v, () => ({})), brake = after(v, () => ({ brake: true })), straight = after(v, () => ({ ...on, y: 1 }));
            check(`${name}：直走 ${straight.v.toFixed(0)}、踩著左右切 ${gas.v.toFixed(0)}、放開滑行 ${free.v.toFixed(0)}、不踩左右切 ${roll.v.toFixed(0)}、煞車 ${brake.v.toFixed(0)}`, gas.v > straight.v * 0.87 && gas.v < straight.v && brake.v < roll.v - 6 && brake.v < free.v - 3 && free.v > v * 3.6 * 0.7 && gas.flips + roll.flips === 0);
            told.push(`${name}踩著切 ${gas.v.toFixed(0)}、不踩切 ${roll.v.toFixed(0)}、滑行 ${free.v.toFixed(0)}、煞車 ${brake.v.toFixed(0)}`);
        }
        const still = after(3, (t) => ({ x: swap(t) }), 0.6);
        check(`慢慢開的時候還是很聽話（${still.v.toFixed(0)}）`, still.v < 16);
        return told.join('；') + ' km/h';
    },

    全程都會自己往前滑() {
        const g = new Stage(2, 0, { ...ROUTE, version: '沒有陷阱', sweepers: [], blasts: [] }), { match } = g, open = range(7000).map((k) => 60 + k * 2).find((s) => range(50).every((k) => !match.parking(s - 14 + k) && Math.abs(match.course.path.at(s - 14 + k).grade) < 0.05 && [-7.4, -6, -4.6].every((d) => match.course.top(s - 14 + k, d) !== null)) && ROUTE.slabs.filter((b) => b.s0 < s + 36 && b.s1 > s - 14).every((b) => b.look === Look.DECK && !b.ice) && !ROUTE.blocks.some((b) => b.s > s - 14 && b.s < s + 36))!, park = ROUTE.falls[0].s0 - 20, rest = [...ROUTE.tasks].reverse().find((k) => match.resting(k.from + 4))!.from + 4;
        check('有一般路段、停車區，也有要停下來合作的地方', !match.parking(open) && match.parking(park) && !match.resting(park) && match.resting(rest));
        g.put([open, -6], [rest, 0]);
        g.run(TUNE.cruiseRest);
        check(`剛放到路上先等一下才滑（${match.carts[0].speed.toFixed(1)}）`, match.carts[0].speed < 2);
        g.run(3);
        const slow = match.carts[0].speed;
        check(`放開會自己往前滑（${slow.toFixed(1)}），合作的地方不會`, slow > 6.5 && slow < TUNE.cruiseSpeed + 0.3 && match.carts[1].speed < 0.1);
        for (const hands of [{ brake: true }, { y: -1 }]) {
            g.put([open, -6], [rest, 0]).run(TUNE.cruiseRest + 0.1);
            g.speed(0, 12).run(2.4, (i) => (i ? {} : hands));
            check(`煞車和往回拉都還有最低速度（${match.carts[0].speed.toFixed(1)}）`, match.carts[0].speed > 4 && match.carts[0].speed < 6.2 && match.spots[0].s > open + 8);
        }
        g.put([park - 60, 0], [park, 0]).speed(1, 10);
        g.run(1.6, () => ({ brake: true }));
        check('停車區踩著煞車可以完全停下來', match.carts[1].speed < 0.05);
        g.run(3);
        check(`放開又自己滑（${match.carts[1].speed.toFixed(1)}）`, match.carts[1].speed > 3);
        match.pace.cruise = false;
        g.put([open, -6], [open - 12, 0]);
        g.run(4);
        check('練習關掉的時候不會滑', match.carts[0].speed < 0.1);
    },

    崩落橋要全員到齊才開始() {
        const [f] = ROUTE.falls;
        check('第一座崩落橋要集合', f.gather > 20 && f.s1 - f.s0 === 60);
        for (const n of [2, 3, 4, 5, 6]) {
            const g = new Stage(n), { match } = g;
            g.put(...range(n).map((i): [number, number] => [i === n - 1 ? f.s0 - f.gather - 20 : f.s0 - 4 - (i >> 1) * 3.4, i % 2 ? 1.7 : -1.7]));
            g.run(5, (i) => (i === n - 1 ? { brake: true } : {}));
            check('有人還沒到就不倒數，門也關著', match.slides[0].ready === 0 && match.slides[0].t === 0 && match.course.blocks(ROUTE.blocks.find((b) => b.fall === 0)!));
            g.until('到齊後開始', () => match.slides[0].t > 0, 12, (i) => g.think(i));
            check('倒數三秒', g.count(Fx.READY) >= 1 && g.count(Fx.CRUMBLE) === 1);
            g.until(`${n} 人全部過橋`, () => match.roster.every((i) => match.carts[i].at > f.s1 + 2), 40, (i) => g.think(i));
            check(`${n} 人的最後一排也過得去（掉下去 ${g.count(Fx.SUNK)} 次）`, g.count(Fx.SUNK) <= 1);
        }
        const h = new Stage(3), { match: m } = h;
        h.put([f.s0 - 4, -1.7], [f.s0 - 4, 1.7], [f.s0 - 8, 0]);
        h.until('數到一半', () => m.slides[0].ready > 2.2, 6);
        m.carts[1].knock(0.2, 0.6, 0.45);
        m.carts[1].vy = 6;
        h.step();
        check(`有人被撞飛，倒數停在還剩 ${(TUNE.dashCount - m.slides[0].ready).toFixed(2)} 秒`, Math.abs(m.slides[0].ready - (TUNE.dashCount - TUNE.dashLand)) < 0.02);
        const stay = () => ({ brake: true }), down = h.until('落地', () => m.carts[1].grounded && m.carts[1].bounced <= 0, 2, stay), before = h.count(Fx.CRUMBLE), left = h.until('接著數完', () => m.slides[0].t > 0, 2, stay);
        check(`飛了 ${down.toFixed(1)} 秒都沒有開，落地後 ${left.toFixed(2)} 秒才開，也沒有重數`, before === 0 && left > TUNE.dashLand - 0.05 && left < TUNE.dashLand + 0.1 && h.count(Fx.READY) === 1);
        const g = new Stage(2), { match } = g;
        g.put([f.s0 - 4, -1.7], [f.s0 - 4, 1.7]);
        g.until('開始', () => match.slides[0].t > 0, 6);
        g.until('只用一半的速度就會掉下去', () => g.count(Fx.SUNK) > 0, 12, (i) => (i ? g.think(1) : match.carts[0].speed > 6 ? { brake: true } : { y: 1 }));
        g.run(1.6, () => ({ brake: true }));
        check('送回橋頭，沒有掉車', match.carts[0].at < f.s0 && match.carts[0].at > f.s0 - 16 && match.carts[0].hasCart && match.carts[0].role === Role.DRIVE);
        g.until('還是過得去', () => match.roster.every((i) => match.carts[i].at > f.s1), 60, (i) => g.think(i));
    },

    雙人動力門要兩個人接連衝過去() {
        const [q] = ROUTE.duos, pass = (gap: number) => {
            const g = new Stage(3), { match } = g;
            g.put([q.s - 16, -2], [q.s - 16, 2], [q.s - 40, 0]);
            g.run(6.4, (i, t) => (i === 0 || i === 1 && t > gap + 0.3 ? { y: 1 } : { brake: true }));
            return g;
        };
        const alone = pass(99);
        check('一個人衝過去沒有用', alone.count(Fx.FIRST) === 1 && alone.match.gangs[q.group].stop === 0);
        check('隔太久沒有用', pass(2.6).match.gangs[q.group].stop === 0);
        const g = pass(1);
        check('兩秒內跟上就打開，之後一直開著', g.match.gangs[q.group].stop === 1 && g.count(Fx.OPENED) === 1 && g.run(8).match.gangs[q.group].stop === 1);
        const door = ROUTE.blocks.find((b) => b.power === q.group)!;
        check('門在感應帶後面', door.s > q.s + 10 && !g.match.course.blocks(door));
    },

    全速也追得上前車() {
        const out: string[] = [];
        for (const lead of [8, 12]) for (const side of [0, 3]) {
            const g = new Stage(2), { match } = g;
            g.put([FLAT - 48 + lead, side], [FLAT - 48, 0]).speed(0, TUNE.maxSpeed).speed(1, TUNE.maxSpeed);
            let hit = -1, touch = -1;
            const from = g.t;
            for (let n = 0; n < 240 && touch < 0; n++) {
                g.step((i) => ({ y: 1, x: i ? Math.max(-1, Math.min(1, (match.spots[0].d - match.spots[1].d) * 0.25)) : 0 }));
                if (hit < 0 && [-1, 1].some((dir) => match.grapple.aim(1, dir) === 0)) hit = g.t - from;
                if (Math.hypot(match.carts[0].x - match.carts[1].x, match.carts[0].z - match.carts[1].z) < 2.4) touch = g.t - from;
            }
            check(`落後 ${lead} 公尺、偏 ${side} 公尺：${hit < 0 ? '鉤不到' : hit.toFixed(1)}、${touch < 0 ? '碰不到' : touch.toFixed(1)}`, hit > 0 && hit < 3.2 && touch > 0);
            out.push(`落後 ${lead} 偏 ${side}：${hit.toFixed(1)} 秒鉤得到、${touch.toFixed(1)} 秒撞上`);
        }
        return out.join('；');
    },

    左右鍵把鉤子丟向左前右前的隊友() {
        const at = (far: number, side: number, v = TUNE.maxSpeed) => { const g = new Stage(3); g.put([FLAT - 46, 0], [FLAT - 46 + far, side], [FLAT + 20, 9]); return v ? g.speed(0, v).speed(1, v) : g; };
        const toss = (g: Stage, dir: number, seconds = 0.5) => { g.step((i) => ({ y: 1, punch: i ? 0 : dir, pull: !i })); g.run(seconds, (i) => ({ y: 1, pull: !i })); return g.match.grapple.front(0); };
        for (const side of [-3, 3]) {
            const dir = Math.sign(side), right = at(10, side), wrong = at(10, side);
            check(`兩台都全速、前後差 10 公尺、偏 ${side} 公尺：按對邊就鉤住`, right.match.grapple.aim(0, dir) === 1 && toss(right, dir) === 1 && right.count(Fx.HOOK) === 1);
            check('按錯邊不會跨到另一側吸過去', wrong.match.grapple.aim(0, -dir) === -1 && toss(wrong, -dir) === -1 && wrong.count(Fx.MISS) === 1);
        }
        for (const dir of [-1, 1]) check('正前方兩個鍵都可以', toss(at(8, 0), dir) === 1);
        for (const [name, far, side] of [['純並排', 0, 2.6], ['在後面', -7, 2], ['太遠', 15.5, 2]] as const) for (const dir of [-1, 1]) check(`${name}的鉤不到`, toss(at(far, side), dir) === -1);
        // 兩條礦道隔著岩柱，不在同一條路上
        const lane = TRIAL.segments[2].s + 152, split = onTrial([lane - 5, -4.4], [lane, 4.4]);
        check(`隔著岩柱的鉤不到（${Math.hypot(split.match.carts[0].x - split.match.carts[1].x, split.match.carts[0].z - split.match.carts[1].z).toFixed(1)} 公尺）`, [-1, 1].every((dir) => split.match.grapple.aim(0, dir) === -1));
        // 鉤子飛到一半就放開：不會鉤上去；一直按著也不會自動再丟
        const quick = at(10, -3);
        quick.step((i) => ({ punch: i ? 0 : -1, pull: !i })).run(0.6);
        check('點一下就放開不會鉤上去', quick.count(Fx.HOOK) === 0 && !quick.match.grapple.busy(0));
        const lazy = at(15.5, -3, 0);
        lazy.step((i) => ({ punch: i ? 0 : -1, pull: !i })).run(3, (i) => ({ pull: !i, y: i ? 0 : 0.4 }));
        check('撲空之後一直按著不會自己再丟', lazy.count(Fx.THROW) === 1);
    },

    按著就連著放開平順解開() {
        const g = new Stage(3), { match } = g, { grapple, carts } = match, [a, b] = carts;
        g.put([FLAT - 46, 0], [FLAT - 37, -2.6], [FLAT - 90, 0]).speed(0, 14).speed(1, 14);
        g.step((i) => ({ y: 1, punch: i ? 0 : -1, pull: !i }));
        g.until('鉤住', () => grapple.front(0) === 1, 0.5, (i) => ({ y: 1, pull: !i }));
        g.run(1.5, (i) => ({ y: i ? 1 : 0.8, pull: !i }));
        check('按著就一直連著', grapple.front(0) === 1 && grapple.pull(0) < Pull.LIMIT);
        g.step((i) => ({ y: 1, pull: !i, punch: i ? 0 : 1 })).run(0.3, (i) => ({ y: 1, pull: !i }));
        check('連著的時候按另一邊不會搶', grapple.front(0) === 1 && grapple.lines[0].dir === -1);
        let jump = 0, was = [a.vx, a.vz, b.vx, b.vz];
        g.run(0.5, () => { const now = [a.vx, a.vz, b.vx, b.vz]; jump = Math.max(jump, ...now.map((v, k) => Math.abs(v - was[k]))); was = now; return { y: 0.8 }; });
        check(`放開就解開，速度沒有突然改變（一步最多變 ${jump.toFixed(2)} m/s）`, !grapple.busy(0) && g.count(Fx.UNHOOK) === 1 && jump < 0.6 && a.bounced + b.bounced === 0 && g.count(Fx.SNAPPED) === 0);
        check('剛被鉤過的人不能馬上反過來鉤', grapple.lines[1].ban === 1 && grapple.lines[1].shy > 0);
    },

    繩子要連續拉過頭才會斷() {
        const pin = () => { const g = new Stage(3), { match } = g; g.put([FLAT - 46, 0], [FLAT - 38, 0], [FLAT + 20, 9]); g.step((i) => ({ punch: i ? 0 : 1, pull: !i })); g.until('鉤住', () => match.grapple.front(0) === 1, 0.5, (i) => ({ pull: !i })); return g; };
        /** 每一步都把前車擺在車頭到車尾剛好 far 公尺的地方 */
        const hold = (g: Stage, far: number, seconds: number, pull = true) => { const { match } = g; for (let n = Math.round(seconds / DT); n > 0 && (match.grapple.busy(0) || !pull); n--) { for (const i of [0, 1]) { const p = match.course.path.place(FLAT - 46 + i * (far + 2.15), 0, 0); Object.assign(match.carts[i], { x: p.x, y: p.y, z: p.z, vx: 0, vz: 0 }); } g.step((i) => ({ pull: pull && !i })); } return match.grapple.front(0) === 1; };
        check('拉到 12 公尺不會自己斷', hold(pin(), 12, 5));
        const twice = pin();
        check('超過 14 公尺 1 秒、縮回 13 公尺、再超過 1 秒，都不會斷', hold(twice, 14.4, 1) && hold(twice, 13, 0.3) && hold(twice, 14.4, 1) && twice.count(Fx.SNAPPED) === 0);
        const g = pin(), from = g.t;
        hold(g, 14.4, 3);
        const took = g.t - from, [a, b] = g.match.carts, { fx, fz } = g.match.spots[0], back = [a, b].map((c) => c.vx * fx + c.vz * fz);
        check(`連續超過 ${took.toFixed(2)} 秒就斷，兩頭各彈開 ${back.map((v) => v.toFixed(1)).join('、')}`, Math.abs(took - TUNE.lineTime) < 0.05 && g.count(Fx.SNAPPED) === 1 && back[0] < -1 && back[1] > 1 && back.every((v) => Math.abs(v) <= TUNE.lineSnap + 0.1));
        const soft = pin();
        hold(soft, 14.4, 1);
        hold(soft, 14.4, 0.4, false);
        check('快斷的時候放手會平順解開，不會彈', soft.count(Fx.SNAPPED) === 0 && soft.count(Fx.UNHOOK) === 1 && soft.match.carts.every((c) => c.speed < 0.3));
        return `${took.toFixed(2)} 秒`;
    },

    一台車可以被兩個人拖成Y字() {
        const hooked = (g: Stage) => g.match.grapple.lines.map((l, i) => (l.on ? `${i}→${l.to - 1}` : '')).filter(Boolean).join(' ');
        const g = new Stage(4), { match } = g, { grapple } = match;
        g.put([FLAT - 30, 0], [FLAT - 37, -3], [FLAT - 37, 3], [FLAT - 41, 0]);
        g.step((i) => ({ punch: i === 1 ? 1 : i === 2 ? -1 : 0, pull: i === 1 || i === 2 })).run(0.4, (i) => ({ pull: i === 1 || i === 2 }));
        check(`兩台鉤住同一台（${hooked(g)}）`, hooked(g) === '1→0 2→0' && grapple.lines[1].slot === 1 && grapple.lines[2].slot === 2);
        for (const dir of [-1, 1]) check('滿了就鉤不到，也不會改鉤旁邊的人', grapple.aim(3, dir) !== 0);
        // 三個人同時搶兩個空鉤：座位在前的兩位鉤到，大家算出來都一樣
        const rush = new Stage(4);
        rush.put([FLAT - 30, 0], [FLAT - 38, -4], [FLAT - 38, 4], [FLAT - 38, 0]);
        rush.step((i) => ({ punch: i === 2 ? -1 : i ? 1 : 0, pull: i > 0 })).run(0.5, (i) => ({ pull: i > 0 }));
        check(`同時搶也只有兩條（${hooked(rush)}）`, rush.match.grapple.rears(0).length === 2 && rush.count(Fx.HOOK) === 2 && rush.count(Fx.MISS) === 1);
        // 拖車的力量是兩條加起來，但有上限
        const speed = (tied: number) => { const h = new Stage(4); h.put([FLAT - 44, 0], [FLAT - 51, -3], [FLAT - 51, 3], [FLAT - 70, 0]); h.step((i) => ({ punch: i === 1 ? 1 : i === 2 ? -1 : 0, pull: i > 0 && i <= tied })); h.run(1.4, (i) => (i ? { pull: i <= tied, brake: i <= tied } : { y: 1 })); return h.match.carts[0].speed; };
        const pace = [0, 1, 2].map(speed);
        check(`後面的人踩煞車，前車就開不快：${pace.map((v) => v.toFixed(1)).join('、')}`, pace[1] < pace[0] * 0.8 && pace[2] < pace[1] - 1);
        return `沒人拉、一條、兩條：${pace.map((v) => v.toFixed(1)).join('、')} m/s`;
    },

    六台車接成樹狀各放各的() {
        const g = new Stage(6), { match } = g, { grapple } = match, held = new Set<number>();
        // 0 在最前面；1、2 鉤 0；3、4 鉤 1；5 鉤 2
        const spots: [number, number][] = [[FLAT - 18, 0], [FLAT - 26, -4], [FLAT - 26, 4], [FLAT - 34, -7], [FLAT - 34, -1.4], [FLAT - 34, 6]], turn: [number, number][][] = [[[1, 1], [2, -1]], [[3, 1], [4, -1], [5, -1]]];
        g.put(...spots);
        for (const wave of turn) {
            for (const [i] of wave) held.add(i);
            g.step((i) => ({ punch: wave.find(([k]) => k === i)?.[1] ?? 0, pull: held.has(i), brake: true })).run(0.4, (i) => ({ pull: held.has(i), brake: true }));
        }
        const links = () => range(6).map((i) => grapple.front(i)).join();
        check(`一個拖兩個（${links()}）`, links() === '-1,0,0,1,1,2');
        for (const dir of [-1, 1]) check('鉤不成一圈', [3, 4, 5].every((j) => grapple.aim(0, dir) !== j));
        held.delete(1);
        g.run(0.4, (i) => ({ pull: held.has(i), brake: true }));
        check(`中間的人放手，只斷自己丟的那一條（${links()}）`, links() === '-1,-1,0,1,1,2');
        g.step((i) => ({ act: i === 1, pull: held.has(i), brake: true })).run(0.3, (i) => ({ pull: held.has(i), brake: true }));
        check(`被鉤的人按一下空白鍵，拉著自己的全部解開（${links()}）`, links() === '-1,-1,0,-1,-1,2' && g.count(Fx.UNHOOK) === 3);
        // 排成一列，前面三台想反過來鉤最後一台：會繞成一圈的都鉤不到
        const ring = new Stage(3), q = ring.match.grapple;
        ring.put([FLAT - 30, 0], [FLAT - 37, 0], [FLAT - 44, 0]);
        ring.step((i) => ({ punch: i ? 1 : 0, pull: i > 0 })).run(0.4, (i) => ({ pull: i > 0 }));
        check('三台一列', q.front(1) === 0 && q.front(2) === 1);
        ring.match.put(0, FLAT - 52, 0);
        check('最前面的人掉頭到最後面，也鉤不成一圈', [-1, 1].every((dir) => q.aim(0, dir) === -1));
    },

    後面的人踩煞車拉得住快滑出去的前車() {
        const s = spot('雙線下坡與窄橋', 156), out: string[] = [];
        /** 0 往左滑、方向打回來；1 在他後面 5 公尺踩著煞車 */
        const slide = (v: number, rope: boolean) => {
            const g = new Stage(3), { match } = g;
            g.put([s, 0], [s - 7.5, 0.4], [s - 30, 0]);
            if (rope) { g.step((i) => ({ punch: i === 1 ? -1 : 0, pull: i === 1, brake: true })); g.until('鉤住', () => match.grapple.front(1) === 0, 0.5, (i) => ({ pull: i === 1, brake: true })); }
            g.speed(0, 6).nudge(0, -v);
            const from = g.t;
            g.run(3, (i, t) => ({ pull: i === 1 && rope, brake: i > 0, x: !i && t - from < 0.6 ? 0.8 : 0 }));
            return g;
        };
        const lost = slide(6, false), saved = slide(6, true);
        check('沒有繩子就掉下去', lost.count(Fx.PLUNGE) === 1);
        check(`鉤著又踩煞車，前車沒有掉（${saved.where()}）`, saved.count(Fx.PLUNGE) + saved.count(Fx.HANG) === 0);
        // 真的滑出去了：主動抓鉤交給救援接手，掛在崖邊、由鉤著他的人拉回來
        const fall = slide(9, true), { grapple, crew } = fall.match;
        check(`滑出去的掛在崖邊，由鉤著他的人拉（${fall.log.map((e) => Fx[e.type]).join(' ')}）`, fall.count(Fx.HANG) === 1 && fall.log.find((e) => e.type === Fx.HANG)!.t > 0 && fall.count(Fx.SAVED) === 1 && fall.count(Fx.PLUNGE) === 0);
        check('接手之後沒有留下繩子', grapple.lines.every((l) => !l.on && !l.fly) && crew.men[1].saved === 1);
        out.push('鉤著就沒掉');
        return out.join('');
    },

    繩子不會留在不該有的地方() {
        const tied = () => { const g = new Stage(4), { match } = g; g.put([FLAT - 30, 0], [FLAT - 37, 0], [FLAT - 44, 0], [FLAT - 52, 4]); g.step((i) => ({ punch: i === 1 || i === 2 ? 1 : 0, pull: i === 1 || i === 2 })); g.until('接成一列', () => match.grapple.front(1) === 0 && match.grapple.front(2) === 1, 0.6, (i) => ({ pull: i > 0 })); return g; };
        const gone = (g: Stage, who: number) => { g.run(0.1, (i) => ({ pull: i > 0 })); return !g.match.grapple.busy(who) && !g.match.grapple.rears(who).length; };
        const cases: [string, (g: Stage) => void, number][] = [
            ['車壞了', (g) => g.match.crew.wreck(1, 20), 1], ['離開', (g) => g.match.leave(1), 1], ['車鉤接上來', (g) => g.match.hooks.attach(3, 1), 1],
            ['重新擺位置', (g) => g.match.place(range(4).map((k) => ({ s: FLAT - k * 6, d: 0 })), g.match.shared, g.match.mine.done), 1],
        ];
        for (const [name, act, who] of cases) { const g = tied(); act(g); check(`${name}就收掉`, gone(g, who)); g.run(2, (i) => ({ pull: i > 0 })); check(`${name}之後一直按著也不會自己再丟`, g.count(Fx.THROW) === 2); }
        const w = atWinch(4);
        w.step((i) => ({ punch: i ? 1 : 0, pull: true })).run(0.5, () => ({ pull: true }));
        check('在工作位上不能丟', w.count(Fx.THROW) === 0);
        const g = tied(), snap = new Float32Array(g.match.size), copy = new Match(ROUTE);
        g.match.save(snap);
        copy.load(snap);
        check('重新連線的人看到同樣的繩子', copy.grapple.front(1) === 0 && copy.grapple.front(2) === 1 && copy.grapple.lines[2].slot === g.match.grapple.lines[2].slot);
    },

    超載會過熱() {
        const g = new Stage(2), { match } = g;
        g.put([FLAT - 46, 0], [FLAT - 80, 0]).speed(0, 12);
        const from = g.t;
        g.until('滿熱暴衝', () => g.count(Fx.SURGE) === 1, 3, (i) => (i ? {} : { y: 1, turbo: true }));
        check(`連續兩秒（${(g.t - from).toFixed(2)}）`, Math.abs(g.t - from - TUNE.heatTime) < 0.1 && match.carts[0].speed > TUNE.maxSpeed + 1);
        g.until('熄火', () => match.carts[0].stall > 0, 1, (i) => (i ? {} : { y: 1, turbo: true }));
        const { speed } = match.carts[0];
        g.run(0.8, (i) => (i ? {} : { y: 1, turbo: true }));
        check('熄火時沒有動力', match.carts[0].speed < speed - 1);
        const cool = new Stage(2);
        cool.put([FLAT - 46, 0], [FLAT - 80, 0]).speed(0, 12);
        cool.run(1.2, (i) => (i ? {} : { y: 1, turbo: true }));
        cool.run(2, (i) => (i ? {} : { y: 1 }));
        check('提早放開就不會熄火', cool.count(Fx.SURGE) === 0 && cool.match.carts[0].heat < 0.05);
    },

    車鉤() {
        const hook = () => { const g = new Stage(3); g.put([FLAT - 40, 0], [FLAT - 45.5, 0], [FLAT - 80, 0]); g.match.hooks.attach(1, 0); g.run(0.3); check('扣上了', g.match.hooks.front(1) === 0 && g.match.hooks.rear(0) === 1); return g; };
        const a = hook();
        a.run(1.6, (i) => ({ y: i === 0 ? 0.6 : 0 }));
        check(`前車把後車帶起來（${a.match.carts[1].speed.toFixed(1)}）`, a.match.carts[1].speed > 3 && a.match.hooks.ropes[1].on);
        a.step((i) => ({ act: i === 1 })).run(0.3);
        check('再按一次就解開', a.count(Fx.UNHOOK) === 1 && !a.match.hooks.ropes[1].on);
        const b = hook();
        b.speed(0, 17).until('猛然拉開就會繃斷', () => b.count(Fx.SNAPPED) === 1, 2, (i) => (i === 0 ? { y: 1 } : { brake: true }));
        const c = hook(), edge = c.match.hooks.rear(0);
        c.match.put(1, FLAT - 45, 0);
        c.match.leave(1);
        check('離開就收起來', edge === 1 && c.match.hooks.ropes.every((r) => !r.on));
    },

    接力加速門() {
        const g = new Stage(2), { match } = g, door = ROUTE.blocks.find((b) => b.look === Prop.FLAP && b.s > spot('撞破冰牆'))!;
        g.put([door.s - 16, 0], [door.s - 27, 0]);
        let first = 99, second = 0;
        g.run(4, (i) => {
            if (match.spots[0].s > door.s - 1.5 && match.spots[0].s < door.s + 1.5) first = Math.min(first, match.carts[0].speed);
            second = Math.max(second, match.spots[1].s < door.s + 13 ? match.carts[1].speed : 0);
            return { y: 1 };
        });
        check(`前車撞開會慢下來（${first.toFixed(1)}），後車直接加速（${second.toFixed(1)}）`, g.count(Fx.FLAP) >= 1 && first < 9 && second > 15);
        check('過一下就關上', g.run(4, () => ({ brake: true })).match.course.blocks(door));
    },

    合力撞牆要湊滿人數() {
        const k = job('撞破冰牆'), wall = ROUTE.tasks[k].start, ram = (list: number[]) => {
            const g = new Stage(4), { match } = g;
            g.match.place(range(4).map((i) => ({ s: wall - 12, d: i * 4 - 6 })), ROUTE.stops.filter((c) => c.s <= wall - 12).length - 1, k);
            g.run(0.3);
            check('四個人要三個', match.work.need === 3);
            g.run(2.4, (i) => (list.includes(i) ? { y: match.carts[i].bounced > 0 ? 0 : 1 } : { brake: true }));
            return g;
        };
        check('一個人撞再多次都只算一下', ram([0]).run(3, (i, t) => (i ? {} : { y: t % 1.6 < 0.8 ? 1 : -1 })).match.mine.done === k);
        const two = ram([0, 1]);
        check('兩個人不夠', two.match.mine.done === k && two.match.work.state.rows === 2);
        two.run(TUNE.ramTime, () => ({ brake: true }));
        check('太久沒湊滿就重新算', two.match.work.state.rows === 0);
        const g = ram([0, 1, 3]);
        check('三個人就垮了', g.match.mine.done === k + 1 && g.count(Fx.BREAK) === 1);
    },

    安全繩把大家串在一起() {
        const k = job('生命繩'), task = ROUTE.tasks[k], g = new Stage(4), { match } = g;
        match.place(range(4).map((i) => ({ s: task.start - 6 - (i >> 1) * 5, d: i % 2 ? 2 : -2 })), ROUTE.stops.filter((c) => c.s <= task.start - 12).length - 1, k);
        g.until('停好就扣上', () => match.work.tied, 3);
        g.run(5, (i) => (i === 0 ? { y: 1 } : { brake: true }));
        const line = range(4).sort((a, b) => match.spots[b].s - match.spots[a].s), gap = Math.max(...range(3).map((k) => Math.hypot(match.carts[line[k]].x - match.carts[line[k + 1]].x, match.carts[line[k]].z - match.carts[line[k + 1]].z)));
        check(`前後兩台最多隔 ${gap.toFixed(1)} 公尺`, gap < TUNE.tieLength + 5);
        g.until('一起走完', () => match.mine.done === k + 1, 120, (i) => g.think(i));
        check('掉下去的人自動有人拉', g.count(Fx.HANG) === g.count(Fx.GRAB) || g.count(Fx.HANG) === 0);
        check('走完就解開', match.tie.knots.every((k) => !Object.values(k).some(Boolean)));
    },

    隊友飛出去會把我往外拖() {
        const yanks = (g: Stage) => g.log.filter((e) => e.type === Fx.YANK), said: string[] = [];
        /** 前面的人在橋邊被撞飛，我停在他後面 3 公尺、離橋邊 edge 公尺；hands 是掛上之後的操作 */
        const pull = (v: number, edge: number, hands: Hands = () => ({})) => {
            const g = fling(onRope([20, 0.05], [17, edge]), 0, v, () => ({})), { match } = g, from = g.t, d0 = match.spots[1].d;
            let most = 0;
            g.run(4, (i, t) => { most = Math.max(most, match.spots[1].d - d0); return i ? hands(i, t - from) : { brake: true }; });
            return { g, most, first: yanks(g)[0]?.p ?? 0, when: (yanks(g)[0]?.t ?? 0) - from, fell: g.log.some((e) => e.type === Fx.HANG && e.a === 1), saved: g.count(Fx.SAVED) > 0 };
        };
        const speeds = [1.5, 6, 12].map((v) => pull(v, 3.4));
        said.push(`第一下 ${speeds.map((q) => q.first.toFixed(1)).join('、')} m/s，拖了 ${speeds.map((q) => q.most.toFixed(1)).join('、')} 公尺`);
        check(`飛得越快扯得越兇（${said}）`, speeds[0].first < 1.3 && speeds[1].first > speeds[0].first * 1.4 && speeds[2].first > speeds[1].first * 1.6 && speeds[0].most < speeds[1].most && speeds[1].most < speeds[2].most);
        check('站在橋中央不會被拖下去，朋友也救得回來', speeds.every((q) => !q.fell && q.saved));
        check('每次掉下去只扯一下', speeds.every((q) => yanks(q.g).length === 1));
        check('離橋邊 2 公尺會被拖過去，但拉得回來', !pull(6, 2).fell);
        for (const edge of [0.5, 1]) check(`離橋邊 ${edge} 公尺、什麼都不做，會跟著掉下去`, pull(6, edge).fell);
        for (const late of [0, 0.3, 0.5]) check(`離橋邊 1 公尺，${late} 秒後踩煞車救得回來`, ((q) => !q.fell && q.saved)(pull(6, 1, (_i, t) => ({ brake: t >= late }))));
        const [soon, last] = [0.2, 0.03].map((early) => pull(6, 3.4, (_i, t) => ({ brake: t >= speeds[1].when - early })).first / speeds[1].first);
        check(`煞車要早一個前搖踩住才頂得住那一下，最後一刻才踩的不算（剩 ${soon.toFixed(2)}、${last.toFixed(2)} 倍）`, Math.abs(soon - 1 + TUNE.tieBrake) < 0.1 && last > 0.8);
        check('太晚踩就來不及', pull(6, 1, (_i, t) => ({ brake: t >= 1 })).fell);
        check('馬上往橋中央開也救得回來', !pull(6, 1, (_i, t) => (t < 0.6 ? { x: -1 } : { brake: true })).fell);
        return said.join('');
    },

    中間的人掉下去兩邊一起撐() {
        const alone = fling(onRope([20, 0.05], [15, 3.4]), 0, 6).run(0.6, () => ({})), g = fling(onRope([25, 3.4], [20, 0.05], [15, 3.4]), 1, 6, () => ({})), { match } = g, one = alone.log.find((e) => e.type === Fx.YANK)!;
        g.run(0.6);
        const both = g.log.filter((e) => e.type === Fx.YANK);
        check(`前後兩個人各被扯一下（${both.map((e) => `${e.b}:${e.p.toFixed(1)}`)}）`, both.length === 2 && both[0].b !== both[1].b);
        check(`一個人撐比較重（${one.p.toFixed(1)}）`, both.every((e) => e.p < one.p * 0.75));
        check('兩個人都算在拉，踩煞車不會翻', match.carts[0].braced && match.carts[2].braced && match.crew.holding(0) === 1 && match.crew.holding(2) === 1);
        g.until('拉上來', () => match.carts[1].role === Role.DRIVE, 4, () => ({ brake: true }));
        check('只掉了一個人', g.count(Fx.HANG) === 1 && match.team.resets === 0);
    },

    尾車掉下去不會全隊一起掉() {
        const cars = range(6).map((i): [number, number] => [32 - i * 5, i === 5 ? 0.05 : 1]), late = (wait: number) => {
            const g = fling(onRope(...cars), 5, 9, () => ({})), from = g.t;
            g.run(6, (_i, t) => ({ brake: t - from > wait }));
            return { falls: g.count(Fx.HANG), wipes: g.match.team.resets, back: g.match.carts.every((c) => c.role === Role.DRIVE), g };
        };
        const quick = late(0.3), slow = late(1.2);
        check(`大家 0.3 秒內踩煞車就只掉一個（${quick.falls}）`, quick.falls === 1 && quick.back);
        check(`慢了會連著掉（${slow.falls}），後來踩住的人還是救得回來（${slow.g.where()}）`, slow.falls > 1 && slow.falls < 6 && slow.wipes === 0 && slow.back);
        return `太晚踩煞車掉了 ${slow.falls} 個，全部救回`;
    },

    安全繩的順序超車也不變() {
        const g = onRope([24, 3.4], [18, 3.4], [12, 3.4]), { match } = g, { tie } = match;
        check('照扣上時的前後', tie.line(0).join() === '0,1,2');
        match.put(2, ROUTE.tasks[match.mine.done].start + 28, -1.6);
        g.run(0.2, () => ({ brake: true }));
        check('超車之後還是一樣', tie.line(0).join() === '0,1,2' && match.spots[2].s > match.spots[0].s);
        fling(g, 2, 10);
        g.run(0.2, () => ({ brake: true }));
        check('最後一位掉下去，扯的是繩子上相鄰的人', g.log.some((e) => e.type === Fx.YANK && e.b === 1) && !g.log.some((e) => e.type === Fx.YANK && e.b === 0));
        match.leave(1);
        check('有人離開就全部解開', !match.work.tied && tie.knots.every((k) => !Object.values(k).some(Boolean)));
    },

    短繩兩台一組不用停() {
        const at = LEASH.from - 14, g = onTrial([at, 0], [at - 5, -2], [at - 14, 2], [at - 19, -1]), { match } = g, slow = range(4).map(() => 99);
        g.until('四個人都過完彎橋', () => match.roster.every((i) => match.spots[i].s > LEASH.end + 20), 30, (i) => {
            const { s } = match.spots[i];
            if (s > LEASH.from && s < LEASH.end) slow[i] = Math.min(slow[i], match.carts[i].speed);
            return g.think(i);
        });
        const tied = g.log.filter((e) => e.type === Fx.LEASH);
        check(`前兩台一組、後兩台一組（${tied.map((e) => `${e.a}→${e.b}`)}）`, tied.length === 2 && tied.every((e) => e.p === 2) && [tied[0].a, tied[0].b].sort().join() === '0,1' && [tied[1].a, tied[1].b].sort().join() === '2,3');
        check(`不用停下來（最慢 ${Math.min(...slow).toFixed(1)} m/s）`, slow.every((v) => v > 4));
        check('過了終點自動解開', g.count(Fx.FREED) === 2 && match.tie.knots.every((k) => !Object.values(k).some(Boolean)));
        return `最慢 ${Math.min(...slow).toFixed(1)} m/s`;
    },

    短繩剩三個人就三台一組() {
        const at = LEASH.from + 14, three = onTrial([at, 0], [at - 6, 2], [LEASH.from - 60, 0]), still = () => ({ brake: true });
        three.run(1.5, still);
        check('第三個人還沒來，先等他', !three.match.tie.lines.length);
        three.until('三個人扣在一起', () => ropes(three) === '012', 12, (i) => (i === 2 ? three.think(2) : still()));
        const five = onTrial([at, 0], [at - 4, 3], [at - 5, -3], [at - 9, 0], [at - 12, 3]).run(1, still);
        check(`五個人是兩台加三台（${ropes(five)}）`, ropes(five) === '01 234');
        const six = onTrial([at, 0], [at - 4, 3], [at - 5, -3], [at - 9, 0], [at - 12, 3], [at - 13, -3]).run(1, still);
        check(`六個人是三組（${ropes(six)}）`, ropes(six) === '01 23 45');
        const late = onTrial([at, 0], [at - 6, 2], [LEASH.from - 60, 0]).run(TUNE.leashWait + 1, still);
        check('等太久就兩個人先走', ropes(late) === '01');
        late.until('最後那個人自己過橋', () => late.match.roster.every((i) => late.match.spots[i].s > LEASH.end + 4), 30, (i) => late.think(i));
    },

    短繩的門只讓扣上的人過() {
        const at = LEASH.start - 12, go = { y: 1 }, g = onTrial([at, 0], [LEASH.from - 60, 0]), { match } = g;
        g.run(3, (i) => (i ? { brake: true } : go));
        check(`隊友還沒來，開不過去（${g.where()}）`, match.spots[0].s < LEASH.start && match.carts[0].hasCart);
        g.run(TUNE.leashWait, (i) => (i ? { brake: true } : go));
        check('等不到隊友，可以自己先走', match.spots[0].s > LEASH.start && !match.tie.lines.length);
        const pair = onTrial([at, 0], [at - 5, 0]);
        pair.run(2.5, () => go);
        check('扣上就直接過去', pair.match.spots[0].s > LEASH.start + 4 && ropes(pair) === '01');
        const alone = onTrial([at, 0]);
        alone.run(2.5, () => go);
        check('只有一個人就不用等', alone.match.spots[0].s > LEASH.start + 4);
        const host = onTrial([at, 0], [at - 3, 0]);
        host.match.crew.wreck(1, 20);
        host.until('隊友坐到頭上', () => host.match.carts[1].role === Role.RIDE, 3, () => ({ brake: true })); 
        host.run(2.5, (i) => (i ? {} : go));
        check('隊友坐在頭上也不用等', host.match.spots[0].s > LEASH.start + 4 && !host.match.tie.lines.length);
    },

    短繩只扯同一組的人() {
        const at = LEASH.start - 4, g = onTrial([at, 0], [at - 4, 0], [at - 9, 0], [at - 13, 0]), { match } = g;
        g.run(0.6, () => ({ brake: true }));
        check(`兩組（${ropes(g)}）`, ropes(g) === '01 23');
        match.put(0, LEASH.start + 5, 3.65);
        match.put(1, LEASH.start + 1, 0);
        match.put(2, LEASH.start - 4, 0);
        match.put(3, LEASH.start - 8, 0);
        fling(g, 0, 6).run(0.1, () => ({ brake: true }));
        check('後面那一台自動拉住', match.crew.men[0].puller === 1 && match.crew.holding(1) === 0 && match.crew.holding(2) < 0);
        g.until('拉上來', () => match.carts[0].role === Role.DRIVE, 4, () => ({ brake: true }));
        const yanks = g.log.filter((e) => e.type === Fx.YANK);
        check(`只扯到自己那一組（${yanks.map((e) => e.b)}）`, yanks.length === 1 && yanks[0].b === 1 && ropes(g) === '01 23' && match.carts[0].hasCart);
        match.crew.wreck(0, 20);
        g.until('車沒了就不再綁著', () => ropes(g) === '23', 3, () => ({ brake: true }));
        match.leave(3);
        g.run(0.1, () => ({ brake: true }));
        check('隊友離開，自己一個人就解開', !match.tie.lines.length && !match.tie.on(2));
    },

    護網把車彈回路上() {
        const net = TRIAL.nets.find((n) => n.from >= LEASH.start)!, still = () => ({ brake: true }), back = (list: [number, number][], who: number[]) => {
            const g = onTrial(...list), { match } = g;
            g.until('都掉下去', () => who.every((i) => match.carts[i].role === Role.HANG), 4, still);
            const took = g.until('都彈回來', () => who.every((i) => match.carts[i].role === Role.DRIVE), 14, still);
            check(`車都還在，沒有全隊重來（${g.where()}）`, match.roster.every((i) => match.carts[i].hasCart) && !match.team.resets && g.count(Fx.NET) === who.length && g.count(Fx.DROP) === 0);
            g.run(1.5, still);
            check('彈回來就站得住', match.roster.every((i) => match.carts[i].grounded && match.carts[i].role === Role.DRIVE));
            return took;
        }, mid = (net.from + net.to) / 2;
        const one = back([[mid, 4.6]], [0]), both = back([[mid, 4.6], [mid + 6, -4.6]], [0, 1]), far = back([[mid, 4.6], [mid + 40, 0]], [0]);
        const old = new Stage(2), { match } = old, q = ROUTE.nets[0];
        old.put([NET + 2, 7.4], [q.to + 60, 0]);
        old.until('掉在練習拉人的網子上', () => match.carts[0].role === Role.HANG, 4, still);
        const wait = old.until('隊友一直沒來拉', () => match.carts[0].role === Role.DRIVE, TUNE.netTime + 2, still);
        check(`原本的網子先留時間給隊友練習拉人（${wait.toFixed(1)} 秒），之後也彈回來`, wait > TUNE.netTime - 0.5 && match.carts[0].hasCart);
        return `等 ${one.toFixed(1)}、${both.toFixed(1)}、${far.toFixed(1)} 秒`;
    },

    雙鑼要兩個人各拉一邊才開() {
        const { s, group } = TRIAL.gongs[0], stop = TRIAL.stops.findIndex((q) => q.name === '雙鑼開門'), place = (n: number) => onTrial(...([[s - 11, -6.2], [s - 11, 6.2], [s - 20, 0], [s - 24, 2]] as [number, number][]).slice(0, n));
        const pull = (g: Stage, dirs: number[], seconds: number) => { g.step((i) => ({ punch: dirs[i] ?? 0, pull: !!dirs[i] })); return g.run(seconds, (i) => ({ pull: !!dirs[i], y: dirs[i] ? -0.5 : 0 })); };
        const alone = place(2);
        for (let k = 0; k < 8; k++) pull(alone, [k % 2 ? 1 : -1], 0.6).run(0.6);
        check('一個人左右連按開不了', !alone.match.course.live[group] && !alone.match.gongs[0].lights.open);
        const one = place(2);
        pull(one, [-1], 1.5);
        check(`只拉一邊，那一邊搖晃發亮，另一邊暗著（${JSON.stringify(one.match.gongs[0].lights)}）`, one.match.gongs[0].lights.left > 0 && !one.match.gongs[0].lights.right && one.count(Fx.GONG) === 1 && !one.match.course.live[group]);
        one.run(0.4);
        check('放手就暗掉，可以重試', !one.match.gongs[0].lights.left && !one.match.grapple.busy(0));
        const g = place(2), { match } = g;
        pull(g, [-1, 1], 0.3);
        const snap = new Float32Array(match.size), copy = new Match(TRIAL);
        match.save(snap);
        copy.load(snap);
        for (let k = 0; k < 90; k++) copy.step(range(SEATS).map((i) => ({ ...IDLE, pull: i < 2, y: i < 2 ? -0.5 : 0 })));
        g.until('兩人同時拉緊就開門', () => match.course.live[group], 2, (i) => ({ pull: i < 2, y: i < 2 ? -0.5 : 0 }));
        const open = g.log.filter((e) => e.type === Fx.GONG && !e.p);
        check('記得是哪兩位開的', open.length === 1 && open[0].a === 0 && open[0].b === 1);
        g.run(0.2, () => ({ pull: true }));
        check('開門之後繩子自己收掉', match.grapple.lines.every((l) => !l.on && !l.fly));
        check('拉到一半重新連線的人也看到門開', copy.course.live[group]);
        // 途中有人離開：門沒開，補位的人再拉一次就好
        const swap = place(3);
        pull(swap, [-1, 0, 0], 0.8);
        swap.match.leave(0);
        swap.run(0.3);
        check('拉著的人離開，那一邊就暗掉', !swap.match.gongs[0].lights.left && !swap.match.course.live[group]);
        swap.match.put(2, s - 11, -6.2);
        swap.run(0.3);
        pull(swap, [0, 1, -1], 0.4);
        swap.until('補位的人拉得開', () => swap.match.course.live[group], 2, (i) => ({ pull: i > 0, y: i ? -0.5 : 0 }));
        match.begin([0, 1], stop);
        check('從雙鑼存點開始能重玩', !match.gongs[0].lights.open && !match.course.live[group]);
        match.begin([0, 1], stop + 1);
        check('從下一站開始，身後的門保持開啟', match.gongs[0].lights.open && match.course.live[group]);
    },

    雙鑼單機留一邊給玩家拉() {
        for (let n = 2; n <= SEATS; n++) {
            const practice = new Practice(), { stops, gongs: [q] } = TRIAL;
            practice.route = 1;
            practice.start(n, stops.findIndex((p) => p.name === '雙鑼開門'));
            const { match } = practice, game = match.gongs[0];
            let took = 0;
            for (let k = 0; k < 1500 && !game.lights.open; k++) {
                const at = match.spots[0], c = match.carts[0], side = at.d > 0 ? 1 : -1, wait = k < 480, ds = q.s - 11 - at.s, dd = side * 6.2 - at.d, away = Math.hypot(ds, dd), near = away < 1.2 && c.speed < 1.5;
                practice.frame(0, DT, () => ({ ...IDLE, yaw: at.yaw, ...(wait || near ? {} : { x: dd / away * 0.5, y: ds / away * 0.5, brake: c.speed > Math.max(1, away) }), punch: !wait && near && match.grapple.ready(0) ? side : 0, pull: !wait && near }));
                if (wait) check(`${n} 人練習：玩家還沒動，門不會自己開`, !game.lights.open);
                took = k * DT;
            }
            check(`${n} 人練習拉得開（${match.roster.map((i) => `${match.spots[i].s.toFixed(0)}/${match.spots[i].d.toFixed(1)}`).join(' ')}，${JSON.stringify(game.lights)}，${took.toFixed(0)} 秒）`, game.lights.open);
        }
    },

    橋下開閘要一上一下() {
        const { name, lip, slope, from, gate, group, side } = TRIAL.wells[0], stop = TRIAL.stops.findIndex((q) => q.name === name), start = (...more: [number, number][]) => onTrial([slope - 1.2, 0], [slope - 6.4, 0], ...more);
        /** 橋上的第 i 位用煞車與前後，把吊著的人放到 deep 公尺深 */
        const hold = (g: Stage, i: number, deep: number): Partial<Drive> => { const off = g.match.wells[0].reach(i) - deep; return off > 0.3 ? { y: -Math.min(0.6, off) } : { brake: off > -0.3 }; };
        const lower = (g: Stage) => {
            g.step((i) => ({ punch: i === 1 ? 1 : 0, pull: i === 1 })).run(0.5, (i) => ({ pull: i === 1, brake: true }));
            check('後面的人鉤住前面的人', g.match.grapple.front(1) === 0);
            g.until('滑下井口就扣住', () => g.count(Fx.CLASPED), 4, (i) => i ? { pull: i === 1, brake: true } : { y: 0.5 });
            return g;
        };
        const g = lower(start()), { match } = g, [game] = match.wells, d = game.dips[0], shut = () => !match.course.live[group] && !game.open;
        g.run(2.5, (i) => i ? hold(g, 1, 5.5) : {});
        check(`吊在橋下 ${d.deep.toFixed(1)} 公尺，放開按鍵也不會掉`, match.carts[0].role === Role.DIP && Math.abs(d.deep - 5.5) < 0.6 && match.grapple.lines[1].lock);
        g.step((i) => ({ act: !i, ...(i ? hold(g, 1, 5.5) : {}) })).run(1, (i) => i ? hold(g, 1, 5.5) : {});
        check('還沒盪到旁邊，按了也沒有用；繩子解不開', shut() && match.grapple.front(1) === 0);
        let far = 0;
        g.run(4, (i) => { far = Math.max(far, d.x * side); return i ? hold(g, 1, 5.5) : { x: side }; });
        check(`一直往拉桿那邊按只盪到 ${far.toFixed(1)}，搆不到`, shut() && !game.handy(0) && far > 0.8);
        // 橋上的人往前、往後，他就下降、上升
        g.run(2, (i) => i ? hold(g, 1, 8) : {});
        const low = d.deep;
        g.run(3, (i) => i ? hold(g, 1, 3) : {});
        check(`靠近井口就放低（${low.toFixed(1)}），遠離就拉高（${d.deep.toFixed(1)}）`, low > 7.4 && d.deep < 3.6);
        g.run(2, (i) => i ? hold(g, 1, 5.5) : {});
        const snap = new Float32Array(match.size), copy = new Match(TRIAL), pump = (i: number, m: Match): Partial<Drive> => i ? i > 1 ? {} : hold({ match: m } as Stage, 1, 5.5) : { x: Math.sign(m.wells[0].dips[0].drift || -1), act: m.wells[0].handy(0) && m.carts[0].reach <= 0 };
        match.save(snap);
        copy.load(snap);
        for (let k = 0; k < 480 && !copy.wells[0].open; k++) copy.step(range(SEATS).map((i) => ({ ...IDLE, yaw: copy.spots[i].yaw, ...pump(i, copy) })));
        check('吊到一半重新連線的人，接著開得了', copy.wells[0].open);
        const took = g.until('左右盪過去按一下，門就開', () => !shut(), 8, (i) => pump(i, match));
        check('記得是誰拉的、誰吊著他', g.log.some((e) => e.type === Fx.LEVER && e.a === 0 && e.b === 1));
        const back = g.until('往後開就把他拉回橋上', () => g.count(Fx.SAVED), 6, (i) => i ? { y: -0.7 } : {});
        g.run(1.2);
        check('回到橋上，車還在，繩子也收掉了', match.carts[0].role === Role.DRIVE && match.carts[0].hasCart && match.carts[0].grounded && match.grapple.lines.every((l) => !l.on && !l.lock) && game.dips.every((q) => !q.mode) && match.spots[0].s < lip);
        check('門一直開著；還沒全員過門，不算通過', match.course.live[group] && match.shared === stop);
        match.restart();
        check('回存點重試，門還是開著', game.open && match.course.live[group]);
        match.begin([0, 1], stop);
        check('重玩這一站，門關回去', shut());
        match.begin([0, 1], stop + 1 > match.last ? match.last : stop + 1);
        check('從後面開始，門本來就開著', game.open);
        // 一個人、兩個人各站一邊、一直按著，都開不了
        const solo = start();
        solo.until('沒有人拉著就掉進護網', () => solo.count(Fx.NET), 5, (i) => i ? { brake: true } : { y: 0.5, act: true });
        solo.run(2.5, (i) => i ? { brake: true } : {});
        const c = solo.match.carts[0];
        check(`彈回井口前面（${solo.match.spots[0].s.toFixed(0)}），車還在，門沒開`, c.role === Role.DRIVE && c.hasCart && c.grounded && solo.match.spots[0].s > from - 4 && solo.match.spots[0].s < slope && !solo.match.wells[0].open);
        const sides = onTrial([gate - 3, -7], [gate - 3, 7]);
        sides.run(3, () => ({ act: true, brake: true }));
        check('站在門前兩側一直按，開不了', !sides.match.wells[0].open);
        return `開門 ${took.toFixed(1)} 秒、拉回 ${back.toFixed(1)} 秒`;
    },

    橋下開閘出了差錯() {
        const { lip, slope, from, name } = TRIAL.wells[0];
        const down = (...more: [number, number][]) => { const g = onTrial([slope - 1.2, 0], [slope - 6.4, 0], ...more); g.step((i) => ({ punch: i === 1 ? 1 : 0, pull: i === 1 })).run(0.5, (i) => ({ pull: i === 1, brake: true })); g.until('扣住', () => g.count(Fx.CLASPED), 4, (i) => i ? { brake: true, pull: i === 1 } : { y: 0.5 }); return g; };
        const home = (g: Stage, i: number) => g.match.carts[i].role === Role.DRIVE && g.match.carts[i].hasCart && g.match.carts[i].grounded && g.match.spots[i].s > from - 6 && g.match.spots[i].s < slope;
        const slack = (g: Stage) => g.match.grapple.lines.every((l) => !l.on && !l.lock) && g.match.wells[0].dips.every((d) => !d.mode && !d.deep && !d.x);
        // 橋上的人不踩煞車：慢慢被拖向井口，最後兩個人一起掉進護網
        const both = down();
        const slide = both.until('不踩煞車會一起滑下去', () => both.count(Fx.NET) > 1, 14);
        check(`有時間反應（${slide.toFixed(1)} 秒）`, slide > 2.5);
        both.run(3);
        check('兩個人都回到井口前面', home(both, 0) && home(both, 1) && slack(both));
        // 快滑下去了才踩煞車：停得住
        const late = down();
        late.run(1.2).run(2, () => ({ brake: true }));
        check(`晚一點踩煞車也停得住（離井口 ${(lip - late.match.spots[1].s).toFixed(1)}）`, late.match.carts[0].role === Role.DIP && late.match.carts[1].speed < 0.3);
        // 吊到一半有人離開
        const gone = down();
        gone.run(1.5, () => ({ brake: true }));
        gone.match.leave(1);
        gone.until('上面的人離線，下面的人掉進護網', () => gone.count(Fx.NET), 3);
        gone.run(3);
        check('自己回到橋上', home(gone, 0) && slack(gone));
        const left = down();
        left.run(1.5, () => ({ brake: true }));
        left.match.leave(0);
        left.run(0.5, (i) => i ? { y: -0.6 } : {});
        check('下面的人離線，上面的人馬上自由', slack(left) && left.match.carts[1].speed > 2);
        // 吊著的人不能被換人、搶走；第三個人幫忙拉會比較快
        const speed = (n: number) => { const g = down(...([[slope - 12, 0]] as [number, number][]).slice(0, n)); g.run(1.5, () => ({ brake: true })); if (n) { g.step((i) => ({ punch: i === 2 ? 1 : 0, pull: i > 0, brake: true })).run(0.5, () => ({ pull: true, brake: true })); check('第三個人鉤住第二個人，一起扣成生命繩', g.match.grapple.lines[2].lock); } return g.until('拉得回來', () => g.count(Fx.SAVED), 9, (i) => i ? { y: -0.8 } : {}); };
        const [one, two] = [speed(0), speed(1)];
        check(`多一個人幫忙拉得比較快（${one.toFixed(1)}、${two.toFixed(1)} 秒）`, two < one - 0.2);
        // 頭上載著人下井
        const ride = onTrial([slope - 1.2, 0], [slope - 6.4, 0], [slope - 1, 2]);
        ride.match.crew.wreck(2, 20);
        ride.until('解體的人坐到他頭上', () => ride.match.carts[2].role === Role.RIDE && ride.match.crew.men[2].host === 0, 2, () => ({ brake: true }));
        ride.step((i) => ({ punch: i === 1 ? 1 : 0, pull: i === 1, brake: true })).run(0.5, () => ({ pull: true, brake: true }));
        ride.until('載著人一起下去', () => ride.count(Fx.CLASPED), 4, (i) => i ? { brake: true, pull: true } : { y: 0.5 });
        ride.run(1, () => ({ brake: true }));
        check('乘客跟著他吊在橋下', ride.match.carts[2].role === Role.RIDE && ride.match.carts[2].y < ride.match.wells[0].brink - 1);
        ride.until('一起拉回來', () => ride.count(Fx.SAVED), 9, (i) => i === 1 ? { y: -0.8 } : {});
        ride.run(1.5);
        check('回到橋上還坐在頭上', ride.match.carts[2].role === Role.RIDE && home(ride, 0));
        // 掉下去、彈上來、亂按，都不會卡在橋底
        for (let n = 2; n <= SEATS; n++) for (const seed of [1, 2]) {
            const rnd = dice(n * 100 + seed), g = new Stage(n, TRIAL.stops.findIndex((q) => q.name === name), TRIAL), hands = range(SEATS).map((): Partial<Drive> => ({}));
            const deep = range(SEATS).map(() => 0);
            for (let k = 0; k < 60 * 40; k++) {
                if (k % 20 === 0) for (const i of g.match.roster) hands[i] = { x: rnd() * 2 - 1, y: rnd() * 1.6 - 0.6, brake: rnd() < 0.2, pull: rnd() < 0.8, punch: rnd() < 0.3 ? (rnd() < 0.5 ? -1 : 1) : 0, act: rnd() < 0.2 };
                g.step((i) => (k % 20 ? { ...hands[i], punch: 0, act: false } : hands[i]));
                for (const i of g.match.roster) { const { mode } = g.match.wells[0].dips[i]; deep[i] = mode > 1 ? deep[i] + DT : 0; check(`${n} 人亂按：${i} 在護網裡待了 ${deep[i].toFixed(1)} 秒`, deep[i] < 4); check('井裡的狀態和角色一致', (mode > 0) === (g.match.carts[i].role === Role.DIP)); }
            }
        }
    },

    橋下開閘單機等玩家一起() {
        const { name, lip, slope } = TRIAL.wells[0], said: string[] = [];
        for (let n = 2; n <= SEATS; n++) for (const diver of [true, false]) {
            const practice = new Practice();
            practice.route = 1;
            practice.start(n, TRIAL.stops.findIndex((p) => p.name === name));
            const { match } = practice, [game] = match.wells, saw = { net: 0 };
            let t = 0;
            const play = (seconds: number, ok: () => unknown, hand: () => Partial<Drive>) => { for (let k = 0; k < seconds * 60 && !ok(); k++, t += DT) { const yaw = match.spots[0].yaw; practice.frame(0, DT, () => ({ ...IDLE, yaw, ...hand() })); saw.net += match.events.filter((e) => e.type === Fx.NET).length; } return !!ok(); };
            const go = (s: number, d: number): Partial<Drive> => { const at = match.spots[0], ds = s - at.s, dd = d - at.d, away = Math.hypot(ds, dd) || 1, v = match.carts[0].speed; return { x: dd / away * Math.min(0.6, away * 0.3), y: ds / away * Math.min(0.6, away * 0.3), brake: v > Math.max(1, away) || away < 0.4 }; };
            play(10, () => false, () => ({}));
            check(`${n} 人練習：玩家還沒動，門不會自己開`, !game.open);
            if (diver) {
                check(`${n} 人練習：玩家到井口，隊友會來鉤住他`, play(12, () => match.grapple.rears(0).length, () => go(slope - 1.2, 0)));
                check(`${n} 人練習：滑下去就吊住`, play(4, () => game.dips[0].mode, () => ({ y: 0.5 })));
                check(`${n} 人練習：玩家自己盪過去拉（${game.dips[0].deep.toFixed(1)}）`, play(14, () => game.open, () => ({ x: game.level(0) ? Math.sign(game.dips[0].drift || -1) : 0, act: game.handy(0) && match.carts[0].reach <= 0 })));
                check(`${n} 人練習：隊友把玩家拉回來`, play(6, () => !game.dips[0].mode, () => ({})));
            } else {
                check(`${n} 人練習：玩家到隊友後面鉤住他`, play(12, () => match.grapple.front(0) >= 0, () => { const near = Math.abs(match.spots[0].s - (slope - 6.4)) < 1 && Math.abs(match.spots[0].d) < 1 && match.carts[0].speed < 1; return near ? { punch: match.grapple.ready(0) ? 1 : 0, pull: true, brake: true } : go(slope - 6.4, 0); }));
                const keep = (deep: number) => { const off = game.reach(0) - deep; return { pull: true, ...(off > 0.3 ? { y: -Math.min(0.6, off) } : { brake: off > -0.3 }) }; };
                check(`${n} 人練習：玩家控制高低，隊友去拉`, play(16, () => game.open, () => game.dips[1].mode ? keep(5.5) : { pull: true, brake: true }));
                check(`${n} 人練習：玩家把隊友拉回來`, play(7, () => !game.dips[1].mode, () => ({ y: -0.7 })));
            }
            check(`${n} 人練習：沒有人掉進護網`, !saw.net);
            check(`${n} 人練習：大家都過得去`, play(40, () => match.shared === match.last || match.roster.every((i) => match.spots[i].s > lip + 30), () => { const at = match.spots[0]; return at.s > lip - 14 && at.s < slope - 4 && Math.abs(at.d) < 5 ? go(slope - 6, 7.4) : { y: 0.8, x: Math.max(-0.6, Math.min(0.6, ((at.s < lip + 9 ? 7.4 : 0) - at.d) * 0.2)) }; }));
            said.push(`${n}${diver ? '下' : '上'} ${t.toFixed(0)}`);
        }
        return said.join('、') + ' 秒';
    },

    試玩路線大家都走得完() {
        const said: string[] = [];
        for (const n of range(SEATS - 1).map((k) => k + 2)) {
            const g = new Stage(n, 0, TRIAL), { match } = g, { team } = match;
            const t = g.until(`${n} 個人走完`, () => match.shared === match.last, 400, (i) => g.think(i)), pairs = g.log.filter((e) => e.type === Fx.LEASH);
            check(`${n} 個人：每座彎橋都有人綁在一起（${pairs.map((e) => `${e.t.toFixed(0)}秒 ${e.a}${e.b} ${e.q}`).join('、')}；${g.log.filter((e) => [Fx.HANG, Fx.PLUNGE, Fx.RESET, Fx.WRECK, Fx.LEASH, Fx.FREED, Fx.GONG, Fx.REJOIN].includes(e.type)).map((e) => `${Fx[e.type]}@${e.t.toFixed(0)}`).join(' ')}）`, [0, 1].every((k) => pairs.some((e) => e.q === k)));
            check(`${n} 個人：繩子都解開了`, !match.tie.lines.length);
            check(`${n} 個人：兩個人各拉一鑼`, g.log.some((e) => e.type === Fx.GONG && !e.p && e.a !== e.b && e.b >= 0) && match.gongs[0].lights.open);
            check(`${n} 個人：綁著 ${(team.roped / t * 100).toFixed(0)}%、合作 ${(team.joint / t * 100).toFixed(0)}%`, team.roped / t > 0.08 && team.roped / t < 0.35 && team.joint / t < 0.2);
            said.push(`${t.toFixed(0)} 秒（綁 ${(team.roped / t * 100).toFixed(0)}%）`);
        }
        return `2～6 人 ${said.join('、')}`;
    },

    重新連線不會再扯一次() {
        const g = fling(onRope([20, 0.05], [17, 3.4]), 0, 9, () => ({})), size = g.match.size, copy = () => { const m = new Match(ROUTE), data = new Float32Array(size); m.begin([0, 1], 0); g.match.save(data); m.load(data); return m; };
        const run = (m: Match, seconds: number) => { let yanks = 0; for (let n = Math.round(seconds / DT); n > 0; n--) { m.step(range(SEATS).map((i) => ({ ...IDLE, yaw: m.spots[i].yaw }))); yanks += m.events.filter((e) => e.type === Fx.YANK).length; } return yanks; };
        const before = copy();
        g.until('繩子拉直扯了一下', () => g.count(Fx.YANK) === 1, 1);
        const after = copy();
        check('扯之前接手：還會扯那一下', run(before, 2) === 1);
        check('扯過之後接手：不會再扯', run(after, 2) === 0);
        g.run(2);
        check(`兩邊停在同一個地方（${after.carts[1].x.toFixed(3)}、${g.match.carts[1].x.toFixed(3)}）`, Math.hypot(after.carts[1].x - g.match.carts[1].x, after.carts[1].z - g.match.carts[1].z) < 0.02);
    },

    沒有繩子連著掉下去就沒救() {
        const s = spot('雙線下坡與窄橋', 156), still = () => ({ brake: true });
        /** 0 往左邊開下橋，1 在他後面 4 公尺 */
        const fall = (tied: boolean, v = 0) => {
            const g = new Stage(3), { match } = g;
            g.put([s, -2.5], [s - 4, 0], [s + 9, 0]);
            if (tied) match.hooks.attach(1, 0);
            const { rx, rz } = match.spots[0];
            Object.assign(match.carts[0], { vx: -rx * v, vz: -rz * v });
            g.until('掉下去', () => g.count(Fx.HANG) + g.count(Fx.PLUNGE) === 1, 3, (i) => (i ? still() : { x: -1 }));
            return g;
        };
        const lost = fall(false), { carts, crew, course, spots } = lost.match, from = lost.t;
        check('直接掉進深谷，沒有掛在崖邊', lost.count(Fx.PLUNGE) === 1 && lost.count(Fx.HANG) === 0);
        let low = 0;
        const took = lost.until('送到隊友頭上', () => { low = Math.max(low, course.path.at(spots[0].s).y - carts[0].y); check('隊友沒有可以拉他的選項', [1, 2].every((i) => crew.option(i)?.kind !== 'rescue')); return carts[0].role !== Role.DRIVE; }, 2, still);
        check(`看得到他掉下去（${took.toFixed(2)} 秒、${low.toFixed(1)} 公尺）`, took > 0.7 && took < 1 && low > 6);
        check('車沒了，算掉落一次、沒有人被救', !carts[0].hasCart && lost.match.team.falls === 1 && lost.match.team.saves === 0);
        const back = lost.until('等滿時間回到自己的車', () => carts[0].role === Role.DRIVE && carts[0].hasCart, 14, still);
        check(`大約 8 秒（${back.toFixed(1)}）`, lost.t - from > TUNE.reviveTime && lost.match.team.resets === 0);
        for (const v of [0, 6, 10]) {
            const g = fall(true, v);
            check(`車鉤連著，以 ${v} m/s 飛出去也有人拉住`, g.count(Fx.HANG) === 1 && g.count(Fx.PLUNGE) === 0 && g.match.crew.men[0].puller === 1);
            g.until('拉上來', () => g.match.carts[0].role === Role.DRIVE && g.count(Fx.SAVED) === 1, 4, still);
            check('車還在', g.match.carts[0].hasCart && g.match.team.saves === 1);
        }
        return `掉下去 ${took.toFixed(2)} 秒、${low.toFixed(1)} 公尺`;
    },

    路的兩側大多懸空() {
        const share = (route: typeof ROUTE) => { let open = 0, all = 0; for (const b of route.slabs) for (const side of [b.left, b.right]) { all += b.s1 - b.s0; if (!side) open += b.s1 - b.s0; } return open / all; }, end = ROUTE.stops[ROUTE.stops.length - 1].s;
        check(`完整路線 ${(share(ROUTE) * 100).toFixed(0)}%、試玩路線 ${(share(TRIAL) * 100).toFixed(0)}%`, share(ROUTE) > 0.7 && share(TRIAL) > 0.6);
        const wide = (s: number) => ROUTE.slabs.filter((b) => b.s0 <= s && b.s1 > s && !b.left && !b.right && b.look === Look.DECK && b.after < 0 && b.until < 0).length;
        check('起跑線兩側有護欄', wide(10) === 0 && wide(30) === 0);
        check('洞口外面是草地，兩側有護欄', range(10).every((k) => wide(end - 8 * k) === 0));
        for (const r of ROUTES) for (const [k, b] of r.slabs.entries()) check(`${r.name}第 ${k} 塊路面的長度 ${(b.s1 - b.s0).toFixed(2)}`, b.s1 - b.s0 > 0.4 && [b.l0, b.l1, b.r0, b.r1, b.h0, b.h1].every(Number.isFinite));
        return `完整路線 ${(share(ROUTE) * 100).toFixed(0)}%、試玩路線 ${(share(TRIAL) * 100).toFixed(0)}%`;
    },

    開出路的盡頭也算得出高度() {
        for (const r of ROUTES) { const { path } = new Match(r).course; for (const s of [-60, -1, 0, path.length, path.length + 1, path.length + 60]) check(`${r.name} 里程 ${s.toFixed(0)}`, Object.values(path.at(s)).every(Number.isFinite)); }
    },

    一踩油門就衝出去() {
        const g = new Stage(2), { match } = g;
        g.put([FLAT - 46, 0], [FLAT - 46, 6]);
        const t = g.until('快到極速', () => match.carts[0].speed > TUNE.maxSpeed * 0.9, 2, (i) => (i ? { brake: true } : { y: 1 }));
        check(`${t.toFixed(2)} 秒到九成極速`, t < 0.8);
        const hit = new Stage(2), [a, b] = hit.match.carts;
        hit.put([FLAT - 46, 0], [FLAT - 32, 0]);
        hit.until('撞上停著的隊友', () => hit.count(Fx.CRASH) === 1, 2, (i) => (i ? { brake: true } : { y: 1 }));
        check(`被撞的飛出去 ${b.speed.toFixed(1)} m/s，撞人的剩 ${a.speed.toFixed(1)}`, b.speed > 16 && a.speed < 6 && b.vy > 6);
        return `${t.toFixed(2)} 秒到九成極速，撞飛 ${b.speed.toFixed(0)} m/s`;
    },

    卡在橋頭的夾角會有人來拉() {
        const task = ROUTE.tasks[job('生命繩')], g = new Stage(2), { match } = g;
        g.put([task.end - 0.5, 3.75], [task.end + 6, 0]);
        g.until('不會永遠卡著', () => g.count(Fx.PLUNGE) === 1 || match.carts[0].grounded, 3, () => ({ brake: true }));
        g.until('等一下就回得來', () => match.carts[0].role === Role.DRIVE && match.carts[0].grounded, 14, (i) => g.think(i));
    },

    巨型礦車() {
        const [q] = ROUTE.giants, g = new Stage(2), { match } = g;
        g.put([q.s0 + q.lead + 2, 0], [q.s0 - 30, 0]);
        g.until('衝出來', () => g.count(Fx.GIANT) === 1, 1, () => ({ brake: true }));
        g.until('站著不動會被撞飛', () => g.log.some((e) => e.type === Fx.ROLLED && e.a === 0), 8, () => ({ brake: true }));
        const far = match.giant(0);
        match.gangs[q.group].halt = 3;
        g.run(1.5, () => ({ brake: true }));
        const slow = match.giant(0) - far;
        check(`踩踏板會變慢（1.5 秒走 ${slow.toFixed(1)} 公尺）`, slow < q.speed * 1.5 * 0.65);
    },

    隨時都有一條安全車道() {
        const { match } = new Stage(2), long = ROUTE.blasts.filter((q) => q.long > 8), waves = new Map<number, typeof long>();
        for (const q of long) waves.set(q.s, [...waves.get(q.s) ?? [], q]);
        check('有兩處移動車道', waves.size === 2);
        for (const lanes of waves.values()) {
            check('左中右三條', lanes.length === 3);
            let least = 9, both = 0, lit = -1;
            for (let t = 0; t < 40; t += 0.02) {
                const free = lanes.map((q) => match.blast(q, t) < 0);
                least = Math.min(least, free.filter(Boolean).length);
                both += free.filter(Boolean).length > 1 ? 0.02 : 0;
                lit = Math.max(lit, free.filter(Boolean).length);
            }
            check(`任何時候都有一條能走（${least}），換車道前兩條一起亮（${(both / 40).toFixed(2)}）`, least >= 1 && lit === 2 && both / 40 > 0.3);
        }
    },

    路線沒有疊在一起() {
        const apart = (path: Course['path']) => {
            const list = range(Math.floor(path.length / 10)).map((k) => ({ ...path.place(k * 10, 0, 0) }));
            let near = Infinity;
            for (let i = 0; i < list.length; i++) for (let j = i + 28; j < list.length; j++) near = Math.min(near, Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z));
            return { near, list };
        };
        const { path } = new Stage(2).match.course, { near, list } = apart(path), short = new Stage(2, 0, TRIAL).match.course.path;
        check(`試玩路線 ${short.length.toFixed(0)} 公尺，不同路段最近 ${apart(short).near.toFixed(0)} 公尺`, TRIAL.stops[TRIAL.stops.length - 1].s === 1000 && apart(short).near > 60);
        const tall = new Stage(2, 0, HIGHS).match.course.path;
        check(`高低礦坑 ${tall.length.toFixed(0)} 公尺，不同路段最近 ${apart(tall).near.toFixed(0)} 公尺`, Math.abs(tall.length - 2400) < 1 && HIGHS.segments.length === 8 && HIGHS.segments.every((q, k) => q.s === k * 300) && apart(tall).near > 60);
        check(`整條 ${path.length.toFixed(0)} 公尺`, Math.abs(path.length - 14400) < 1 && ROUTE.segments.length === 48 && ROUTE.areas.length === 8);
        check('沒有離原點太遠', list.every((p) => Math.abs(p.x) < 9000 && Math.abs(p.z) < 9000 && Math.abs(p.y) < 160));
        check(`不同路段最近 ${near.toFixed(0)} 公尺`, near > 60);
        check('存點、機關、牌子都在路上', ROUTE.stops.every((s, k) => !k || s.s > ROUTE.stops[k - 1].s) && ROUTE.tasks.every((t, k) => t.to > t.from && (!k || t.from >= ROUTE.tasks[k - 1].to)));
        check('加速地板和磁力區都有', [Flow.BOOST, Flow.MAGNET, Flow.SPIN, Flow.STREAM, Flow.BELT].every((f) => ROUTE.currents.some((q) => q.kind === f)) && [Harm.LAVA, Harm.STEAM, Harm.CRUSHER, Harm.ICICLE, Harm.ROCK, Harm.ROLLER].every((h) => ROUTE.blasts.some((q) => q.kind === h)));
        return `不同路段最近也有 ${near.toFixed(0)} 公尺`;
    },

    電腦隊友開得進去的車道都出得來() {
        const traps = new Map<string, string>();
        for (const route of ROUTES) {
            const { match } = new Stage(2, 0, route), end = route.stops[route.stops.length - 1].s;
            route.areas.forEach((area, k) => {
                const to = route.areas[k + 1]?.s ?? end;
                for (let done = route.tasks.filter((t) => t.to <= area.s).length; done <= route.tasks.filter((t) => t.from < to).length; done++) {
                    match.mine.done = match.course.done = done;
                    const { clear, rows, first } = Guide.of(match, area.s + 1, null), wide = clear.length / rows, back = new Uint8Array(clear.length).fill(99), near = [-1, 0, 1];
                    const sweep = (r: number, each: (c: number) => void) => { for (let c = 1; c < wide - 1; c++) each(r * wide + c); for (let c = wide - 2; c > 0; c--) each(r * wide + c); };
                    for (let r = rows - 1; r >= 0; r--) { // 從前面往回推：一直往前就走得通的格子是 0。整排都封住的是門，當作會開
                        const shut = r === rows - 1 || !clear.subarray((r + 1) * wide, (r + 2) * wide).some((n) => n > 0);
                        sweep(r, (c) => { if (clear[c] && (shut || near.some((d) => !back[c + wide + d] || !back[c + d]))) back[c] = 0; });
                    }
                    for (let r = 1; r < rows; r++) sweep(r, (c) => { // 走不通的格子：最少要倒退幾排，才換得到別條路
                        if (clear[c]) for (const d of near) back[c] = Math.min(back[c], back[c - wide + d] + 1, back[c + d]);
                    });
                    back.forEach((n, c) => {
                        const s = (first + Math.floor(c / wide)) * ROW, q = route.segments.filter((x) => x.s <= s).pop()!;
                        if (clear[c] && n > 5 && s >= area.s && s < to) traps.set(q.name, `${route.name}「${q.name}」第 ${s - q.s} 公尺要倒退 ${n * ROW} 公尺`);
                    });
                }
            });
        }
        check([...traps.values()].join('、'), !traps.size);
    },

    被撞飛的距離和連撞都有算() {
        const g = new Stage(4), { match } = g, q = ROUTE.blasts.find((b) => b.kind === Harm.ROCK)!;
        g.put([q.s, q.d], [q.s - 30, -3], [q.s - 30, 3], [q.s - 38, 0]);
        g.until('被落石打飛', () => g.log.some((e) => e.type === Fx.BLAST && !e.a), 12, () => ({ brake: true }));
        g.run(3, () => ({ brake: true }));
        const { farthest, flight } = match.carts[0];
        check(`飛了 ${farthest.toFixed(1)} 公尺`, farthest > 2 && farthest < 60 && flight <= farthest);
        const f = new Stage(4), { team } = f.match;
        f.put([FLAT + 24, 0], [FLAT + 16, 0], [FLAT + 8, 0], [FLAT, 0]);
        range(4).forEach((i) => f.speed(i, i ? 6 + i * 3.4 : 0));
        f.run(3, () => ({}));
        check(`三台接連追撞：${team.crashes} 次、最長 ${team.chain} 連撞`, team.chain >= 2 && team.chain <= team.crashes);
        f.run(3, () => ({ brake: true }));
        check('停下來就重新算', team.streak === 0 || team.hot === 0);
    },

    ...Object.fromEntries(DRILLS.map((name, n) => [`練習：${name}`, () => {
        const took: string[] = [];
        for (const players of range(SEATS - 1).map((k) => k + 2)) {
            const p = new Practice(), { match } = p, bot = new Bot(0, 0, 14.4), seen = new Set<Fx>();
            let yanked = false;
            p.start(players, 0);
            const run = (seconds: number, hand: () => Partial<Drive>, until?: () => unknown) => {
                for (let t = 0; t < seconds; t += DT) {
                    if (until?.()) return t;
                    p.frame(0, DT, () => ({ ...IDLE, yaw: match.spots[0].yaw, ...hand() }));
                    for (const { event } of p.take()) { seen.add(event.type); bot.hear(event); yanked ||= event.type === Fx.YANK && event.b === 0; }
                }
                if (until) throw new Error(`${players} 個人，${seconds} 秒內沒有完成：${match.roster.map((i) => `${i}:${Role[match.carts[i].role]}@${match.carts[i].at.toFixed(0)}/${match.spots[i].d.toFixed(1)}`).join(' ')} 機關 ${match.mine.done} ${Phase[match.work.state.phase]}`);
                return seconds;
            };
            run(1, () => ({}));
            p.exercise(n);
            const { carts, spots, course, mine: { done } } = match;
            for (const i of match.roster) check(`${players} 個人：第 ${i} 位沒有擺在路上`, course.top(spots[i].s, spots[i].d) !== null || n === 4 && i === 1); // 救援練習的隊友本來就在斷口外
            for (const i of match.roster) for (const j of match.roster) check(`${players} 個人：${i} 和 ${j} 疊在一起`, i <= j || Math.hypot(carts[i].x - carts[j].x, carts[i].z - carts[j].z) > 2.4);
            const at = carts.map((c) => c.at);
            run(0.7, () => ({}));
            check(`${players} 個人：還沒動就跑掉或被撞`, n === 3 || n === 4 || match.roster.every((i) => Math.abs(carts[i].at - at[i]) < 1 && carts[i].grounded));
            const act = (kind: string) => (match.crew.option(0)?.kind === kind ? { act: true, hold: true } : {});
            took.push((n === 0 ? run(2, () => (match.grapple.aim(0, -1) >= 0 ? { punch: -1, pull: true } : { pull: true }), () => seen.has(Fx.HOOK))
                : n === 1 ? run(5, () => ({ y: 1 }), () => seen.has(Fx.CRASH) || seen.has(Fx.JOIN))
                : n === 2 ? run(1, () => ({ wheel: true, x: players % 2, y: 1 }), () => match.pair(0)?.locked)
                : n === 3 ? run(12, () => ({}), () => seen.has(Fx.REJOIN))
                : n === 4 ? run(12, () => (match.crew.option(0)?.kind === 'rescue' || match.crew.men[1].puller === 0 ? { brake: true, ...act('rescue') } : { y: carts[0].speed < 5 ? 1 : 0 }), () => seen.has(Fx.SAVED))
                : n === DRILLS.length - 1 ? run(60, () => bot.think(match, DT), () => match.roster.every((i) => spots[i].s > ROUTE.falls[0].s1))
                : run(150, () => bot.think(match, DT), () => match.mine.done > done)).toFixed(0));
            check(`${players} 個人：安全繩練習要有相鄰的隊友被撞下橋、扯到玩家`, name !== '安全繩' || yanked);
        }
        return `2～6 人各花 ${took.join('、')} 秒`;
    }])),

    介面文字全程都對() {
        const names = ['小倉鼠', '小鴨', '小雞', '青蛙', '企鵝', '水豚'], notes = new Set<string>(), seen = new Set<string>(), jobs = new Set<string>();
        let doors = 0, gaps = 0, chased = 0;
        const read = (text: string) => { check(`文字不對：「${text}」`, text.trim() && !/undefined|NaN|null|\[object|Infinity|  /.test(text) && text.length <= 40); return text.replace(/\d+/g, '0'); };
        // 照著路線走完，每 0.1 秒檢查一遍每個人的畫面；路上不能跳出任何說明，只有礦區的名字
        const watch = (h: Stage, limit: number) => {
            const { match: m } = h, titles = new Titles(), told = { rules: m, names, mine: [0], lastEvent: '', say: (text: string) => check(`路上不該跳出文字：「${text}」`, false) };
            let tick = 0;
            h.until('走到終點', () => {
                for (const e of m.events) for (const me of m.roster) { told.mine = [me]; narrate(told, e); if (told.lastEvent) notes.add(read(told.lastEvent)); }
                const title = titles.step(m, m.carts[0].at, DT, false);
                check('淡入淡出不對', titles.shown >= 0 && titles.shown <= 1 && !title === titles.area < 0);
                if (title) seen.add(title);
                if (tick++ % 6 === 0) for (const i of m.roster) {
                    const note = gateNote(m, i), door = gathering(m, i), gap = gapAhead(m, i), far = chaser(m, i);
                    if (note) { jobs.add(m.work.task!.name); check('進度與人數對不上', note.duties.length === m.roster.length && note.progress >= -1 && note.progress <= 1.001); }
                    if (door) { doors++; check('集合的人不對', door.away.every((j) => m.roster.includes(j)) && door.left >= 0 && door.left <= TUNE.dashCount); }
                    if (gap) { gaps++; check('前面沒有斷口', gap <= 38 && m.course.top(m.spots[i].s + gap, m.spots[i].d) === null); }
                    if (far < Infinity) { chased++; check('追趕的距離不對', far >= 0); }
                    check('段落或礦區不對', segmentAt(m, m.carts[i].at).name && m.route.areas[areaAt(m, m.carts[i].at)]);
                }
                return m.shared === m.last;
            }, limit, (i) => h.think(i));
            return m;
        };
        for (const n of [2, 3, 4]) watch(new Stage(n, 0, SHORT), 300);
        watch(new Stage(4, 0, TALL), 600);
        const rules = watch(new Stage(4, 0, MAIN), 5400), missed = ROUTES.flatMap((r) => r.areas.map((q) => q.name)).filter((name) => !seen.has(name));
        check(`沒出現的礦區名稱：${missed.join('、')}`, !missed.length);
        check('每一種機關都要有進度', ROUTES.flatMap((r) => r.tasks).every((t) => jobs.has(t.name)));
        check('集合、斷口與追趕都要遇到', doors && gaps && chased);
        // 隊友進出要說是誰，自己進來不用說
        const said: string[] = [], told = { rules, names, mine: [0], lastEvent: '', say: (text: string) => { said.push(read(text)); } }, tell = (type: Fx, a: number) => narrate(told, { type, a, b: -1, p: 0, q: 0, x: 0, y: 0, z: 0, power: 0 });
        tell(Fx.ENTER, 0); tell(Fx.ENTER, 1); tell(Fx.LEAVE, 2);
        check(`隊友進出說得不對：${said.join('、')}`, said.join() === '小鴨 加入了,小雞 離開了');
        if (process.env.SHOW) console.log(`【紀錄】\n  ${[...notes].join('\n  ')}`);
        return `路上沒有說明文字；礦區名稱 ${seen.size} 個、機關 ${jobs.size} 處、選單裡的紀錄 ${notes.size} 種`;
    },

    快照完整還原() {
        const g = new Stage(5), a = new Match(ROUTE), b = new Match(ROUTE), rnd = dice(7);
        const one = new Float32Array(a.size), two = new Float32Array(a.size);
        for (let n = 0; n < 40; n++) {
            g.run(2, (i) => (g.match.carts[i].here ? g.think(i) : IDLE));
            g.match.save(one);
            a.load(one); b.load(one);
            for (let k = 0; k < 90; k++) {
                const list = range(SEATS).map(() => ({ ...IDLE, x: rnd() * 2 - 1, y: rnd() * 2 - 1, yaw: rnd() * 6, hold: rnd() < 0.5, act: rnd() < 0.1 }));
                a.step(list); b.step(list);
            }
            a.save(one); b.save(two);
            check('同一份狀態算出來要完全一樣', one.every((v, k) => Object.is(v, two[k])));
        }
        return `狀態 ${a.size} 個數字`;
    },
};

const [only] = process.argv.slice(2), began = performance.now();
let failed = 0;
for (const [name, work] of Object.entries(CASES)) {
    if (only && only.replace('!', '').split(',').some((word) => name.includes(word)) === only.startsWith('!')) continue;
    try {
        const note = work();
        console.log(`✓ ${name}${note ? `：${note}` : ''}`);
    } catch (e) {
        failed++;
        console.log(`✗ ${name}：${(e as Error).stack?.split('\n').slice(0, 3).join(' ')}`);
    }
}
console.log(`規則測試 ${failed ? `${failed} 項失敗` : '全部通過'}，${((performance.now() - began) / 1000).toFixed(1)} 秒`);
process.exitCode = failed ? 1 : 0;
