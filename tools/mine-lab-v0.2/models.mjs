// 【備份】v0.2 寫實版外觀。重跑會覆蓋 assets/mine 目前的 v0.3 卡通版：依序 textures → models → 編輯器重新整理 → scene --force。
// 產生礦坑光影測試場的替代模型（正式模型由工作單 2 的 Blender 流程取代）。
// 執行：node tools/mine-lab-v0.2/models.mjs　→　assets/mine/models/*.glb
// 單位公尺、Y 向上、車頭朝本地 -Z、礦車根節點在底盤中心正下方的地面（輪胎最低點 y = 0）。
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../assets/mine/models');
mkdirSync(OUT, { recursive: true });

// ---------- 小工具 ----------
let seed = 1;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const range = (a, b) => a + (b - a) * rnd();
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hex = (h) => [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255];

/** 3x3 旋轉（角度，順序 Y·X·Z，與 Creator 的 euler 相同方向）加位移與縮放。 */
class Xf {
    constructor(at = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], parent = null) {
        const [x, y, z] = rot.map((d) => d * Math.PI / 180), [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
        this.r = [[cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx], [cx * sz, cx * cz, -sx], [-sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx]];
        this.at = at; this.s = typeof scale === 'number' ? [scale, scale, scale] : scale; this.parent = parent;
    }
    p(v) { const q = [v[0] * this.s[0], v[1] * this.s[1], v[2] * this.s[2]], o = add(this.r.map((m) => dot(m, q)), this.at); return this.parent ? this.parent.p(o) : o; }
    n(v) { const q = [v[0] / this.s[0], v[1] / this.s[1], v[2] / this.s[2]], o = norm(this.r.map((m) => dot(m, q))); return this.parent ? this.parent.n(o) : o; }
}
const ID = new Xf();

class Mesh {
    constructor(name) { this.name = name; this.groups = new Map(); }
    group(mat) { if (!this.groups.has(mat)) this.groups.set(mat, { pos: [], nrm: [], uv: [], col: [], idx: [] }); return this.groups.get(mat); }
    vert(g, xf, p, n, uv, c) { g.pos.push(...xf.p(p)); g.nrm.push(...xf.n(n)); g.uv.push(...uv); g.col.push(c[0], c[1], c[2], 1); return g.pos.length / 3 - 1; }
    tri(g, a, b, c) { // 依法線自動修正繞序
        const P = (i) => g.pos.slice(i * 3, i * 3 + 3), N = (i) => g.nrm.slice(i * 3, i * 3 + 3);
        const f = cross(sub(P(b), P(a)), sub(P(c), P(a)));
        if (Math.hypot(...f) < 1e-12) return;
        if (dot(f, add(add(N(a), N(b)), N(c))) >= 0) g.idx.push(a, b, c); else g.idx.push(a, c, b);
    }
    poly(mat, xf, pts, nrms, uvs, col) {
        const g = this.group(mat), ids = pts.map((p, i) => this.vert(g, xf, p, nrms[i] ?? nrms[0], uvs[i], col));
        for (let i = 2; i < ids.length; i++) this.tri(g, ids[0], ids[i - 1], ids[i]);
    }

