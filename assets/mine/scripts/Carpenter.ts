/** 位置、方向、顏色都用三個數字表示。 */
export type Vec = [number, number, number];

/** 路上的一道橫線：中心點，以及那裡的前方、右方、上方（單位長度）。 */
export interface Line { at: Vec; f: Vec; r: Vec; u: Vec }

export const mix = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec): Vec => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** 橫線上往右 d、往上 h 的那一點。 */
export const spot = ({ at, r, u }: Line, d: number, h = 0): Vec => [at[0] + r[0] * d + u[0] * h, at[1] + r[1] * d + u[1] * h, at[2] + r[2] * d + u[2] * h];
/** 兩道橫線中間 t（0～1）的那一道。 */
const between = (a: Line, b: Line, t: number): Line => ({ at: mix(a.at, b.at, t), f: mix(a.f, b.f, t), r: mix(a.r, b.r, t), u: mix(a.u, b.u, t) });

export const rgb = (h: number): Vec => [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255];
const WHITE: Vec = [1, 1, 1];
const lift = (c: Vec, k: number) => mix(c, WHITE, k);
const times = (a: Vec, b: Vec): Vec => [Math.min(1, a[0] * b[0]), Math.min(1, a[1] * b[1]), Math.min(1, a[2] * b[2])];
/** 與模型產生工具（tools/mine-lab）同一組色票 */
export const BEAM: Vec = [0.84, 0.66, 0.54], UNDER: Vec = [0.72, 0.57, 0.46], CREAM = rgb(0xfff5e6), CORAL = rgb(0xfa554f), PURPLE = rgb(0x392953), MINT = rgb(0x65f6b5), STEEL = rgb(0x6f7f9e), ROPE = rgb(0xffe9b8), DARK = rgb(0x475069);
const BOLT = rgb(0x8794ad), GAP = rgb(0x9f633f), PLUM = rgb(0x5b4585);

/** 網格的材質；順序和場景裡 RoadView 的 materials 相同。後面幾種會流動：水面、岩漿、路上的水流、輸送帶、加速地板（通電、沒通電）、磁力區。 */
export enum Coat { WOOD, STEEL, PAINT, STONE, ICE, WATER, LAVA, STREAM, BELT, BOOST, IDLE, MAGNET }

/** 路面的鋪法：一排一排的木板、石板、鋼板或冰磚。顏色每塊差 spread 以內；row 是一排多深、long 是一塊多長 m；gap 是縫的顏色。 */
export interface Floor { coat: Coat; tone: Vec; spread: number; row: number; long: [number, number]; bolts: boolean; gap: Vec }

/** 木板之間的縫、板緣倒角 m */
const SEAM = 0.03, EDGE = 0.03;
/** 一般木板；bright 是窄橋，整排一塊長板、顏色亮一點 */
export const PLANKS: Floor = { coat: Coat.WOOD, tone: [1, 0.94, 0.85], spread: 0.11, row: 0.92, long: [3.6, 6.6], bolts: true, gap: GAP }, BOARDS: Floor = { ...PLANKS, tone: [1.07, 1, 0.91], long: [99, 99] };

/** 還沒送進顯示卡的網格：面一直往後加，全部加完再一次建好。 */
export class Brush {
    readonly positions: number[] = [];
    readonly normals: number[] = [];
    readonly uvs: number[] = [];
    readonly colors: number[] = [];
    readonly indices: number[] = [];

    vert(p: Vec, n: Vec, u: number, v: number, c: Vec, a = 1) {
        this.positions.push(p[0], p[1], p[2]);
        this.normals.push(n[0], n[1], n[2]);
        this.uvs.push(u, v);
        this.colors.push(c[0], c[1], c[2], a);
        return this.positions.length / 3 - 1;
    }

    /** 四個頂點從外面看要是逆時針。 */
    quad(a: number, b: number, c: number, d: number) {
        this.indices.push(a, b, c, a, c, d);
    }
}

/** 同一種光影設定的東西，每種材質一個網格，用到才有。 */
export class Palette {
    readonly brushes: Brush[] = [];

    of(coat: Coat) {
        return this.brushes[coat] ??= new Brush();
    }

