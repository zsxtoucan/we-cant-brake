import { clamp } from './Cart';
import { Look, Slab } from './Course';
import { Arm, Builder, Flow, Harm, Hole, SEGMENT } from './Layout';

// 沿路的陷阱：整條路鋪好之後，把還空著的路段補上會擺動的、碰到就死的東西，以及踩空就掉下去的坑洞。
// 只看路線本身，沒有亂數：每台電腦、伺服器補出來的都一樣。要多要少改 REST，每個礦區擺哪幾種改 MENUS。

/** 一小段能擺東西的路：中心線、半寬，以及那裡的路面比路線高多少。 */
class Patch {
    constructor(private readonly b: Builder, private readonly mid: number, readonly half: number, private readonly at: (s: number) => { l: number; r: number; h: number }, private readonly holes: Hole[]) {}

    private high(s: number) {
        return this.at(s).h;
    }

    /** 左右擺的東西：來回到離邊緣 edge 公尺；phase 錯開多少、time 來回一次幾秒、wide 半寬。路太寬就分成左右兩支，對著擺。 */
    swing(look: Arm, s: number, edge: number, phase: number, time: number, wide: number, reach = this.half - edge) {
        const two = reach > WIDEST, put = (off: number, far: number, late: number) => this.b.sweepers.push({ s, d: this.mid + off, h: this.high(s), reach: far, wide, long: look === Arm.LOG ? 1 : 0.6, phase: ((phase + late) % 1 + 1) % 1, time, group: -1, look });
        if (two) for (const side of [-1, 1]) put(side * (reach + wide) / 2, (reach - wide) / 2, side > 0 ? 0.5 : 0);
        else put(0, reach, 0);
    }

    /** 一排一直都在的刺，從左邊 l 到右邊 r（離這條路的中心）。 */
    thorn(s: number, l: number, r: number) {
        this.b.blasts.push({ s, d: this.mid + (l + r) / 2, h: this.high(s), wide: (r - l) / 2, long: THORN, kind: Harm.THORN, period: 1, live: 1, phase: 0, group: -1 });
    }

    /** 會伸出來又縮回去的一塊地刺。 */
    spike(s: number, d: number, wide: number, period: number, live: number, phase: number) {
        this.b.blasts.push({ s, d: this.mid + d, h: this.high(s), wide, long: SPIKE, kind: Harm.SPIKE, period, live, phase: (phase % 1 + 1) % 1, group: -1 });
    }

    /** 路面上一個洞，從左邊 l 到右邊 r；碰到路邊就一路開到底。 */
    hole(s: number, long: number, l: number, r: number) {
        if (r - l < 1) return;
        const p = this.at(s), q = this.at(s + long);
        this.holes.push({ s0: s, s1: s + long, l: l < 0.4 - this.half ? Math.min(p.l, q.l) : this.mid + l, r: r > this.half - 0.4 ? Math.max(p.r, q.r) : this.mid + r });
    }

    /** 只留下這幾條寬 wide * 2 的路，其他都挖掉。中心對齊整公尺，電腦駕駛才走得到正中間。 */
    beams(s: number, long: number, at: number[], wide: number) {
        let from = -this.half;
        for (const x of at) {
            const mid = Math.round(this.mid + x) - this.mid;
            this.hole(s, long, from, mid - wide);
            from = mid + wide;
        }
        this.hole(s, long, from, this.half);
    }

    /** 整條路都要跳過去：電腦駕駛照著起跳。 */
    hop(s: number) {
        this.b.hops.push({ s, long: 0, l: this.mid - this.half, r: this.mid + this.half, high: 0.1 });
    }
}

/** 一種擺法：占多長、路至少要多寬、最多能在轉幾度的彎上（要跳的不能放急彎）。put 擺在里程 s，k 是難度 0～1，n 是第幾個（換邊、錯開時間用）。 */
interface Piece { long: number; wide: number; bend?: number; put(p: Patch, s: number, k: number, n: number): void }

/** 一支最多往旁邊擺幾公尺 */
const WIDEST = 7.6;
/** 地刺、刺排的半長 */
const SPIKE = 1.3, THORN = 0.45;
/** 兩組陷阱之間空幾公尺：最簡單的礦區、最難的礦區 */
const REST = [34, 15];
const ease = (k: number, slow: number, fast: number) => slow + (fast - slow) * k, three = [0, 1, 2];