    /** 倒角方塊。wood 給 {strip, v} 時木紋順著最長邊走；否則用公尺為單位的方盒貼圖。 */
    box(mat, size, { at, rot, xf = ID, c = 0.012, col = [1, 1, 1], wood, tile = 1 } = {}) {
        const m = new Xf(at, rot, 1, xf), h = size.map((v) => v / 2), L = size.indexOf(Math.max(...size));
        c = Math.min(c, ...h.map((v) => v * 0.9));
        const uv = (p, n) => {
            const [a, b] = [0, 1, 2].filter((k) => k !== n);
            if (!wood) return [p[a] * tile, p[b] * tile];
            if (n === L) return [(wood.strip + 0.5 + p[a] * 0.2) / 4, wood.v + p[b] / 40];
            const o = a === L ? b : a;
            return [(wood.strip + 0.5 + p[o] / Math.max(1.02, size[o])) / 4, wood.v + p[L] / 8];
        };
        const axis = (n, s) => { const v = [0, 0, 0]; v[n] = s; return v; };
        for (let n = 0; n < 3; n++) for (const s of [-1, 1]) {
            const [a, b] = [(n + 1) % 3, (n + 2) % 3];
            const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const p = [0, 0, 0]; p[n] = s * h[n]; p[a] = i * (h[a] - c); p[b] = j * (h[b] - c); return p; });
            this.poly(mat, m, pts, [axis(n, s)], pts.map((p) => uv(p, n)), col);
        }
        if (c <= 0) return;
        for (let t = 0; t < 3; t++) { // 12 條倒角：兩端用相鄰面的法線，看起來是圓的
            const [n1, n2] = [(t + 1) % 3, (t + 2) % 3];
            for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
                const mk = (on1, e) => { const p = [0, 0, 0]; p[t] = e * (h[t] - c); p[n1] = s1 * (h[n1] - (on1 ? 0 : c)); p[n2] = s2 * (h[n2] - (on1 ? c : 0)); return p; };
                const pts = [mk(true, -1), mk(true, 1), mk(false, 1), mk(false, -1)], N1 = axis(n1, s1), N2 = axis(n2, s2);
                this.poly(mat, m, pts, [N1, N1, N2, N2], pts.map((p) => uv(p, n1 === L ? n2 : n1)), col);
            }
        }
        for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
            const s = [x, y, z], pts = [0, 1, 2].map((k) => s.map((v, i) => v * (h[i] - (i === k ? 0 : c))));
            this.poly(mat, m, pts, [axis(0, x), axis(1, y), axis(2, z)], pts.map((p) => uv(p, L === 0 ? 1 : 0)), col);
        }
    }

    /** 旋轉體，軸向 Y。profile 是 [半徑, 高度] 由下到上；soft 時沿輪廓平滑。 */
    lathe(mat, profile, { at, rot, scale, xf = ID, seg = 20, col = [1, 1, 1], soft = false, tile = 1 } = {}) {
        const m = new Xf(at, rot, scale ?? 1, xf), g = this.group(mat);
        const segN = profile.slice(1).map((p, i) => { const d = [p[0] - profile[i][0], p[1] - profile[i][1]], l = Math.hypot(...d) || 1; return [d[1] / l, -d[0] / l]; });
        let len = 0;
        for (let i = 0; i < segN.length; i++) {
            const at2 = (k) => { if (!soft) return segN[i]; const a = segN[Math.max(0, k - 1)], b = segN[Math.min(segN.length - 1, k)], l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1; return [(a[0] + b[0]) / l, (a[1] + b[1]) / l]; };
            const d = Math.hypot(profile[i + 1][0] - profile[i][0], profile[i + 1][1] - profile[i][1]), rows = [];
            for (const k of [i, i + 1]) {
                const row = [], [nr, ny] = at2(k);
                for (let j = 0; j <= seg; j++) {
                    const t = j / seg * Math.PI * 2, cs = Math.cos(t), sn = Math.sin(t), [r, y] = profile[k];
                    row.push(this.vert(g, m, [cs * r, y, sn * r], [cs * nr, ny, sn * nr], [j / seg * Math.max(profile[i][0], profile[i + 1][0]) * 6.28 * tile, (len + (k - i) * d) * tile], col));
                }
                rows.push(row);
            }
            for (let j = 0; j < seg; j++) { this.tri(g, rows[0][j], rows[0][j + 1], rows[1][j + 1]); this.tri(g, rows[0][j], rows[1][j + 1], rows[1][j]); }
            len += d;
        }
    }
    /** 橢球；paint(單位方向) 回傳顏色。 */
    ball(mat, r, { at, rot, xf = ID, col = [1, 1, 1], paint, seg = 24, tile = 2 } = {}) {
        const m = new Xf(at, rot, r, xf), g = this.group(mat), rows = [];
        for (let i = 0; i <= seg / 2; i++) {
            const a = i / (seg / 2) * Math.PI, row = [];
            for (let j = 0; j <= seg; j++) { const b = j / seg * Math.PI * 2, d = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]; row.push(this.vert(g, m, d, d, [j / seg * 2 * tile, i / (seg / 2) * tile], paint ? paint(d) : col)); }
            rows.push(row);
        }
        for (let i = 0; i < seg / 2; i++) for (let j = 0; j < seg; j++) { this.tri(g, rows[i][j], rows[i][j + 1], rows[i + 1][j + 1]); this.tri(g, rows[i][j], rows[i + 1][j + 1], rows[i + 1][j]); }
    }
    /** 沿路徑的圓管。 */
    tube(mat, path, r, { xf = ID, seg = 8, col = [1, 1, 1], tile = 2 } = {}) {
        const g = this.group(mat), rows = []; let len = 0;
        path.forEach((p, i) => {
            const t = norm(sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)])), s = norm(cross(t, Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), u = cross(s, t), row = [];
            if (i) len += Math.hypot(...sub(p, path[i - 1]));
            for (let j = 0; j <= seg; j++) { const a = j / seg * Math.PI * 2, n = add(mul(s, Math.cos(a)), mul(u, Math.sin(a))); row.push(this.vert(g, xf, add(p, mul(n, r)), n, [j / seg, len * tile], col)); }
            rows.push(row);
        });
        for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < seg; j++) { this.tri(g, rows[i][j], rows[i][j + 1], rows[i + 1][j + 1]); this.tri(g, rows[i][j], rows[i + 1][j + 1], rows[i + 1][j]); }
    }
    ring(mat, R, r, { at, rot, scale, xf = ID, col = [1, 1, 1], seg = 24 } = {}) {
        const m = new Xf(at, rot, scale ?? 1, xf), pts = [];
        for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; pts.push([Math.cos(a) * R, 0, Math.sin(a) * R]); }
        this.tube(mat, pts, r, { xf: m, col });
    }
    /** 輪廓毛片：橢球表面的小三角錐，法線沿用表面法線，所以不會一根根發黑。 */
    fur(r, n, len, { at, rot, xf = ID, col = [1, 1, 1], paint, comb = [0, -1, 0.35], keep = () => true } = {}) {
        const m = new Xf(at, rot, 1, xf), g = this.group('Fur');
        for (let i = 0; i < n; i++) {
            const y = 1 - (i + 0.5) / n * 2, a = i * 2.399963, k = Math.sqrt(1 - y * y), d = [Math.cos(a) * k, y, Math.sin(a) * k];
            if (!keep(d)) continue;
            const p = d.map((v, q) => v * r[q]), nn = norm(d.map((v, q) => v / r[q])), t0 = sub(comb, mul(nn, dot(comb, nn))), t = norm(add(t0, [range(-0.35, 0.35), range(-0.35, 0.35), range(-0.35, 0.35)]));
            const s = norm(cross(nn, t)), w = len * 0.34, L = len * range(0.7, 1.25), c = mul(paint ? paint(d) : col, range(0.9, 1.06)).map((v) => Math.min(1, v));
            const base = [add(p, mul(s, w)), add(p, mul(s, -w)), add(p, mul(t, -w * 1.3))].map((q) => add(q, mul(nn, -len * 0.12))), tip = add(p, mul(norm(add(mul(nn, 0.62), mul(t, 0.8))), L));
            const u = [rnd() * 4, rnd() * 4], ids = [...base, tip].map((q, j) => this.vert(g, m, q, nn, [u[0] + j * 0.02, u[1] + (j === 3 ? 0.1 : 0)], c));
            for (const [a1, b1] of [[0, 1], [1, 2], [2, 0]]) { // 雙面都看得到，只要外側三面
                const P = (q) => g.pos.slice(q * 3, q * 3 + 3), A = P(ids[a1]), B = P(ids[b1]), T = P(ids[3]), f = cross(sub(B, A), sub(T, A));
                const center = mul(add(add(P(ids[0]), P(ids[1])), P(ids[2])), 1 / 3);
                if (dot(f, sub(A, center)) >= 0) g.idx.push(ids[a1], ids[b1], ids[3]); else g.idx.push(ids[b1], ids[a1], ids[3]);
            }
        }
    }
}

