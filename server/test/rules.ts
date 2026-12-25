import { gateNote, Words } from '../../assets/mine/scripts/GateNote';
import { Cards, TIPS } from '../../assets/mine/scripts/Guide';
import { areaAt, chaser, gathering, lookAhead, plateNote, segmentAt } from '../../assets/mine/scripts/Lookout';
import { narrate } from '../../assets/mine/scripts/Narrator';
import { DRILLS, Practice } from '../../assets/mine/scripts/net/Practice';
import { Bot } from '../../assets/mine/scripts/sim/Bot';
import { Drive, IDLE, Role } from '../../assets/mine/scripts/sim/Cart';
import { Prop } from '../../assets/mine/scripts/sim/Course';
import { Fx } from '../../assets/mine/scripts/sim/Events';
import { Cruise, Match, SEATS } from '../../assets/mine/scripts/sim/Match';
import { Flow, Harm, Job } from '../../assets/mine/scripts/sim/Layout';
import { ROUTE } from '../../assets/mine/scripts/sim/Route';
import { DT, TUNE } from '../../assets/mine/scripts/sim/Tuning';
import { Phase } from '../../assets/mine/scripts/sim/Work';
import { dice } from './world';

// 2～6 人的規則測試，不經過網路：node build/rules.mjs [只跑名稱含這些字的，用逗號隔開；前面加 ! 是不跑]

