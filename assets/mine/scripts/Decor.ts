import { Coat, Dice, Line, mix, rgb, spot, Vec } from './Carpenter';
import { courses, ribbon } from './Mason';
import { CHUNK, Chunk, Piece, RoadPlan } from './RoadPlan';
import { Path, Spot } from './sim/Path';
import type { Route } from './sim/Layout';
import { EXIT, THEMES } from './Themes';

/** 路朝正前方（-Z）時光束的方向；主光也是這個角度轉半圈 */
export const SUN = 53.13;
const DEG = 180 / Math.PI, CRYSTALS = ['Crystal', 'CrystalPink', 'CrystalGold'];
/** 液面往兩側鋪多寬 */
const WIDE = 78;

/** 依節點的角度（先 X、再 Z、再 Y）轉一個方向；back 是轉回去。 */
const spin = (v: Vec, turn: Vec, back = false): Vec => {
    let [x, y, z] = v;
    const [cx, sx, cy, sy, cz, sz] = [turn[0], turn[1], turn[2]].reduce<number[]>((o, a) => o.concat(Math.cos(a / DEG), Math.sin(a / DEG) * (back ? -1 : 1)), []);
    const about = { x: () => { [y, z] = [y * cx - z * sx, y * sx + z * cx]; }, y: () => { [z, x] = [z * cy - x * sy, z * sy + x * cy]; }, z: () => { [x, y] = [x * cz - y * sz, x * sz + y * cz]; } };
    for (const axis of back ? (['y', 'z', 'x'] as const) : (['x', 'z', 'y'] as const)) about[axis]();
    return [x, y, z];
};

/** 佈置一段路兩旁的工具：放一塊岩石、長一叢水晶、擺一個模型。會壓到路的都不放。 */
class Dresser {
    readonly dice: Dice;
    private readonly spot = new Spot();

    constructor(private readonly plan: RoadPlan, private readonly path: Path, readonly chunk: Chunk, readonly from: number, private readonly rocks: string) {
        this.dice = new Dice(7000 + chunk.index * 13);
    }

    edge(s: number, side: number) {
        return this.plan.outer(s)[side < 0 ? 0 : 1];
    }

    /** 這一段裡第 i 份（共 n 份）的里程，前後隨機偏一點。 */
    along(i: number, n: number, loose = 1.5) {
        return this.from + (i + 0.5) * CHUNK / n + this.dice.range(-loose, loose);
    }

    put(name: string, s: number, d: number, h: number, size: Vec | number, turn: Vec, radius = 0): Piece | null {
        const { origin, pieces } = this.chunk, p = this.path.place(s, d, h), piece: Piece = { name, at: [p.x - origin[0], p.y - origin[1], p.z - origin[2]], turn, size: typeof size === 'number' ? [size, size, size] : size };
        if (radius && !this.plan.free(p.x, p.z, s, radius)) return null;
        pieces.push(piece);
        return piece;
    }

    /** 靠在路旁、正面朝著路的東西；side 是路的哪一側，off 是離路緣多遠。 */
    beside(name: string, s: number, side: number, off: number, h: number, size: Vec | number = 1, radius = 0, turn = 0) {
        return this.put(name, s, this.edge(s, side) + side * off, h, size, [0, this.plan.yaw(s) - side * 90 + turn, 0], radius);
    }

    rock(s: number, d: number, h: number, size: Vec, radius = Math.max(size[0], size[2]) * 0.86) {
        const { dice } = this;
        return this.put(this.rocks + 'ABC'[Math.floor(dice.next() * 3)], s, d, h, size, [dice.range(-22, 22), dice.range(0, 360), dice.range(-22, 22)], radius);
    }

