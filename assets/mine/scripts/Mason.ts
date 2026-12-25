import { Brush, Carpenter, Coat, CORAL, CREAM, DARK, Line, mix, rgb, spot, STEEL, Vec } from './Carpenter';

// 木架以外的大東西：石拱、鋼架、燈柱、磚牆，以及沿路鋪的水面、水流與輸送帶。和 Carpenter 一樣只產生頂點資料。

const WHITE: Vec = [1, 1, 1], ORANGE = rgb(0xffa23c), BLUE = rgb(0x3f7fe0);
const shade = (c: Vec, k: number): Vec => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
const along = ({ f }: Line, p: Vec, k: number): Vec => [p[0] + f[0] * k, p[1] + f[1] * k, p[2] + f[2] * k];

/** 朝 +Z 的銅鑼，從中心的凸鼻子往外車出幾層同心圓。 */
export function gongFace(work: Carpenter) {
    const g = work.frame.paint, rim = rgb(0x76381c), gold = rgb(0xffb52b), bright = rgb(0xffec87);
    const ring = (r: number, z: number, col: Vec, tilt: number) => {
        const start = g.positions.length / 3;
        for (let i = 0; i < 40; i++) {
            const a = i * Math.PI / 20, x = Math.cos(a), y = Math.sin(a);
            g.vert([r * x, r * y, z], [x * tilt, y * tilt, Math.sqrt(1 - tilt * tilt)], x * 0.5 + 0.5, y * 0.5 + 0.5, col);
        }
        if (start) for (let i = 0; i < 40; i++) {
            const a = start + i, b = start + (i + 1) % 40;
            g.quad(a - 40, a, b, b - 40);
        }
    };
    ring(0, 0.65, bright, 0);
    ring(0.38, 0.58, gold, 0.5);
    ring(0.54, 0.26, rim, 0.85);
    ring(0.64, 0.23, gold, 0.1);
    ring(1.65, 0.17, bright, 0.05);
    ring(1.72, 0.19, rim, 0);
    ring(1.91, 0.2, rim, 0);
    ring(2.06, 0.38, bright, -0.6);
    ring(2.24, 0.36, gold, 0.4);
    ring(2.36, 0, rim, 0.95);
    for (const x of [-1, 1]) {
        const ink = { col: rgb(0x331b31), round: 0.08 };
        for (const y of [-1, 1]) work.bar(g, [x * 1.1, 0.45 + y * 0.29, 0.26], [x * 0.7, 0.45, 0.26], 0.16, 0.16, ink);
        work.bar(g, [x * 0.95, -0.3, 0.25], [x * 1.35, -0.3, 0.25], 0.13, 0.19, { col: CORAL });
        work.bar(g, [0, -1.03, 0.25], [x * 0.55, -0.74, 0.25], 0.16, 0.16, ink);
    }
    for (let k = 0; k < 12; k++) {
        const a = k * Math.PI / 6;
        work.bolt(work.frame, [1.82 * Math.cos(a), 1.82 * Math.sin(a), 0.2], [0, 0, 1], 0.09);
    }
}

/**
 * 橋下開閘的井架。原點在井口邊緣正中間，-Z 是前進的方向；half 是井口的一半寬、long 是多長、net 是護網多深、lever 是拉桿多深、side 是拉桿在哪一側。
 * 靠近玩家那一面空著，吊下去的人的鏡頭才看得到裡面。
 */
