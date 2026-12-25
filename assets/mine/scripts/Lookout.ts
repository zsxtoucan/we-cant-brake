import { Cart, clamp, Role } from './sim/Cart';
import { Look, Prop, Rail } from './sim/Course';
import type { Match } from './sim/Match';
import { Arm, Flow, Harm, Mark, Route } from './sim/Layout';
import { TUNE } from './sim/Tuning';

/** 前方多遠開始提醒 m：平常 20，車速超過 WARN_SPEED m/s 之後越快看得越遠，才留得住 1.5 秒的反應時間 */
const WARN = 20, WARN_MOST = 38, WARN_SPEED = 12, WARN_MORE = 1.4;
/** 左右各找多遠的替代路線 */
const SIDE = 16;
/** 開到的時候危險正在發作，或這麼多秒內就要發作，才提醒 */
const SOON = 0.5;

/** 左右掃的機器、定時的危險叫什麼，順序和 Arm、Harm 相同 */
export const ARMS: Record<Arm, string> = { [Arm.DIGGER]: '採礦機', [Arm.BALL]: '大鐵球', [Arm.WHEEL]: '水車' };
export const HARMS: Record<Harm, string> = { [Harm.LAVA]: '岩漿', [Harm.STEAM]: '蒸氣', [Harm.CRUSHER]: '壓碎機', [Harm.ICICLE]: '冰柱', [Harm.ROCK]: '落石', [Harm.ROLLER]: '減速滾輪' };
const FLOWS: Partial<Record<Flow, string>> = { [Flow.BELT]: '輸送帶', [Flow.STREAM]: '水流', [Flow.SPIN]: '轉盤' };

export interface Ahead {
    text: string;
    /** 還有幾公尺 */
    far: number;
    /** 是斷口：鏡頭要抬高，才看得到對面 */
    gap: boolean;
    /** 只是告知，不是警告 */
    calm?: boolean;
}

const toward = (d: number) => (d < 0 ? '左' : '右');