function glb(file, meshes) {
    const bufs = [], views = [], accessors = [], materials = [], names = [];
    let off = 0;
    const push = (arr, type, comp, target) => {
        const b = Buffer.from(arr.buffer), n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type], acc = { bufferView: views.length, componentType: comp, count: arr.length / n, type };
        if (type === 'VEC3') { acc.min = [Infinity, Infinity, Infinity]; acc.max = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < arr.length; i++) { acc.min[i % 3] = Math.min(acc.min[i % 3], arr[i]); acc.max[i % 3] = Math.max(acc.max[i % 3], arr[i]); } }
        views.push({ buffer: 0, byteOffset: off, byteLength: b.length, target }); bufs.push(b); off += b.length;
        const pad = (4 - off % 4) % 4; if (pad) { bufs.push(Buffer.alloc(pad)); off += pad; }
        accessors.push(acc); return accessors.length - 1;
    };
    const stats = [];
    const out = meshes.map((m) => {
        let tris = 0; const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9];
        const primitives = [...m.groups].map(([mat, g]) => {
            if (!names.includes(mat)) { names.push(mat); materials.push({ name: mat, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.8 } }); }
            tris += g.idx.length / 3; g.pos.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
            const big = g.pos.length / 3 > 65535;
            return { attributes: { POSITION: push(new Float32Array(g.pos), 'VEC3', 5126, 34962), NORMAL: push(new Float32Array(g.nrm), 'VEC3', 5126, 34962), TEXCOORD_0: push(new Float32Array(g.uv), 'VEC2', 5126, 34962), COLOR_0: push(new Float32Array(g.col), 'VEC4', 5126, 34962) },
                indices: push(big ? new Uint32Array(g.idx) : new Uint16Array(g.idx), 'SCALAR', big ? 5125 : 5123, 34963), material: names.indexOf(mat) };
        });
        stats.push({ mesh: m.name, materials: [...m.groups.keys()], triangles: tris, size: hi.map((v, i) => +(v - lo[i]).toFixed(2)), min: lo.map((v) => +v.toFixed(3)) });
        return { name: m.name, primitives };
    });
    const json = Buffer.from(JSON.stringify({ asset: { version: '2.0', generator: 'mine-lab/models.mjs' }, scene: 0, scenes: [{ nodes: meshes.map((_, i) => i) }], nodes: meshes.map((m, i) => ({ name: m.name, mesh: i })), meshes: out, materials, accessors, bufferViews: views, buffers: [{ byteLength: off }] }));
    const jp = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]), bin = Buffer.concat(bufs), head = Buffer.alloc(20), bh = Buffer.alloc(8);
    head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + jp.length + bin.length, 8); head.writeUInt32LE(jp.length, 12); head.write('JSON', 16);
    bh.writeUInt32LE(bin.length, 0); bh.write('BIN\0', 4);
    writeFileSync(join(OUT, file + '.glb'), Buffer.concat([head, jp, bh, bin]));
    return stats.map((s) => ({ file: file + '.glb', ...s }));
}
const stats = [];
const wood = () => ({ strip: Math.floor(rnd() * 4), v: rnd() });
const tint = (lo = 0.80, hi = 1) => { const k = range(lo, hi), w = range(-0.03, 0.03); return [k + w, k, k - w].map((v) => Math.min(1, Math.max(0, v))); };

// ================= 木甲板 =================
const NAIL = [0.42, 0.38, 0.36];
function nail(m, x, z, r = 0.022) { m.lathe('Iron', [[r, -0.01], [r, 0.004], [r * 0.6, 0.009], [0, 0.009]], { at: [x, 0, z], seg: 8, col: NAIL, tile: 4 }); }
/** 甲板上緣在 y = 0，原點在中心。cross 時木板橫鋪（橋）。 */
function deck(name, w, l, { cross: across = false, legs = true, tone = [0.80, 1] } = {}) {
    const m = new Mesh(name), W = across ? l : w, L = across ? w : l, T = 0.16;
    const put = (x, z, sx, sz, opt) => (across ? m.box('Wood', [sz, T, sx], { at: [z, -T / 2 + opt.y, x], ...opt }) : m.box('Wood', [sx, T, sz], { at: [x, -T / 2 + opt.y, z], ...opt }));
    const cols = Math.round(W / (across ? 0.62 : 0.96)), cw = W / cols;
    for (let i = 0; i < cols; i++) {
        const x = -W / 2 + cw * (i + 0.5); let z = -L / 2;
        while (z < L / 2 - 0.01) {
            let len = across ? L : range(3.2, 6.2);
            if (L / 2 - (z + len) < 1.6) len = L / 2 - z;
            put(x, z + len / 2, cw - 0.014, len - 0.012, { y: -rnd() * 0.006, c: 0.014, col: tint(...tone), wood: wood() });
            for (const zz of [z + 0.16, z + len - 0.16]) for (const xx of [x - cw * 0.3, x + cw * 0.3]) across ? nail(m, zz, xx) : nail(m, xx, zz);
            z += len;
        }
    }
    const dark = [0.52, 0.50, 0.48], n = Math.max(2, Math.round(l / 2.4));
    for (let i = 0; i <= n; i++) m.box('Wood', [w - 0.1, 0.26, 0.24], { at: [0, -T - 0.13, -l / 2 + 0.14 + (l - 0.28) * i / n], col: dark, wood: wood(), c: 0.02 });
    for (const x of [-w / 2 + 0.7, 0, w / 2 - 0.7]) m.box('Wood', [0.32, 0.36, l - 0.05], { at: [x, -T - 0.44, 0], col: dark, wood: wood(), c: 0.02 });
    if (legs) for (const x of [-w / 2 + 0.7, w / 2 - 0.7]) for (const z of [-l / 2 + 1, l / 2 - 1]) m.box('Wood', [0.42, 16, 0.42], { at: [x, -8.7, z], col: dark, wood: wood(), c: 0.03 });
    return m;
}
/** 安全橋：沿用 demo 的黃邊，遠遠就認得出來。 */
function bridge() {
    const m = deck('Bridge', 6.4, BRIDGE, { cross: true, legs: false, tone: [0.92, 1] });
    for (const x of [-3.05, 3.05]) m.box('Paint', [0.2, 0.05, BRIDGE], { at: [x, 0.02, 0], col: hex(0xf5c21c), c: 0.01 });
    return m;
}
/** 中央鐵軌，軌距與 demo 相同（±1.09 m）。只有外觀，沒有碰撞。 */
function rails(name, l) {
    const m = new Mesh(name);
    for (const x of [-1.09, 1.09]) { m.box('Iron', [0.13, 0.012, l], { at: [x, 0.006, 0], col: [0.7, 0.66, 0.62], c: 0.003 }); m.box('Iron', [0.055, 0.05, l], { at: [x, 0.036, 0], col: [1, 1, 1], c: 0.012 }); }
    for (let z = -l / 2 + 0.4; z < l / 2; z += 1.2) for (const x of [-1.09, 1.09]) for (const s of [-1, 1]) m.lathe('Iron', [[0.018, 0.01], [0.018, 0.022], [0, 0.025]], { at: [x + s * 0.047, 0, z], seg: 6 });
    return m;
}
seed = 7;
const RAMP = Math.hypot(8, 1.2), BRIDGE = Math.hypot(3, 0.8); // 重力 20 m/s²、落差 0.8 m：時速約 38 km/h 以上才飛得過 3 m 斷口
stats.push(...glb('Track', [
    deck('DeckStart', 20.2, 24), deck('DeckRamp', 20.2, RAMP, { legs: false }), deck('DeckTop', 20.2, 8), deck('DeckLanding', 20.2, 17),
    bridge(), deck('DeckFar', 12, 10), rails('RailsStart', 24), rails('RailsRamp', RAMP), rails('RailsTop', 7.6), rails('RailsLanding', 16.4),
]));