const PIECES = {
    /** 大木槌一左一右 */
    logs: { long: 11, wide: 10, put(p, s, k, n) { for (const i of [0, 1]) p.swing(Arm.LOG, s + 1 + i * 9, 1.4, i * 0.5 + n * 0.27, ease(k, 3.6, 2.8), 1.5); } },
    /** 連環斧刃 */
    axes: { long: 18, wide: 8, put(p, s, k, n) { for (const i of three) p.swing(Arm.AXE, s + 1 + i * 8, 0.9, i * 0.34 + n * 0.19, ease(k, 3.4, 2.6), 0.8); } },
    /** 兩把斧刃交叉 */
    cross: { long: 4, wide: 12, put(p, s, k, n) { for (const i of [0, 1]) p.swing(Arm.AXE, s + 1 + i * 2, 0.9, i * 0.5 + n * 0.23, ease(k, 3.8, 3.1), 0.8); } },
    /** 來回跑的圓鋸 */
    saws: { long: 16, wide: 8, put(p, s, k, n) { for (const i of three) p.swing(Arm.SAW, s + 1 + i * 7, 1.3, i * 0.38 + n * 0.21, ease(k, 3, 2.3), 1.1); } },
    /** 輪流伸出來的地刺，左中右總有一格是空的 */
    spikes: { long: 17, wide: 10, put(p, s, k, n) { const wide = p.half / 3, period = ease(k, 3, 2.5); for (const r of three) for (const c of three) p.spike(s + SPIKE + r * 7, (c - 1) * wide * 2, wide - 0.25, period, period * ease(k, 0.36, 0.5), r * 0.4 + c / 3 + n * 0.17); } },
    /** 整條路一排刺，只能跳過去 */
    jump: { long: 12, wide: 10, bend: 14, put(p, s) { p.hop(s + 4); p.thorn(s + 4 + THORN, -p.half, p.half); } },
    /** 刺排左右交錯，只留一邊能走 */
    slalom: { long: 28, wide: 13, bend: 45, put(p, s, k, n) { const free = ease(k, 6, 5); for (const i of three) { const right = (i + n) % 2; p.thorn(s + 1 + i * 13, right ? -p.half : -p.half + free, right ? p.half - free : p.half); } } },
    /** 刺排中間留一個門，斧刃在門口來回 */
    door: { long: 6, wide: 13, put(p, s, k, n) { const gap = ease(k, 3.6, 3.1); p.thorn(s + 1, -p.half, -gap); p.thorn(s + 1, gap, p.half); p.swing(Arm.AXE, s + 4.5, 0, n * 0.31, ease(k, 3.2, 2.7), 0.8, gap + 1.6); } },
    /** 空位不長：單獨一支 */
    axe: { long: 2, wide: 6.5, put(p, s, k, n) { p.swing(Arm.AXE, s + 1, 0.9, n * 0.37, ease(k, 3.4, 2.7), 0.8); } },
    log: { long: 2, wide: 9, put(p, s, k, n) { p.swing(Arm.LOG, s + 1, 1.4, n * 0.37, ease(k, 3.4, 2.7), 1.5); } },
    saw: { long: 2, wide: 6.5, put(p, s, k, n) { p.swing(Arm.SAW, s + 1, 1.3, n * 0.37, ease(k, 2.8, 2.2), 1.1); } },
} satisfies Record<string, Piece>;
type Name = keyof typeof PIECES;

/** 一種洞：每一排多長、至少幾排、最多幾排、路至少要多寬。row 挖第 i 排。 */
interface Pit { row(p: Patch, k: number): number; least: number; most: number; wide: number; put(p: Patch, s: number, k: number, n: number, i: number): void }

/** 網狀路直的那幾條：半寬，以及左右相隔幾公尺 */
const web = ({ half }: Patch, k: number) => { const wide = ease(k, 1.9, 1.6), m = Math.max(1, Math.round((half - wide) / 3.1)); return { wide, m, pitch: 2 * (half - wide) / m }; };