/** 第 i 位玩家照現在的方向開下去會遇到什麼；沒有就是 null。只讀規則，不碰引擎。 */
export function lookAhead(match: Match, i: number): Ahead | null {
    const { course, route, work } = match, c: Cart = match.carts[i], at = match.spots[i], go = c.vx * at.fx + c.vz * at.fz;
    if (c.role !== Role.DRIVE || go < 3 || work.carrying) return null;
    const { s, d } = at, { task } = work, reach = clamp(WARN + (go - WARN_SPEED) * WARN_MORE, WARN, WARN_MOST), near = (q: number) => q > s + 1 && q < s + reach;

    for (const q of route.sweepers) if (near(q.s)) {
        const { stop, halt } = match.gangs[q.group], name = ARMS[q.look], calm = halt > 0 && stop > 0.7;
        return { text: calm ? `${name}停住了，快過去！` : `▲ ${name}！看準時機再過`, far: q.s - s, gap: false, calm };
    }
    for (const q of route.duos) if (near(q.s + TUNE.duoLong) && match.gangs[q.group].halt <= 0) return { text: '感應帶！兩個人要一前一後衝過去，門才會開', far: q.s - s, gap: false, calm: true };

    // 自己這條車道上，開到的時候正好要發作的危險
    for (const q of route.blasts) {
        const far = q.s - q.long - s;
        if (far > reach || q.s + q.long < s + 1 || Math.abs(q.d - d) > q.wide + 0.9) continue;
        const then = match.blast(q, Math.max(0, far) / go);
        if (then < 0 && then < -SOON) continue;
        return { text: q.kind === Harm.ROLLER ? '▲ 滾輪會拖慢你！換到亮燈的車道' : `▲ ${HARMS[q.kind]}！慢一點，等它過去`, far: Math.max(0, far), gap: false };
    }

    // 沿著現在的車道往前找斷口；機關還沒完成的地方本來就過不去，由機關的說明負責
    const open = (at: number, side: number) => course.top(at, side) !== null;
    let hole = 0;
    for (let k = 2; k <= reach && !hole; k++) if (!open(s + k, d)) hole = k;
    if (hole && !(task && s + hole > task.from)) {
        if (route.slabs.some((b) => b.power >= 0 && s + hole + 1 > b.s0 && s + hole < b.s1 && d > b.l0 - 1 && d < b.r0 + 1 && !course.there(b))) return { text: '▲ 橋還沒伸出來！要有人停在踏板上', far: hole, gap: true };
        let side = 0;
        for (let k = 1; k <= SIDE && !side; k++) for (const x of d > 0 ? [-k, k] : [k, -k]) if (!side && open(s + hole, d + x) && open(s + hole + 3, d + x)) side = x;
        const jump = route.signs.some((q) => q.mark === Mark.JUMP && Math.abs(q.s - s - hole) < 26 && Math.sign(q.d) === Math.sign(d || q.d));
        return { text: side ? `▲ 前方斷口！靠${toward(side)}走${jump ? '，或全速跳過去' : ''}` : '▲ 前方斷口！全速衝過去', far: hole, gap: true };
    }

    const look = (x: number) => course.cast(c.x + at.rx * x, c.y + 0.6, c.z + at.rz * x, at.fx, 0, at.fz, reach, s, 1 << Prop.WALL | 1 << Prop.FLAP | 1 << Prop.BRICK), hit = look(0);
    if (hit > 1 && !(task && s + hit > task.from)) {
        const clear = (x: number) => open(s + hit, d + x) && look(x) < 0;
        let side = 0;
        for (let k = 1.5; k <= SIDE && !side; k += 0.75) for (const x of d > 0 ? [-k, k] : [k, -k]) if (!side && clear(x)) side = x;
        return { text: side ? `▲ 前方有障礙！往${toward(side)}閃` : '▲ 前方有障礙！先煞車', far: hit, gap: false };
    }

    for (const b of route.slabs) if (near(b.s0) && course.there(b) && d > Math.min(b.l0, b.l1) - 3 && d < Math.max(b.r0, b.r1) + 3) {
        const far = b.s0 - s, tell = (text: string): Ahead => ({ text, far, gap: false });
        if (b.lean >= 0) return tell('▲ 天秤橋！大家分站左右兩邊');
        if (b.look === Look.FLOE) return tell('▲ 會漂的台子！看準了再上');
        if (b.look !== Look.BRIDGE) continue;
        if (b.sway) return tell('▲ 會搖的橋！開慢一點');
        if (b.r0 - b.l0 >= 10 || b.left !== Rail.NONE || b.right !== Rail.NONE || b.guard >= 0 && course.raised >> b.guard & 1) continue;
        return route.nets.some((q) => b.s0 > q.from - 1 && b.s0 < q.to) ? { ...tell('窄橋沒有護欄！掉下去會被網子彈回來'), calm: true } : tell('▲ 窄橋沒有護欄！對準中間');
    }
    return null;
}

/** 從後面追上來的東西：巨型礦車，或正在崩的路。far 是離車尾還有幾公尺。 */
export function chaser(match: Match, i: number): { name: string; far: number } | null {
    const { route, course, spots, carts } = match, { s } = spots[i], { role } = carts[i];
    if (role === Role.HANG || role === Role.FLY) return null;
    for (const [k, q] of route.giants.entries()) {
        const at = match.giant(k);
        if (at >= 0 && s > at - 1 && s < q.s1 + 6) return { name: '巨型礦車', far: Math.max(0, s - at - TUNE.giantLong) };
    }
    for (const [k, q] of route.falls.entries()) if (course.begun[k] && s > q.s0 && s < q.s1) return { name: '路在崩', far: Math.max(0, s - course.fronts[k]) };
    return null;
}