// ================= 道具 =================
{
    const list = [], M = (n) => { const m = new Mesh(n); list.push(m); return m; };
    const BEAM = [0.66, 0.62, 0.58];
    let m = M('FencePost');
    m.box('Wood', [0.24, 1.2, 0.24], { at: [0, 0.6, 0], col: BEAM, wood: wood(), c: 0.025 });
    m.lathe('Iron', [[0.21, 0], [0.21, 0.05], [0.18, 0.07], [0.18, 0.07]], { seg: 14 });
    m.lathe('Iron', [[0.17, 1.12], [0.17, 1.2], [0.12, 1.28], [0, 1.3]], { seg: 14 });
    m.ring('Iron', 0.18, 0.025, { at: [0, 0.98, 0], seg: 14 });
    m = M('Rope');
    m.tube('Cloth', Array.from({ length: 13 }, (_, i) => { const t = i / 12; return [0, 0.98 - 0.34 * (1 - (2 * t - 1) ** 2), (t - 0.5) * 4]; }), 0.035, { col: hex(0xb08a55), tile: 6 });
    m = M('Lantern'); // 原點在掛鉤
    m.tube('Iron', [[0, 0, 0], [0, -0.35, 0]], 0.015);
    m.lathe('Iron', [[0, -0.34], [0.10, -0.36], [0.22, -0.47], [0.22, -0.50], [0, -0.50]].reverse(), { seg: 12 });
    m.lathe('LampGlass', [[0.02, -0.82], [0.13, -0.80], [0.15, -0.65], [0.13, -0.52], [0.02, -0.50]], { seg: 14, soft: true });
    m.lathe('Iron', [[0, -0.90], [0.20, -0.90], [0.20, -0.83], [0, -0.82]], { seg: 12 });
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.785; m.tube('Iron', [[Math.cos(a) * 0.18, -0.84, Math.sin(a) * 0.18], [Math.cos(a) * 0.18, -0.49, Math.sin(a) * 0.18]], 0.012, { seg: 6 }); }
    m = M('SupportFrame'); // 礦坑支架：跨整條路，淨高 7 m
    for (const s of [-1, 1]) {
        m.box('Wood', [0.55, 8, 0.55], { at: [s * 9.55, 3.7, 0], col: BEAM, wood: wood(), c: 0.04 });
        m.box('Wood', [0.32, 3.2, 0.32], { at: [s * 8.5, 6.2, 0], rot: [0, 0, s * -45], col: BEAM, wood: wood(), c: 0.03 });
        for (const y of [0.35, 6.3]) m.box('Iron', [0.62, 0.16, 0.62], { at: [s * 9.55, y, 0], c: 0.015 });
        m.box('Wood', [0.95, 0.14, 0.14], { at: [s * 8.95, 3.25, 0], col: BEAM, wood: wood(), c: 0.02 });
        m.box('Wood', [0.6, 0.1, 0.1], { at: [s * 9.05, 3.0, 0], rot: [0, 0, s * -42], col: BEAM, wood: wood(), c: 0.015 });
        for (const y of [0.35, 6.3]) for (const x of [-0.18, 0.18]) m.ball('Iron', [0.04, 0.04, 0.03], { at: [s * 9.55 + x, y, 0.32], seg: 8 });
    }
    m.box('Wood', [21, 0.6, 0.6], { at: [0, 7.4, 0], col: BEAM, wood: wood(), c: 0.04 });
    m.box('Wood', [21, 0.3, 0.45], { at: [0, 7.86, 0.05], col: mul(BEAM, 0.9), wood: wood(), c: 0.03 });
    m = M('Crate1m'); // 1 m 比例方塊
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const o = -0.36 + i * 0.24; m.box('Wood', [0.96, 0.225, 0.05], { at: [0, 0.5 + o, s * 0.455], col: tint(0.7, 0.9), wood: wood() }); m.box('Wood', [0.05, 0.225, 0.86], { at: [s * 0.455, 0.5 + o, 0], col: tint(0.7, 0.9), wood: wood() }); m.box('Wood', [0.235, 0.05, 0.96], { at: [o, 0.5 + s * 0.455, 0], col: tint(0.7, 0.9), wood: wood() }); }
    for (const x of [-1, 1]) for (const y of [-1, 1]) { m.box('Wood', [0.1, 0.1, 1], { at: [x * 0.45, 0.5 + y * 0.45, 0], col: BEAM, wood: wood() }); m.box('Wood', [1, 0.1, 0.1], { at: [0, 0.5 + x * 0.45, y * 0.45], col: BEAM, wood: wood() }); m.box('Wood', [0.1, 1, 0.1], { at: [x * 0.45, 0.5, y * 0.45], col: BEAM, wood: wood() }); }
    m = M('Pole2m'); // 2 m 標尺：每 0.5 m 換色，拿來量影長
    m.lathe('Iron', [[0.28, 0], [0.28, 0.03], [0.05, 0.06], [0.05, 0.06]], { seg: 18 });
    for (let i = 0; i < 4; i++) m.lathe('Paint', [[0.05, i * 0.5], [0.05, (i + 1) * 0.5]], { seg: 14, col: hex(i % 2 ? 0xf3efe6 : 0xd23b2c) });
    m.lathe('Paint', [[0.05, 1.999], [0, 2]], { seg: 14, col: hex(0xf3efe6) });
    m = M('ArrowSign'); // 往右走安全橋的箭頭牌
    for (const x of [-1.1, 1.1]) m.box('Wood', [0.18, 2.5, 0.18], { at: [x, 1.25, 0], col: BEAM, wood: wood(), c: 0.02 });
    m.box('Wood', [3, 1.1, 0.1], { at: [0, 1.85, 0.13], col: [0.30, 0.27, 0.25], wood: wood(), c: 0.02 });
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) m.box('Glow', [0.52, 0.17, 0.04], { at: [-0.85 + i * 0.85, 1.85 + s * 0.17, 0.2], rot: [0, 0, s * -45], col: hex(0xffc21a), c: 0.01 });
    m = M('GapEdge'); // 斷口警示條，長 13.8 m
    for (let i = 0; i < 23; i++) m.box('Paint', [0.6, 0.03, 0.34], { at: [-6.6 + i * 0.6, 0, 0], col: hex(i % 2 ? 0x1d1b1a : 0xf5b915), c: 0.004 });
    m = M('GuideStake'); // 安全路線的青綠燈柱
    m.box('Wood', [0.14, 0.8, 0.14], { at: [0, 0.4, 0], col: BEAM, wood: wood(), c: 0.02 });
    m.lathe('GuideGlow', [[0.02, 0.8], [0.10, 0.84], [0.10, 1.0], [0.02, 1.05]], { seg: 12, soft: true });
    m = M('Barrier');
    for (const x of [-4, -1.35, 1.35, 4]) { m.box('Wood', [0.35, 1.5, 0.35], { at: [x, 0.75, 0], col: BEAM, wood: wood(), c: 0.03 }); m.box('Wood', [0.25, 1.7, 0.25], { at: [x, 0.6, -0.65], rot: [40, 0, 0], col: BEAM, wood: wood(), c: 0.02 }); }
    for (const y of [0.6, 1.15]) for (let i = 0; i < 14; i++) m.box('Paint', [0.68, 0.36, 0.14], { at: [-4.42 + i * 0.68, y, 0.25], col: hex(i % 2 ? 0x1d1b1a : 0xf5b915), c: 0.01 });
    m = M('Crystal');
    for (let i = 0; i < 9; i++) {
        const a = i * 2.4, d = i ? 0.25 + rnd() * 0.45 : 0, h = i ? range(0.5, 1.2) : 1.9, r = h * 0.15 + 0.04, xf = new Xf([Math.cos(a) * d, -0.1, Math.sin(a) * d], [Math.sin(a) * d * 45, 0, -Math.cos(a) * d * 45]);
        for (let j = 0; j < 6; j++) {
            const [p, q] = [j, j + 1].map((k) => [Math.cos(k * Math.PI / 3) * r, Math.sin(k * Math.PI / 3) * r]), n = norm([p[0] + q[0], 0, p[1] + q[1]]), nt = norm([n[0], 0.6, n[2]]), top = h * 0.72;
            const lo = mul([0.55, 0.5, 0.9], 0.6), hi = [0.75, 0.72, 1];
            m.poly('Crystal', xf, [[p[0], 0, p[1]], [q[0], 0, q[1]], [q[0], top, q[1]], [p[0], top, p[1]]], [n], [[0, 0], [1, 0], [1, 1], [0, 1]], lerp3(lo, hi, 0.4));
            m.poly('Crystal', xf, [[p[0], top, p[1]], [q[0], top, q[1]], [0, h, 0]], [nt], [[0, 0], [1, 0], [0.5, 1]], hi);
        }
    }
    // 岩石：細分二十面體＋山脊雜訊，單位半徑
    const h3 = (x, y, z, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 - 1234567) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
    const n3 = (p, s) => { const i = p.map(Math.floor), f = p.map((v, k) => { const t = v - i[k]; return t * t * (3 - 2 * t); }); let r = 0; for (let k = 0; k < 8; k++) { const o = [k & 1, k >> 1 & 1, k >> 2 & 1]; r += h3(i[0] + o[0], i[1] + o[1], i[2] + o[2], s) * o.reduce((w, b, q) => w * (b ? f[q] : 1 - f[q]), 1); } return r * 2 - 1; };
    const ico = (depth) => {
        const t = (1 + Math.sqrt(5)) / 2; let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
        let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
        for (let d = 0; d < depth; d++) { const memo = new Map(), mid = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; if (!memo.has(k)) { memo.set(k, v.length); v.push(norm(add(v[a], v[b]))); } return memo.get(k); }; f = f.flatMap(([a, b, c]) => { const x = mid(a, b), y = mid(b, c), z = mid(c, a); return [[a, x, z], [b, y, x], [c, z, y], [x, y, z]]; }); }
        return { v, f };
    };
    for (const [name, s] of [['RockA', 3], ['RockB', 17], ['RockC', 29]]) {
        m = M(name); const { v, f } = ico(4);
        const P = v.map((d) => { let k = 0, a = 0.34, q = 1.6; for (let o = 0; o < 4; o++) { k += a * (1 - 2 * Math.abs(n3(mul(d, q).map((c) => c + s), s + o))); a *= 0.48; q *= 2.1; } const p = mul(d, 0.86 + k * 0.55); return [p[0], p[1] - 0.06 * Math.sin(p[1] * 14 + n3(mul(d, 3), s) * 2), p[2]]; });
        const N = P.map(() => [0, 0, 0]); for (const t of f) { const n = cross(sub(P[t[1]], P[t[0]]), sub(P[t[2]], P[t[0]])); t.forEach((i) => { N[i] = add(N[i], n); }); }
        for (const t of f) { const fn = norm(cross(sub(P[t[1]], P[t[0]]), sub(P[t[2]], P[t[0]]))), ax = fn.map(Math.abs), k = ax.indexOf(Math.max(...ax)), [a, b] = [[2, 1], [0, 2], [0, 1]][k]; m.poly('Rock', ID, t.map((i) => P[i]), t.map((i) => norm(lerp3(norm(N[i]), fn, 0.55))), t.map((i) => [P[i][a] * 1.1, P[i][b] * 1.1]), [1, 1, 1]); }
    }
    // 光束：單位寬、單位長的十字雙面片，頂端在原點往 -Y
    m = M('Shaft');
    for (const a of [0, 60, 120]) for (const s of [1, -1]) m.poly('Shaft', new Xf([0, 0, 0], [0, a, 0]), [[-0.5, 0, 0], [0.5, 0, 0], [0.5, -1, 0], [-0.5, -1, 0]], [[0, 0, s]], [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1]);
    stats.push(...glb('Props', list));
}

