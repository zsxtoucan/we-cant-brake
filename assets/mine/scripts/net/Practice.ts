import { Bot } from '../sim/Bot';
import { Cart, Drive, IDLE, Role } from '../sim/Cart';
import { Fx } from '../sim/Events';
import { Job, Route } from '../sim/Layout';
import { Cruise, Match } from '../sim/Match';
import { ROUTE, ROUTES } from '../sim/Route';
import { DT, TUNE } from '../sim/Tuning';
import type { Session, Shown } from './Session';
import { View } from './View';

/** 每位電腦隊友喜歡靠哪邊開、平常開多快 */
const HABITS = [[0, 14.4], [-0.55, 14.9], [0.55, 14.4], [-0.25, 13.9], [0.3, 14.2], [0.85, 13.7]];
/** 練習時，玩家做到了這些事，電腦隊友就不必再停著等 */
const DONE = new Set([Fx.HOOK, Fx.CRASH, Fx.SWIPE, Fx.JOIN, Fx.SAVED, Fx.FISHED, Fx.SLIP, Fx.ROPED, Fx.RESET]);
/** 玩家開到所有隊友前面這麼遠，也不用再等 m */
const PAST = 8;
/** 練習的場面擺在哪裡：平直沒有障礙的一段、左半邊斷掉的地方；機關前面幾公尺 */
const FLAT = 582, GAP = 720, BEFORE = 12;
/** 安全繩練習：隊友在橋上被往旁邊撞多快 m/s、離玩家幾公尺以內才撞、沒掉下去的話隔幾秒再撞；路兩邊多遠都是空的才算吊橋；玩家要離門幾公尺，門樑才不會擋住鏡頭；前後幾公尺內沒有別的車才算淨空 */
const SHOVE = 11, CLOSE = 8, AGAIN = 3, NARROW = 4.6, PASSED = 13, CLEAR = 3.8;
/** 練習項目：前五項兩個人就能練；接著六項是全員合作的機關，最後一項是崩落橋 */
export const DRILLS = ['抓鉤', '追撞', '合體', '復活', '救援', '開橋', '渡台', '接力', '報路', '安全繩', '撞牆', '崩落橋'];
const JOBS = [Job.WINCH, Job.FERRY, Job.RELAY, Job.SCOUT, Job.ROPE, Job.RAM];

/** 電腦隊友在等什麼：沒有、等玩家先動一下、停在原地給玩家練習 */
enum Rest { NONE, START, DRILL }

/** 單機練習：同一份規則直接在這台電腦上跑，隊友由電腦駕駛，或由第二位玩家用同一台電腦開。 */
export class Practice implements Session {
    match = new Match(ROUTE);
    view = new View(this.match);
    /** 第二台車由電腦開；關掉就給第二位玩家 */
    botOn = true;
    /** 連你一共幾個人、哪一條路線（ROUTES 的編號）、從第幾個存點出發、要不要自動滑行 */
    players = 4;
    route = 0;
    stop = 0;
    cruise = Cruise.TRIAL;
    /** 用練習項目跳過路段；這一輪不算冒險進度 */
    drilled = false;
    private bots: Bot[] = [];
    private rest = Rest.NONE;
    private pairDrill = false;
    private left = 0;
    /** 安全繩練習：幾秒後可以把相鄰的隊友撞下橋；玩家被扯過一次之後就不再演，是 -1 */
    private mishap = -1;
    private readonly shown: Shown[] = [];

    /** 由電腦駕駛。 */
    private auto(i: number) {
        return i > 1 || i === 1 && this.botOn;
    }

    frame(_now: number, dt: number, hand: (i: number) => Drive) {
        const { match } = this;
        match.pace.cruise = this.rest ? Cruise.OFF : this.cruise; // 停著等的時候，車子不能自己滑走
        this.left += Math.min(dt, 0.1);
        for (; this.left >= DT; this.left -= DT) {
            const list = match.carts.map((c, i) => (!c.here ? IDLE : !this.auto(i) ? hand(i) : this.rest ? { ...IDLE, yaw: match.spots[i].yaw } : this.bots[i].think(match, DT)));
            const mine = list.filter((_, i) => !this.auto(i)), retry = mine.some((d) => d.retry);
            // 合體練習的電腦同伴等玩家起步才從右側靠過來，碰上後就交回一般 AI。
            if (this.pairDrill && this.botOn && this.rest === Rest.DRILL && !match.pair(0) && (list[0].y > 0 || list[0].x > 0)) {
                list[1] = { ...IDLE, x: -1, y: 0.35, yaw: match.spots[1].yaw };
            }
            if (this.rest === Rest.START && mine.some((d) => d.x || d.y || d.punch || d.act) || this.rest === Rest.DRILL && this.passed()) this.rest = Rest.NONE;
            match.step(list.map((d) => ({ ...d, retry }))); // 單機時一個人按就重來
            if (this.mishap >= 0) this.knock();
            this.view.advance();
            for (const event of match.events) {
                if (this.rest === Rest.DRILL && DONE.has(event.type)) this.rest = Rest.NONE;
                if (event.type === Fx.YANK && event.b === 0) this.mishap = -1;
                for (const b of this.bots) b.hear(event);
            }
            this.show();
        }
        this.view.draw(this.left / DT, dt);
    }

    /** 剛發生的事交給畫面演出。 */
    private show() {
        for (const event of this.match.events) this.shown.push({ event, age: 0, play: true, sure: true });
    }

