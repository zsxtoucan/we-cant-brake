import { Brush, Carpenter, Coat, Line, mix, rgb, spot, Vec } from './Carpenter';

// 碰到就死的東西：大木槌、斧刃、圓鋸、地刺。共同的記號是血紅色的尖端與刀口，遠遠看就知道不能碰。和 Mason 一樣只產生頂點資料。

const BLOOD = rgb(0xd3122b), EDGE = rgb(0xff5a4a), IRON = rgb(0x4a5268), NIGHT = rgb(0x262b3a), OAK = rgb(0x8a5a34);
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 一片平的多邊形，朝 out 那一邊；cols 是每個頂點的顏色。 */
function facet(g: Brush, points: Vec[], out: Vec, cols: Vec[]) {
    const n = cross(minus(points[1], points[0]), minus(points[2], points[0])), l = Math.hypot(n[0], n[1], n[2]) || 1, flip = dot(n, out) < 0 ? -1 : 1, m: Vec = [n[0] / l * flip, n[1] / l * flip, n[2] / l * flip];
    const ids = points.map((p, i) => g.vert(p, m, p[0] * 0.3 + 0.5, p[1] * 0.3 + 0.5, cols[i]));
    for (let i = 2; i < ids.length; i++) if (flip > 0) g.indices.push(ids[0], ids[i - 1], ids[i]); else g.indices.push(ids[0], ids[i], ids[i - 1]);
}

/** 尖刺：底在 at，往 up 長 tall 公尺，下半截是鐵、尖端血紅。 */
export function thorn(g: Brush, at: Vec, up: Vec, tall: number, r: number, sides = 5) {
    const side: Vec = Math.abs(up[1]) > 0.7 ? [1, 0, 0] : [0, 1, 0], a = cross(up, side), la = Math.hypot(a[0], a[1], a[2]), x: Vec = [a[0] / la, a[1] / la, a[2] / la], z = cross(x, up);
    const ring = (h: number, k: number, i: number): Vec => { const t = i / sides * Math.PI * 2, c = Math.cos(t) * r * k, s = Math.sin(t) * r * k; return [at[0] + up[0] * h + x[0] * c + z[0] * s, at[1] + up[1] * h + x[1] * c + z[1] * s, at[2] + up[2] * h + x[2] * c + z[2] * s]; };
    const tip: Vec = [at[0] + up[0] * tall, at[1] + up[1] * tall, at[2] + up[2] * tall], mid = 0.45;
    for (let i = 0; i < sides; i++) {
        const out = minus(ring(0, 2, i + 0.5), at);
        facet(g, [ring(0, 1, i), ring(0, 1, i + 1), ring(tall * mid, 1 - mid, i + 1), ring(tall * mid, 1 - mid, i)], out, [NIGHT, NIGHT, IRON, IRON]);
        facet(g, [ring(tall * mid, 1 - mid, i), ring(tall * mid, 1 - mid, i + 1), tip], out, [BLOOD, BLOOD, EDGE]);
    }
}

/** 一塊刺：左右 wide、前後 long 的一半，中心在原點。回傳一共幾根。 */
export function bed(g: Brush, wide: number, long: number, tall: number, put: (d: number, f: number) => Vec, up: Vec) {
    const nx = Math.max(1, Math.round(wide * 2 / 0.72)), nz = Math.max(1, Math.round(long * 2 / 0.8));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) thorn(g, put(wide * ((i + 0.5) / nx * 2 - 1), long * ((j + 0.5) / nz * 2 - 1)), up, tall * (0.86 + 0.14 * ((i * 7 + j * 5) % 3) / 2), 0.24);
    return nx * nz;
}

