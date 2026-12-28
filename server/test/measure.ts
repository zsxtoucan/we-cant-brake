import { Drive, IDLE, Role } from '../../assets/mine/scripts/sim/Cart';
import { Fx, idOf } from '../../assets/mine/scripts/sim/Events';
import { Bot } from '../../assets/mine/scripts/sim/Bot';
import { ROUTE, ROUTES, startsOf } from '../../assets/mine/scripts/sim/Route';
import { dice, fxName, Line, Player, World } from './world';

// 量每台電腦在同一時刻畫出來的位置差多少、同一件事各在什麼時候演出。以第一台為準，和其他每一台比。

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
export const quantile = (list: number[], q: number) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : 0; };
/** 撞擊、合車、拉人、上下車大家應該同時看到；丟鉤子的起手是按下就播，別人最快也要等消息送到，所以分開看 */
const IMPACT = new Set([Fx.CRASH, Fx.SWIPE, Fx.JOIN, Fx.SNAP, Fx.PART, Fx.WRECK, Fx.HANG, Fx.PLUNGE, Fx.SAVED, Fx.RESET, Fx.GRAB, Fx.BOARD, Fx.SCOOP, Fx.JUMP, Fx.CALL, Fx.SWEPT, Fx.BRIDGE, Fx.SAIL, Fx.SHIFT, Fx.SLIDE, Fx.DOCK,
    Fx.HOOK, Fx.UNHOOK, Fx.SNAPPED, Fx.CLASPED, Fx.LEVER, Fx.BLAST, Fx.RELAY, Fx.CROSSED, Fx.SHUT, Fx.WRONG, Fx.TIED, Fx.CRUMBLE, Fx.CRACK, Fx.BREAK, Fx.GIANT, Fx.ROLLED, Fx.READY, Fx.SUNK, Fx.OPENED, Fx.SLIP, Fx.ROPED, Fx.KNOCK, Fx.CLASP, Fx.REJOIN, Fx.FLUNG, Fx.LEASH, Fx.FREED, Fx.NET, Fx.GONG]), DIRECT = new Set([Fx.THROW]);
/** 各場輪流從這幾段的開頭出發，八個礦區、每一種路況與機關都會測到；每種線路從不同的地方輪起 */
const STARTS = [1, 18, 9, 27, 40, 4, 34, 46, 13, 28, 37, 11, 20, 32, 17, 23].map((k) => ROUTE.stops.findIndex((s) => s.name === (k > 1 ? `第 ${k - 1} 段` : '起點')));

/** 開好一場：幾條線路就是幾個人，route 是哪一條路線，等到倒數結束才回傳。 */
export function setup(lines: Line[], seed: number, fps: number[] = [], stop = 0, route = 0) {
    const rnd = dice(seed), w = new World(lines.map((line, i): Player => ({ up: line, down: line, fps: fps[i] ?? 60, clock: rnd() * 1e6, drift: (rnd() - 0.5) * 1e-4 })), rnd, route);
    w.run(1000);
    w.server.begin(w.now, 1500, lines.map((_, i) => i), stop, route);
    w.run(2000);
    return w;
}

/** 以第一台的每一幀為準，取其他台前後兩幀補間到同一時刻，回傳每台車的位置差 m、車頭方向差（度），坐在頭上的人晃動差多少 m（沒有是 -1）。 */
export function compare(w: World, from: number, to = Infinity) {
    const out: { t: number; d: number; turn: number; swing: number }[] = [], [one, ...others] = w.frames;
    for (const two of others) {
        let k = 0;
        for (const f of one) {
            if (f.t < from || f.t > to) continue;
            while (k + 1 < two.length && two[k + 1].t < f.t) k++;
            const p = two[k], q = two[k + 1];
            if (!q || p.t > f.t) continue;
            const u = (f.t - p.t) / (q.t - p.t);
            f.at.forEach((c, i) => {
                const a = p.at[i], b = q.at[i];
                if (!c || !a || !b || a[4] !== b[4] || c[4] !== a[4]) return; // 正好回存點的那一瞬間
                const turn = c[5] - (u < 0.5 ? a : b)[5];
                const gap = (...list: number[]) => Math.hypot(...list.map((n) => c[n] - (a[n] + (b[n] - a[n]) * u)));
                out.push({ t: f.t, d: gap(0, 1, 2), swing: c[3] === Role.RIDE && a[3] === Role.RIDE ? gap(6, 7) : -1, turn: Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * 180 / Math.PI });
            });
        }
    }
    return out;
}