    /** 從岩石表面長出一叢水晶：從岩石中心往（路的右方、上方、前方）的方向找表面，底部埋在石頭裡。 */
    grow(name: string, stone: Piece | null, s: number, right: number, up: number, ahead: number, k: number, low = true) {
        if (!stone) return;
        const { path, plan, chunk: { origin, pieces } } = this, { fx, fz, rx, rz } = path.at(s, this.spot), far = Math.hypot(right, up, ahead), way: Vec = [(rx * right + fx * ahead) / far, up / far, (rz * right + fz * ahead) / far], w = spin(way, stone.turn, true), { size, at } = stone;
        const t = 0.58 / Math.hypot(w[0] / size[0], w[1] / size[1], w[2] / size[2]), out = spin([w[0] / size[0] ** 2, w[1] / size[1] ** 2, w[2] / size[2] ** 2], stone.turn), l = Math.hypot(out[0], out[1], out[2]), n: Vec = [out[0] / l, out[1] / l, out[2] / l], base: Vec = [at[0] + way[0] * t, at[1] + way[1] * t, at[2] + way[2] * t];
        if (low && !plan.free(base[0] + n[0] * k * 2 + origin[0], base[2] + n[2] * k * 2 + origin[2], s, 0.4)) return; // 尖端不能伸到路上
        pieces.push({ name, at: base, turn: [0, Math.atan2(n[2], -n[0]) * DEG, Math.acos(Math.max(-1, Math.min(1, n[1]))) * DEG], size: [k, k, k] });
    }

    line(s: number): Line {
        return this.plan.line(s, 0, 0, this.chunk.origin);
    }

    /** 這一點（相對於這一段的原點）附近幾公尺內沒有別的路。 */
    clear(p: Vec, s: number, radius: number) {
        const { origin } = this.chunk;
        return this.plan.free(p[0] + origin[0], p[2] + origin[2], s, radius);
    }

    /** 里程 s 的正中央是不會動的一般路面。 */
    solid(s: number) {
        return this.plan.solid(s);
    }

    /** 路在里程 s 的方向，換成節點的角度。 */
    yawAt(s: number) {
        return this.plan.yaw(s);
    }

    /** 隨便一個方向。 */
    get any() {
        return this.dice.range(0, 360);
    }
}

type Dress = (d: Dresser, k: number) => void;

/** 兩側的岩壁：每一側三大塊、三小塊。foot 是小塊旁邊要長什麼。 */
function walls(d: Dresser, { near = 9.3, far = 11.5, tall = [9, 14], count = 3 }: { near?: number; far?: number; tall?: [number, number]; count?: number }, dress: (wall: Piece | null, foot: Piece | null, s: number, side: number) => void) {
    const { dice } = d;
    for (let i = 0; i < count; i++) for (const side of [-1, 1]) {
        const s = d.along(i, count), edge = d.edge(s, side), h = side < 0 ? dice.range(-3, 0) : dice.range(0, 3.5);
        const wall = d.rock(s, edge + side * dice.range(near, far), h, [dice.range(6, 8), dice.range(tall[0], tall[1]) * (side < 0 ? 0.9 : 1.1), dice.range(6, 8)]);
        const foot = d.rock(s + dice.range(-2, 2), edge + side * dice.range(3.2, 4.4), dice.range(-3.4, -2.3), [dice.range(2.2, 3.2), dice.range(2.3, 3.3), dice.range(2.3, 3.2)]);
        dress(wall, foot, s, side);
    }
}

/** 頭頂的岩頂。 */
function roof(d: Dresser, chance: number, hang: (stone: Piece | null, s: number) => void) {
    const { dice } = d;
    for (let i = 0; i < 2; i++) if (dice.next() < chance) {
        const s = d.from + dice.range(0, CHUNK);
        hang(d.rock(s, dice.range(-9, 15), dice.range(17.5, 22), [dice.range(11, 15), dice.range(4.5, 6.5), dice.range(10, 13)], 0), s);
    }
}

/** 洞口的光束；主光跟著路轉，光束也要。 */
function shafts(d: Dresser, k: number) {
    if (k % 2) for (const [dx, dz, w, len] of [[-20, 0, 7.5, 34], [-23, 10, 5, 32]]) { const s = d.from + CHUNK / 2 - dz; d.put('Shaft', s, dx, 22, [w, len, w], [54, SUN + d.yawAt(s), 0]); }
}

/** 路旁的木台，上面擺東西；side 沒有空位就不搭。回傳台面高度。 */
function ledge(d: Dresser, s: number, side: number, deep: number, long: number): boolean {
    const { work } = d.chunk, a = d.line(s - long / 2), b = d.line(s + long / 2), e0 = d.edge(s - long / 2, side) + side * 0.35, e1 = d.edge(s + long / 2, side) + side * 0.35, h = -0.42;
    if (Math.abs(e0 - e1) > 1.2) return false;
    const low = (line: Line): Line => ({ ...line, at: spot(line, 0, h) }), n = 4, at = (i: number): Line => { const p = low(a), q = low(b), t = i / n; return { at: mix(p.at, q.at, t), f: a.f, r: mix(p.r, q.r, t), u: a.u }; }, e = (i: number) => e0 + (e1 - e0) * i / n;
    for (let i = 0; i < n; i++) work.row(at(i), at(i + 1), Math.min(e(i), e(i) + side * deep), Math.max(e(i), e(i) + side * deep), Math.min(e(i + 1), e(i + 1) + side * deep), Math.max(e(i + 1), e(i + 1) + side * deep));
    for (const t of [0.4, n - 0.4]) { const l = at(Math.round(t)), x = e(Math.round(t)) + side * (deep - 0.4); work.bar(work.floor.wood, spot(l, x, -0.2), spot(l, x - side * 1.2, -9), 0.34, 0.34, { col: work.under, caps: false }); }
    return true;
}