/** 薄薄的一圈刀片，在 XY 平面上，從角度 a0 到 a1；teeth 是鋸齒有幾個，0 是平滑的刀口。 */
function blade(g: Brush, cx: number, cy: number, a0: number, a1: number, inner: number, outer: number, rim: number, thick: number, teeth = 0) {
    const n = teeth ? teeth * 2 : 20, at = (r: number, a: number, z: number): Vec => [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
    for (let i = 0; i < n; i++) {
        const p = a0 + (a1 - a0) * i / n, q = a0 + (a1 - a0) * (i + 1) / n, far = (k: number) => (teeth && k % 2 ? outer + 0.02 : rim);
        for (const z of [-thick, thick]) {
            const out: Vec = [0, 0, z];
            facet(g, [at(inner, p, z), at(inner, q, z), at(outer, q, z), at(outer, p, z)], out, [NIGHT, NIGHT, IRON, IRON]);
            facet(g, [at(outer, p, z), at(outer, q, z), at(far(i + 1), q, 0), at(far(i), p, 0)], out, [BLOOD, BLOOD, EDGE, EDGE]);
        }
    }
}

/** 擺動的斧刃：原點在刀面中心，吊桿往上 rope 公尺。 */
export function axeHead(work: Carpenter, rope: number) {
    const g = work.frame.steel;
    blade(g, 0, 0, Math.PI * 1.02, Math.PI * 1.98, 0.3, 1.3, 1.62, 0.11);
    work.bar(g, [-1.42, 0.02, 0], [1.42, 0.02, 0], 0.3, 0.3, { col: NIGHT, round: 0.08 });
    work.bar(g, [0, -0.35, 0], [0, 1.1, 0], 0.62, 0.42, { up: [0, 0, 1], col: IRON, round: 0.1 });
    work.bar(work.frame.wood, [0, 1, 0], [0, rope, 0], 0.26, 0.26, { up: [0, 0, 1], col: OAK });
    for (const y of [1.3, rope * 0.5]) work.bar(work.frame.paint, [0, y, 0], [0, y + 0.3, 0], 0.36, 0.36, { up: [0, 0, 1], col: BLOOD, round: 0.05 });
}

/** 擺動的大木槌：原點在槌頭中心，兩頭都有鐵刺，吊桿往上 rope 公尺。 */
export function malletHead(work: Carpenter, rope: number) {
    work.bar(work.frame.wood, [-1.12, 0, 0], [1.12, 0, 0], 1.7, 1.7, { col: OAK, round: 0.34 });
    for (const x of [-0.82, 0.82]) work.bar(work.frame.steel, [x - 0.13, 0, 0], [x + 0.13, 0, 0], 1.84, 1.84, { col: NIGHT, round: 0.36 });
    for (const x of [-1, 1]) {
        work.bar(work.frame.paint, [x * 1.1, 0, 0], [x * 1.24, 0, 0], 1.5, 1.5, { col: BLOOD, round: 0.3 });
        for (const [y, z] of [[0, 0], [0.45, 0.45], [0.45, -0.45], [-0.45, 0.45], [-0.45, -0.45]]) thorn(work.frame.steel, [x * 1.22, y, z], [x, 0, 0], 0.42, 0.17);
    }
    work.bar(work.frame.wood, [0, 0.7, 0], [0, rope, 0], 0.34, 0.34, { up: [0, 0, 1], col: OAK });
}

/** 吊球身上的刺：原點在球心，半徑 r。 */
export function ballThorns(work: Carpenter, r: number) {
    for (const y of [-0.62, 0, 0.62]) for (let i = 0; i < 6; i++) {
        const a = (i + (y ? 0.5 : 0)) * Math.PI / 3, k = Math.sqrt(1 - y * y), up: Vec = [Math.cos(a) * k, y, Math.sin(a) * k];
        thorn(work.frame.steel, [up[0] * r, up[1] * r, up[2] * r], up, 0.5, 0.2);
    }
}

/** 圓鋸：原點在軸心，刀片在 XY 平面上，繞著 Z 轉。 */
export function sawDisc(work: Carpenter) {
    blade(work.frame.steel, 0, 0, 0, Math.PI * 2, 0.18, 0.86, 1.18, 0.07, 13);
    work.bar(work.frame.paint, [0, 0, -0.16], [0, 0, 0.16], 0.46, 0.46, { col: BLOOD, round: 0.12 });
}

/** 碰到會死的範圍：地上血紅色的框，l、r 是左右。 */
export function deathFrame(work: Carpenter, near: Line, far: Line, l: number, r: number) {
    const o = { up: near.u, col: BLOOD, edge: mix(BLOOD, EDGE, 0.4), round: 0.03 }, g = work.floor.paint;
    for (const line of [near, far]) work.bar(g, spot(line, l, 0.02), spot(line, r, 0.02), 0.26, 0.06, o);
    for (const d of [l, r]) work.bar(g, spot(near, d, 0.02), spot(far, d, 0.02), 0.26, 0.06, o);
}

/** 地刺的底板、圓鋸的軌道：一塊暗色的鐵板。 */
export function deathPlate(work: Carpenter, near: Line, far: Line, l: number, r: number) {
    const g = work.floor.of(Coat.STEEL), at = (line: Line, d: number) => g.vert(spot(line, d, 0.025), line.u, d * 0.3, 0.5, NIGHT);
    g.quad(at(far, r), at(far, l), at(near, l), at(near, r));
}