export function wellFrame(work: Carpenter, half: number, long: number, net: number, lever: number, side: number, ahead: number) {
    const { wood, steel, paint } = work.frame, dark = { col: work.under };
    for (const x of [-half - 0.2, half + 0.2]) {
        for (const z of [0.1, -long - 0.1]) work.bar(wood, [x, -0.2, z], [x, -net - 1.6, z], 0.4, 0.4);
        for (const y of [-0.9, -3, -7.9, -net - 0.5]) work.bar(wood, [x, y, 0], [x, y, -long], 0.24, 0.34, dark);
    }
    for (const y of [-0.9, -7.9, -net - 0.5]) work.bar(wood, [-half - 0.2, y, -long - 0.1], [half + 0.2, y, -long - 0.1], 0.24, 0.34, dark);
    // 井口的滾筒：繩子從這裡垂下去
    work.bar(steel, [-half + 0.1, -0.16, -0.08], [half - 0.1, -0.16, -0.08], 0.3, 0.3, { col: STEEL, round: 0.12 });
    for (const x of [-half + 0.25, half - 0.25]) work.bar(paint, [x - 0.12, -0.16, -0.08], [x + 0.12, -0.16, -0.08], 0.44, 0.44, { col: CORAL, round: 0.16 });
    const line = (z: number): Line => ({ at: [0, 0, z], f: [0, 0, -1], r: [1, 0, 0], u: [0, 1, 0] }), lines: Line[] = [];
    for (let z = 0.6; z > -long - 1; z -= 1.3) lines.push(line(z));
    work.net(lines, half + 0.7, -net + 0.3);
    // 拉桿後面的牆與底座
    const x = side * (half + 0.16);
    for (let k = 0; k < 5; k++) work.bar(wood, [x, -lever - 1.35 + k * 0.62, 0.05], [x, -lever - 1.35 + k * 0.62, -long], 0.2, 0.58, { round: 0.05 });
    work.bar(steel, [side * (half - 0.04), -lever - 0.75, -ahead], [side * (half - 0.04), -lever + 0.75, -ahead], 0.2, 0.95, { up: [side, 0, 0], col: DARK, round: 0.06 });
    work.bar(paint, [side * (half - 0.12), -lever - 0.3, -ahead], [side * (half - 0.12), -lever + 0.3, -ahead], 0.16, 0.6, { up: [side, 0, 0], col: CREAM, round: 0.06 });
}

/** 拉桿的把手：從軸心往上伸。 */
export function leverArm(work: Carpenter) {
    work.bar(work.frame.steel, [0, 0, 0], [0, 1.05, 0], 0.16, 0.16, { col: STEEL });
    work.bar(work.frame.paint, [0, 0.72, 0], [0, 1.2, 0], 0.27, 0.27, { col: CORAL, round: 0.1 });
}

/** 井後面的深度牌：從上到下就是井裡的高低。tall 是牌面多高，中心在原點，朝 +Z；mark 是拉桿的高度，side 是拉桿在哪一側。 */
export function depthBoard(work: Carpenter, wide: number, tall: number, mark: number, side: number, legs: number) {
    const g = work.frame.paint, put = (x0: number, x1: number, y: number, high: number, z: number, col: Vec, round = 0.04) => work.bar(g, [x0, y, z], [x1, y, z], 0.08, high, { col, edge: col, round });
    for (const x of [-wide * 0.36, wide * 0.36]) work.bar(work.frame.wood, [x, -legs, -0.12], [x, tall / 2, -0.12], 0.26, 0.26);
    put(-wide / 2, wide / 2, 0, tall, 0, CREAM, 0.03);
    put(-wide / 2 + 0.12, wide / 2 - 0.12, 0, tall - 0.24, 0.03, DARK, 0.03);
    for (let k = 0; k < 5; k++) put(-wide / 2 + 0.3 + k * (wide - 0.6) / 5, -wide / 2 + 0.3 + (k + 0.8) * (wide - 0.6) / 5, -tall / 2 + 0.26 + (k % 2) * 0.06, 0.07, 0.07, STEEL, 0.02); // 最底下是護網
    put(side > 0 ? wide / 2 - 0.42 : -wide / 2 + 0.2, side > 0 ? wide / 2 - 0.2 : -wide / 2 + 0.42, mark, 0.34, 0.09, CORAL);
}

