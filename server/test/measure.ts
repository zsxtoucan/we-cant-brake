import { Fx, idOf } from '../../assets/mine/scripts/sim/Events';
import { dice, fxName, Line, Player, World } from './world';

// 量兩台電腦在同一時刻畫出來的位置差多少、同一件事各在什麼時候演出。

export const quantile = (list: number[], q: number) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : 0; };
/** 撞擊、合車、拉人、上下車兩邊應該同時看到；揮拳的起手是按下就播，另一邊最快也要等消息送到，所以分開看 */
const IMPACT = new Set([Fx.HIT, Fx.CRASH, Fx.SWIPE, Fx.JOIN, Fx.SNAP, Fx.WRECK, Fx.HANG, Fx.SAVED, Fx.RESET, Fx.GRAB, Fx.BOARD, Fx.SCOOP, Fx.JUMP]), DIRECT = new Set([Fx.SWING]);

export function setup(a: Line, b: Line, seed: number, fps = [60, 60]) {
    const rnd = dice(seed), player = (line: Line, i: number): Player => ({ up: line, down: line, fps: fps[i], clock: rnd() * 1e6, drift: (rnd() - 0.5) * 1e-4 }), w = new World([player(a, 0), player(b, 1)], rnd);
    w.run(1000);
    w.server.begin(w.now, 1500);
    w.run(2000);
    return w;
}

/** 以第一台的每一幀為準，取第二台前後兩幀補間到同一時刻，回傳每台車的位置差 m 與車頭方向差（度）。 */
export function compare(w: World, from: number, to = Infinity) {
    const out: { t: number; d: number; turn: number }[] = [], [one, two] = w.frames;
    let k = 0;
    for (const f of one) {
        if (f.t < from || f.t > to) continue;
        while (k + 1 < two.length && two[k + 1].t < f.t) k++;
        const p = two[k], q = two[k + 1];
        if (!q || p.t > f.t) continue;
        const u = (f.t - p.t) / (q.t - p.t);
        f.at.forEach((c, i) => {
            if (p.at[i][4] !== q.at[i][4] || c[4] !== p.at[i][4]) return; // 正好回存點的那一瞬間
            const turn = c[5] - (u < 0.5 ? p : q).at[i][5];
            out.push({ t: f.t, d: Math.hypot(...[0, 1, 2].map((n) => c[n] - (p.at[i][n] + (q.at[i][n] - p.at[i][n]) * u))), turn: Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * 180 / Math.PI });
        });
    }
    return out;
}

export function events(w: World) {
    const impact: number[] = [], direct: number[] = [], alone: string[] = [], rest = [...w.played[1]];
    for (const e of w.played[0]) {
        const { type } = e.event, id = idOf(e.event);
        if (!IMPACT.has(type) && !DIRECT.has(type) || e.t > w.now - 1500) continue;
        const j = rest.findIndex((o) => idOf(o.event) === id && Math.abs(o.t - e.t) < 500);
        if (j < 0) { if (IMPACT.has(type)) alone.push(fxName(type)); } else { (IMPACT.has(type) ? impact : direct).push(Math.abs(rest[j].t - e.t)); rest.splice(j, 1); }
    }
    return { impact, direct, alone };
}

export function report(name: string, a: Line, b: Line, seconds: number, games: number, seed: number, fps?: number[]) {
    const diffs: number[] = [], turns: number[] = [], impact: number[] = [], direct: number[] = [], lead: number[] = [], wind: number[] = [];
    let alone = 0, ghosts = 0, fixes = 0, bytes = 0, sent = 0, time = 0;
    for (let g = 0; g < games; g++) {
        const w = setup(a, b, seed + g * 7, fps), start = w.now;
        w.run(seconds * 1000);
        for (const c of compare(w, start)) { diffs.push(c.d * 100); turns.push(c.turn); }
        const e = events(w);
        impact.push(...e.impact); direct.push(...e.direct); alone += e.alone.length;
        for (const c of w.clients) { ghosts += c.stats.ghosts; fixes += c.stats.fixes; }
        lead.push(w.server.leadNow(w.now));
        wind.push(w.server.match.pace.wind * 60);
        bytes += w.traffic.down / 2; sent += w.traffic.sent / 2; time += w.now / 1000;
    }
    const row = { p50: quantile(diffs, 0.5), p95: quantile(diffs, 0.95), p99: quantile(diffs, 0.99), hit: quantile(impact, 0.5), hit95: quantile(impact, 0.95), alone: alone / Math.max(1, impact.length), ghosts };
    const n = (v: number, d = 1, w = 5) => v.toFixed(d).padStart(w);
    console.log(`${name}\n   位置差 cm：中位 ${n(row.p50)}　95% ${n(row.p95)}　99% ${n(row.p99)}　超過 0.5 m 的時間 ${n(diffs.filter((d) => d > 50).length / diffs.length * 100, 2)}%　車頭方向差：中位 ${n(quantile(turns, 0.5))}°　95% ${n(quantile(turns, 0.95))}°\n   撞擊、拉人、上下車 ${impact.length} 件，兩邊差 ms：中位 ${n(row.hit, 0, 3)}　95% ${n(row.hit95, 0, 3)}｜揮拳起手 ${direct.length} 件：中位 ${n(quantile(direct, 0.5), 0, 3)}　95% ${n(quantile(direct, 0.95), 0, 3)}\n   只有一邊看到 ${alone}　先播了但沒發生 ${ghosts}　校正 ${n(fixes / games / 2 / seconds * 60, 0, 1)} 次/分　領先 ${n(quantile(lead, 0.5), 0, 1)} ms、前搖 ${n(quantile(wind, 0.5), 0, 1)} 步　每人下行 ${n(bytes / time / 1024, 1, 1)} KB/s、上行每秒 ${n(sent / time, 0, 1)} 則`);
    return row;
}

/** 斷訊、切分頁或睡眠一陣子再回來：多久之後兩邊又重合，回傳最久的一次 ms。 */
export function recover(name: string, line: Line, act: (w: World, until: number) => void, ms: number) {
    const back: number[] = [], after: number[] = [];
    for (let g = 0; g < 12; g++) {
        const w = setup(line, line, 300 + g * 13);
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