    get wood() { return this.of(Coat.WOOD); }
    get steel() { return this.of(Coat.STEEL); }
    get paint() { return this.of(Coat.PAINT); }
    get stone() { return this.of(Coat.STONE); }
}

/** 用同一個種子蓋出來的東西每台電腦都一樣。 */
export class Dice {
    constructor(private seed: number) {
        this.next();
    }

    next() {
        this.seed = Math.imul(this.seed, 1664525) + 1013904223 >>> 0;
        return this.seed / 4294967296;
    }

    range(a: number, b: number) {
        return a + (b - a) * this.next();
    }
}

/**
 * 木工：在一道道橫線之間鋪木板、架樑、立柱、釘螺栓、貼警示條，外形與色調比照礦坑測試場的模型，但面數少得多。
 * 只產生頂點資料，不碰引擎；路面、斷橋、渡台都由它搭。
 */
export class Carpenter {
    /** 路面：只接收影子 */
    readonly floor = new Palette();
    /** 樑柱、護欄：會投影 */
    readonly frame = new Palette();
    readonly dice: Dice;
    /** 樑柱與底樑的顏色，已經乘上這一區的色調 */
    readonly beam: Vec;
    readonly under: Vec;

    /** tone 是木頭的色調。 */
    constructor(seed: number, private readonly tone: Vec = WHITE) {
        this.dice = new Dice(seed);
        this.beam = times(BEAM, tone);
        this.under = times(UNDER, tone);
    }

