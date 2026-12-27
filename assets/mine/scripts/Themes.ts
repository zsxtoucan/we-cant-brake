import { Coat, Floor, rgb, Vec } from './Carpenter';
import { Area, EXIT } from './sim/Layout';

/** 橫跨路面的支架是哪一種：木架、石拱、鋼架、只有兩側的燈柱。 */
export enum Frame { TIMBER, VAULT, GANTRY, POST }

/** 天空、霧與光。兩個礦區交界的地方，每一個數字都從前一區慢慢變成後一區，所以欄位只放數字與數字陣列。 */
export interface Air {
    /** 天空上方、霧（也是地平線）、天空下方、那一片光 */
    top: Vec; fog: Vec; bottom: Vec; glow: Vec;
    /** 光有多亮 */
    shine: number;
    /** 遠處的山稜多高、多深；洞頂多高、多深 */
    far: [number, number, number, number];
    /** 霧從幾公尺開始、到幾公尺什麼都看不見 */
    clear: number; thick: number;
    /** 主光的顏色與亮度；沒被主光照到的地方，從上面、從下面來的光 */
    sun: Vec; lux: number; above: Vec; below: Vec;
    /** 燈籠的補光 */
    lamp: Vec;
}

/** 一個礦區的樣子。順序和路線的 areas 相同，最後多一個是洞口外面。 */
export interface Theme {
    air: Air;
    /** 木頭的色調：木板、樑柱、護欄都乘上它 */
    wood: Vec;
    /** 一般路面、窄橋與浮台；不填就是木板 */
    deck?: Floor; bridge?: Floor;
    frame: Frame;
    /** 石拱與鋼架的顏色 */
    stone: Vec;
    /** 岩石樣板的編號：Rock 後面接它再接 A、B、C */
    rock: number;
    /** 路的下方有什麼、離路面多深；不填就是一片空 */
    pool?: { coat: Coat; deep: number };
}

const ICE: Floor = { coat: Coat.ICE, tone: [0.66, 0.92, 1], spread: 0.16, row: 2.4, long: [2.8, 4.8], bolts: false, gap: [0.36, 0.66, 0.86] };
/** 冰面不管在哪一區都長這樣 */
export const ICY = ICE;
const MASONRY: Floor = { coat: Coat.STONE, tone: [0.70, 0.78, 0.68], spread: 0.18, row: 1.8, long: [2, 3.4], bolts: false, gap: [0.30, 0.42, 0.40] };
const PLATE: Floor = { coat: Coat.STEEL, tone: [0.58, 0.65, 0.80], spread: 0.12, row: 2.6, long: [3.2, 4.4], bolts: true, gap: [0.26, 0.28, 0.40] };
const GRATE: Floor = { ...PLATE, tone: [0.70, 0.76, 0.90], row: 1.1, long: [20, 20] };
const SLABS: Floor = { coat: Coat.STONE, tone: [0.55, 0.47, 0.52], spread: 0.2, row: 2.2, long: [2.4, 4], bolts: false, gap: [0.62, 0.22, 0.12] };

const air = (top: number, fog: number, bottom: number, glow: number, more: Partial<Air>): Air => ({
    top: rgb(top), fog: rgb(fog), bottom: rgb(bottom), glow: rgb(glow), shine: 0.5, far: [0.06, 0.3, 0.45, 0.4], clear: 36, thick: 200,
    sun: rgb(0xffe3ba), lux: 122000, above: [0.42, 0.46, 0.57], below: [0.38, 0.30, 0.30], lamp: rgb(0xffa95a), ...more,
});