// ================= 礦車 =================
{
    seed = 21;
    const b = new Mesh('CartBody'), OLD = [0.62, 0.58, 0.54], STEEL = [0.95, 0.95, 0.95];
    // 車斗：四面外張的木板牆，三片一面
    const slope = 9, wall = (len, at, ry) => {
        const f = new Xf(at, [0, ry, 0]), w = new Xf([0, 0, 0], [slope, 0, 0], 1, f);
        for (let i = 0; i < 3; i++) b.box('Wood', [len + i * 0.075, 0.232, 0.06], { at: [0, 0.12 + i * 0.238, 0], xf: w, col: mul(tint(0.86, 1), 0.86), wood: wood(), c: 0.012 });
        for (const x of [-len * 0.32, len * 0.32]) { b.box('Iron', [0.09, 0.74, 0.02], { at: [x, 0.36, 0.038], xf: w, col: STEEL, c: 0.005 }); for (const y of [0.12, 0.36, 0.6]) b.ball('Iron', [0.022, 0.022, 0.016], { at: [x, y, 0.05], xf: w, seg: 8, col: [1, 1, 1] }); }
        b.box('Iron', [len + 0.27, 0.07, 0.085], { at: [0, 0.74, 0], xf: w, col: STEEL, c: 0.015 });
        b.box('Iron', [len + 0.03, 0.06, 0.02], { at: [0, 0.05, 0.036], xf: w, col: STEEL, c: 0.005 });
    };
    wall(1.24, [0, 0.46, 0.86], 0); wall(1.24, [0, 0.46, -0.86], 180); wall(1.72, [0.62, 0.46, 0], 90); wall(1.72, [-0.62, 0.46, 0], -90);
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.box('Iron', [0.12, 0.78, 0.12], { at: [x * 0.69, 0.83, z * 0.925], rot: [z * slope, 0, x * -slope], col: STEEL, c: 0.02 });
    b.box('Wood', [1.26, 0.06, 1.74], { at: [0, 0.47, 0], col: OLD, wood: wood() });
    // 底盤、輪軸、保險桿、車鉤
    for (const x of [-0.5, 0.5]) b.box('Iron', [0.14, 0.14, 2.2], { at: [x, 0.38, 0], col: OLD, c: 0.02 });
    for (const z of [-0.72, 0.72]) { b.lathe('Iron', [[0.045, -0.86], [0.045, 0.86]], { at: [0, 0.32, z], rot: [0, 0, 90], seg: 10, col: OLD }); for (const x of [-0.6, 0.6]) b.box('Iron', [0.1, 0.2, 0.2], { at: [x, 0.33, z], col: OLD, c: 0.02 }); }
    for (const z of [-1.13, 1.13]) { b.box('Wood', [1.3, 0.17, 0.12], { at: [0, 0.4, z], col: [0.5, 0.46, 0.42], wood: wood(), c: 0.03 }); for (const x of [-0.45, 0.45]) b.lathe('Iron', [[0, 0], [0.085, 0], [0.085, 0.05], [0, 0.06]], { at: [x, 0.4, z + Math.sign(z) * 0.05], rot: [Math.sign(z) * 90, 0, 0], seg: 12, col: STEEL }); }
    b.ring('Iron', 0.09, 0.025, { at: [0, 0.4, 1.28], rot: [0, 0, 90], seg: 14, col: STEEL });
    // 頭燈
    b.lathe('Iron', [[0, 0], [0.07, 0], [0.15, 0.13], [0.15, 0.17], [0.12, 0.17]], { at: [0, 0.9, -1.02], rot: [-90, 0, 0], seg: 16, col: STEEL });
    b.lathe('LampGlass', [[0.12, 0.16], [0.07, 0.185], [0, 0.19]], { at: [0, 0.9, -1.02], rot: [-90, 0, 0], seg: 16, soft: true });
    // 煞車燈座
    for (const x of [-0.42, 0.42]) b.lathe('Iron', [[0, 0], [0.115, 0], [0.115, 0.06], [0.09, 0.06]], { at: [x, 0.80, 0.975], rot: [90, 0, 0], seg: 16, col: STEEL });

    const lamp = new Mesh('BrakeLamp');
    for (const x of [-0.42, 0.42]) lamp.lathe('BrakeOff', [[0.09, 0.05], [0.075, 0.085], [0, 0.1]], { at: [x, 0.80, 0.975], rot: [90, 0, 0], seg: 16, soft: true });

    const w = new Mesh('Wheel'), side = new Xf([0, 0, 0], [0, 0, 90]); // 軸向 X，半徑 0.32
    w.lathe('Iron', [[0.25, -0.07], [0.31, -0.07], [0.32, -0.055], [0.32, 0.055], [0.31, 0.07], [0.25, 0.07], [0.25, -0.07]], { xf: side, seg: 28, col: STEEL });
    w.lathe('Iron', [[0, -0.09], [0.075, -0.09], [0.075, 0.09], [0, 0.09]], { xf: side, seg: 14, col: STEEL });
    for (let i = 0; i < 6; i++) { const a = i * 60, r = a * Math.PI / 180; w.box('Iron', [0.05, 0.2, 0.05], { at: [0, Math.cos(r) * 0.165, Math.sin(r) * 0.165], rot: [a, 0, 0], col: OLD, c: 0.01 }); }

    const glove = (name, s) => { // 收起的彈簧拳套，原點在掛點
        const g = new Mesh(name), RED = hex(0xc8281e);
        g.box('Iron', [0.05, 0.22, 0.26], { at: [0, 0, 0.28], col: STEEL });
        for (let i = 0; i < 5; i++) g.ring('Iron', 0.075, 0.014, { at: [s * 0.09, 0, 0.26 - i * 0.06], rot: [90, 0, 0], seg: 12, col: STEEL });
        g.lathe('Cloth', [[0.09, 0], [0.105, 0.02], [0.105, 0.08], [0.09, 0.1]], { at: [s * 0.09, 0, 0.0], rot: [-90, 0, 0], seg: 16, col: hex(0xf0e8da) });
        g.ball('Paint', [0.135, 0.15, 0.18], { at: [s * 0.09, 0.0, -0.24], col: RED, seg: 18 });
        g.ball('Paint', [0.06, 0.055, 0.1], { at: [s * 0.03, 0.12, -0.2], rot: [-20, 0, 0], col: RED, seg: 12 });
        return g;
    };
    stats.push(...glb('MineCart', [b, lamp, w, glove('Glove_L', -1), glove('Glove_R', 1)]));
}