const PITS: Record<'pits' | 'net', Pit> = {
    /** 坑洞：路面東缺一塊、西缺一塊，每一排至少留一格能走，下一排換到旁邊 */
    pits: { row: () => 8.6, least: 1, most: 4, wide: 10, put(p, s, k, n, i) {
        const m = clamp(Math.round(p.half / 2.1), 3, 5), size = p.half * 2 / m, turn = 2 * (m - 1), way = (j: number) => { const q = (n * 2 + j) % turn; return q < m ? q : turn - q; }; // 能走的那一格左右來回
        for (let c = 0, from = -1; c <= m; c++) { // 相鄰的洞連成一個
            const gone = c < m && c !== way(i + 1) && (k > 0.45 || c === way(i) || (c + i + n) % 3 === 0);
            if (gone && from < 0) from = c;
            else if (!gone && from >= 0) { p.hole(s, ease(k, 3.4, 4.4), from * size - p.half, c * size - p.half); from = -1; }
        }
    } },
    /** 網狀路：直的橫的交錯，中間都是洞。每一排直的都和前一排錯開，不能一路直走 */
    net: { row: (p, k) => 6.6 + web(p, k).pitch / 4, least: 2, most: 5, wide: 10, put(p, s, k, n, i) {
        const { wide, m, pitch } = web(p, k), odd = (i + n) % 2;
        p.beams(s, 4.2, Array.from({ length: m + 1 - odd }, (_, j) => wide - p.half + pitch * (j + odd / 2)), wide);
    } },
};
/** 空位輪流挖什麼：'' 是留給別的陷阱 */
const DIGS: (keyof typeof PITS | '')[] = ['net', 'pits', 'net', 'pits', ''];
/** 兩處洞之間最少隔幾公尺、洞的後面多少公尺內不擺別的 */
const DIG_REST = 24, DIG_CLEAR = 7;

/** 每一種礦區（Themes 的編號）輪流擺哪幾種；最後一格是擺不下時單獨放一支的。 */
const MENUS: [Name[], Name][] = [
    [['logs', 'spikes', 'jump', 'saws', 'slalom'], 'log'], // 廢棄礦場
    [['axes', 'jump', 'spikes', 'slalom', 'cross', 'saws'], 'axe'], // 水晶礦洞
    [['logs', 'spikes', 'cross', 'slalom', 'jump'], 'log'], // 地下冰窟
    [['saws', 'jump', 'logs', 'door', 'spikes'], 'saw'], // 地下水道
    [['saws', 'axes', 'door', 'jump', 'cross', 'spikes'], 'saw'], // 巨型工廠
    [['spikes', 'axes', 'jump', 'logs', 'door'], 'axe'], // 熔岩礦坑
    [['axes', 'cross', 'jump', 'logs', 'door', 'saws'], 'axe'], // 深淵礦坑
    [['cross', 'saws', 'logs', 'door', 'jump', 'axes', 'spikes'], 'axe'], // 礦坑崩塌
];

/** 每一公尺、每一條並排的路：左右邊緣與高度；不能擺就是 null。 */
type Strip = ({ l: number; r: number; h: number; ice: boolean } | null)[];

const lane = ({ s0, s1, l0, l1, r0, r1, h0, h1, ice }: Slab, s: number) => { const t = (s - s0) / (s1 - s0); return { l: l0 + (l1 - l0) * t, r: r0 + (r1 - r0) * t, h: h0 + (h1 - h0) * t, ice: ice > 0.3 }; };

/** 碰到就死，一段 300 公尺從頭來太遠：中間沒有存點的，在最空的地方補一個。前後都要是平常的路，回來的人才排得下。 */
function rests(b: Builder) {
    const [strip] = open(b, true);
    for (const q of b.segments) {
        const from = Math.round(q.s); // 段落起點有極小的小數誤差，不能直接拿來查表
        if (b.stops.some((q) => q.s > from + 80 && q.s < from + 220)) continue;
        const far = (s: number) => b.slabs.some((q) => q.look === Look.RAMP && q.s0 > s - 4 && q.s0 < s + 55) || b.hops.some((q) => q.long && q.s > s - 4 && q.s < s + 40) || b.currents.some((q) => q.kind === Flow.BOOST && q.s1 > s - 40 && q.s0 < s); // 後面馬上要衝過斷口的，從這裡起步來不及加速
        const good = (s: number) => { if (far(s)) return false; for (let q = s - 14; q <= s + 3; q++) { const at = strip[q]; if (!at || at.ice || at.h || at.l > -4 || at.r < 4) return false; } return true; };
        const at = Array.from({ length: 141 }, (_, k) => from + 150 + (k % 2 ? 1 : -1) * Math.ceil(k / 2)).find(good); // 不能寫 [...x.keys()]：打包成網頁版會變成別的意思，地圖就和伺服器不一樣
        if (at !== undefined) b.stops.push({ s: at, name: '' });
    }
    b.stops.sort((p, q) => p.s - q.s);
}