    private passed() {
        const { carts, roster } = this.match, ahead = (c: Cart) => carts[0].at > c.at + PAST;
        return roster.every((i) => i === 0 || ahead(carts[i]) || carts[i].role === Role.HANG);
    }

    /** 照 players、route 與 stop 開始新的一輪；電腦隊友等玩家先動。 */
    start(players = this.players, stop = this.stop) {
        this.deal(ROUTES[this.route], players, stop);
    }

    /** 大家站上這條路線的起跑點。換了路線，match 與 view 也會換成新的。 */
    private deal(route: Route, players: number, stop: number) {
        if (this.match.route !== route) {
            this.match = new Match(route);
            this.view = new View(this.match);
        }
        this.bots = HABITS.map(([lane, pace], i) => new Bot(i, lane, pace, false, this.botOn && route.gongs.length > 0));
        this.match.begin(HABITS.slice(0, players).map((_, i) => i), stop);
        this.match.events.length = this.shown.length = 0;
        this.rest = Rest.START;
        this.drilled = false;
        this.pairDrill = false;
        this.mishap = -1;
        this.view.reset();
    }

    /** 開始第幾項練習，順序和 DRILLS 相同。練習的場面都在完整路線上。 */
    exercise(n: number) {
        if (this.match.route !== ROUTE) this.deal(ROUTE, this.match.roster.length, 0);
        this.drilled = true;
        this.pairDrill = n === 2;
        this.mishap = JOBS[n - 5] === Job.ROPE ? 0 : -1;
        const at = (s: number, d = 0) => ({ s, d });
        if (n === 0) this.drill([at(FLAT), at(FLAT + 11, -2.6)], FLAT - 12);
        else if (n === 1) this.drill([at(FLAT), at(FLAT + 11.4)], FLAT - 12);
        else if (n === 2) this.drill([at(FLAT, -1.3), at(FLAT, 1.3)], FLAT - 12);
        else if (n === 3) { // 你的車解體，彈到隊友頭上；他繼續開，8 秒後你的空車會追上來
            this.drill([at(FLAT), at(FLAT + 5.2)], FLAT - 66, ({ crew }) => crew.wreck(0, TUNE.wreckSpeed)); // 其他人排遠一點，才一定彈到前面那位頭上
            this.show();
            this.rest = Rest.NONE;
        }
        else if (n === 4) this.drill([at(GAP - 7, -3), at(GAP - 2.8, -3)], GAP - 22, ({ hooks, carts: [, mate], spots: [, { fx, fz }] }) => { // 車鉤連著的隊友衝出斷口：你把他拉住
            hooks.attach(0, 1);
            mate.vx = fx * 13;
            mate.vz = fz * 13;
        });
        else if (n - 5 < JOBS.length) this.approach(ROUTE.tasks.find((t) => t.job === JOBS[n - 5])!.from - BEFORE);
        else this.approach(ROUTE.falls[0].s0 - ROUTE.falls[0].gather - BEFORE);
    }

    /** 安全繩練習：和玩家相鄰的隊友走到吊橋上，就被撞出去，讓玩家練習怎麼頂住。 */
    private knock() {
        const { match } = this, { tie, carts, spots, work, course, roster } = match;
        this.mishap = Math.max(0, this.mishap - DT);
        if (this.mishap > 0 || !work.tied || spots[0].s < work.task!.start + PASSED || roster.some((k) => carts[k].role !== Role.DRIVE)) return;
        const bridge = (s: number) => course.top(s, NARROW) === null && course.top(s, -NARROW) === null, line = tie.line(0), n = line.indexOf(0), j = line[n + 1] ?? line[n - 1]; // 繩子上在玩家後面的那一位，扯得比較明顯；後面沒有人才撞前面的
        if (!carts[j].grounded || !bridge(spots[j].s) || !bridge(spots[j].s + 4) || Math.abs(spots[j].s - spots[0].s) > CLOSE) return;
        const c = carts[j], { s, d, rx, rz } = spots[j], near = d < 0 ? -1 : 1, side = [near, -near].find((to) => roster.every((k) => k === j || Math.abs(spots[k].s - s) > CLEAR || (spots[k].d - d) * to < 0)); // 往比較近的那一側撞；那邊有人擋著就換另一側
        if (side === undefined) return;
        c.vx += rx * side * SHOVE;
        c.vz += rz * side * SHOVE;
        match.fx(Fx.BONK, j, -1, 0, SHOVE, c.x - rx * side, c.y + 0.8, c.z - rz * side, 0.7);
        this.mishap = AGAIN;
    }

    /** 擺好練習的場面：list 是前幾位的位置，其他人排在 parked 後面停著。mess 可以再改車的狀態。 */
    private drill(list: { s: number; d: number }[], parked: number, mess?: (match: Match) => void) {
        const { match } = this, row = match.roster.map((_, k) => list[k] ?? { s: parked - 5 * ((k - list.length) >> 1), d: (k - list.length) % 2 ? 4 : -4 });
        match.place(row);
        mess?.(match);
        for (const b of this.bots) b.reset();
        this.rest = Rest.DRILL;
        this.view.reset();
    }

    /** 全員排在里程 s 前面的路上，準備練習那裡的機關；電腦隊友等玩家先動。 */
    private approach(s: number) {
        const { match } = this;
        match.place(match.roster.map((_, k) => ({ s: s - 5 * (k >> 1), d: k % 2 ? 2.2 : -2.2 })));
        for (const b of this.bots) b.reset();
        this.rest = Rest.START;
        this.view.reset();
    }

    take() {
        return this.shown.splice(0);
    }
}