/** 液面：順著路鋪一大片，貼圖用世界座標，前後兩段接得起來。 */
function pool(d: Dresser, coat: Coat, deep: number, col?: Vec) {
    const lines = [0, 0.5, 1].map((t) => d.line(Math.max(-40, d.from + CHUNK * t)));
    ribbon(d.chunk.work.floor.of(coat), lines, () => [-WIDE, -34, -12, 12, 34, WIDE].map((x) => [x, 1]), -deep, undefined, col);
}

/** 1 廢棄礦場：青綠岩壁、小水晶；路旁有台車、木桶、礦石與鷹架。 */
const oldMine: Dress = (d, k) => {
    const { dice } = d;
    walls(d, {}, (wall, foot, s, side) => {
        if (dice.next() < 0.55) d.grow('Crystal', foot, s, -side * dice.range(0.1, 0.6), 1, dice.range(-0.7, 0.7), dice.range(1.3, 2));
        if (dice.next() < 0.35) d.grow('Crystal', wall, s, -side * 7, dice.range(3, 6), dice.range(-3.5, 3.5), dice.range(2.4, 3.2));
    });
    roof(d, 0.62, (stone, s) => { if (dice.next() < 0.4) d.grow('Crystal', stone, s, dice.range(-1.4, 1.4), -1, dice.range(-1.2, 1.2), dice.range(2.4, 3.2), false); });
    shafts(d, k);
    const side = k % 2 ? 1 : -1, s = d.along(k % 3, 3, 0.5);
    if (k % 5 === 2) d.beside('Scaffold', s, side, 4.6, 0, 1, 1.5, 0);
    else if (k % 9 === 4) d.beside('Crane', s, side, 4.4, -1, 1, 1, 0);
    else if (k % 3 && ledge(d, s, side, 3.4, 5.5)) {
        d.beside('OreCart', s + 0.8, side, 2.2, -0.42, 0.9, 0, 90 + dice.range(-12, 12));
        d.beside(k % 2 ? 'Barrel' : 'OrePile', s - 1.7, side, 1.7, -0.42, k % 2 ? 1 : 0.62, 0, d.any);
        d.beside('Barrel', s - 1.5, side, 2.9, -0.42, 1, 0, d.any);
    }
};

/** 2 水晶礦洞：岩壁長滿三種顏色的水晶，路旁立著比車還高的晶柱。 */
const crystalCave: Dress = (d, k) => {
    const { dice } = d, pick = () => CRYSTALS[Math.floor(dice.next() * 3)];
    walls(d, {}, (wall, foot, s, side) => {
        d.grow(pick(), foot, s, -side * dice.range(0.1, 0.5), 1, dice.range(-0.7, 0.7), dice.range(1.8, 2.8));
        if (dice.next() < 0.8) d.grow(pick(), wall, s, -side * 7, dice.range(2.6, 6.5), dice.range(-3.5, 3.5), dice.range(3, 4.4));
    });
    roof(d, 0.7, (stone, s) => { d.grow(pick(), stone, s, dice.range(-1.4, 1.4), -1, dice.range(-1.2, 1.2), dice.range(3, 4.6), false); });
    const side = k % 2 ? 1 : -1, s = d.along(1, 3);
    d.beside(CRYSTALS[k % 3], s, side, dice.range(6.5, 8), -5, [4.2, 6.4, 4.2], 3.2, d.any);
    d.beside(CRYSTALS[(k + 1) % 3], s + 1.6, side, dice.range(5, 6), -4.4, [2.2, 3.6, 2.2], 1.6, d.any);
    shafts(d, k);
};