/** bare 是只看原本的東西擋在哪裡，不留起步、落地的距離。 */
function open(b: Builder, bare = false): Strip[] {
    const size = Math.ceil(b.s), strips: Strip[] = [0, 1, 2].map(() => new Array(size).fill(null)), shut = new Uint8Array(size);
    const ban = (from: number, to: number) => { if (bare) [from, to] = [from + 4, to - 4]; for (let s = Math.max(0, Math.floor(from)); s <= to && s < size; s++) shut[s] = 1; };
    ban(0, 56);
    for (const q of b.stops) ban(q.s - 18, q.s + 24); // 回來的人在存點前面排隊，出發要有一段助跑
    for (const q of b.depots) ban(q.s - 7, q.s + 5);
    for (const q of b.tasks) ban(q.from - 26, Math.max(q.to, q.end) + 10);
    for (const q of b.gongs) ban(q.s - q.long - 14, q.s + 8);
    for (const q of b.wells) ban(q.from - 18, q.gate + 8);
    for (const q of b.duos) ban(q.s - 36, q.s + 32);
    for (const q of b.leashes) ban(q.from - 14, q.end + 6);
    for (const q of b.falls) ban(q.s0 - Math.max(24, q.gather + 6), q.s1 + 10);
    for (const q of b.giants) ban(q.s0 - 4, q.s1 + 6);
    for (const q of b.nets) ban(q.from - 4, q.to + 6);
    for (const q of b.plates) ban(q.s - 8, q.s + 6);
    for (const q of b.quiets) ban(q.from, q.to);
    for (const q of b.currents) ban(q.s0 - 3, q.s1 + (q.kind !== Flow.BOOST ? 5 : bare ? 0 : 12));
    for (const q of b.sweepers) ban(q.s - 8, q.s + 8);
    for (const q of b.blasts) ban(q.s - q.long - 7, q.s + q.long + 7);
    for (const q of b.hops) ban(q.s - 7, q.s + q.long + (q.high > 1 ? 5 : 13)); // 跳過去之後要有地方落地，再準備下一跳
    for (const q of b.slabs) {
        if (q.look === Look.RAMP) ban(q.s0 - 6, q.s1 + 22); // 跳台：前面要衝，後面要落地
        const next = b.slabs.filter((p) => Math.abs(p.s0 - q.s1) < 0.1);
        if (!next.some((p) => Math.abs(p.l0 - q.l1) < 1.5 && Math.abs(p.r0 - q.r1) < 1.5 && Math.abs(p.h0 - q.h1) < 0.3)) ban(q.s1 - 4, q.s1 + 5); // 路在這裡斷開、變窄或高低不平
    }
    for (let s = 1; s < size; s++) if (!shut[s]) {
        const here = b.slabs.filter((q) => q.s0 < s + 0.5 && q.s1 > s - 0.5); // 剛好在接縫上的，兩塊都算
        if (here.some((q) => q.look !== Look.DECK && q.look !== Look.BRIDGE && q.look !== Look.STEP || q.reach || q.sway || q.after >= 0 || q.until >= 0 || q.guard >= 0 || q.power >= 0 || q.fall >= 0 || q.lean >= 0)) continue;
        const list = here.filter((q) => q.s0 <= s && q.s1 > s).map((q) => lane(q, s)).sort((p, q) => p.l - q.l), joined: typeof list = [];
        for (const q of list) { // 並排又一樣高的接成一條
            const last = joined[joined.length - 1];
            if (last && q.l < last.r + 0.3 && Math.abs(q.h - last.h) < 0.3) { last.r = Math.max(last.r, q.r); last.ice ||= q.ice; }
            else joined.push(q);
        }
        joined.slice(0, strips.length).forEach((q, k) => {
            if (!b.blocks.some((p) => Math.abs(p.s - s) < p.long + (bare ? 1.5 : 5) && p.d + p.wide > q.l && p.d - p.wide < q.r)) strips[k][s] = q;
        });
    }
    return strips;
}

/** 從 from 到 to 一共轉了幾度。 */
function bent({ bends }: Builder, from: number, to: number) {
    let s = 0, turn = 0;
    for (const q of bends) {
        turn += q.turn * Math.max(0, Math.min(to, s + q.len) - Math.max(from, s)) / q.len;
        s += q.len;
    }
    return Math.abs(turn);
}

const lerp = (p: { l: number; r: number; h: number }, q: typeof p, t: number) => ({ l: p.l + (q.l - p.l) * t, r: p.r + (q.r - p.r) * t, h: p.h + (q.h - p.h) * t });

