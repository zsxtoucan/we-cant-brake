import { Bot } from '../../assets/mine/scripts/sim/Bot';
import { Drive, IDLE, Role } from '../../assets/mine/scripts/sim/Cart';
import { Fx } from '../../assets/mine/scripts/sim/Events';
import { Match, SEATS } from '../../assets/mine/scripts/sim/Match';
import { Job, ROUTE } from '../../assets/mine/scripts/sim/Route';
import { DT, TUNE } from '../../assets/mine/scripts/sim/Tuning';
import { Phase } from '../../assets/mine/scripts/sim/Work';
import { dice } from './world';

// 2～6 人的規則測試，不經過網路：node build/rules.mjs [只跑名稱含這個字的，前面加 ! 是不跑]

function check(what: string, ok: unknown) {
    if (!ok) throw new Error(what);
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const stop = (name: string) => ROUTE.stops.findIndex((s) => s.name === name);
type Hands = (i: number, t: number) => Partial<Drive>;

/** 一場 n 個人的遊戲，操作由測試決定。 */
class Stage {
    readonly match = new Match(ROUTE);
    /** 發生過的事，照順序 */
    readonly log: { type: Fx; a: number; b: number; p: number; t: number }[] = [];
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
        for (const { type, a, b, p } of match.events) this.log.push({ type, a, b, p, t: this.t });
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

    where() {
        const { match } = this;
        return match.roster.map((i) => `${i}:${Role[match.carts[i].role]}@${match.carts[i].at.toFixed(0)}/${match.spots[i].d.toFixed(1)}`).join(' ') + ` 機關 ${match.mine.done} ${Phase[match.work.state.phase]}`;
    }
}

const WINCH = ROUTE.tasks[0], FERRY = ROUTE.tasks[1], LIFT = ROUTE.tasks[3];

/** n 個人都停在第 k 道絞盤的工作位上。 */
function atWinch(n: number, k = 0) {
    const g = new Stage(n), task = ROUTE.tasks[k];
    g.match.place(range(n).map((i) => ({ s: task.s - (i >> 1) * 5.4, d: (i % 2 ? 1 : -1) * task.side })), ROUTE.stops.filter((c) => c.s <= task.from + 10).length - 1, k);
    return g.run(0.5);
}

/** n 個人都開上第 k 道渡台。 */
function onFerry(n: number, k = 1) {
    const g = new Stage(n), task = ROUTE.tasks[k];
    g.match.place(range(n).map((i) => ({ s: task.start + ((Math.ceil(n / 2) - 1) / 2 - (i >> 1)) * 4.3, d: (i % 2 ? 1 : -1) * 3.4 })), ROUTE.stops.filter((c) => c.s <= task.start).length - 1, k);
    return g;
}

const CASES: Record<string, () => string | void> = {
    ...Object.fromEntries(range(SEATS - 1).map((k) => [`${k + 2} 人走完全程`, () => {
        const g = new Stage(k + 2), { match } = g;
        const took = g.until('走到終點', () => match.shared === match.last, 900, (i) => (match.carts[i].here ? g.think(i) : IDLE));
        check('四道機關都完成', match.mine.done === ROUTE.tasks.length && g.count(Fx.BRIDGE) === 2 && g.count(Fx.DOCK) === 2);
        return `${(took / 60).toFixed(1)} 分鐘，救援 ${match.team.saves} 次、撞擊 ${match.team.crashes} 次`;
    }])),

    ...Object.fromEntries(range(3).map((part) => [`亂開加上隨機進出（${part + 1}）`, () => {
        let minutes = 0;
        for (let seed = part * 100 + 1; seed <= part * 100 + 5; seed++) {
            const rnd = dice(seed), g = new Stage(2 + seed % 5), { match } = g, mood = range(SEATS).map(() => ({ until: 0, wild: false, d: { ...IDLE } }));
            let mark = 0, best = 0;
            while (match.shared < match.last) {
                g.step((i, t) => {
                    const m = mood[i];
                    if (!match.carts[i].here) return IDLE;
                    if (t > m.until) Object.assign(m, { wild: rnd() < 0.35 && !match.work.calm(match.carts[i]), until: t + 0.3 + rnd() * 3, d: { ...IDLE, x: rnd() < 0.5 ? 0 : rnd() * 2 - 1, y: rnd() < 0.7 ? 1 : -1, yaw: match.spots[i].yaw + rnd() * 2 - 1, brake: rnd() < 0.2, hold: rnd() < 0.2 } });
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
                check(`第 ${seed} 場卡住 4 分鐘（${g.where()}）`, g.t - mark < 240);
            }
            minutes += g.t / 60;
        }
        return `5 場都走完，共 ${minutes.toFixed(0)} 分鐘`;
    }])),

    絞盤要每個人都拉緊() {
        for (let n = 2; n <= SEATS; n++) for (const lazy of range(n)) {
            const g = atWinch(n);
            g.run(6, (i) => ({ hold: i !== lazy }));
            check(`${n} 人時少了第 ${lazy} 位也打開了`, g.match.mine.done === 0 && g.match.work.state.hold === 0);
            const took = g.until('橋放下', () => g.match.mine.done === 1, 4, () => ({ hold: true }));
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
        check('還沒撐滿', g.match.mine.done === 0);
        g.until('撐滿後放下', () => g.match.mine.done === 1, 1.6, () => ({ hold: true }));
    },

    一個人輪流跑兩邊過不了() {
        const g = atWinch(2), { match } = g;
        g.run(25, (i, t) => { // 第 1 位不動；第 0 位拉一下左邊就跑去右邊拉，來回跑
            if (i) return {};
            const at = match.spots[0], side = Math.floor(t / 4) % 2 ? 1 : -1, off = side * WINCH.side - at.d;
            return Math.abs(off) < 2 ? { hold: true } : { x: Math.sign(off) };
        });
        check('橋沒有放下', match.mine.done === 0);
    },

    搭便車的人也有自己的繩子() {
        const g = new Stage(4), { match } = g;
        g.put([WINCH.s - 12, -3], [WINCH.s - 12, 3], [WINCH.s - 12, -5], [WINCH.s - 12, 5]); // 已經過了存點圈，不會路過就領到新車
        for (const [rider, host] of [[2, 0], [3, 1]]) { match.carts[rider].hasCart = false; match.carts[rider].role = Role.FOOT; match.carts[rider].x = match.carts[host].x + 1.5; match.carts[rider].z = match.carts[host].z; }
        g.until('兩個人都上車', () => match.carts[2].role === Role.RIDE && match.carts[3].role === Role.RIDE, 3, (i, t) => ({ act: i > 1 && t % 0.5 < DT }));
        g.until('開到工作位', () => match.work.ready(0) && match.work.ready(1), 12, (i) => (i < 2 ? g.think(i) : {}));
        check('乘客跟著就位', match.work.ready(2) && match.work.ready(3));
        g.run(3, (i) => ({ hold: i !== 3 }));
        check('乘客不拉就不會開', match.mine.done === 0 && match.carts[2].role === Role.RIDE);
        g.until('四個人一起拉就開', () => match.mine.done === 1, 4, () => ({ hold: true }));
        check('按空白鍵沒有變成跳車', match.carts[2].role === Role.RIDE && match.carts[3].role === Role.RIDE);
    },

    機關沒完成就過不去() {
        for (const [k, task] of ROUTE.tasks.entries()) {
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
        const took = g.until('靠岸', () => match.mine.done === 2, 40, (i) => g.think(i));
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
        g.until('重新拉緊還是過得去', () => match.mine.done === 2, 40, (i) => g.think(i));
    },

    升降機兩組交換工作() {
        for (const n of [2, 3, 4, 5, 6]) {
            const g = onFerry(n, 3), { match } = g, low = match.course.path.at(LIFT.start).y;
            const jobs = range(n).map((i) => match.work.pulls(i));
            match.mine.done = 1;
            check('和渡台的工作相反', range(n).every((i) => match.work.pulls(i) !== jobs[i]) && jobs.includes(true) && jobs.includes(false));
            match.mine.done = 3;
            g.until(`${n} 人升到上面`, () => match.mine.done === 4, 40, (i) => g.think(i));
            check('升高 22 公尺', match.roster.every((i) => Math.abs(match.carts[i].y - low - 22) < 0.2));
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
        g.until('四個人一起到對岸', () => match.mine.done === 2, 60, (i) => (match.carts[i].here ? g.think(i) : IDLE));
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
        const join = () => { g.put([140, -1.1], [140, 1.1], [120, 0]); g.until('合車', () => match.pair(0)?.locked && match.mate(0) === 1, 3, (i) => ({ x: i === 0 ? 0.4 : i === 1 ? -0.4 : 0 })); };
        join();
        g.run(4, (i) => ({ y: i === 2 ? (match.carts[2].speed < 3 ? 1 : 0) : 0 }));
        check('輕輕靠上不會三台扣在一起', match.mate(0) === 1 && !match.pair(2));
        join();
        const hit = g.until('撞上', () => g.log.some((e) => (e.type === Fx.CRASH || e.type === Fx.SWIPE) && e.a === 2), 4, (i) => ({ y: i === 2 ? 1 : 0 }));
        g.run(0.1);
        const [a, b, c] = match.carts;
        check(`兩台一起被推出去（${a.speed.toFixed(1)}、${b.speed.toFixed(1)}）`, hit > 0 && match.mate(0) === 1 && a.speed > 4 && Math.abs(a.speed - b.speed) < 1 && c.speed < 6);
        join();
        match.put(2, 136.4, -1.1);
        g.step((i) => ({ punch: i === 2 ? 1 : 0 }));
        g.run(0.3);
        check('撥中雙人車，兩台一起移動', g.log.some((e) => e.type === Fx.HIT) && match.mate(0) === 1 && match.spots[0].d > -0.8 && match.spots[1].d > 1.4);
    },

    兩組車鉤同時存在() {
        const g = new Stage(6), { match } = g;
        g.put([140, -8], [140, -5.8], [140, -1.1], [140, 1.1], [140, 6], [140, 8.2]);
        g.until('三組都合起來', () => match.bonds.every((b) => b.locked), 3, (i) => ({ x: i % 2 ? -0.4 : 0.4 }));
        check('各自的隊友', [1, 0, 3, 2, 5, 4].every((j, i) => match.mate(i) === j));
        g.until('中間那組拉開', () => !match.pair(2), 2, (i) => ({ x: i === 2 ? -1 : i === 3 ? 1 : 0 }));
        check('別組不受影響', match.mate(0) === 1 && match.mate(4) === 5 && g.count(Fx.SNAP) === 1);
    },

    兩個人同時掛著各自有人拉() {
        const g = new Stage(4), { match } = g, s = 665; // 第 3 段的窄橋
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
        g.put([200, 0], [198, 1], [198, -1], [202, 1.4], [202, -1.4], [197, 0]);
        for (const c of match.carts.slice(1)) { c.hasCart = false; c.role = Role.FOOT; }
        g.until('全部上車', () => match.carts.slice(1).every((c) => c.role === Role.RIDE), 6, (i, t) => (i ? { ...g.think(i), act: t % 0.4 < DT } : {}));
        check('每個人的位子不同', new Set(match.crew.men.slice(1).map((m) => m.seat)).size === 5);
        let top = 0;
        g.run(4, (i) => { top = Math.max(top, driver.speed); return i ? { y: 1 } : g.think(0); });
        check(`五個人一起推也不會無限加速（${top.toFixed(1)}）`, top > TUNE.maxSpeed + 1 && top <= TUNE.maxSpeed + TUNE.pushLimit + 0.5);
        g.until('大家都領到新車', () => match.carts.every((c) => c.role === Role.DRIVE), 40, (i) => g.think(i));
    },

    採礦機會掃飛人也停得下來() {
        const g = new Stage(2), { match } = g, q = ROUTE.sweepers[0];
        g.put([q.s, 0], [q.s - 20, 0]);
        g.until('被掃飛', () => g.count(Fx.SWEPT) > 0, 6);
        const plate = ROUTE.plates.find((p) => p.group === q.group)!;
        match.place([{ s: q.s - 20, d: 0 }, { s: plate.s, d: plate.d }], match.shared, 1);
        g.run(1.5, (i) => ({ brake: i === 1 }));
        const { d } = match.sweeper(0);
        g.run(3, (i) => ({ brake: i === 1 }));
        check('有人踩著踏板就停住', match.gangs[q.group].rate === 0 && match.sweeper(0).d === d);
        match.put(1, plate.s + 12, 0);
        g.run(4.5);
        check('離開後過一下又開始動', match.gangs[q.group].rate > 0.5);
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
        const race = (lead: number) => { g.put([545 + lead, -6], [545 + lead, 6], [545, 0]); g.run(1.6, (i) => (i === 2 ? { y: 1 } : { brake: true })); return match.carts[2].speed; };
        const usual = race(10), fast = race(65);
        check(`落後時比較快（${usual.toFixed(1)}、${fast.toFixed(1)}）`, usual < TUNE.maxSpeed + 0.1 && fast > TUNE.maxSpeed * 1.15);
        g.put([740, 0], [740, 3], [640, 0]);
        g.step((i) => ({ act: i === 2, brake: i < 2 }));
        g.until('安全繩帶到隊友車上', () => match.carts[2].role === Role.RIDE, 4, (i) => ({ brake: i < 2 }));
        check('事件', g.count(Fx.CALL) === 1 && match.crew.men[2].host >= 0 && Math.abs(match.carts[2].at - 740) < 5);
        return `落後時最快 ${fast.toFixed(1)} m/s（平常 ${usual.toFixed(1)}）`;
    },

    全隊都沒車才重來() {
        const g = new Stage(4), { match } = g;
        g.put([700, -3], [700, 3], [705, -3], [705, 3]);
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
    if (only && name.includes(only.replace('!', '')) === only.startsWith('!')) continue;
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