/** 3 地下冰窟：岩石頂著積雪、洞頂垂著冰柱，偶爾有台車凍在冰塊裡。 */
const iceCave: Dress = (d, k) => {
    const { dice } = d;
    walls(d, {}, (wall, foot, s, side) => {
        if (foot && dice.next() < 0.7) d.beside('Snow', s, side, dice.range(3.4, 4.4), dice.range(-1.5, -0.9), dice.range(0.8, 1.2), 1.4, d.any);
        if (dice.next() < 0.45) d.grow('Crystal', foot, s, -side * 0.4, 1, dice.range(-0.7, 0.7), dice.range(1.4, 2.2));
    });
    roof(d, 0.6, () => undefined);
    for (let i = 0; i < 3; i++) d.put('IceSpikes', d.along(i, 3, 3), dice.range(-9, 9), dice.range(14, 16.5), dice.range(1.6, 2.8), [0, d.any, 0]);
    const side = k % 2 ? 1 : -1, s = d.along(1, 2);
    if (k % 4 === 1 && d.beside('IceBlock', s, side, 5.6, -1.4, 1, 3)) d.beside('OreCart', s, side, 5.4, 0, 0.95, 0, dice.range(-20, 20));
    else for (const [ds, off, tall] of [[0, 5.6, 3.6], [2.4, 6.6, 5], [-2.2, 6.2, 2.8]]) d.beside('IceTooth', s + ds, side, off, -2.6, [1.5, tall, 1.5], 1, d.any);
};

/** 4 地下水道：兩側是長了青苔的磚牆，水管嘩啦啦往下沖，底下整片是水。 */
const waterway: Dress = (d, k) => {
    const { dice, chunk } = d, col = rgb(0xc4a882), n = 8;
    for (const side of [-1, 1]) for (let i = 0; i < n; i++) {
        const s0 = d.from + CHUNK * i / n, s1 = d.from + CHUNK * (i + 1) / n, d0 = d.edge(s0, side) + side * 7.4, d1 = d.edge(s1, side) + side * 7.4, a = d.line(s0), b = d.line(s1), p = spot(a, (d0 + d1) / 2);
        if (Math.abs(d0 - d1) > 2.5 || !d.clear(p, (s0 + s1) / 2, 3.2)) continue;
        courses(chunk.work, a, b, d0, d1, -6, i % 4 === 3 ? 7 : 6, 1.9, col);
    }
    for (const side of [-1, 1]) {
        const s = d.along(k % 2 ? 0 : 1, 2);
        if (dice.next() < 0.7) { // 水管與沖下來的水
            const h = dice.range(1.2, 3.4), size = dice.range(0.8, 1.1);
            if (d.beside('Pipe', s, side, 6.1, h, size, 1.6)) { d.beside('Fall', s, side, 6.1, h, size, 0); d.beside('Foam', s, side, 6.1 - 2.4 * size, -4.3, [size * 1.5, 1, size * 1.5]); }
        }
        if (dice.next() < 0.45 && ledge(d, s + 7, side, 2.8, 4.4)) {
            d.beside('Valve', s + 7, side, 1.7, -0.42, 1.1, 0, 180);
            d.beside('ValveWheel', s + 7, side, 1.2, 0.9, 1.1, 0, 180);
            d.beside('Barrel', s + 8.4, side, 1.5, -0.42, 1, 0, d.any);
        }
    }
    if (k % 3 === 0) d.beside('Moss', d.along(1, 2), k % 2 ? 1 : -1, 7.2, 5.35, [1.5, 0.7, 0.9], 0); // 牆頭的青苔
    if (k % 6 === 2) d.beside('WaterWheel', d.along(1, 2), 1, 4.6, -1.6, 1.25, 2.6, 90);
};