    /** 鋪一排路面，從橫線 a 到 b；la、ra、lb、rb 是兩道線上的左右邊緣。 */
    row(a: Line, b: Line, la: number, ra: number, lb: number, rb: number, style: Floor = PLANKS) {
        const { dice, floor } = this, depth = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1], b.at[2] - a.at[2]) || 1, t = EDGE / depth, seam = SEAM / 2 / depth, wide = Math.max(ra, rb) - Math.min(la, lb);
        if (wide < 0.06) return;
        const front = between(a, b, seam), back = between(a, b, 1 - seam), frontIn = between(a, b, seam + t), backIn = between(a, b, 1 - seam - t);
        for (let from = Math.min(la, lb), first = true, end = Math.max(ra, rb); from < end - 0.01; first = false) {
            let len = dice.range(style.long[0], style.long[1]);
            if (first && len < wide) len *= dice.range(0.45, 1);
            const to = end - (from + len) < style.long[0] * 0.55 ? end : from + len, cut = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x));
            this.plank(front, back, frontIn, backIn, cut(from, la, ra), cut(to, la, ra), cut(from, lb, rb), cut(to, lb, rb), style);
            from = to;
        }
        const g = floor.paint, h = -0.1, corner = (l: Line, d: number) => g.vert(spot(l, d, h), l.u, 0, 0, times(style.gap, this.tone));
        g.quad(corner(b, rb - 0.02), corner(b, lb + 0.02), corner(a, la + 0.02), corner(a, ra - 0.02)); // 縫底
        const n: Vec = [-a.u[0], -a.u[1], -a.u[2]], below = (l: Line, d: number, v: number) => floor.wood.vert(spot(l, d, -0.2), n, 0.62, v, this.under);
        floor.wood.quad(below(a, ra, 0), below(a, la, 1), below(b, lb, 1), below(b, rb, 0)); // 從下面看得到的板底
    }

    private plank(front: Line, back: Line, frontIn: Line, backIn: Line, a0: number, a1: number, b0: number, b1: number, { coat, tone, spread, bolts }: Floor) {
        if (a1 - a0 < 0.12 && b1 - b0 < 0.12) return;
        const { dice, floor } = this, g = floor.of(coat), wooden = coat === Coat.WOOD, k = dice.range(1 - spread, 1), w = wooden ? dice.range(0, 0.05) : 0, col = times([tone[0] * k, tone[1] * k - w * 0.6, tone[2] * k - w * 1.4], wooden ? this.tone : WHITE), edge = lift(col, wooden ? 0.65 : 0.4), h = -dice.next() * 0.008, strip = Math.floor(dice.next() * 4), run = dice.next();
        const { u, f, r } = front, half = SEAM / 2, slope = (n: Vec): Vec => [(u[0] + n[0]) * 0.707, (u[1] + n[1]) * 0.707, (u[2] + n[2]) * 0.707], back_: Vec = [-f[0], -f[1], -f[2]], left: Vec = [-r[0], -r[1], -r[2]];
        const put = (l: Line, d: number, y: number, n: Vec, across: number, c: Vec) => g.vert(spot(l, d, h + y), n, (strip + 0.5 + across * (wooden ? 0.45 : 1.6)) / 4, run + d / 8, c);
        const fl = put(backIn, b0 + half + EDGE, 0, u, 1, col), fr = put(backIn, b1 - half - EDGE, 0, u, 1, col), bl = put(frontIn, a0 + half + EDGE, 0, u, -1, col), br = put(frontIn, a1 - half - EDGE, 0, u, -1, col);
        g.quad(fr, fl, bl, br);
        const rim = (n: Vec, from: Line, d0: number, to: Line, d1: number, x0: number, x1: number, inner1: number, inner0: number) => { const s = slope(n); g.quad(put(from, d0, -EDGE, s, x0, edge), put(to, d1, -EDGE, s, x1, edge), inner1, inner0); };
        rim(f, back, b1 - half, back, b0 + half, 1, 1, fl, fr);
        rim(back_, front, a0 + half, front, a1 - half, -1, -1, br, bl);
        rim(r, front, a1 - half, back, b1 - half, -1, 1, fr, br);
        rim(left, back, b0 + half, front, a0 + half, 1, -1, bl, fl);
        const middle = between(front, back, 0.5 + dice.range(-0.13, 0.13));
        if (bolts && a1 - a0 > 0.9) for (const d of [(a0 + b0) / 2 + 0.2, (a1 + b1) / 2 - 0.2]) this.bolt(floor, spot(middle, d, h), u, 0.055);
    }

    /** 半球形的螺栓頭，up 是朝哪個方向。 */
    bolt(palette: Palette, at: Vec, up: Vec, r: number) {
        const g = palette.steel, x = unit(cross(up, Math.abs(up[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), y = cross(up, x), top = g.vert([at[0] + up[0] * r * 0.72, at[1] + up[1] * r * 0.72, at[2] + up[2] * r * 0.72], up, 0, 0, lift(BOLT, 0.25)), rim: number[] = [];
        for (let i = 0; i < 6; i++) {
            const c = Math.cos(i * Math.PI / 3), s = Math.sin(i * Math.PI / 3), out: Vec = [x[0] * c + y[0] * s, x[1] * c + y[1] * s, x[2] * c + y[2] * s];
            rim.push(g.vert([at[0] + out[0] * r * 1.1, at[1] + out[1] * r * 1.1, at[2] + out[2] * r * 1.1], unit([out[0] + up[0] * 0.5, out[1] + up[1] * 0.5, out[2] + up[2] * 0.5]), 0, 0, BOLT));
        }
        for (let i = 0; i < 6; i++) g.indices.push(top, rim[i], rim[(i + 1) % 6]);
    }

    /**
     * 從 a 到 b 的方料，w 寬、h 高，四條長邊倒角並帶亮邊。up 是方料的上方，不必剛好垂直。
     * caps 是兩端要不要封起來；埋在別的東西裡就不用。
     */
    bar(g: Brush, a: Vec, b: Vec, w: number, h: number, { up = [0, 1, 0] as Vec, col = this.beam, edge = lift(col, 0.55), round = 0.06, caps = true } = {}) {
        const z = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), x = unit(cross(z, Math.abs(z[0] * up[0] + z[1] * up[1] + z[2] * up[2]) > 0.98 ? [z[1], z[2], z[0]] : up)), y = cross(x, z), hx = w / 2, hy = h / 2, c = Math.min(round, hx * 0.95, hy * 0.95), q = c * 0.293, strip = Math.floor(this.dice.next() * 4), run = this.dice.next(), len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        const ring: [number, number, number, number, boolean][] = []; // 截面上的點與法線，從右下角繞一圈
        for (const [sx, sy] of [[1, -1], [1, 1], [-1, 1], [-1, -1]]) {
            const side: [number, number, number, number, boolean] = [sx * hx, sy * (hy - c), sx, 0, false], flat: [number, number, number, number, boolean] = [sx * (hx - c), sy * hy, 0, sy, false], corner: [number, number, number, number, boolean] = [sx * (hx - q), sy * (hy - q), sx * 0.707, sy * 0.707, true];
            if (sx * sy > 0) ring.push(side, corner, flat); else ring.push(flat, corner, side);
        }
        const place = (p: Vec, u: number, v: number): Vec => [p[0] + x[0] * u + y[0] * v, p[1] + x[1] * u + y[1] * v, p[2] + x[2] * u + y[2] * v], n = ring.length;
        const near: number[] = [], far: number[] = [];
        for (const [u, v, nu, nv, light] of ring) {
            const normal: Vec = [x[0] * nu + y[0] * nv, x[1] * nu + y[1] * nv, x[2] * nu + y[2] * nv], across = (strip + 0.5 + (nv ? u / Math.max(1, w) : v / Math.max(1, h)) * 0.9) / 4, tint = light ? edge : col;
            near.push(g.vert(place(a, u, v), normal, across, run, tint));
            far.push(g.vert(place(b, u, v), normal, across, run + len / 8, tint));
        }
        for (let i = 0; i < n; i++) g.quad(near[i], far[i], far[(i + 1) % n], near[(i + 1) % n]);
        if (!caps) return;
        for (const [p, sign] of [[a, -1], [b, 1]] as const) {
            const normal: Vec = [z[0] * sign, z[1] * sign, z[2] * sign], ids = ring.map(([u, v]) => g.vert(place(p, u, v), normal, (strip + 0.5 + u * 0.2) / 4, run + v / 40, col));
            for (let i = 1; i + 1 < n; i++) if (sign < 0) g.indices.push(ids[0], ids[i], ids[i + 1]); else g.indices.push(ids[0], ids[i + 1], ids[i]);
        }
    }

    /** 深紫底、珊瑚紅斜紋的警示條，從 a 到 b，貼在朝 up 的平面上；w 是寬、h 是厚。 */
    stripes(a: Vec, b: Vec, w: number, h: number, up: Vec, palette = this.floor) {
        const g = palette.paint, len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(1, Math.round(len / 0.9));
        if (len < 0.1) return;
        this.bar(g, a, b, w, h, { up, col: PURPLE, edge: lift(PURPLE, 0.2), round: Math.min(0.03, h * 0.4) });
        const z = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), x = unit(cross(z, up)), y = cross(x, z), e = w / 2 - 0.04, top = h / 2 + 0.008;
        const put = (t: number, side: number) => { const s = Math.max(0.03, Math.min(len - 0.03, t)); return g.vert([a[0] + z[0] * s + x[0] * side + y[0] * top, a[1] + z[1] * s + x[1] * side + y[1] * top, a[2] + z[2] * s + x[2] * side + y[2] * top], y, 0, 0, CORAL); };
        for (let i = 0; i < n; i++) {
            const p = len / n * (i + 0.22), step = len / n * 0.45;
            g.quad(put(p, e), put(p + step, e), put(p + step + w * 0.8, -e), put(p + w * 0.8, -e));
        }
    }

    /** 一根護欄柱，加上頭的方帽。 */
    post(at: Vec, up: Vec, tall: number, forward: Vec) {
        const g = this.frame.wood, high = (h: number): Vec => [at[0] + up[0] * h, at[1] + up[1] * h, at[2] + up[2] * h];
        this.bar(g, high(-0.35), high(tall), 0.34, 0.34, { up: forward, caps: false });
        this.bar(g, high(tall - 0.02), high(tall + 0.13), 0.46, 0.46, { up: forward });
    }

    /** 兩根柱子之間的護欄：上下兩道橫木；soft 時中間再掛一個大軟墊，並拉起接人的繩網。 */
    rail(a: Line, da: number, b: Line, db: number, soft: boolean, shade: number) {
        const { wood } = this.frame;
        this.bar(wood, spot(a, da, 0.95), spot(b, db, 0.95), 0.16, 0.24, { caps: false });
        this.bar(wood, spot(a, da, 0.42), spot(b, db, 0.42), 0.13, 0.2, { col: this.under, caps: false });
        if (!soft) return;
        const { paint } = this.frame, p = between(a, b, 0.09), q = between(a, b, 0.91), dp = da + (db - da) * 0.09, dq = da + (db - da) * 0.91;
        this.bar(paint, spot(p, dp, 0.66), spot(q, dq, 0.66), 0.44, 0.74, { col: shade % 2 ? CREAM : CORAL, edge: shade % 2 ? WHITE : lift(CORAL, 0.35), round: 0.19 });
        for (const h of [1.75, 2.45, 3.15]) this.bar(paint, spot(a, da, h), spot(b, db, h), 0.06, 0.06, { col: ROPE, round: 0.02, caps: false });
    }

    /** 撐起繩網的細桿。 */
    pole(at: Line, d: number) {
        this.bar(this.frame.wood, spot(at, d, 1.1), spot(at, d, 3.35), 0.14, 0.14, { up: at.f, col: this.under });
    }

    /** 橋腳：兩根往下的柱子、橫樑和 X 形斜撐。 */
    trestle(at: Line, l: number, r: number, deep: number, g = this.floor.wood, col = this.under) {
        const o = { col, caps: false, up: at.f }, a = l + 0.6, b = r - 0.6, splay = Math.min(1.1, (r - l) * 0.08), foot = (d: number, h: number): Vec => { const p = spot(at, d + (d < (l + r) / 2 ? -1 : 1) * splay * h / deep, 0); return [p[0], p[1] - 0.5 - h, p[2]]; };
        for (const d of [a, b]) this.bar(g, foot(d, 0), foot(d, deep), 0.44, 0.44, o);
        this.bar(g, spot(at, l + 0.05, -0.55), spot(at, r - 0.05, -0.55), 0.44, 0.44, { ...o, caps: true });
        const n = Math.max(1, Math.round(deep / 6)), step = (deep - 0.4) / n;
        for (let k = 0, h = 0.4; k < n; k++, h += step) {
            this.bar(g, foot(a, h), foot(b, h + step - 0.8), 0.2, 0.26, o);
            this.bar(g, foot(b, h), foot(a, h + step - 0.8), 0.2, 0.26, o);
            this.bar(g, foot(a, h + step - 0.4), foot(b, h + step - 0.4), 0.28, 0.28, o);
        }
    }

    /** 橫跨路面的礦坑支架：兩根粗柱、橫樑、斜撐與鋼板。l、r 是柱子的中心，回傳兩盞燈籠掛的位置。 */
    arch(at: Line, l: number, r: number, deep: number) {
        const { dice } = this, { wood, steel } = this.frame, tall = 7.45, o = { up: at.f, round: 0.09 }, tilt = dice.range(-0.16, 0.16), hang: Vec[] = [];
        const plate = (d: number, h: number, w: number, high: number) => { for (const s of [-1, 1]) {
            const c = spot(at, d, h), z = (k: number): Vec => [c[0] + at.f[0] * k * s, c[1] + at.f[1] * k * s, c[2] + at.f[2] * k * s], n: Vec = [at.f[0] * s, at.f[1] * s, at.f[2] * s];
            this.bar(steel, z(0.4), z(0.47), w, high, { col: STEEL, edge: rgb(0xb4c6da), round: 0.03 });
            for (const a of [-1, 1]) for (const b of [-1, 1]) { const p = z(0.47); this.bolt(this.frame, [p[0] + at.r[0] * a * w * 0.33 + at.u[0] * b * high * 0.3, p[1] + at.r[1] * a * w * 0.33 + at.u[1] * b * high * 0.3, p[2] + at.r[2] * a * w * 0.33 + at.u[2] * b * high * 0.3], n, 0.075); }
        } };
        for (const s of [-1, 1]) {
            const d = s < 0 ? l : r, inner = d - s * 1.42;
            this.bar(wood, spot(at, d + s * 0.12, -deep), spot(at, d, tall + 0.2), 0.78, 0.78, o);
            this.bar(wood, spot(at, d - s * 0.25, tall - 2.9), spot(at, d - s * 2.6, tall - 0.35), 0.44, 0.44, { ...o, caps: false });
            this.bar(wood, spot(at, d, 4.62), spot(at, inner - s * 0.12, 4.62), 0.2, 0.2, { ...o, round: 0.04 });
            this.bar(wood, spot(at, d - s * 0.3, 3.9), spot(at, inner + s * 0.3, 4.55), 0.15, 0.15, { ...o, round: 0.04, caps: false });
            plate(d, tall - 0.15, 1.12, 0.95);
            plate(d, 0.6, 0.98, 0.42);
            hang.push(spot(at, inner, 4.52));
        }
        this.bar(wood, spot(at, l - 1.1, tall - tilt), spot(at, r + 1.1, tall + tilt), 0.82, 0.82, o);
        return hang;
    }

    /** 橫在路上的路障：木腳架加兩道警示板。 */
    barrier(at: Line, l: number, r: number) {
        const { frame } = this, n = Math.max(2, Math.round((r - l) / 3.2) + 1), back = (h: number, d: number, k: number): Vec => { const p = spot(at, d, h); return [p[0] + at.f[0] * k, p[1] + at.f[1] * k, p[2] + at.f[2] * k]; };
        for (let i = 0; i < n; i++) {
            const d = l + 0.3 + (r - l - 0.6) * i / (n - 1);
            this.bar(frame.wood, back(0, d, 0.05), back(1.5, d, 0.05), 0.34, 0.24, { up: at.f });
            this.bar(frame.wood, back(0.05, d, 0.95), back(1.15, d, 0.15), 0.22, 0.22, { up: at.f, col: this.under });
        }
        for (const h of [1.18, 0.55]) this.stripes(back(h, r, -0.16), back(h, l, -0.16), 0.46, 0.12, [-at.f[0], -at.f[1], -at.f[2]], frame);
    }

    /** 跳得過去的矮欄：兩根矮柱撐一道薄荷綠的圓木，下面掛一道警示板。 */
    hurdle(at: Line, l: number, r: number, tall: number) {
        const { frame } = this, n = Math.max(2, Math.round((r - l) / 3.6) + 1);
        for (let i = 0; i < n; i++) { const d = l + 0.2 + (r - l - 0.4) * i / (n - 1); this.bar(frame.wood, spot(at, d, -0.05), spot(at, d, tall - 0.12), 0.3, 0.3, { up: at.f }); }
        this.bar(frame.paint, spot(at, l, tall - 0.13), spot(at, r, tall - 0.13), 0.42, 0.26, { up: at.u, col: MINT, edge: lift(MINT, 0.45), round: 0.12 });
        this.stripes(spot(at, r, tall * 0.42), spot(at, l, tall * 0.42), 0.42, 0.34, [-at.f[0], -at.f[1], -at.f[2]], frame);
    }

    /** 橋下的護網：一格一格的繩子。 */
    net(lines: Line[], half: number, drop: number) {
        const g = this.floor.paint, o = { col: ROPE, round: 0.02, caps: false };
        lines.forEach((line, i) => {
            const sag = (d: number) => drop - 0.7 * (1 - (d / half) ** 2);
            for (let k = 0; k < 4; k++) { const a = half * (k / 2 - 1), b = half * ((k + 1) / 2 - 1); this.bar(g, spot(line, a, sag(a)), spot(line, b, sag(b)), 0.07, 0.07, o); }
            if (i) for (let k = -4; k <= 4; k++) { const d = half * k / 4; this.bar(g, spot(lines[i - 1], d, sag(d)), spot(line, d, sag(d)), 0.07, 0.07, o); }
        });
    }

    /** 橋緣的薄荷綠邊條，表示這條路安全。 */
    trim(a: Vec, b: Vec, up: Vec) {
        this.bar(this.floor.paint, a, b, 0.2, 0.09, { up, col: MINT, round: 0.03 });
    }

    /** 往前的箭頭漆在跳台上。 */
    chevron(at: Line, next: Line, d: number, size: number) {
        const g = this.floor.paint, h = 0.012, p = (l: Line, x: number) => g.vert(spot(l, d + x, h), l.u, 0, 0, PLUM), t = (k: number) => between(at, next, k);
        for (const s of [-1, 1]) {
            const ids = [p(t(0.55), 0), p(t(1), 0), p(t(0.45), s * size), p(t(0), s * size)];
            if (s < 0) g.quad(ids[0], ids[1], ids[2], ids[3]); else g.quad(ids[0], ids[3], ids[2], ids[1]);
        }
    }
}