/** 從 s 開始 long 公尺都能擺、又接得平：回傳這一塊。 */
function patch(b: Builder, strip: Strip, s: number, long: number, holes: Hole[]) {
    let l = -Infinity, r = Infinity;
    for (let q = s; q <= s + long; q++) {
        const here = strip[q], last = q > s ? strip[q - 1] : here;
        if (!here || Math.abs(here.h - last!.h) > 0.2) return null;
        l = Math.max(l, here.l);
        r = Math.min(r, here.r);
    }
    return new Patch(b, (l + r) / 2, (r - l) / 2, (q) => { const n = Math.floor(q), from = strip[n]!, next = strip[n + 1] ?? from; return lerp(from, next, q - n); }, holes);
}

/** 先挖洞：洞要比較長的空位，不先挖就會被其他陷阱零零碎碎佔掉。挖過的地方不再擺別的。 */
function dig(b: Builder, strip: Strip, holes: Hole[]) {
    let n = 0;
    b.areas.forEach((area, a) => {
        const k = Math.min(1, (area.level - 1) / 6), to = Math.floor(b.areas[a + 1]?.s ?? b.s);
        for (let s = Math.ceil(area.s); s < to; s++) {
            if (!strip[s] || strip[s]!.ice) continue;
            const kind = DIGS[n % DIGS.length];
            if (!kind) { if (patch(b, strip, s, 14, holes)) n++; while (strip[s]) s++; continue; }
            const make = (name: keyof typeof PITS) => {
                const { row, least, most, wide, put } = PITS[name];
                for (let rows = most; rows >= least; rows--) {
                    const first = patch(b, strip, s, 6, holes), long = first ? Math.ceil(rows * row(first, k)) + 1 : 0, p = first && patch(b, strip, s, long, holes);
                    if (!p || p.half * 2 < wide || bent(b, s - 6, s + long + 4) > 34 || b.signs.some((q) => Math.abs(q.d) > 3 && Array.from({ length: rows }, (_, i) => q.s - s - 1 - i * row(p, k)).some((far) => far > -0.8 && far < 5.2))) continue; // 路邊的牌子底下要有路
                    for (let i = 0; i < rows; i++) put(p, s + 1 + i * row(p, k), k, n, i);
                    for (let q = s; q <= s + long + DIG_CLEAR; q++) strip[q] = null;
                    n++;
                    s += long + DIG_REST;
                    return true;
                }
                return false;
            };
            if (!make(kind) && kind === 'net') make('pits');
        }
    });
}

/** 補陷阱：一路往前找夠長的空位，照菜單輪流擺，擺不下的換下一種。 */
export function lay(b: Builder) {
    rests(b);
    const holes: Hole[] = [];
    let turn = 0;
    for (const strip of open(b)) {
        dig(b, strip, holes);
        b.areas.forEach((area, a) => {
            const to = Math.floor(b.areas[a + 1]?.s ?? b.s), [menu, lone] = MENUS[area.look % MENUS.length], k = Math.min(1, (area.level - 1) / 6), rest = ease(k, REST[0], REST[1]);
        let next = 0;
        for (let s = Math.ceil(area.s); s < to; s++) {
            if (!strip[s]) continue;
            const pick = (name: Name) => {
                const { long, wide, bend = Infinity, put }: Piece = PIECES[name], p = patch(b, strip, s, long + 1, holes);
                if (!p || p.half * 2 < wide || bent(b, s - 8, s + long + 4) > bend) return false;
                put(p, s + 0.5, k, turn++);
                s += Math.ceil(long + rest);
                return true;
            };
            if (strip[s]!.ice) { pick(turn % 2 ? 'log' : 'axe'); continue; } // 冰上煞不住，只放單獨一支
            const found = menu.findIndex((_, i) => pick(menu[(next + i) % menu.length]));
            if (found >= 0) next += found + 1;
            else if (!patch(b, strip, s, 12, holes)) pick(lone);
        }
        });
    }
    b.punch(holes);
}

/** 每一段補了幾樣，給測試看。 */
export function census(b: Pick<Builder, 'segments' | 'sweepers' | 'blasts'>) {
    return b.segments.map(({ s, name }) => ({ name, swings: b.sweepers.filter((q) => q.s >= s && q.s < s + SEGMENT).length, thorns: b.blasts.filter((q) => q.kind >= Harm.SPIKE && q.s >= s && q.s < s + SEGMENT).length }));
}
