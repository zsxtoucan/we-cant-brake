import { Bot } from '../../assets/mine/scripts/sim/Bot';
import { IDLE, Role } from '../../assets/mine/scripts/sim/Cart';
import { Fx } from '../../assets/mine/scripts/sim/Events';
import { Match, SEATS } from '../../assets/mine/scripts/sim/Match';
import { HIGHS, ROUTE, TRIAL } from '../../assets/mine/scripts/sim/Route';
import { DT } from '../../assets/mine/scripts/sim/Tuning';

// 量每一段路有多難：node build/track.mjs [第幾段～第幾段] [人數]
// 環境變數 TRIAL=1 改量 1 公里試玩路線、HIGHS=1 改量高低礦坑；AT=1 會多列出每件事在這一段的第幾公尺、離中心線多遠；TRACE=秒 會每隔幾秒列出大家在哪裡、多快。「會開的」是一般電腦駕駛一起走完這一段要幾秒、出幾次事；「只踩油門」是照著路線轉向、但從不煞車也不等時機的車，平均每台出幾次事。後面那個太少，就是還能一路踩到底。「要慢下來」是會開的車自己一個人走，在第幾公尺慢到時速多少。

const WAY = process.env.HIGHS ? HIGHS : process.env.TRIAL ? TRIAL : ROUTE;
const [from, to = from] = (process.argv[2] ?? `1~${WAY.segments.length}`).split(/[~-]/).map(Number), players = Number(process.argv[3] ?? 4);
const LIMIT = 300, TRACE = Number(process.env.TRACE ?? 0), HARD = [Fx.HANG, Fx.PLUNGE, Fx.WRECK, Fx.BONK, Fx.BLAST, Fx.SWEPT, Fx.SPRING, Fx.ROLLED, Fx.WRONG, Fx.SHUT, Fx.SUNK, Fx.RESET];
const range = (n: number) => Array.from({ length: n }, (_, i) => i), name = (f: Fx) => Fx[f];

/** 從第 k 段開頭跑到 end：回傳花了幾秒、每種事各幾次、有沒有到。 */
function run(k: number, n: number, rash: boolean, end: number, first = 0) {
    const match = new Match(WAY), bots = range(SEATS).map((i) => new Bot(i, [0, -0.6, 0.6, -0.3, 0.3, 0.85][(i + first) % SEATS], 15.1 - i * 0.3, rash)), count = new Map<Fx, number>(), s0 = WAY.segments[k].s, stop = k ? WAY.stops.findIndex((q) => q.s > s0 - 20 && q.s < s0) : 0;
    match.begin(range(n), stop);
    const spots: string[] = [];
    const brakes: { at: number; v: number }[] = [];
    let t = 0, far = 0, fast = false, low = 99, where = 0;
    const finished = () => (rash ? match.roster.some((i) => match.carts[i].at > end) : match.roster.every((i) => match.carts[i].at > end));
    while (!finished() && t < (rash || n < 2 ? 90 : LIMIT)) {
        match.step(range(SEATS).map((i) => (match.carts[i].here ? bots[i].think(match, DT) : IDLE)));
        t += DT;
        if (TRACE && !rash && n > 1 && t % TRACE < DT) console.log(`${t.toFixed(1).padStart(6)}  ${match.roster.map((i) => `${Role[match.carts[i].role][0]}${(match.carts[i].at - s0).toFixed(1).padStart(6)}/${match.spots[i].d.toFixed(1).padStart(5)} ${match.carts[i].speed.toFixed(1).padStart(4)}`).join('  ')}  機關 ${match.mine.done}`);
        for (const e of match.events) { if (HARD.includes(e.type) && e.a >= 0) spots.push(`${name(e.type)}${e.a}@${(match.spots[e.a].s - s0).toFixed(0)}/${match.spots[e.a].d.toFixed(0)}`); count.set(e.type, (count.get(e.type) ?? 0) + 1); bots.forEach((b) => b.hear(e)); }
        far = Math.max(...match.roster.map((i) => match.carts[i].at));
        const { speed, role } = match.carts[0]; // 記下每次慢下來的地方：從快到慢、再回到快，中間最慢的那一點
        if (role === Role.DRIVE && fast && speed < low) { low = speed; where = match.spots[0].s - s0; }
        if (fast && low < 10.4 && speed > low + 1.6) { brakes.push({ at: where, v: low }); low = 99; fast = false; }
        if (speed > 10.8 && !fast) { fast = true; low = 99; }
    }
    return { t, brakes, count, spots, ok: finished(), far: far - s0, where: match.roster.map((i) => `${i}:${Role[match.carts[i].role]}@${(match.carts[i].at - s0).toFixed(0)}/${match.spots[i].d.toFixed(1)}`).join(' ') + ` 機關 ${match.mine.done}` };
}

let total = 0;
console.log('段　　　　　　　　　　　會開的：秒／出事　　　　　　　　　　　　　只踩油門：每台出事、平均時速');
for (let k = (from || 1) - 1; k < Math.min(to || WAY.segments.length, WAY.segments.length); k++) {
    const { s, name: title } = WAY.segments[k], task = WAY.tasks.find((q) => q.from > s && q.from < s + 300), end = Math.min(s + 292, WAY.stops[WAY.stops.length - 1].s - 2), list = (c: Map<Fx, number>) => HARD.filter((f) => c.get(f)).map((f) => `${name(f)} ${c.get(f)}`).join('、') || '沒有';
    const good = run(k, players, false, end), open = Math.min(end, task?.from ?? Infinity), wilds = [0, 2, 4].map((first) => run(k, 2, true, open, first)), solo = run(k, 1, false, open - 14), each = (f: Fx) => wilds.reduce((n, w) => n + (w.count.get(f) ?? 0), 0) / 6, hits = HARD.reduce((n, f) => n + each(f), 0); // 踩到底的跑三組、各靠不同的邊，平均起來才準
        const pace = wilds.reduce((n, w) => n + w.far / w.t * 3.6, 0) / 3, stuck = wilds.filter((w) => !w.ok).map((w) => w.far.toFixed(0));
    total += good.t;
    if (process.env.AT) console.log(`   會開的：${good.spots.join(' ')}\n   油門：${wilds.map((w) => w.spots.slice(0, 14).join(' ')).join('｜')}`);
    console.log(`${String(k + 1).padStart(2)} ${title.padEnd(9, '　')} ${good.ok ? `${good.t.toFixed(0).padStart(4)} 秒` : `  沒走完（${good.where}）`}　${list(good.count)}\n${' '.repeat(26)}油門 ${hits.toFixed(1)} 次　${pace.toFixed(0)} km/h　${HARD.filter(each).map((f) => `${name(f)} ${each(f).toFixed(1)}`).join('、') || '沒有'}${stuck.length ? `　三組有 ${stuck.length} 組卡在 ${stuck.join('、')} m` : ''}\n${' '.repeat(26)}要慢下來 ${solo.brakes.length} 次：${solo.brakes.map((q) => `${q.at.toFixed(0)}m/${(q.v * 3.6).toFixed(0)}`).join('、')}${solo.ok ? '' : `（一個人走不完：${solo.where}）`}`);
}
console.log(`一共 ${(total / 60).toFixed(1)} 分鐘`);