export const THEMES: readonly Theme[] = [
    // 廢棄礦場：青綠岩壁、蜂蜜色木板
    { air: air(0x2a6f86, 0x52aebf, 0x2c7a94, 0xffe9b8, {}), wood: [1, 1, 1], frame: Frame.TIMBER, stone: [0.8, 0.8, 0.8], rock: 1 },
    // 水晶礦洞：紫色岩壁、到處是發光的水晶
    { air: air(0x4b3a9c, 0x9a86e0, 0x5a3fae, 0xffb8ec, { shine: 0.6, sun: rgb(0xffe6f2), above: [0.50, 0.44, 0.66], below: [0.42, 0.30, 0.46], lamp: rgb(0xff9ad8) }), wood: [0.84, 0.76, 1], frame: Frame.TIMBER, stone: [0.8, 0.8, 0.8], rock: 2 },
    // 地下冰窟：淺藍、積雪；冰面是青色大磚，棕色木板的地方才煞得住
    { air: air(0x6fb4e0, 0xbfe4f4, 0x4f9fd0, 0xffffff, { shine: 0.55, clear: 44, sun: rgb(0xfff4e4), lux: 104000, above: [0.50, 0.60, 0.74], below: [0.40, 0.48, 0.58] }), wood: [0.90, 0.84, 0.86], frame: Frame.TIMBER, stone: [0.86, 0.94, 1], rock: 3 },
    // 地下水道：砂石磚拱、青苔與水
    { air: air(0x2b6f68, 0x6cc3a4, 0x2f8f8a, 0xf6ffcf, { sun: rgb(0xfff0c8), above: [0.42, 0.52, 0.50], below: [0.32, 0.42, 0.40] }), wood: [0.90, 0.92, 0.84], deck: MASONRY, frame: Frame.VAULT, stone: rgb(0xc9b38c), rock: 4, pool: { coat: Coat.WATER, deep: 18 } },
    // 巨型工廠：鋼板、齒輪、暖黃的煙塵
    { air: air(0x8a5a3c, 0xe0b070, 0x5a4a58, 0xfff0b8, { shine: 0.7, far: [0.10, 0.4, 0.42, 0.35], sun: rgb(0xffe0b0), above: [0.56, 0.47, 0.42], below: [0.38, 0.32, 0.36] }), wood: [0.94, 0.86, 0.82], deck: PLATE, bridge: GRATE, frame: Frame.GANTRY, stone: [0.62, 0.69, 0.86], rock: 5 },
    // 熔岩礦坑：深色石板、底下一片岩漿
    { air: air(0x5c2340, 0xe8744a, 0xffa03c, 0xffe08a, { shine: 0.7, sun: rgb(0xffc9a0), above: [0.50, 0.36, 0.40], below: [0.80, 0.40, 0.20], lamp: rgb(0xff8a3a) }), wood: [0.86, 0.70, 0.68], deck: SLABS, frame: Frame.VAULT, stone: rgb(0x8a6470), rock: 6, pool: { coat: Coat.LAVA, deep: 18 } },
    // 深淵礦坑：四周是空的，遠處的岩壁、發光的菇、浮在半空的石頭
    { air: air(0x1f2458, 0x4a5fb0, 0x181c4a, 0xb8d8ff, { shine: 0.45, far: [0.02, 0.35, 0.62, 0.3], clear: 40, thick: 190, sun: rgb(0xcfe0ff), lux: 96000, above: [0.42, 0.48, 0.72], below: [0.34, 0.34, 0.56], lamp: rgb(0xffc27a) }), wood: [0.80, 0.86, 1], frame: Frame.POST, stone: [0.7, 0.74, 0.9], rock: 7 },
    // 礦坑崩塌：紅褐色的塵土、斷掉的木架、警示燈
    { air: air(0xc56a5a, 0xf0a890, 0x7a4a58, 0xfff0c0, { shine: 0.8, far: [0.08, 0.35, 0.45, 0.35], sun: rgb(0xffd9a8), lux: 134000, above: [0.56, 0.46, 0.48], below: [0.44, 0.32, 0.32], lamp: rgb(0xff8a5a) }), wood: [0.96, 0.82, 0.76], frame: Frame.TIMBER, stone: rgb(0xb08a78), rock: 8 },
    // 洞口外面：藍天、草地，跑完全程的獎勵
    { air: air(0x4fa8f0, 0xaee3ff, 0x8fd0a0, 0xffffff, { shine: 0.7, far: [0.10, 0.55, 3, 0], clear: 60, thick: 240, sun: rgb(0xfff3d6), lux: 132000, above: [0.54, 0.62, 0.74], below: [0.44, 0.50, 0.38] }), wood: [1, 1, 1], frame: Frame.POST, stone: [1, 1, 1], rock: 1 },
];

/** 交界前後各幾公尺慢慢換成下一區的天空與光 */
const FADE = 30;

/** 里程 s 是第幾個樣子；areas 是這條路線的每一區。 */
export function themeAt(areas: readonly Area[], s: number) {
    let k = 0;
    while (k < areas.length - 1 && s >= areas[k + 1].s) k++;
    return s >= EXIT ? THEMES.length - 1 : areas[k].look;
}

/** 里程 s 的天空、霧與光：前後兩區照比例混合。 */
export function airAt(areas: readonly Area[], s: number): Air {
    const a = THEMES[themeAt(areas, s - FADE)].air, b = THEMES[themeAt(areas, s + FADE)].air;
    if (a === b) return a;
    const edge = [...areas.slice(1).map((q) => q.s), EXIT].reduce((near, q) => (Math.abs(q - s) < Math.abs(near - s) ? q : near)), t = Math.max(0, Math.min(1, (s - edge) / FADE / 2 + 0.5)), k = t * t * (3 - 2 * t), out = { ...a } as unknown as Record<string, number | number[]>;
    for (const key of Object.keys(b)) {
        const from = out[key], to = (b as unknown as typeof out)[key];
        out[key] = typeof from === 'number' ? from + ((to as number) - from) * k : from.map((v, i) => v + ((to as number[])[i] - v) * k);
    }
    return out as unknown as Air;
}