export function events(w: World) {
    const impact: number[] = [], direct: number[] = [], alone: string[] = [];
    for (const played of w.played.slice(1)) {
        const rest = [...played];
        for (const e of w.played[0]) {
            const { type } = e.event, id = idOf(e.event);
            if (!IMPACT.has(type) && !DIRECT.has(type) || e.t > w.now - 1500) continue;
            const j = rest.findIndex((o) => idOf(o.event) === id && Math.abs(o.t - e.t) < 500);
            if (j < 0) { if (IMPACT.has(type)) alone.push(fxName(type)); } else { (IMPACT.has(type) ? impact : direct).push(Math.abs(rest[j].t - e.t)); rest.splice(j, 1); }
        }
    }
    return { impact, direct, alone };
}

export function report(name: string, lines: Line[], seconds: number, games: number, seed: number, fps?: number[], route = 0) {
    const starts = route ? startsOf(ROUTES[route]) : STARTS;
    const diffs: number[] = [], turns: number[] = [], impact: number[] = [], direct: number[] = [], lead: number[] = [], wind: number[] = [], alone: string[] = [], n = lines.length;
    let ghosts = 0, fixes = 0, bytes = 0, sent = 0, time = 0, far = 0;
    for (let g = 0; g < games; g++) {
        const w = setup(lines, seed + g * 7, fps, starts[(g + name.length * 5) % starts.length], route), start = w.now;
        w.run(seconds * 1000);
        for (const c of compare(w, start)) { diffs.push(c.d * 100); turns.push(c.turn); }
        const e = events(w);
        impact.push(...e.impact); direct.push(...e.direct); alone.push(...e.alone);
        for (const c of w.clients) { ghosts += c.stats.ghosts; fixes += c.stats.fixes; }
        lead.push(w.server.leadNow(w.now));
        wind.push(w.server.match.pace.wind * 60);
        bytes += w.traffic.down / n; sent += w.traffic.sent / n; time += w.now / 1000;
        far += w.server.match.mine.done;
    }
    const row = { p50: quantile(diffs, 0.5), p95: quantile(diffs, 0.95), p99: quantile(diffs, 0.99), hit: quantile(impact, 0.5), hit95: quantile(impact, 0.95), alone: alone.length / Math.max(1, impact.length), ghosts };
    const f = (v: number, d = 1, w = 5) => v.toFixed(d).padStart(w);
    console.log(`${name}（${n} 人）\n   位置差 cm：中位 ${f(row.p50)}　95% ${f(row.p95)}　99% ${f(row.p99)}　超過 0.5 m 的時間 ${f(diffs.filter((d) => d > 50).length / diffs.length * 100, 2)}%　車頭方向差：中位 ${f(quantile(turns, 0.5))}°　95% ${f(quantile(turns, 0.95))}°\n   撞擊、拉人、上下車、機關 ${impact.length} 件，兩邊差 ms：中位 ${f(row.hit, 0, 3)}　95% ${f(row.hit95, 0, 3)}｜丟鉤子起手 ${direct.length} 件：中位 ${f(quantile(direct, 0.5), 0, 3)}　95% ${f(quantile(direct, 0.95), 0, 3)}\n   只有一邊看到 ${alone.length}${alone.length ? `（${[...new Set(alone)].join('、')}）` : ''}　先播了但沒發生 ${ghosts}　校正 ${f(fixes / games / n / seconds * 60, 0, 1)} 次/分　領先 ${f(quantile(lead, 0.5), 0, 1)} ms、前搖 ${f(quantile(wind, 0.5), 0, 1)} 步　每人下行 ${f(bytes / time / 1024, 1, 1)} KB/s、上行每秒 ${f(sent / time, 0, 1)} 則　打開機關 ${far} 道`);
    return row;
}

