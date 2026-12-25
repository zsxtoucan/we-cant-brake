import { Drive, IDLE, Role } from '../../assets/mine/scripts/sim/Cart';
import { Fx, idOf } from '../../assets/mine/scripts/sim/Events';
import { ROUTE } from '../../assets/mine/scripts/sim/Route';
import { dice, fxName, Line, Player, World } from './world';

// 量每台電腦在同一時刻畫出來的位置差多少、同一件事各在什麼時候演出。以第一台為準，和其他每一台比。

export const quantile = (list: number[], q: number) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : 0; };
/** 撞擊、合車、拉人、上下車大家應該同時看到；揮拳的起手是按下就播，別人最快也要等消息送到，所以分開看 */
const IMPACT = new Set([Fx.HIT, Fx.CRASH, Fx.SWIPE, Fx.JOIN, Fx.SNAP, Fx.WRECK, Fx.HANG, Fx.SAVED, Fx.RESET, Fx.GRAB, Fx.BOARD, Fx.SCOOP, Fx.JUMP, Fx.CALL, Fx.SWEPT, Fx.BRIDGE, Fx.SAIL, Fx.SHIFT, Fx.SLIDE, Fx.DOCK,
    Fx.RAM, Fx.HOOK, Fx.UNHOOK, Fx.SNAPPED, Fx.BLAST, Fx.RELAY, Fx.CROSSED, Fx.SHUT, Fx.WRONG, Fx.TIED, Fx.CRUMBLE, Fx.CRACK, Fx.BREAK, Fx.GIANT, Fx.ROLLED, Fx.READY, Fx.SUNK, Fx.OPENED]), DIRECT = new Set([Fx.SWING]);
/** 各場輪流從這幾段的開頭出發，八個礦區、每一種路況與機關都會測到；每種線路從不同的地方輪起 */
const STARTS = [1, 18, 9, 27, 40, 4, 34, 46, 13, 28, 37, 11, 20, 32, 17, 23].map((k) => ROUTE.stops.findIndex((s) => s.name === (k > 1 ? `第 ${k - 1} 段` : '起點')));

/** 開好一場：幾條線路就是幾個人，等到倒數結束才回傳。 */
export function setup(lines: Line[], seed: number, fps: number[] = [], stop = 0) {
    const rnd = dice(seed), w = new World(lines.map((line, i): Player => ({ up: line, down: line, fps: fps[i] ?? 60, clock: rnd() * 1e6, drift: (rnd() - 0.5) * 1e-4 })), rnd);
    w.run(1000);
    w.server.begin(w.now, 1500, lines.map((_, i) => i), stop);
    w.run(2000);
    return w;
}

/** 以第一台的每一幀為準，取其他台前後兩幀補間到同一時刻，回傳每台車的位置差 m 與車頭方向差（度）。 */
export function compare(w: World, from: number, to = Infinity) {
    const out: { t: number; d: number; turn: number }[] = [], [one, ...others] = w.frames;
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
                out.push({ t: f.t, d: Math.hypot(...[0, 1, 2].map((n) => c[n] - (a[n] + (b[n] - a[n]) * u))), turn: Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * 180 / Math.PI });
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

export function report(name: string, lines: Line[], seconds: number, games: number, seed: number, fps?: number[]) {
    const diffs: number[] = [], turns: number[] = [], impact: number[] = [], direct: number[] = [], lead: number[] = [], wind: number[] = [], alone: string[] = [], n = lines.length;
    let ghosts = 0, fixes = 0, bytes = 0, sent = 0, time = 0, far = 0;
    for (let g = 0; g < games; g++) {
        const w = setup(lines, seed + g * 7, fps, STARTS[(g + name.length * 5) % STARTS.length]), start = w.now;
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
    console.log(`${name}（${n} 人）\n   位置差 cm：中位 ${f(row.p50)}　95% ${f(row.p95)}　99% ${f(row.p99)}　超過 0.5 m 的時間 ${f(diffs.filter((d) => d > 50).length / diffs.length * 100, 2)}%　車頭方向差：中位 ${f(quantile(turns, 0.5))}°　95% ${f(quantile(turns, 0.95))}°\n   撞擊、拉人、上下車、機關 ${impact.length} 件，兩邊差 ms：中位 ${f(row.hit, 0, 3)}　95% ${f(row.hit95, 0, 3)}｜揮拳起手 ${direct.length} 件：中位 ${f(quantile(direct, 0.5), 0, 3)}　95% ${f(quantile(direct, 0.95), 0, 3)}\n   只有一邊看到 ${alone.length}${alone.length ? `（${[...new Set(alone)].join('、')}）` : ''}　先播了但沒發生 ${ghosts}　校正 ${f(fixes / games / n / seconds * 60, 0, 1)} 次/分　領先 ${f(quantile(lead, 0.5), 0, 1)} ms、前搖 ${f(quantile(wind, 0.5), 0, 1)} 步　每人下行 ${f(bytes / time / 1024, 1, 1)} KB/s、上行每秒 ${f(sent / time, 0, 1)} 則　打開機關 ${far} 道`);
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