/** 石拱：兩側粗柱，上面的石塊排成半圓。l、r 是柱子的中心，回傳兩盞燈籠掛的位置。 */
export function vault(work: Carpenter, at: Line, l: number, r: number, deep: number, col: Vec): Vec[] {
    const g = work.frame.stone, { dice } = work, half = (r - l) / 2, mid = (l + r) / 2, base = 4.4, rise = Math.min(6.2, half * 0.55), n = 9, tone = () => shade(col, dice.range(0.82, 1.05)), hang: Vec[] = [];
    const arc = (i: number, k: number) => { const a = Math.PI * i / n; return spot(at, mid - Math.cos(a) * (half + k), base + 0.2 + Math.sin(a) * (rise + k)); };
    for (const s of [-1, 1]) {
        const d = mid + s * half;
        for (let h = -deep, i = 0; h < base - 0.1; h += 1.9, i++) work.bar(g, spot(at, d, h), spot(at, d, Math.min(base, h + 1.86)), 1.3 + (i % 2) * 0.12, 1.2 + (i % 2) * 0.12, { up: at.f, col: tone(), round: 0.14 });
        work.bar(g, spot(at, d - 0.95, base), spot(at, d + 0.95, base), 1.7, 0.5, { up: at.u, col: tone(), round: 0.12 });
        work.bar(work.frame.steel, spot(at, d - s * 0.5, 4.02), spot(at, d - s * 1.7, 4.02), 0.12, 0.12, { col: DARK, round: 0.03 });
        hang.push(spot(at, d - s * 1.6, 3.95));
    }
    for (let i = 0; i < n; i++) work.bar(g, arc(i + 0.025, 0), arc(i + 0.975, 0), i === n >> 1 ? 1.35 : 1.05, i === n >> 1 ? 1.4 : 1.2, { up: at.f, col: tone(), round: 0.14 });
    return hang;
}

/** 鋼架：兩側格子柱、上面一道桁架。lamps 是要不要留兩盞燈籠的位置。 */
export function gantry(work: Carpenter, at: Line, l: number, r: number, deep: number, col: Vec, tall = 7.3): Vec[] {
    const g = work.frame.steel, o = { up: at.f, col, round: 0.05, caps: false }, thin = { ...o, col: shade(col, 0.82), round: 0.03 }, n = Math.max(4, Math.round((r - l) / 2.4)), hang: Vec[] = [];
    for (const d of [l, r]) {
        for (const k of [-0.42, 0.42]) work.bar(g, along(at, spot(at, d, -deep), k), along(at, spot(at, d, tall + 0.9), k), 0.3, 0.3, o);
        for (let h = -1.2, i = 0; h < tall - 0.5; h += 1.7, i++) work.bar(g, along(at, spot(at, d, h), i % 2 ? 0.42 : -0.42), along(at, spot(at, d, h + 1.7), i % 2 ? -0.42 : 0.42), 0.16, 0.12, thin);
        work.bar(work.frame.paint, spot(at, d, 1.1), spot(at, d, 1.75), 0.62, 1.2, { up: at.f, col: ORANGE, round: 0.06 });
        hang.push(spot(at, d + (d < (l + r) / 2 ? 1 : -1) * 1.8, tall - 0.15));
    }
    for (const h of [0, 0.95]) for (const k of [-0.42, 0.42]) work.bar(g, along(at, spot(at, l - 0.5, tall + h), k), along(at, spot(at, r + 0.5, tall + h), k), 0.24, 0.24, { ...o, up: at.u, caps: true });
    for (let i = 0; i < n; i++) { const a = l + (r - l) * i / n, b = l + (r - l) * (i + 1) / n; for (const k of [-0.42, 0.42]) work.bar(g, along(at, spot(at, a, tall + (i % 2 ? 0.95 : 0)), k), along(at, spot(at, b, tall + (i % 2 ? 0 : 0.95)), k), 0.14, 0.14, { ...thin, up: at.u }); }
    return hang;
}

/** 「兩台一組」的牌子：兩台小礦車用繩子連著，面向開過來的人。high 是牌子中心離路面多高。 */
export function pairSign(work: Carpenter, at: Line, high: number) {
    const g = work.frame.paint, put = (d0: number, d1: number, h: number, tall: number, out: number, col: Vec, round = 0.05) => work.bar(g, along(at, spot(at, d0, high + h), -out), along(at, spot(at, d1, high + h), -out), 0.12, tall, { up: at.u, col, round });
    put(-2.15, 2.15, 0, 1.7, 0, CREAM, 0.1);
    put(-2.02, 2.02, 0, 1.44, 0.05, BLUE, 0.08);
    put(-0.75, 0.75, 0.06, 0.13, 0.1, ORANGE, 0.03);
    for (const d of [-1.2, 1.2]) {
        put(d - 0.52, d + 0.52, 0.12, 0.5, 0.12, CREAM);
        for (const k of [-0.27, 0.27]) put(d + k - 0.13, d + k + 0.13, -0.29, 0.26, 0.12, DARK, 0.06);
    }
}