/** 生命繩：有人一直開下橋，隊友過 0.1～0.55 秒才反應過來踩煞車。比對每台電腦看到的那一下拉扯，回傳力道不一樣或只有一邊看到的比例。 */
export function tug(name: string, line: Line, games: number, seed: number) {
    const stop = ROUTE.stops.findIndex((s) => s.name === '第 39 段'), apart: number[] = [];
    let all = 0, off = 0;
    for (let g = 0; g < games; g++) {
        const w = setup(Array<Line>(4).fill(line), seed + g * 11, [], stop), rnd = dice(seed + g), diver = 1 + g % 3;
        let next = 0, side = 1;
        w.hands = w.hands.map((hand, i) => {
            let seen = 0, wait = 0, was = -1, last: Drive = IDLE;
            return (p, now) => {
                const own = hand(p, now), { match } = p, { role } = match.carts[i], { s, yaw } = match.spots[i], out = match.roster.findIndex((j) => j !== i && match.carts[j].role === Role.HANG);
                if (out !== was) { was = out; seen = now; wait = 100 + rnd() * 450; }
                if (role === Role.HANG && i === diver && now > next) { next = now + 4000; side = -side; }
                if (role !== Role.DRIVE) return own;
                if (out >= 0) return now - seen > wait ? { ...IDLE, yaw: own.yaw, brake: true } : { ...last, yaw: own.yaw };
                if (i === diver && match.work.tied && now > next && s > ROUTE.tasks[match.mine.done].start + 10) return { ...own, x: side, y: 0.4, yaw, brake: false };
                return last = own;
            };
        });
        w.run(40000);
        for (const e of w.played[0]) if (e.event.type === Fx.YANK && e.t < w.now - 1500) for (const played of w.played.slice(1)) {
            const o = played.find((x) => idOf(x.event) === idOf(e.event) && Math.abs(x.t - e.t) < 500);
            all++;
            if (o) apart.push(Math.abs(o.t - e.t));
            if (!o || Math.abs(o.event.p - e.event.p) > 0.3) off++;
        }
    }
    console.log(`生命繩的拉扯，${name}（4 人）：比對 ${all} 次，力道不一樣或只有一邊看到 ${off} 次（${(off / Math.max(1, all) * 100).toFixed(1)}%），時間差 95% ${quantile(apart, 0.95).toFixed(0)} ms`);
    return all ? off / all : 1;
}

/** 合車與鬆鉤：兩組人在原地反覆合車，輪流由其中一人按、兩人都按、各往外拉或等時間到。每一次合車、鬆鉤、彈開都比對大家看到的時間。 */
export function hooks(name: string, line: Line, games: number, seed: number) {
    const flat = ROUTE.segments.find((q) => q.name === '漂浮冰塊')!.s - 40, stop = ROUTE.stops.filter((q) => q.s <= flat).length - 1, times: number[] = [], alone: string[] = [], diffs: number[] = [], seen = new Map<Fx, number>(), list = [Fx.JOIN, Fx.PART, Fx.SNAP];
    for (let g = 0; g < games; g++) {
        const w = setup(Array<Line>(4).fill(line), seed + g * 13, [], stop), rnd = dice(seed + g);
        range(4).forEach((i) => w.server.match.put(i, flat, [-6.3, -3.7, 3.7, 6.3][i]));
        w.hands = w.hands.map((_, i) => {
            const mate = i ^ 1, side = i % 2 ? 1 : -1, home = (i > 1 ? 5 : -5) + side * 1.32;
            let had = false, turn = 0, wait = 0, free = 0;
            return ({ match }, now) => {
                const a = match.spots[i], b = match.spots[mate], c = match.carts[i], bond = match.pair(i), hand = { ...IDLE, yaw: a.yaw }, hold = (v: number) => Math.max(-0.6, Math.min(0.6, v));
                if (bond) {
                    if (!had) { had = true; turn++; wait = 0.3 + rnd() * 0.7; }
                    free = now;
                    const way = turn % 5; // 0、1 一個人按，2 兩個人都按，3 各往外拉，4 等它自己鬆開
                    if (way === 3) return { ...hand, x: side };
                    return { ...hand, punch: !bond.free && bond.age > wait && (way === 2 || way === i % 2) ? 1 : 0 };
                }
                had = false;
                if (now - free > 1700 && Math.abs(a.s - b.s) < 0.7 && Math.abs(a.d - b.d) < 3) return { ...hand, x: turn % 2 === i % 2 ? -side : 0 };
                return { ...hand, x: hold((home - a.d) * 1.5 - (c.vx * a.rx + c.vz * a.rz) * 0.4), y: hold((flat - a.s) * 0.8 - (c.vx * a.fx + c.vz * a.fz) * 0.4) };
            };
        });
        const start = w.now + 500;
        w.run(30000);
        for (const c of compare(w, start)) diffs.push(c.d * 100);
        for (const e of w.played[0]) if (list.includes(e.event.type) && e.t < w.now - 1500) {
            seen.set(e.event.type, (seen.get(e.event.type) ?? 0) + 1);
            for (const played of w.played.slice(1)) {
                const o = played.find((x) => idOf(x.event) === idOf(e.event) && Math.abs(x.t - e.t) < 500);
                if (o) times.push(Math.abs(o.t - e.t)); else alone.push(fxName(e.event.type));
            }
        }
    }
    const all = times.length + alone.length;
    console.log(`合車與鬆鉤，${name}（4 人）：位置差 95% ${quantile(diffs, 0.95).toFixed(1)} cm、99% ${quantile(diffs, 0.99).toFixed(1)} cm；比對 ${all} 次（${[...seen].map(([k, n]) => `${fxName(k)} ${n}`).join('、')}），時間差 95% ${quantile(times, 0.95).toFixed(0)} ms，只有一邊看到 ${alone.length} 次`);
    return { all, alone: all ? alone.length / all : 1, late: quantile(times, 0.95), kinds: seen.size };
}