// ================= 倉鼠與鴨子 =================
{
    seed = 33;
    const HONEY = hex(0xd18a35), CREAM = hex(0xf7e6c8), PINK = hex(0xe89a8c), YELLOW = hex(0xf0ad12), BLACK = hex(0x0d0b0b);
    const hamsterCoat = (d) => lerp3(HONEY, CREAM, smooth(0.35, 0.75, -d[2] - d[1] * 0.25));
    const body = new Mesh('HamsterBody'); // 原點在座位
    body.ball('Fur', [0.46, 0.48, 0.42], { at: [0, 0.40, 0], paint: hamsterCoat, seg: 28 });
    body.fur([0.46, 0.48, 0.42], 900, 0.075, { at: [0, 0.40, 0], paint: hamsterCoat, keep: (d) => !(d[2] > 0.55 && Math.abs(d[0]) < 0.55) });
    for (const s of [-1, 1]) {
        body.ball('Fur', [0.13, 0.13, 0.27], { at: [s * 0.42, 0.40, -0.30], rot: [18, s * 14, 0], col: HONEY, seg: 16 });
        body.fur([0.13, 0.13, 0.27], 150, 0.055, { at: [s * 0.42, 0.40, -0.30], rot: [18, s * 14, 0], col: HONEY, comb: [0, -0.4, -1] });
        body.ball('Cloth', [0.095, 0.075, 0.10], { at: [s * 0.36, 0.33, -0.55], col: PINK, seg: 12 });
        body.tube('Cloth', [[s * 0.20, 0.16, 0.44], [s * 0.30, 0.45, 0.36], [s * 0.29, 0.76, 0.18], [s * 0.27, 0.83, 0], [s * 0.29, 0.72, -0.22], [s * 0.33, 0.45, -0.36]], 0.035, { col: hex(0x6b4a2a) });
    }
    // 迷你帆布背包
    const CANVAS = hex(0x6d7244);
    body.box('Cloth', [0.50, 0.46, 0.24], { at: [0, 0.40, 0.50], col: CANVAS, c: 0.07, tile: 2 });
    body.box('Cloth', [0.53, 0.22, 0.28], { at: [0, 0.56, 0.50], col: mul(CANVAS, 0.82), c: 0.07, tile: 2 });
    body.box('Cloth', [0.30, 0.19, 0.08], { at: [0, 0.28, 0.63], col: mul(CANVAS, 0.92), c: 0.03, tile: 2 });
    for (const x of [-0.13, 0.13]) { body.box('Cloth', [0.05, 0.34, 0.02], { at: [x, 0.44, 0.65], col: hex(0x6b4a2a), c: 0.008 }); body.box('Iron', [0.07, 0.05, 0.02], { at: [x, 0.42, 0.665], col: [1, 0.85, 0.5], c: 0.008 }); }
    body.lathe('Cloth', [[0, -0.30], [0.085, -0.30], [0.095, -0.27], [0.095, 0.27], [0.085, 0.30], [0, 0.30]], { at: [0, 0.75, 0.50], rot: [0, 0, 90], seg: 16, col: hex(0xb98a55), tile: 2 });

    const head = new Mesh('HamsterHead'); // 原點在脖子
    const face = (d) => lerp3(HONEY, CREAM, smooth(0.30, 0.62, -d[2] - d[1] * 0.75 - 0.05));
    head.ball('Fur', [0.58, 0.48, 0.52], { at: [0, 0.38, -0.02], paint: face, seg: 32 });
    head.fur([0.58, 0.48, 0.52], 1200, 0.08, { at: [0, 0.38, -0.02], paint: face, keep: (d) => !(d[2] < -0.72 && d[1] > -0.35) });
    for (const s of [-1, 1]) {
        head.ball('Fur', [0.24, 0.22, 0.22], { at: [s * 0.33, 0.24, -0.32], col: CREAM, seg: 18 });
        head.fur([0.24, 0.22, 0.22], 220, 0.055, { at: [s * 0.33, 0.24, -0.32], col: CREAM, keep: (d) => d[0] * s > -0.2 });
        head.ball('Fur', [0.21, 0.22, 0.075], { at: [s * 0.53, 0.78, 0.04], rot: [0, s * -12, s * -24], col: HONEY, seg: 20 });
        head.fur([0.21, 0.22, 0.075], 170, 0.045, { at: [s * 0.53, 0.78, 0.04], rot: [0, s * -12, s * -24], col: HONEY, comb: [0, 1, 0.2], keep: (d) => d[2] > -0.5 });
        head.ball('Cloth', [0.14, 0.15, 0.03], { at: [s * 0.525, 0.78, -0.035], rot: [0, s * -12, s * -24], col: PINK, seg: 16 });
        head.box('Gloss', [0.05, 0.075, 0.025], { at: [s * 0.028, 0.155, -0.565], col: hex(0xfffaf0), c: 0.01 });
    }
    head.ball('Gloss', [0.05, 0.036, 0.04], { at: [0, 0.315, -0.56], col: PINK, seg: 12 });
    const eyes = (name, x, y, z, r) => { const e = new Mesh(name); for (const s of [-1, 1]) { e.ball('Gloss', [r, r * 1.12, r * 0.7], { at: [s * x, 0, z], rot: [0, s * -18, 0], col: BLACK, seg: 16 }); e.ball('Gloss', [r * 0.28, r * 0.28, r * 0.2], { at: [s * x - r * 0.25, r * 0.42, z - r * 0.62], col: [1, 1, 1], seg: 8 }); } return { e, y }; };
    const helmet = (name, R, H, col, k = 1) => { // 原點在帽圈
        const h = new Mesh(name), dome = Array.from({ length: 9 }, (_, i) => { const a = i / 8 * Math.PI / 2; return [Math.cos(a) * R, 0.03 + Math.sin(a) * H]; });
        h.lathe('Paint', [[R * 1.0, 0], [R * 1.24, -0.03], [R * 1.26, -0.012], [R * 1.22, 0.012], [R * 1.02, 0.035]], { seg: 32, col, soft: true });
        h.lathe('Paint', dome, { seg: 32, col, soft: true });
        for (const x of [-0.32, 0, 0.32]) h.tube('Paint', Array.from({ length: 13 }, (_, i) => { const a = (0.06 + i / 12 * 0.88) * Math.PI, w = Math.sqrt(1 - x * x); return [x * R, 0.03 + Math.sin(a) * H * w, -Math.cos(a) * R * w]; }), 0.028 * k, { col: mul(col, 0.94), seg: 8 });
        h.lathe('Iron', [[0, 0], [0.10 * k, 0], [0.13 * k, 0.08 * k], [0.13 * k, 0.11 * k], [0.10 * k, 0.11 * k]], { at: [0, 0.03 + H * 0.42, -R * 0.90], rot: [-78, 0, 0], seg: 16 });
        h.lathe('LampGlass', [[0.10 * k, 0.10 * k], [0.06 * k, 0.125 * k], [0, 0.13 * k]], { at: [0, 0.03 + H * 0.42, -R * 0.90], rot: [-78, 0, 0], seg: 16, soft: true });
        h.tube('Cloth', Array.from({ length: 17 }, (_, i) => { const a = Math.PI * (0.02 + i / 16 * 0.96); return [Math.cos(a) * R * 1.015, 0.06, Math.sin(a) * R * 1.015]; }), 0.022 * k, { col: hex(0x5b3b20), seg: 6 });
        return h;
    };
    const he = eyes('HamsterEyes', 0.235, 0, -0.50, 0.078);
    stats.push(...glb('Hamster', [body, head, he.e, helmet('HamsterHat', 0.50, 0.40, YELLOW)]));

    const MILK = hex(0xfaf3e4), RED = hex(0xc4231c), ORANGE = hex(0xf08a1c);
    const db = new Mesh('DuckBody');
    db.ball('Fur', [0.44, 0.44, 0.50], { at: [0, 0.38, 0.02], col: MILK, seg: 28 });
    db.fur([0.44, 0.44, 0.50], 950, 0.08, { at: [0, 0.38, 0.02], col: MILK });
    db.ball('Fur', [0.2, 0.26, 0.24], { at: [0, 0.80, -0.04], col: MILK, seg: 18 });
    for (let i = 0; i < 5; i++) db.ball('Fur', [0.06, 0.05, 0.17], { at: [(i - 2) * 0.075, 0.58 - Math.abs(i - 2) * 0.03, 0.56], rot: [48, (i - 2) * 14, 0], col: MILK, seg: 12 });
    for (const s of [-1, 1]) { db.ball('Fur', [0.09, 0.25, 0.33], { at: [s * 0.47, 0.42, 0.02], rot: [-14, 0, s * 16], col: hex(0xf1e7d2), seg: 18 }); db.fur([0.09, 0.25, 0.33], 260, 0.08, { at: [s * 0.47, 0.42, 0.02], rot: [-14, 0, s * 16], col: hex(0xf1e7d2), comb: [0, -0.6, 1] }); db.ball('Cloth', [0.13, 0.04, 0.17], { at: [s * 0.2, 0.05, -0.46], rot: [-25, s * -10, 0], col: ORANGE, seg: 12 }); }
    db.ring('Cloth', 0.225, 0.095, { at: [0, 0.80, -0.03], rot: [8, 0, 0], scale: [1.05, 0.85, 1.1], col: RED, seg: 24 });
    const dh = new Mesh('DuckHead');
    dh.ball('Fur', [0.41, 0.38, 0.40], { at: [0, 0.32, 0], col: MILK, seg: 28 });
    dh.fur([0.41, 0.38, 0.40], 850, 0.07, { at: [0, 0.32, 0], col: MILK, keep: (d) => !(d[2] < -0.74 && Math.abs(d[1]) < 0.5) });
    dh.ball('Paint', [0.20, 0.06, 0.25], { at: [0, 0.255, -0.42], rot: [-6, 0, 0], col: ORANGE, seg: 18 });
    dh.ball('Paint', [0.16, 0.045, 0.19], { at: [0, 0.195, -0.39], rot: [8, 0, 0], col: mul(ORANGE, 0.86), seg: 16 });
    const tail = new Mesh('DuckScarfTail'); // 原點在圍巾結，往 +Z 飄
    for (const [x, a, l] of [[-0.07, -12, 0.62], [0.08, 10, 0.48]]) { const f = new Xf([x, 0, 0], [22, a, 0]); for (let i = 0; i < 4; i++) tail.box('Cloth', [0.17 + i * 0.012, 0.035, l / 4 + 0.03], { at: [0, Math.sin(i * 1.5) * 0.035, l / 4 * (i + 0.5)], rot: [Math.cos(i * 1.5) * -16, 0, 0], xf: f, col: i === 3 ? hex(0xf4ead8) : RED, c: 0.012, tile: 2 }); }
    tail.ball('Cloth', [0.1, 0.085, 0.09], { col: mul(RED, 0.9), seg: 14 });
    const de = eyes('DuckEyes', 0.215, 0, -0.335, 0.06);
    stats.push(...glb('Duck', [db, dh, de.e, helmet('DuckHat', 0.335, 0.29, hex(0x3f7f95), 0.75), tail]));
}
console.table(stats.map((s) => ({ ...s, materials: s.materials.join(' '), size: s.size.join(' x '), min: s.min.join(' ') })));
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), 'model-stats.json'), JSON.stringify(stats, null, 1));