/** 每個數字亮哪幾段：由低位起是上、右上、右下、下、左下、左上、中 */
const DIGITS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];

/** 里程牌：立在路邊的一塊牌子，上面只有公里數。d 是柱子離中心線多遠。 */
export function mileSign(work: Carpenter, at: Line, d: number, n: number) {
    const digits = String(n).split('').map(Number), half = 0.55 * digits.length + 0.4, high = 3, put = (x0: number, x1: number, h: number, tall: number, out: number, col: Vec, round = 0.04) => work.bar(work.frame.paint, along(at, spot(at, d + x0, high + h), -out), along(at, spot(at, d + x1, high + h), -out), 0.12, tall, { up: at.u, col, round });
    work.bar(work.frame.wood, spot(at, d, -3), spot(at, d, high), 0.34, 0.34, { up: at.f });
    put(-half, half, 0, 1.9, 0.22, CREAM, 0.12);
    put(-half + 0.12, half - 0.12, 0, 1.66, 0.27, ORANGE, 0.1);
    digits.forEach((v, k) => {
        const x = (k - (digits.length - 1) / 2) * 1.1, on = (bit: number) => DIGITS[v] >> bit & 1;
        for (const [bit, h] of [[0, 0.52], [6, 0], [3, -0.52]]) if (on(bit)) put(x - 0.34, x + 0.34, h, 0.2, 0.33, DARK);
        for (const [bit, dx, h] of [[1, 0.3, 0.26], [2, 0.3, -0.26], [4, -0.3, -0.26], [5, -0.3, 0.26]]) if (on(bit)) put(x + dx - 0.1, x + dx + 0.1, h, 0.62, 0.33, DARK);
    });
}

/** 路邊的燈柱，side 是路的哪一側；回傳燈籠掛的位置。 */
export function lampPost(work: Carpenter, at: Line, d: number, side: number): Vec {
    const g = work.frame.wood, out = d + side * 0.45;
    work.bar(g, spot(at, out, -3), spot(at, out, 4.9), 0.36, 0.36, { up: at.f });
    work.bar(g, spot(at, out + side * 0.5, 4.6), spot(at, out - side * 1.7, 4.6), 0.26, 0.26, { up: at.f });
    work.bar(g, spot(at, out, 3.5), spot(at, out - side * 1, 4.5), 0.18, 0.18, { up: at.f, col: work.under, caps: false });
    return spot(at, out - side * 1.45, 4.47);
}

/** 掛東西用的橫樑：兩根柱子加一道粗樑，冰柱與吊球掛在下面。 */
export function lintel(work: Carpenter, at: Line, l: number, r: number, high: number, coat: Coat, col: Vec) {
    const g = work.frame.of(coat), o = { up: at.f, col, round: 0.1 };
    for (const d of [l, r]) work.bar(g, spot(at, d, -3), spot(at, d, high + 0.3), 0.7, 0.7, o);
    work.bar(g, spot(at, l - 0.7, high + 0.4), spot(at, r + 0.7, high + 0.4), 0.8, 0.8, o);
}