function check(what: string, ok: unknown) {
    if (!ok) throw new Error(what);
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const stop = (name: string) => ROUTE.stops.findIndex((s) => s.name === name);
/** 某一段的第幾公尺在整條路的哪裡 */
const spot = (name: string, at = 0) => { const q = ROUTE.segments.find((s) => s.name === name); if (!q) throw new Error(`沒有「${name}」這一段`); return q.s + at; };
const job = (name: string) => ROUTE.tasks.findIndex((t) => t.name === name);
/** 又直又平又空的一段路：往前 28 公尺、往後 48 公尺都沒有東西 */
const FLAT = spot('漂浮冰塊');
type Hands = (i: number, t: number) => Partial<Drive>;

/** 一場 n 個人的遊戲，操作由測試決定。 */
class Stage {
    readonly match = new Match(ROUTE);
    /** 發生過的事，照順序 */
    readonly log: { type: Fx; a: number; b: number; p: number; q: number; t: number }[] = [];
    readonly bots = range(SEATS).map((i) => new Bot(i, [0, -0.6, 0.6, -0.3, 0.3, 0.85][i], 12.6 - i * 0.25));
    t = 0;

    constructor(n: number, from = 0) {
        this.match.begin(range(n), from);
    }

    /** 把大家擺到指定的地方，之前的機關都當作完成。 */
    put(...list: [number, number][]) {
        const s = Math.max(...list.map(([at]) => at));
        this.match.place(list.map(([at, d]) => ({ s: at, d })), Math.max(0, ROUTE.stops.filter((c) => c.s <= s).length - 1), ROUTE.tasks.filter((k) => k.to < s).length);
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
            if (!roster.includes(i)) { check(`空位 ${i} 留著資料`, !Object.values(c).some(Boolean) && !Object.values(match.crew.men[i]).some(Boolean) && !Object.values(match.work.hands[i]).some(Boolean)); return; }
            const at = match.course.path.find(c.x, c.z, c.at, match.spots[i]);
            check(`${i} 的數字壞掉`, [c.x, c.y, c.z, c.vx, c.vy, c.vz, c.heading].every(Number.isFinite));
            check(`${i} 跑到 ${at.s.toFixed(0)} 公尺旁邊 ${at.d.toFixed(0)} 公尺、低 ${(at.y - c.y).toFixed(0)} 公尺的地方`, c.role === Role.FLY || match.work.carrying || Math.abs(at.d) < 45 && c.y > at.y - 14);
            check(`${i} 搭在沒有人開的車上`, c.role !== Role.RIDE || match.carts[match.crew.men[i].host].role === Role.DRIVE);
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
    Object.assign(match.work.state, { phase: Phase.DROP, t: 9 });
    match.tie.fasten();
    return g;
}

/** 把第 i 位以 v m/s 往右邊的橋外撞飛，等到他掛在外面。 */
function fling(g: Stage, i: number, v: number, hands: Hands = () => ({ brake: true })) {
    const c = g.match.carts[i], at = g.match.spots[i];
    c.vx = at.rx * v;
    c.vz = at.rz * v;
    c.measure();
    g.until('掉出橋外', () => c.role === Role.HANG, 3, hands);
    return g;
}

const CASES: Record<string, () => string | void> = {
    ...Object.fromEntries(range(SEATS - 1).map((k) => [`${k + 2} 人走完全程`, () => {
        const g = new Stage(k + 2), { match } = g;
        const took = g.until('走到終點', () => match.shared === match.last, 5400, (i) => (match.carts[i].here ? g.think(i) : IDLE)), many = (q: Job) => ROUTE.tasks.filter((t) => t.job === q).length;
        check('每一道機關都完成', match.mine.done === ROUTE.tasks.length && g.count(Fx.BRIDGE) === many(Job.WINCH) && g.count(Fx.DOCK) === many(Job.FERRY) && g.count(Fx.BREAK) === many(Job.RAM));
        return `${(took / 60).toFixed(1)} 分鐘，掉下去 ${match.team.falls} 次、救援 ${match.team.saves} 次、撞擊 ${match.team.crashes} 次、全隊重來 ${match.team.resets} 次`;
    }])),

    ...Object.fromEntries(range(3).map((part) => [`亂開加上隨機進出（${part + 1}）`, () => {
        let minutes = 0;
        for (let seed = part * 100 + 1; seed <= part * 100 + 5; seed++) {
            const rnd = dice(seed), area = seed * 5 % ROUTE.areas.length, last = ROUTE.areas[area + 2]?.s ?? ROUTE.stops[ROUTE.stops.length - 1].s - 1, from = Math.max(0, ROUTE.stops.findIndex((q) => q.s > ROUTE.areas[area].s - 20)); // 每場玩兩個礦區
            const g = new Stage(2 + seed % 5, area ? from : 0), { match } = g, mood = range(SEATS).map(() => ({ until: 0, wild: false, d: { ...IDLE } }));
            let mark = 0, best = 0;
            while (match.shared < match.last && Math.min(...match.roster.map((i) => match.carts[i].at)) < last) {
                g.step((i, t) => {
                    const m = mood[i];
                    if (!match.carts[i].here) return IDLE;
                    if (t > m.until) Object.assign(m, { wild: rnd() < 0.35 && t - mark < 120 && !match.work.calm(match.carts[i]), until: t + 0.3 + rnd() * 3, d: { ...IDLE, x: rnd() < 0.5 ? 0 : rnd() * 2 - 1, y: rnd() < 0.7 ? 1 : -1, yaw: match.spots[i].yaw + rnd() * 2 - 1, brake: rnd() < 0.2, hold: rnd() < 0.2 } });
                    const road = g.think(i);
                    return m.wild ? { ...m.d, punch: rnd() < 0.05 ? (rnd() < 0.5 ? -1 : 1) : 0, act: rnd() < 0.05 } : road;
                });
                if (rnd() < 0.0003) { // 平均不到一分鐘就有人離開或加入
                    const { roster } = match, out = roster.length > 2 && rnd() < 0.5, i = out ? roster[Math.floor(rnd() * roster.length)] : range(SEATS).find((k) => !match.carts[k].here);
                    if (out) match.leave(i!);
                    else if (i !== undefined) match.enter(i);
                    check('進出之後人數正確', match.roster.includes(i!) !== out || i === undefined);
                }
                check('共同存點不會倒退', match.shared >= best);
                if (match.shared > best) { best = match.shared; mark = g.t; }
                check(`第 ${seed} 場卡住 4 分鐘（${g.where()}）`, g.t - mark < 240); // 亂開兩分鐘還過不去就改成好好開，再兩分鐘還過不去才是真的卡死
            }
            minutes += g.t / 60;
        }
        return `5 場都走完，共 ${minutes.toFixed(0)} 分鐘`;
    }])),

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
        check('台上不能撥人', g.count(Fx.SWING) === 0 && g.count(Fx.PEACE) > 0);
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
        const join = () => { g.put([FLAT - 18, -1.1], [FLAT - 18, 1.1], [FLAT - 38, 0]); g.until('合車', () => match.pair(0)?.locked && match.mate(0) === 1, 3, (i) => ({ x: i === 0 ? 0.4 : i === 1 ? -0.4 : 0 })); };
        join();
        g.run(4, (i) => ({ y: i === 2 ? (match.carts[2].speed < 3 ? 1 : 0) : 0 }));
        check('輕輕靠上不會三台扣在一起', match.mate(0) === 1 && !match.pair(2));
        join();
        const hit = g.until('撞上', () => g.log.some((e) => (e.type === Fx.CRASH || e.type === Fx.SWIPE) && e.a === 2), 4, (i) => ({ y: i === 2 ? 1 : 0 }));
        g.run(0.1);
        const [a, b, c] = match.carts;
        check(`兩台一起被推出去（${a.speed.toFixed(1)}、${b.speed.toFixed(1)}），後車慢下來（${c.speed.toFixed(1)}）`, hit > 0 && match.mate(0) === 1 && a.speed > 4 && Math.abs(a.speed - b.speed) < 1 && c.speed < 8);
        join();
        match.put(2, FLAT - 21.6, -1.1);
        g.step((i) => ({ punch: i === 2 ? 1 : 0 }));
        g.run(0.3);
        check('撥中雙人車，兩台一起移動', g.log.some((e) => e.type === Fx.HIT) && match.mate(0) === 1 && match.spots[0].d > -0.8 && match.spots[1].d > 1.4);
    },

    兩組車鉤同時存在() {
        const g = new Stage(6), { match } = g;
        g.put([FLAT - 30, -8], [FLAT - 30, -5.8], [FLAT - 30, -1.1], [FLAT - 30, 1.1], [FLAT - 30, 6], [FLAT - 30, 8.2]);
        g.until('三組都合起來', () => match.bonds.every((b) => b.locked), 3, (i) => ({ x: i % 2 ? -0.4 : 0.4 }));
        check('各自的隊友', [1, 0, 3, 2, 5, 4].every((j, i) => match.mate(i) === j));
        g.until('中間那組拉開', () => !match.pair(2), 2, (i) => ({ x: i === 2 ? -1 : i === 3 ? 1 : 0 }));
        check('別組不受影響', match.mate(0) === 1 && match.mate(4) === 5 && g.count(Fx.SNAP) === 1);
    },

    兩個人同時掛著各自有人拉() {
        const g = new Stage(4), { match } = g, s = spot('短木橋與護網', 65);
        g.put([s, -2.5], [s + 6, 2.5], [s - 1, 0], [s + 8, 0]);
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
        g.put([FLAT - 44, 0], [FLAT - 46, 1], [FLAT - 46, -1], [FLAT - 42, 1.4], [FLAT - 42, -1.4], [FLAT - 47, 0]);
        for (const c of match.carts.slice(1)) { c.hasCart = false; c.role = Role.FOOT; }
        g.until('全部上車', () => match.carts.slice(1).every((c) => c.role === Role.RIDE), 6, (i, t) => (i ? { ...g.think(i), act: t % 0.4 < DT } : {}));
        check('每個人的位子不同', new Set(match.crew.men.slice(1).map((m) => m.seat)).size === 5);
        let top = 0;
        g.run(4, (i) => { top = Math.max(top, driver.speed); return i || driver.at < FLAT ? { y: 1 } : { brake: true }; });
        check(`五個人一起推也不會無限加速（${top.toFixed(1)}）`, top > TUNE.maxSpeed + 1 && top <= TUNE.maxSpeed + TUNE.pushLimit + 0.5);
        g.until('大家都領到新車', () => match.carts.every((c) => c.role === Role.DRIVE), 40, (i) => g.think(i));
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
        const race = (lead: number) => { g.put([FLAT - 46 + lead, -5.4], [FLAT - 46 + lead, 5.4], [FLAT - 46, 0]); g.run(3.4, (i) => (i === 2 ? { y: 1 } : { brake: true })); return match.carts[2].speed; };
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
        const spin = (v: number, hands: (t: number) => Partial<Drive>) => {
            const g = new Stage(2), { match } = g;
            let most = 0;
            g.put([FLAT - 40, 0], [FLAT - 80, 0]).speed(0, v);
            const from = g.t;
            g.run(1.2, (i, t) => { most = Math.max(most, match.carts[0].risk); return i ? {} : hands(t - from); });
            return { flips: match.carts[0].flips, most };
        };
        const turn = [1, -1].map((x) => spin(18, () => ({ x, brake: true })));
        check(`三件事一起就翻（${turn.map((q) => `${q.flips}/${q.most.toFixed(2)}`).join('、')}）`, turn.every((q) => q.flips === 1));
        check('只急轉不翻', spin(18, () => ({ x: 1 })).flips === 0);
        check('平常的速度怎麼煞都不翻', spin(TUNE.maxSpeed, () => ({ x: 1, brake: true })).flips === 0);
        for (const [what, after] of [['放開煞車', { x: 1 }], ['回正', { brake: true }]] as const) {
            const { flips, most } = spin(18, (t) => (t < 0.4 ? { x: 1, brake: true } : after));
            check(`看到警告之後${what}就沒事`, flips === 0 && most > TUNE.flipWarn && most < TUNE.flipRisk);
        }
        check('亂轉鏡頭不翻', spin(16, (t) => ({ y: 1, brake: true, yaw: Math.sin(t * 9) * 2.4 })).flips === 0 && spin(16, (t) => ({ brake: true, yaw: t * 12 })).flips === 0);
        check('冰上不翻', (() => {
            const g = new Stage(2), ice = ROUTE.slabs.find((q) => q.ice === 1 && q.s1 - q.s0 > 35)!;
            g.put([ice.s0 + 8, 0], [ice.s0 - 30, 0]).speed(0, 15);
            g.run(0.8, (i) => (i ? {} : { x: 1, brake: true }));
            return g.match.carts[0].flips === 0;
        })());
        const g = new Stage(2);
        g.put([FLAT - 40, -1.1], [FLAT - 40, 1.1]);
        g.until('合車', () => g.match.pair(0)?.locked, 3, (i) => ({ x: i ? -0.4 : 0.4 }));
        g.run(0.6).speed(0, 18).speed(1, 18);
        g.run(0.8, (i) => (i ? { x: 1 } : { x: 1, brake: true }));
        check('雙人車一起翻', g.match.carts.slice(0, 2).every((c) => c.flips + c.thrown + +(c.role !== Role.DRIVE) > 0 || c.flip > 0));
    },

    自動滑行只在一般路段() {
        const g = new Stage(2), { match } = g, open = ROUTE.segments[0].s + 44, park = ROUTE.falls[0].s0 - 20;
        check('試車道有一般路段也有停車區', !match.parking(open) && !match.parking(open + 26) && match.parking(park) && open < ROUTE.trial && park < ROUTE.trial);
        g.put([open, -6], [park, 0]);
        g.run(3.4);
        const slow = match.carts[0].speed;
        check(`放開會自己往前滑（${slow.toFixed(1)}）`, slow > 6.5 && slow < TUNE.cruiseSpeed + 0.3 && match.carts[1].speed < 0.1);
        for (const hands of [{ brake: true }, { y: -1 }]) {
            g.put([open, -6], [park, 0]).speed(0, 12);
            g.run(2.4, (i) => (i ? {} : hands));
            check(`煞車和往回拉都還有最低速度（${match.carts[0].speed.toFixed(1)}）`, match.carts[0].speed > 4 && match.carts[0].speed < 6.2 && match.spots[0].s > open + 8);
        }
        g.put([open, -6], [park, 0]).speed(1, 10);
        g.run(3, () => ({ brake: true }));
        check('停車區可以完全停下來', match.carts[1].speed < 0.05);
        for (const [mode, s, rolls] of [[Cruise.OFF, open, false], [Cruise.TRIAL, spot('岩柱分岔', 4), false], [Cruise.ALL, spot('岩柱分岔', 26), true]] as const) {
            match.pace.cruise = mode;
            g.put([s, -6], [s - 12, 0]);
            g.run(2);
            check(`設定 ${Cruise[mode]}（${match.carts[0].speed.toFixed(1)}）`, match.carts[0].speed > 3 === rolls);
        }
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
            g.run(6.4, (i, t) => ({ y: i === 0 || i === 1 && t > gap + 0.3 ? 1 : 0, brake: i === 2 }));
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
                if (hit < 0 && (match.aim(1) >= 0 || match.beside(1, 1) >= 0 || match.beside(1, -1) >= 0)) hit = g.t - from;
                if (Math.hypot(match.carts[0].x - match.carts[1].x, match.carts[0].z - match.carts[1].z) < 2.4) touch = g.t - from;
            }
            check(`落後 ${lead} 公尺、偏 ${side} 公尺：${hit < 0 ? '打不到' : hit.toFixed(1)}、${touch < 0 ? '碰不到' : touch.toFixed(1)}`, hit > 0 && hit < 3.2 && touch > 0);
            out.push(`落後 ${lead} 偏 ${side}：${hit.toFixed(1)} 秒打得到、${touch.toFixed(1)} 秒撞上`);
        }
        return out.join('；');
    },

    並排可以側撞() {
        const start = (d0: number, d1: number, back = 0) => { const g = new Stage(2); g.put([FLAT - 40 - back, d0], [FLAT - 40, d1]).speed(0, 12).speed(1, 12); return g; };
        const g = start(-1.4, 1.4), { match } = g;
        g.step((i) => (i ? { y: 1 } : { y: 1, punch: 1 })).run(0.12, () => ({ y: 1 }));
        const at = match.spots[1], c = match.carts[1], side = c.vx * at.rx + c.vz * at.rz, along = c.vx * at.fx + c.vz * at.fz;
        check(`往右側撞：橫移 ${side.toFixed(1)}、往前 ${along.toFixed(1)}`, g.log.some((e) => e.type === Fx.RAM && e.a === 0 && e.b === 1) && side > 7.5 && along > 10.5);
        const miss = start(-1.4, 1.4);
        miss.step((i) => (i ? { y: 1 } : { y: 1, punch: -1 })).run(0.12, () => ({ y: 1 }));
        check('那一側沒有人就撲空', miss.count(Fx.RAM) === 0 && miss.count(Fx.MISS) === 1);
        const front = start(0, 0, 4.4);
        front.step((i) => (i ? { y: 1 } : { y: 1, punch: 1 })).run(0.12, () => ({ y: 1 }));
        check('前面有人就往前撥', front.count(Fx.HIT) === 1 && front.count(Fx.RAM) === 0);
        const both = start(-1.4, 1.4);
        both.step((i) => ({ y: 1, punch: i ? -1 : 1 })).run(0.12, () => ({ y: 1 }));
        check('同時出手，兩邊都中', both.count(Fx.RAM) === 2);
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

    拖曳鉤() {
        const hook = () => { const g = new Stage(3); g.put([FLAT - 40, 0], [FLAT - 45.5, 0], [FLAT - 80, 0]); g.step((i) => ({ act: i === 1 })).run(0.3); check('鉤住了', g.count(Fx.HOOK) === 1 && g.match.hooks.partner(1) === 0 && g.match.hooks.partner(0) === 1); return g; };
        const a = hook();
        a.run(1.6, (i) => ({ y: i === 0 ? 0.6 : 0 }));
        check(`前車把後車帶起來（${a.match.carts[1].speed.toFixed(1)}）`, a.match.carts[1].speed > 3 && a.match.hooks.ropes[1].on);
        a.step((i) => ({ act: i === 1 })).run(0.3);
        check('再按一次就解開', a.count(Fx.UNHOOK) === 1 && !a.match.hooks.ropes[1].on);
        const b = hook();
        b.speed(0, 17).until('猛然拉開就會繃斷', () => b.count(Fx.SNAPPED) === 1, 2, (i) => (i === 0 ? { y: 1 } : { brake: true }));
        const c = hook(), edge = c.match.hooks.partner(0);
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
        check('照扣上時的前後', tie.line.join() === '0,1,2');
        match.put(2, ROUTE.tasks[match.mine.done].start + 28, -1.6);
        g.run(0.2, () => ({ brake: true }));
        check('超車之後還是一樣', tie.line.join() === '0,1,2' && match.spots[2].s > match.spots[0].s);
        fling(g, 2, 8);
        g.run(0.2, () => ({ brake: true }));
        check('最後一位掉下去，扯的是繩子上相鄰的人', g.log.some((e) => e.type === Fx.YANK && e.b === 1) && !g.log.some((e) => e.type === Fx.YANK && e.b === 0));
        match.leave(1);
        check('有人離開就全部解開', !match.work.tied && tie.knots.every((k) => !Object.values(k).some(Boolean)));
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

    卡在橋頭的夾角會有人來拉() {
        const task = ROUTE.tasks[job('生命繩')], g = new Stage(2), { match } = g;
        g.put([task.end - 0.5, 3.75], [task.end + 6, 0]);
        g.until('不會永遠卡著', () => match.carts[0].role === Role.HANG || match.carts[0].grounded, 3, () => ({ brake: true }));
        g.until('拉得上來', () => match.carts[0].role === Role.DRIVE && match.carts[0].grounded, 12, (i) => g.think(i));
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
        const { path } = new Stage(2).match.course, list = range(Math.floor(path.length / 10)).map((k) => ({ ...path.place(k * 10, 0, 0) }));
        check(`整條 ${path.length.toFixed(0)} 公尺`, Math.abs(path.length - 14400) < 1 && ROUTE.segments.length === 48 && ROUTE.areas.length === 8);
        check('沒有離原點太遠', list.every((p) => Math.abs(p.x) < 9000 && Math.abs(p.z) < 9000 && Math.abs(p.y) < 160));
        let near = Infinity;
        for (let i = 0; i < list.length; i++) for (let j = i + 28; j < list.length; j++) near = Math.min(near, Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z));
        check(`不同路段最近 ${near.toFixed(0)} 公尺`, near > 60);
        check('存點、機關、牌子都在路上', ROUTE.stops.every((s, k) => !k || s.s > ROUTE.stops[k - 1].s) && ROUTE.tasks.every((t, k) => t.to > t.from && (!k || t.from >= ROUTE.tasks[k - 1].to)));
        check('加速地板和磁力區都有', [Flow.BOOST, Flow.MAGNET, Flow.SPIN, Flow.STREAM, Flow.BELT].every((f) => ROUTE.currents.some((q) => q.kind === f)) && [Harm.LAVA, Harm.STEAM, Harm.CRUSHER, Harm.ICICLE, Harm.ROCK, Harm.ROLLER].every((h) => ROUTE.blasts.some((q) => q.kind === h)));
        return `不同路段最近也有 ${near.toFixed(0)} 公尺`;
    },

    被撞飛的距離和連撞都有算() {
        const g = new Stage(4), { match } = g, q = ROUTE.sweepers[0];
        g.put([q.s, 0], [q.s - 30, -3], [q.s - 30, 3], [q.s - 38, 0]);
        g.until('被採礦機掃飛', () => g.count(Fx.SWEPT) > 0, 12, () => ({ brake: true }));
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
            const p = new Practice(), { match } = p, bot = new Bot(0, 0, 12), seen = new Set<Fx>();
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
            check(`${players} 個人：還沒動就跑掉或被撞`, n === 4 || match.roster.every((i) => Math.abs(carts[i].at - at[i]) < 1 && carts[i].grounded));
            const act = (kind: string) => (match.crew.option(0)?.kind === kind ? { act: true, hold: true } : {});
            took.push((n === 0 ? run(2, () => (match.aim(0) >= 0 ? { punch: 1 } : {}), () => seen.has(Fx.HIT))
                : n === 1 ? run(5, () => ({ y: 1 }), () => seen.has(Fx.CRASH) || seen.has(Fx.JOIN))
                : n === 2 ? run(5, () => ({ x: 1, y: 0.2 }), () => match.pair(0))
                : n === 3 ? run(8, () => ({ y: 1, ...act('board') }), () => seen.has(Fx.BOARD))
                : n === 4 ? run(12, () => (match.crew.option(0)?.kind === 'rescue' || match.crew.men[1].puller === 0 ? { brake: true, ...act('rescue') } : { y: carts[0].speed < 5 ? 1 : 0 }), () => seen.has(Fx.SAVED))
                : n === DRILLS.length - 1 ? run(60, () => bot.think(match, DT), () => match.roster.every((i) => spots[i].s > ROUTE.falls[0].s1))
                : run(150, () => bot.think(match, DT), () => match.mine.done > done)).toFixed(0));
            check(`${players} 個人：安全繩練習要有相鄰的隊友被撞下橋、扯到玩家`, name !== '安全繩' || yanked);
        }
        return `2～6 人各花 ${took.join('、')} 秒`;
    }])),

    介面文字全程都對() {
        const words: Words = { act: '按住空白鍵', sides: ' A／D ', point: '按住空白鍵加 A W D ' }, names = ['小倉鼠', '小鴨', '小雞', '青蛙', '企鵝', '水豚'], all = new Map<string, Set<string>>(), cards = new Cards();
        const add = (kind: string, text: string | undefined, most: number) => {
            if (text === undefined) return;
            check(`${kind}的文字不對：「${text}」`, text.trim() && !/undefined|NaN|null|\[object|Infinity|  |， |還要 0/.test(text));
            check(`${kind}太長（${text.length} 個字）：「${text}」`, text.length <= most);
            all.set(kind, (all.get(kind) ?? new Set()).add(text.replace(/\d+/g, '0')));
        };
        const h = new Stage(4), { match: m } = h, titles = new Set<string>(), told = { rules: m, names, mine: [0], online: true, lastEvent: '', say: (text: string) => { if (text) add('事件', text, 26); } };
        let tick = 0;
        // 每 0.1 秒把每個人看到的每一句話都檢查一遍
        h.until('走到終點', () => {
            for (const e of m.events) for (const me of m.roster) { told.mine = [me]; narrate(told, e); }
            const s = m.carts[0].at, card = cards.step(m, s, DT, false);
            if (card) { titles.add(card.title); add('大字卡', card.title, 16); add('大字卡說明', card.text || '－', 32); }
            if (tick++ % 6 === 0) for (const i of m.roster) {
                const note = gateNote(m, i, names, words);
                if (note) { add('機關', note.text, 30); check('進度與人數對不上', note.duties.length === m.roster.length && note.progress >= -1 && note.progress <= 1.001); }
                add('前方', lookAhead(m, i)?.text, 28);
                add('追趕', chaser(m, i)?.name, 8);
                add('踏板', plateNote(m, i) || undefined, 28);
                const door = gathering(m, i);
                check('集合的人不對', !door || door.away.every((j) => m.roster.includes(j)) && door.left >= 0 && door.left <= TUNE.dashCount);
                check('段落或礦區不對', segmentAt(m, m.carts[i].at).name && ROUTE.areas[areaAt(m, m.carts[i].at)]);
            }
            return m.shared === m.last;
        }, 5400, (i) => h.think(i));
        check('每一段都有提醒，也沒有多寫', ROUTE.segments.every((q) => TIPS[q.name]) && Object.keys(TIPS).length === ROUTE.segments.length);
        const missed = [...ROUTE.areas.map((q) => q.name), '一半', '公里'].filter((word) => ![...titles].some((t) => t.includes(word)));
        check(`沒出現的大字卡：${missed.join('、')}`, !missed.length);
        if (process.env.SHOW) for (const [kind, list] of all) console.log(`【${kind}】\n  ${[...list].join('\n  ')}`);
        return [...all].map(([kind, list]) => `${kind} ${list.size} 種`).join('、');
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