/** 崩落橋的門前：還沒到的是誰、倒數剩幾秒（0 是還沒開始）、是不是正停著等被撞飛的人落地。不在門前就是 null。 */
export function gathering(match: Match, i: number) {
    const { route, slides, spots, carts, roster } = match, { s } = spots[i], k = route.falls.findIndex((q, n) => q.gather > 0 && slides[n].t === 0 && s > q.s0 - q.gather - 16 && s < q.s0 + 1);
    if (k < 0) return null;
    const { s0, s1, gather } = route.falls[k], { ready } = slides[k];
    return { away: roster.filter((j) => spots[j].s < s1 && (spots[j].s <= s0 - gather || spots[j].s >= s0 || carts[j].role === Role.HANG || carts[j].role === Role.FLY)), left: ready > 0 ? TUNE.dashCount - ready : 0, held: roster.some((j) => spots[j].s < s1 && (carts[j].bounced > 0 || carts[j].role !== Role.RIDE && !carts[j].grounded)) };
}

/** 短繩的停車區：要和誰扣上、還要等多久；扣上了 tied 是 true。不在停車區就是 null。坐在別人頭上的看駕駛的。 */
export function leashNote(match: Match, i: number, names: readonly string[]) {
    const { route, tie, spots, carts, crew } = match, own = carts[i].role === Role.RIDE ? crew.men[i].host : i, { s } = spots[own], k = route.leashes.findIndex((q) => s > q.from - 18 && s < q.start);
    if (k < 0 || carts[own].role !== Role.DRIVE) return null;
    const mates = tie.line(own).filter((j) => j !== own).map((j) => (j === i ? '你' : names[j]));
    if (mates.length) return { text: `和${mates.join('、')}扣在一起了！過橋別拉太開`, tied: true };
    if (tie.rest(k).length < 2) return null;
    if (s < route.leashes[k].from) return { text: '前後兩台會自動扣上短繩，直接開進去，不用停', tied: false };
    const left = Math.ceil(TUNE.leashWait - tie.knots[own].age);
    return { text: left > 0 ? `等隊友開進來扣上短繩　${left} 秒後可以先走` : '門開了，可以自己先走', tied: false };
}

/** 第 group 組線路接著什麼：沒踩時的說明、踩住之後的說明、最遠的一台在哪裡。 */
export function wiring({ sweepers, blasts, slabs, currents, giants }: Route, group: number) {
    const on = (q: { group: number }) => q.group === group, arms = sweepers.filter(on), harms = blasts.filter(on), flows = currents.filter(on), bridges = slabs.filter((b) => b.power === group), end = Math.max(...[...arms, ...harms].map((q) => q.s), ...[...flows, ...bridges].map((q) => q.s1), ...giants.filter(on).map((q) => q.s1), 0);
    if (bridges.length) return { todo: '停在踏板上，前面的橋就會伸出來', done: '橋伸出來了', end };
    if (giants.some(on)) return { todo: '停在踏板上，巨型礦車就會變慢', done: '巨型礦車慢下來了', end };
    const name = arms.length ? ARMS[arms[0].look] : harms.length ? HARMS[harms[0].kind] : flows.length && FLOWS[flows[0].kind] || '機器';
    return { todo: `停在踏板上，${name}就會停下來`, done: `${name}停住了`, end };
}

/** 踏板就在腳下或前面不遠：踩住它對隊友有什麼用。 */
export function plateNote(match: Match, i: number) {
    const { s, d } = match.spots[i], { carts, route, roster } = match;
    for (const p of route.plates) {
        const far = Math.hypot(p.s - s, p.d - d);
        if (far > TUNE.plateRadius + 4) continue;
        if (p.guard >= 0) return match.mine.raised >> p.guard & 1 ? '' : '踩下踏板，前面的橋會升起護欄';
        const { todo, done, end } = wiring(route, p.group);
        if (roster.some((j) => j !== i && carts[j].at < end && carts[j].at > p.s - 90)) return far < TUNE.plateRadius ? `${done}！踩住別走，讓隊友先過` : todo;
    }
    return '';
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