/** 5 巨型工廠：鋼板牆、儲槽、煙囪，頭頂掛著吊鉤，牆上的大齒輪慢慢轉。 */
const factory: Dress = (d, k) => {
    const { dice } = d;
    for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
        const s = d.from + CHUNK * (i + 0.5) / 3, far = 8.4;
        if ((k + i + (side > 0 ? 1 : 0)) % 4 === 0) { d.beside(k % 2 ? 'Tank' : 'Chimney', s, side, far + 0.6, -2, 1.15, 3, 0); continue; }
        if (!d.beside('Panel', s, side, far, -1.6, 1, 3.4)) continue;
        if ((k * 3 + i) % 5 === 1) { const size = dice.range(2, 3.1); d.beside(i % 2 ? 'GearBrass' : 'GearSteel', s, side, far - 0.9, dice.range(1.5, 4), size); d.beside(i % 2 ? 'GearSteel' : 'GearBrass', s + size * 1.55, side, far - 0.9, dice.range(4.4, 5.4), size * 0.72); }
    }
    for (let i = 0; i < 2; i++) d.put('Hook', d.along(i, 2, 4), dice.range(-8, 8), dice.range(13.5, 16), 1.2, [0, d.any, 0]);
    for (const x of [-6.5, 7.5]) { const a = d.line(d.from), b = d.line(d.from + CHUNK / 2), c = d.line(d.from + CHUNK), { frame } = d.chunk.work; for (const [p, q] of [[a, b], [b, c]]) d.chunk.work.bar(frame.steel, spot(p, x, 13.4), spot(q, x, 13.4), 0.5, 0.7, { col: [0.36, 0.40, 0.54], caps: false }); }
    if (k % 2) d.beside('Barrel', d.along(0, 2), k % 4 === 1 ? 1 : -1, 3.4, -9, 2.4, 0, d.any);
};

/** 6 熔岩礦坑：一叢叢石柱立在岩漿裡，岩漿從岩壁流下來。 */
const lavaPit: Dress = (d, k) => {
    const { dice } = d;
    walls(d, { near: 13, far: 19, tall: [11, 18], count: 2 }, (wall, _, s, side) => {
        if (wall && dice.next() < 0.6) d.beside('LavaFall', s, side, dice.range(9.5, 11), dice.range(4, 6), [1.5, 1.1, 1.2], 1.5);
    });
    for (const side of [-1, 1]) for (let i = 0; i < 2; i++) {
        const s = d.along(i, 2, 3), size = dice.range(1, 1.7);
        d.beside('Basalt', s, side, dice.range(4.6, 8.5), -5.4, [size, dice.range(1.1, 2), size], 2.6 * size, d.any);
    }
    roof(d, 0.4, () => undefined);
    if (k % 3 === 0) d.beside('Mound', d.along(1, 2), k % 2 ? 1 : -1, 9, -6.2, [2.6, 2.6, 2.6], 4);
};

/** 7 深淵礦坑：近處什麼都沒有；浮空的岩塊上長著發光的菇，鐵鍊從上面垂下來。 */
const abyss: Dress = (d, k) => {
    const { dice } = d;
    for (const side of [-1, 1]) {
        const s = d.along(0, 1, 7);
        d.rock(s, d.edge(s, side) + side * dice.range(30, 40), dice.range(-10, 2), [dice.range(12, 17), dice.range(26, 40), dice.range(12, 17)], 12);
        for (let i = 0; i < 2; i++) {
            const at = d.along(i, 2, 4), off = dice.range(6.5, 15), h = dice.range(-7, 3), size = dice.range(0.7, 1.5);
            if (!d.beside('Island', at, side, off, h, [size, size * dice.range(0.9, 1.4), size], 3.3 * size, d.any)) continue;
            d.beside('Mushroom', at + dice.range(-0.6, 0.6), side, off + dice.range(-0.8, 0.8), h + 0.3 * size, dice.range(1.3, 2.4) * size, 0, d.any);
            if (dice.next() < 0.5) d.beside(CRYSTALS[i], at + 1.4 * size, side, off + 0.9, h, 1.2 * size, 0, d.any);
        }
        if (dice.next() < 0.7) { const at = d.along(1, 2, 5), off = dice.range(1.6, 5); for (let i = 0; i < 4; i++) d.beside('Chain', at, side, off, 20 - i * 4.1, 1, 0, i * 90); }
    }
    for (let s = Math.ceil(d.from / 16) * 16 + 4; s < d.from + CHUNK; s += 16) if (d.solid(s)) d.put('Island', s, 0, -7.2, [2, 1.3, 1.6], [0, d.yawAt(s), 0]); // 路就架在浮空的岩塊上
};

