import { Cart, clamp, Role } from './sim/Cart';
import { Look, Rail } from './sim/Course';
import type { Match } from './sim/Match';
import { Mark } from './sim/Layout';
import { TUNE } from './sim/Tuning';

/** 前方多遠開始提醒 m；企劃建議 18～22 */
export const WARN = 20;
/** 左右各找多遠的替代路線 */
const SIDE = 16;

export interface Ahead {
    text: string;
    /** 還有幾公尺 */
    far: number;
    /** 是斷口：鏡頭要抬高，才看得到對面 */
    gap: boolean;
}

const toward = (d: number) => (d < 0 ? '左' : '右');

/** 第 i 位玩家照現在的方向開下去會遇到什麼；沒有就是 null。只讀規則，不碰引擎。 */
export function lookAhead(match: Match, i: number): Ahead | null {
    const { course, route, work } = match, c: Cart = match.carts[i], at = match.spots[i], go = c.vx * at.fx + c.vz * at.fz;
    if (c.role !== Role.DRIVE || go < 3 || work.carrying) return null;
    const { s, d } = at, { task } = work, near = (q: number) => q > s + 1 && q < s + WARN;

    for (const [k, q] of route.sweepers.entries()) if (near(q.s)) {
        const { stop, halt } = match.gangs[q.group];
        return { text: halt > 0 && stop > 0.7 ? '採礦機停住了，快過去！' : '▲ 採礦機！看準時機再過', far: route.sweepers[k].s - s, gap: false };
    }

    // 沿著現在的車道往前找斷口；機關還沒完成的地方本來就過不去，由機關的說明負責
    const open = (at: number, side: number) => course.top(at, side) !== null;
    let hole = 0;
    for (let k = 2; k <= WARN && !hole; k++) if (!open(s + k, d)) hole = k;
    if (hole && !(task && s + hole > task.from)) {
        let side = 0;
        for (let k = 1; k <= SIDE && !side; k++) for (const x of d > 0 ? [-k, k] : [k, -k]) if (!side && open(s + hole, d + x) && open(s + hole + 3, d + x)) side = x;
        const jump = route.signs.some((q) => q.mark === Mark.JUMP && Math.abs(q.s - s - hole) < 26 && Math.sign(q.d) === Math.sign(d || q.d));
        return { text: side ? `▲ 前方斷口！靠${toward(side)}走${jump ? '，或全速跳過去' : ''}` : '▲ 前方斷口！全速衝過去', far: hole, gap: true };
    }

    const look = (x: number) => course.cast(c.x + at.rx * x, c.y + 0.6, c.z + at.rz * x, at.fx, 0, at.fz, WARN, s, true), hit = look(0);
    if (hit > 1 && !(task && s + hit > task.from)) {
        const clear = (x: number) => open(s + hit, d + x) && look(x) < 0;
        let side = 0;
        for (let k = 1.5; k <= SIDE && !side; k += 0.75) for (const x of d > 0 ? [-k, k] : [k, -k]) if (!side && clear(x)) side = x;
        return { text: side ? `▲ 前方有障礙！往${toward(side)}閃` : '▲ 前方有障礙！先煞車', far: hit, gap: false };
    }

    for (const b of route.slabs) if (b.look === Look.BRIDGE && near(b.s0) && course.there(b) && d > Math.min(b.l0, b.l1) - 3 && d < Math.max(b.r0, b.r1) + 3) {
        if (b.sway) return { text: '▲ 會搖的橋！開慢一點', far: b.s0 - s, gap: false };
        if (b.r0 - b.l0 < 10 && b.left === Rail.NONE && b.right === Rail.NONE && !(b.guard >= 0 && course.raised >> b.guard & 1)) return { text: '▲ 窄橋沒有護欄！對準中間', far: b.s0 - s, gap: false };
    }
    return null;
}

/** 踏板就在腳下或前面不遠：踩住它對隊友有什麼用。 */
export function plateNote(match: Match, i: number) {
    const { s, d } = match.spots[i], { carts, route, roster } = match;
    for (const p of route.plates) {
        if (Math.hypot(p.s - s, p.d - d) > TUNE.plateRadius + 4) continue;
        const behind = (from: number) => roster.some((j) => j !== i && carts[j].at < from && carts[j].at > from - 90), pressed = Math.hypot(p.s - s, p.d - d) < TUNE.plateRadius;
        if (p.guard >= 0) return match.mine.raised >> p.guard & 1 ? '' : '踩下踏板，前面的橋會升起護欄';
        const end = Math.max(...route.sweepers.filter((q) => q.group === p.group).map((q) => q.s));
        if (behind(end)) return pressed ? '踩住別走！隊友正在過採礦機' : '停在踏板上，採礦機就會停下來';
    }
    return '';
}

/** 走到第幾段：編號（1 起算）與名稱。 */
export function segmentAt(match: Match, s: number) {
    const { segments } = match.route, k = clamp(segments.filter((q) => q.s <= s + 1).length, 1, segments.length);
    return { index: k, name: segments[k - 1].name };
}