/** 復活：伺服器把兩個人的車弄壞，他們坐在隊友頭上互敲、原地跳，8 秒後跳回自己的車，一落座就自己跳、轉彎、踩煞車。比對大家看到的位置與每一件事。 */
export function revive(name: string, line: Line, games: number, seed: number) {
    const diffs: number[] = [], swings: number[] = [], times: number[] = [], alone: string[] = [], seen = new Map<Fx, number>(), list = [Fx.KNOCK, Fx.CLASP, Fx.REJOIN];
    for (let g = 0; g < games; g++) {
        const w = setup(Array<Line>(4).fill(line), seed + g * 17, [], STARTS[(g * 3 + 1) % STARTS.length]), rnd = dice(seed + g), { crew } = w.server.match;
        w.hands = w.hands.map((hand, i) => {
            const bot = new Bot(i, [0, -0.5, 0.5, 0.2][i], 13.8);
            let next = 0, mess = { x: 0, y: 0, brake: false, act: false };
            return (p, now) => {
                const { match } = p, road = { ...bot.think(match, 1 / 60), punch: 0 }, ready = now > next, press = (after: number) => { next = now + after; return true; };
                if (match.carts[i].role === Role.RIDE) return ready && press(250 + rnd() * 900) ? { ...road, punch: rnd() < 0.5 ? -1 : 1, act: rnd() < 0.3 } : { ...road, act: false };
                if (match.crew.men[i].reborn > 0) { // 剛回到自己的球上：馬上亂按一通
                    if (ready && press(250 + rnd() * 300)) mess = { x: rnd() * 2 - 1, y: rnd() < 0.5 ? 1 : 0, brake: rnd() < 0.4, act: rnd() < 0.5 };
                    const { act } = mess;
                    mess = { ...mess, act: false };
                    return { ...road, ...mess, act, hold: act };
                }
                return hand(p, now) && road;
            };
        });
        w.run(1500);
        for (const i of [g % 4, (g + 1 + g % 3) % 4]) if (w.server.match.carts[i].role === Role.DRIVE) crew.wreck(i, 20);
        w.run(1200); // 壞掉的那一下是伺服器突然決定的，每台電腦都要等消息；之後的才拿來比
        const from = w.now;
        w.run(13000);
        for (const c of compare(w, from)) { diffs.push(c.d * 100); if (c.swing >= 0) swings.push(c.swing * 100); }
        for (const played of w.played.slice(1)) {
            const rest = [...played];
            for (const e of w.played[0]) {
                if (list.indexOf(e.event.type) < 0 || e.t < from || e.t > w.now - 1500) continue;
                const j = rest.findIndex((o) => idOf(o.event) === idOf(e.event) && Math.abs(o.t - e.t) < 500);
                seen.set(e.event.type, (seen.get(e.event.type) ?? 0) + 1);
                if (j < 0) alone.push(fxName(e.event.type)); else { times.push(Math.abs(rest[j].t - e.t)); rest.splice(j, 1); }
            }
        }
    }
    const all = times.length + alone.length, row = { p95: quantile(diffs, 0.95), swing95: quantile(swings, 0.95), hit95: quantile(times, 0.95), alone: alone.length / Math.max(1, all), kinds: seen.size };
    console.log(`復活，${name}（4 人）：位置差 95% ${row.p95.toFixed(1)} cm、99% ${quantile(diffs, 0.99).toFixed(1)} cm；頭上的人晃動差 95% ${row.swing95.toFixed(1)} cm、99% ${quantile(swings, 0.99).toFixed(1)} cm；比對 ${all} 件（${Array.from(seen, ([k, n]) => `${fxName(k)} ${n}`).join('、')}），時間差 95% ${row.hit95.toFixed(0)} ms，只有一邊看到 ${alone.length} 件${alone.length ? `（${Array.from(new Set(alone)).join('、')}）` : ''}`);
    return row;
}