/** 8 礦坑崩塌：木架斷得東倒西歪、碎石堆、一閃一閃的警示燈。 */
const collapse: Dress = (d, k) => {
    const { dice, chunk } = d, { work } = chunk;
    walls(d, { near: 8.6, far: 11 }, (_, foot, s, side) => {
        if (foot && dice.next() < 0.6) d.beside('Rubble', s, side, dice.range(3, 4.2), dice.range(-1.6, -0.8), dice.range(1, 1.5), 1.6, d.any);
    });
    roof(d, 0.75, () => undefined);
    shafts(d, k);
    for (const side of [-1, 1]) {
        const s = d.along(side < 0 ? 0 : 1, 2, 4), line = d.line(s), e = d.edge(s, side), x = e + side * 1.7, lean = side * dice.range(0.6, 2.2), tall = dice.range(4.5, 8);
        work.bar(work.frame.wood, spot(line, x, -8), spot(line, x + lean, tall), 0.62, 0.62, { up: line.f });
        if (dice.next() < 0.6) work.bar(work.frame.wood, spot(line, x + lean * 0.8, tall * 0.8), spot(d.line(s + dice.range(2, 4)), x + side * 3.2, -1.5), 0.5, 0.5, { up: line.f, col: work.under });
        if ((k + (side > 0 ? 1 : 0)) % 2) { d.beside('SensorPost', s + 3, side, 0.9, -0.1, [0.8, 1.1, 0.8]); d.beside('Alarm', s + 3, side, 0.9, 2.42, 1.2); }
    }
};

/** 洞口外面：草地、樹、花與雲。 */
const outside: Dress = (d, k) => {
    const { dice } = d;
    pool(d, Coat.STONE, 0.75, rgb(0x7cc45c));
    for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
        const s = d.along(i, 3, 3);
        d.beside('Tree', s, side, dice.range(5, 9), -0.8, dice.range(0.9, 1.5), 2, d.any);
        d.beside('Bush', s + 3, side, dice.range(2, 3.6), -0.8, dice.range(0.8, 1.2), 0, d.any);
        d.beside('Tree', s + 2, side, dice.range(18, 34), -0.8, dice.range(1.4, 2.2), 2, d.any);
        if (i === k % 3) d.beside('Cloud', s, side, dice.range(16, 40), dice.range(20, 30), dice.range(1.8, 3.2), 0);
    }
};

const AREAS: Dress[] = [oldMine, crystalCave, iceCave, waterway, factory, lavaPit, abyss, collapse, outside];

/** 兩區交界的岩門：路從一整排大石頭中間穿過去，過了門就是另一種天空。 */
function gate(d: Dresser, s: number) {
    const { dice } = d, { work } = d.chunk;
    for (const side of [-1, 1]) for (let i = 0; i < 5; i++) d.rock(s + dice.range(-2, 2), d.edge(s, side) + side * (5.4 + i * 6.4), dice.range(-2, 4) - i * 0.5, [dice.range(7, 9), dice.range(24, 30) - i * 2, dice.range(7, 9)], i ? 3 : 3.6);
    for (const x of [-9, 0, 9]) d.rock(s + dice.range(-1, 1), x, dice.range(17, 18.5), [dice.range(11, 13), dice.range(7, 9), dice.range(8, 10)], 0);
    const line = d.line(s - 5), [l, r] = [d.edge(s - 5, -1), d.edge(s - 5, 1)];
    for (const at of work.arch({ ...line, u: [0, 1, 0] }, l - 0.7, r + 0.7, 3)) { d.chunk.lanterns.push(at); d.chunk.pieces.push({ name: 'Lantern', at, turn: [0, d.yawAt(s - 5), 0], size: [1, 1, 1] }); }
}

/** 佈置一段路。area 是第幾個樣子（THEMES 的順序）。 */
export function* decorate(plan: RoadPlan, path: Path, route: Route, chunk: Chunk, from: number, area: number): Generator<void> {
    const d = new Dresser(plan, path, chunk, from, `Rock${THEMES[area].rock}`), { dice } = d, to = from + CHUNK, last = path.length, liquid = THEMES[area].pool;
    if (liquid) pool(d, liquid.coat, liquid.deep);
    yield;
    AREAS[area](d, chunk.index);
    yield;
    for (const { s } of route.areas) if (s >= from && s < to && s) gate(d, s);
    if (EXIT >= from && EXIT < to) gate(d, EXIT);
    if (chunk.index === 0) for (let i = -3; i <= 3; i++) d.rock(-7 - dice.range(0, 3), i * 6, dice.range(-1, 2), [dice.range(4.5, 6), dice.range(8, 12), dice.range(4.5, 6)], 0); // 起點後面的岩壁
    if (to >= last) for (let s = last - 10; s < last + 60; s += 12) for (const side of [-1, 1]) d.put('Tree', s, side * dice.range(17, 30), -0.8, dice.range(1.2, 2), [0, d.any, 0]);
}
