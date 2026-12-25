import { clamp, Role } from './sim/Cart';
import type { Match } from './sim/Match';
import { TUNE } from './sim/Tuning';

/** 往前多遠找斷口 m：平常 20，車速超過 WARN_SPEED m/s 之後越快看得越遠，鏡頭才來得及抬高 */
const WARN = 20, WARN_MOST = 38, WARN_SPEED = 12, WARN_MORE = 1.4;

/** 第 i 位玩家照現在的車道開下去，前面幾公尺有斷口；沒有就是 0。鏡頭要先抬高，才看得到對面。只讀規則，不碰引擎。 */
export function gapAhead(match: Match, i: number) {
    const { course, work } = match, c = match.carts[i], { s, d, fx, fz } = match.spots[i], go = c.vx * fx + c.vz * fz;
    if (c.role !== Role.DRIVE || go < 3 || work.carrying) return 0;
    const reach = clamp(WARN + (go - WARN_SPEED) * WARN_MORE, WARN, WARN_MOST);
    let far = 0;
    for (let k = 2; k <= reach && !far; k++) if (course.top(s + k, d) === null) far = k;
    return far && !(work.task && s + far > work.task.from) ? far : 0; // 機關還沒完成的地方本來就過不去
}

/** 從後面追上來的東西離車尾還有幾公尺：巨型礦車，或正在崩的路；沒有就是 Infinity。 */
export function chaser(match: Match, i: number) {
    const { route, course, spots, carts } = match, { s } = spots[i], { role } = carts[i];
    if (role === Role.HANG || role === Role.FLY || role === Role.DIP) return Infinity;
    for (const [k, q] of route.giants.entries()) {
        const at = match.giant(k);
        if (at >= 0 && s > at - 1 && s < q.s1 + 6) return Math.max(0, s - at - TUNE.giantLong);
    }
    for (const [k, q] of route.falls.entries()) if (course.begun[k] && s > q.s0 && s < q.s1) return Math.max(0, s - course.fronts[k]);
    return Infinity;
}

/** 崩落橋的門前：還沒到的是誰、倒數剩幾秒（0 是還沒開始）、是不是正停著等被撞飛的人落地。不在門前就是 null。 */
export function gathering(match: Match, i: number) {
    const { route, slides, spots, carts, roster } = match, { s } = spots[i], k = route.falls.findIndex((q, n) => q.gather > 0 && slides[n].t === 0 && s > q.s0 - q.gather - 16 && s < q.s0 + 1);
    if (k < 0) return null;
    const { s0, s1, gather } = route.falls[k], { ready } = slides[k];
    return { away: roster.filter((j) => spots[j].s < s1 && (spots[j].s <= s0 - gather || spots[j].s >= s0 || carts[j].role === Role.HANG || carts[j].role === Role.FLY)), left: ready > 0 ? TUNE.dashCount - ready : 0, held: roster.some((j) => spots[j].s < s1 && (carts[j].bounced > 0 || carts[j].role !== Role.RIDE && !carts[j].grounded)) };
}

/** 走到第幾段：編號（1 起算）與名稱。 */
export function segmentAt({ route: { segments } }: Match, s: number) {
    const k = clamp(segments.filter((q) => q.s <= s + 1).length, 1, segments.length);
    return { index: k, name: segments[k - 1].name };
}

/** 在第幾個礦區（0 起算）。 */
export function areaAt({ route: { areas } }: Match, s: number) {
    return clamp(areas.filter((q) => q.s <= s + 1).length, 1, areas.length) - 1;
}