/** 一格牆：從 a 到 b，由下往上一層一層的大磚，奇數層錯開半塊。t 是這一格的第幾塊到第幾塊。 */
export function courses(work: Carpenter, a: Line, b: Line, d0: number, d1: number, low: number, count: number, high: number, col: Vec) {
    const g = work.frame.stone, { dice } = work, mid = low + count * high / 2;
    work.bar(g, spot(a, d0, mid), spot(b, d1, mid), 0.7, count * high - 0.2, { col: shade(col, 0.5), round: 0, caps: false }); // 磚縫後面的灰泥，才不會透光
    for (let j = 0; j < count; j++) {
        const h = low + (j + 0.5) * high, cut = j % 2 ? 0.5 : 1, moss = Math.max(0, 0.4 - j * 0.09), put = (t0: number, t1: number) => {
            const p = spot(a, d0, h), q = spot(b, d1, h), z = dice.range(-0.12, 0.12), c = mix(shade(col, dice.range(0.8, 1.06)), [0.36, 0.62, 0.42], moss * dice.next() * 1.6);
            const from = mix(p, q, t0 + 0.012), to = mix(p, q, t1 - 0.012);
            work.bar(g, [from[0] + a.r[0] * z, from[1], from[2] + a.r[2] * z], [to[0] + a.r[0] * z, to[1], to[2] + a.r[2] * z], 1.2, high - 0.05, { col: c, round: 0.12 });
        };
        put(0, cut);
        if (cut < 1) put(cut, 1);
    }
}

/** 沿路的一條帶子：lines 是一道道橫線，across 是每道線上的左右位置與濃淡，uv 是貼圖座標。 */
export function ribbon(g: Brush, lines: readonly Line[], across: (i: number) => [number, number][], h: number, uv: (i: number, d: number) => [number, number] = () => [0, 0], col = WHITE) {
    let last: number[] = [];
    lines.forEach((line, i) => {
        const now = across(i).map(([d, a]) => { const [u, v] = uv(i, d); return g.vert(spot(line, d, h), line.u, u, v, col, a); });
        for (let k = 0; i && k + 1 < now.length; k++) g.quad(last[k], last[k + 1], now[k + 1], now[k]);
        last = now;
    });
}

/** 四邊形的警示框，貼在路面上：危險會發作的範圍。 */
export function frameOff(work: Carpenter, near: Line, far: Line, l: number, r: number) {
    const w = 0.3, h = 0.04, y = 0.014;
    work.stripes(spot(near, l, y), spot(near, r, y), w, h, near.u);
    work.stripes(spot(far, r, y), spot(far, l, y), w, h, far.u);
    work.stripes(spot(far, l, y), spot(near, l, y), w, h, near.u);
    work.stripes(spot(near, r, y), spot(far, r, y), w, h, near.u);
}

/** 門片：從 0 到 wide 的一塊厚板，左右兩側有柱，中間是斜紋。原點在鉸鏈的底部，板子朝 +X。 */
export function door(work: Carpenter, wide: number, tall: number, steel = false) {
    const at = (x: number, y: number): Vec => [x, y, 0], g = steel ? work.frame.steel : work.frame.wood, n = Math.max(1, Math.round(tall / 0.62)), col = steel ? STEEL : work.beam;
    for (let i = 0; i < n; i++) work.bar(g, at(0.06, (i + 0.5) * tall / n), at(wide - 0.06, (i + 0.5) * tall / n), 0.2, tall / n - 0.04, { col: shade(col, i % 2 ? 0.92 : 1.04), round: 0.05 });
    for (const x of [0.16, wide - 0.16]) work.bar(g, at(x, 0), at(x, tall + 0.08), 0.3, 0.3, { up: [0, 0, 1], col });
    for (const z of [-0.12, 0.12]) work.stripes([z > 0 ? wide - 0.3 : 0.3, tall * 0.55, z], [z > 0 ? 0.3 : wide - 0.3, tall * 0.55, z], Math.min(0.62, tall * 0.26), 0.05, [0, 0, Math.sign(z)], work.frame);
}

/** 車道分隔欄：鋼架加珊瑚紅的蓋子。 */
export function divider(work: Carpenter, near: Line, far: Line, d: number, tall: number) {
    work.bar(work.frame.steel, spot(near, d, tall * 0.42), spot(far, d, tall * 0.42), 0.34, tall * 0.8, { col: STEEL, round: 0.06 });
    work.bar(work.frame.paint, spot(near, d, tall * 0.9), spot(far, d, tall * 0.9), 0.46, tall * 0.24, { col: CORAL, round: 0.08 });
}