/** 橋下開閘：從井口前面出發，一個人下去、一個人在上面拉，其他人在後面等。比對下井的人的位置，以及扣上、拉下拉桿、掉進護網、拉回來每一件事。 */
export function wells(name: string, line: Line, players: number, games: number, seed: number) {
    const diffs: number[] = [], low: number[] = [], times: number[] = [], alone: string[] = [], seen = new Map<Fx, number>(), list = [Fx.CLASPED, Fx.LEVER, Fx.SAVED, Fx.NET, Fx.HOOK, Fx.UNHOOK], stops = ROUTES[1].stops, stop = stops.findIndex((s) => s.name === ROUTES[1].wells[0].name);
    for (let g = 0; g < games; g++) {
        const w = setup(Array<Line>(players).fill(line), seed + g * 13, [], stop, 1), rnd = dice(seed + g), clumsy = rnd() < 0.4; // 有幾場上面的人會忘記踩煞車，一起滑下去
        w.hands = w.hands.map((_, i) => { const bot = new Bot(i, [0, -0.5, 0.5, 0.2, -0.2, 0.8][i], 14); let lazy = 0; return (p, now) => { const d = bot.think(p.match, 1 / 60), held = p.match.wells[0].dips.some((q) => q.mode); if (clumsy && held && i && !lazy) lazy = now + 4500; return now < lazy ? { ...d, y: 0, x: 0, brake: false } : d; }; });
        const from = w.now;
        w.run(24000);
        for (const c of compare(w, from)) diffs.push(c.d * 100);
        for (const c of compare(w, from + 4000, from + 12000)) low.push(c.d * 100);
        for (const played of w.played.slice(1)) {
            const rest = [...played];
            for (const e of w.played[0]) {
                if (list.indexOf(e.event.type) < 0 || e.t < from || e.t > w.now - 1500) continue;
                const j = rest.findIndex((o) => idOf(o.event) === idOf(e.event) && Math.abs(o.t - e.t) < 500);
                seen.set(e.event.type, (seen.get(e.event.type) ?? 0) + 1);
                if (j < 0) alone.push(fxName(e.event.type)); else { times.push(Math.abs(rest[j].t - e.t)); rest.splice(j, 1); }
            }
        }
    }
    const all = times.length + alone.length, row = { p95: quantile(diffs, 0.95), low: quantile(low, 0.95), late: quantile(times, 0.95), alone: alone.length / Math.max(1, all), levers: seen.get(Fx.LEVER) ?? 0, nets: seen.get(Fx.NET) ?? 0 };
    console.log(`橋下開閘，${name}（${players} 人）：位置差 95% ${row.p95.toFixed(1)} cm、下井那段 ${row.low.toFixed(1)} cm、99% ${quantile(diffs, 0.99).toFixed(1)} cm；比對 ${all} 件（${Array.from(seen, ([k, n]) => `${fxName(k)} ${n}`).join('、')}），時間差 95% ${row.late.toFixed(0)} ms，只有一邊看到 ${alone.length} 件 ${Array.from(new Set(alone)).join('、')}`);
    return row;
}

/** 斷訊、切分頁或睡眠一陣子再回來：多久之後大家又重合，回傳最久的一次 ms。 */
export function recover(name: string, line: Line, act: (w: World, until: number) => void, ms: number) {
    const back: number[] = [], after: number[] = [];
    for (let g = 0; g < 8; g++) {
        const w = setup([line, line, line], 300 + g * 13, [], STARTS[g % STARTS.length]);
        w.run(4000);
        const end = w.now + ms;
        act(w, end);
        w.run(ms + 3000);
        const list = compare(w, end), calm = list.find((c) => list.every((o) => o.t < c.t || o.t > c.t + 300 || o.d < 0.3));
        back.push((calm?.t ?? w.now) - end);
        after.push(...list.filter((c) => c.t > end + 1000).map((c) => c.d * 100));
    }
    console.log(`${name}：恢復後多久差距回到 30 cm 內，中位 ${quantile(back, 0.5).toFixed(0)} ms、最久 ${Math.max(...back).toFixed(0)} ms；1 秒後位置差 95% ${quantile(after, 0.95).toFixed(1)} cm`);
    return Math.max(...back);
}
