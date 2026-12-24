// 產生模型用的小工具：頂點網格、圓角方塊、旋轉體、融合橢球，以及輸出 glb。給同一個資料夾的 models、crew、works 使用。
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../assets/mine/models');
mkdirSync(OUT, { recursive: true });

let seed = 1;
/** 換一組亂數；每一組模型各用自己的，改了一組不會動到別組。 */
export const reseed = (n) => { seed = n; };
export const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
export const range = (a, b) => a + (b - a) * rnd();
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
export const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const hex = (h) => [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255];

/** 3x3 旋轉（角度，順序 Y·X·Z，與 Creator 的 euler 相同方向）加位移與縮放。 */
export class Xf {
    constructor(at = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], parent = null) {
        const [x, y, z] = rot.map((d) => d * Math.PI / 180), [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
        this.r = [[cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx], [cx * sz, cx * cz, -sx], [-sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx]];
        this.at = at; this.s = typeof scale === 'number' ? [scale, scale, scale] : scale; this.parent = parent;
    }
    p(v) { const q = [v[0] * this.s[0], v[1] * this.s[1], v[2] * this.s[2]], o = add(this.r.map((m) => dot(m, q)), this.at); return this.parent ? this.parent.p(o) : o; }
    n(v) { const q = [v[0] / this.s[0], v[1] / this.s[1], v[2] / this.s[2]], o = norm(this.r.map((m) => dot(m, q))); return this.parent ? this.parent.n(o) : o; }
}
export const ID = new Xf();

/** 橢球的平滑聯集：回傳到表面的近似距離，並附法線與混色。 */
export function field(parts, k) {
    const list = parts.map((q) => ({ ...q, m: new Xf(q.at, q.rot).r })), smin = (a, b) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k / 4; };
    const one = (q, p) => { const d = sub(p, q.at), l = [0, 1, 2].map((i) => q.m[0][i] * d[0] + q.m[1][i] * d[1] + q.m[2][i] * d[2]), a = Math.hypot(...l.map((v, i) => v / q.r[i])), b = Math.hypot(...l.map((v, i) => v / q.r[i] ** 2)); return b < 1e-9 ? -Math.min(...q.r) : a * (a - 1) / b; };
    const f = (p) => list.reduce((s, q) => smin(s, one(q, p)), 9);
    f.normal = (p) => norm([0, 1, 2].map((i) => { const a = [...p], b = [...p]; a[i] += 0.004; b[i] -= 0.004; return f(a) - f(b); }));
    f.color = (p) => { let w = 0, c = [0, 0, 0]; for (const q of list) { const e = Math.exp(-Math.max(-0.2, one(q, p)) / 0.018); w += e; c = add(c, mul(q.col, e)); } return mul(c, 1 / w); };
    /** 從正前方（-Z）打進來碰到的表面 z，用來貼眼睛、鼻子。 */
    f.front = (x, y) => { let z = -2; for (let i = 0; i < 80; i++) { const e = f([x, y, z]); if (e < 1e-3) break; z += e * 0.8; } return z; };
    return f;
}

export class Mesh {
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
    /** 真圓角方塊。edge 是圓角處較亮的顏色（窄亮邊）；wood 給 {strip, v} 時木紋順著最長邊走；warp 可把方塊變成梯形。 */
    box(mat, size, { at, rot, xf = ID, c = 0.03, col = [1, 1, 1], edge = col, wood, tile = 1, seg = 1, warp } = {}) {
        const m = new Xf(at, rot, 1, xf), g = this.group(mat), h = size.map((v) => v / 2), L = size.indexOf(Math.max(...size));
        c = Math.min(c, ...h.map((v) => v * 0.98));
        const uv = (p, n) => {
            const [a, b] = [0, 1, 2].filter((k) => k !== n);
            if (!wood) return [p[a] * tile, p[b] * tile];
            if (n === L) return [(wood.strip + 0.5 + p[a] * 0.2) / 4, wood.v + p[b] / 40];
            const o = a === L ? b : a;
            return [(wood.strip + 0.5 + p[o] / Math.max(1.02, size[o])) / 4, wood.v + p[L] / 8];
        };
        const T = Array.from({ length: seg + 1 }, (_, i) => Math.tan(Math.PI / 4 * (1 - i / seg))), G = [...T.map((t) => [-1, t]), ...T.slice().reverse().map((t) => [1, t])];
        for (let n = 0; n < 3; n++) for (const s of [-1, 1]) {
            const [a, b] = [(n + 1) % 3, (n + 2) % 3], ids = G.map((i) => G.map((j) => {
                const d = [0, 0, 0], p = [0, 0, 0]; d[n] = s; d[a] = i[0] * i[1]; d[b] = j[0] * j[1];
                const u = norm(d); p[n] = s * (h[n] - c); p[a] = i[0] * (h[a] - c); p[b] = j[0] * (h[b] - c);
                const q = add(p, mul(u, c));
                return this.vert(g, m, warp ? warp(q) : q, u, uv(q, n), lerp3(col, edge, Math.sqrt(Math.max(i[1], j[1]))));
            }));
            for (let i = 0; i + 1 < G.length; i++) for (let j = 0; j + 1 < G.length; j++) { this.tri(g, ids[i][j], ids[i + 1][j], ids[i + 1][j + 1]); this.tri(g, ids[i][j], ids[i + 1][j + 1], ids[i][j + 1]); }
        }
    }
    /** 幾個橢球融成一個圓潤造型（從 center 看出去必須是單層的）。paint(位置, 顏色) 可再上色塊。 */
    blob(mat, parts, { at, rot, xf = ID, center = parts[0].at, k = 0.07, seg = 64, paint = (p, c) => c } = {}) {
        const m = new Xf(at, rot, 1, xf), g = this.group(mat), f = field(parts, k), rows = [];
        for (let i = 0; i <= seg / 2; i++) {
            const a = i / (seg / 2) * Math.PI, row = [];
            for (let j = 0; j <= seg; j++) {
                const b = j / seg * Math.PI * 2, d = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
                let t = 2, e; for (let q = 0; q < 60 && t > 0.01; q++) { e = f(add(center, mul(d, t))); if (e < 5e-4) break; t -= e * 0.8; }
                const p = add(center, mul(d, t));
                row.push(this.vert(g, m, p, f.normal(p), [j / seg * 4, i / seg * 4], paint(p, f.color(p))));
            }
            rows.push(row);
        }
        for (let i = 0; i < seg / 2; i++) for (let j = 0; j < seg; j++) { this.tri(g, rows[i][j], rows[i][j + 1], rows[i + 1][j + 1]); this.tri(g, rows[i][j], rows[i + 1][j + 1], rows[i + 1][j]); }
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
    /** 沿路徑的圓管；r 可以是每個點各自的半徑。 */
    tube(mat, path, r, { xf = ID, seg = 8, col = [1, 1, 1], tile = 2 } = {}) {
        const g = this.group(mat), rows = []; let len = 0;
        path.forEach((p, i) => {
            const t = norm(sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)])), s = norm(cross(t, Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), u = cross(s, t), row = [];
            if (i) len += Math.hypot(...sub(p, path[i - 1]));
            for (let j = 0; j <= seg; j++) { const a = j / seg * Math.PI * 2, n = add(mul(s, Math.cos(a)), mul(u, Math.sin(a))); row.push(this.vert(g, xf, add(p, mul(n, Array.isArray(r) ? r[i] : r)), n, [j / seg, len * tile], col)); }
            rows.push(row);
        });
        for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < seg; j++) { this.tri(g, rows[i][j], rows[i][j + 1], rows[i + 1][j + 1]); this.tri(g, rows[i][j], rows[i + 1][j + 1], rows[i + 1][j]); }
    }
    ring(mat, R, r, { at, rot, scale, xf = ID, col = [1, 1, 1], seg = 24 } = {}) {
        const m = new Xf(at, rot, scale ?? 1, xf), pts = [];
        for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; pts.push([Math.cos(a) * R, 0, Math.sin(a) * R]); }
        this.tube(mat, pts, r, { xf: m, col });
    }
    /** 圓頭的短手短腳。 */
    limb(mat, path, r, opt = {}) { this.tube(mat, path, r, { seg: 14, ...opt }); [0, path.length - 1].forEach((i) => this.ball(mat, [r[i], r[i], r[i]], { at: path[i], seg: 14, ...opt })); }
}

export function glb(file, meshes) {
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
export const wood = () => ({ strip: Math.floor(rnd() * 4), v: rnd() });
export const tint = (lo = 0.86, hi = 0.97) => { const k = range(lo, hi), w = range(0, 0.05); return [k + 0.03, k * 0.94 - w * 0.6, k * 0.85 - w * 1.4]; }; // 比色票再偏橘一點，貼近參考圖
export const lift = (c, k = 0.5) => lerp3(c, [1, 1, 1], k); // 圓角亮邊
export const BOLT = hex(0x8794ad), STEEL = hex(0x6f7f9e), RIM = hex(0xb4c6da), DARK = hex(0x475069), GAP = hex(0x9f633f), BEAM = [0.84, 0.66, 0.54], CORAL = hex(0xfa554f), PURPLE = hex(0x392953), ORANGE = hex(0xffb334);
/** 大螺栓：扁圓頭，朝本地 +Y。 */
export const bolt = (m, at, rot, r = 0.05, xf = ID) => m.lathe('Steel', [[r * 1.12, 0], [r * 1.12, r * 0.25], [r * 0.8, r * 0.62], [0, r * 0.72]], { at, rot, xf, seg: 12, col: BOLT, soft: true });
export const beam = (m, size, o) => m.box('Wood', size, { col: BEAM, edge: lift(BEAM, 0.55), wood: wood(), c: 0.07, seg: 2, ...o });
/** 礦工帽，原點在帽圈；yaw 是頭燈轉到哪個方向（0 = 正前方，正值往右轉）。 */
export const helmet = (name, R, H, col, k, yaw) => {
    const h = new Mesh(name), hi = lift(col, 0.35), lampAt = new Xf([0, 0, 0], [0, -yaw, 0]);
    h.lathe('Paint', [[R * 0.98, -0.01], [R * 1.22, -0.05], [R * 1.30, -0.03], [R * 1.30, 0.01], [R * 1.20, 0.035], [R * 1.02, 0.05], [R * 0.95, 0.035]], { seg: 40, col, soft: true });
    h.lathe('Paint', Array.from({ length: 11 }, (_, i) => { const a = i / 10 * Math.PI / 2; return [Math.cos(a) * R, 0.03 + Math.sin(a) * H]; }), { seg: 40, col, soft: true });
    for (const [x, w] of [[0, 0.05], [-0.36, 0.034], [0.36, 0.034]]) h.tube('Paint', Array.from({ length: 17 }, (_, i) => { const a = (0.05 + i / 16 * 0.9) * Math.PI, q = Math.sqrt(1 - x * x); return [x * R, 0.02 + Math.sin(a) * H * q, -Math.cos(a) * R * q]; }), w * k, { col: hi, seg: 10, xf: lampAt });
    h.lathe('Steel', [[0, 0], [0.12 * k, 0], [0.17 * k, 0.07 * k], [0.17 * k, 0.13 * k], [0.135 * k, 0.13 * k]], { at: [0, 0.03 + H * 0.52, -R * 0.86], rot: [-72, 0, 0], xf: lampAt, seg: 22, col: DARK, soft: true });
    h.lathe('LampGlass', [[0.137 * k, 0.12 * k], [0.08 * k, 0.155 * k], [0, 0.165 * k]], { at: [0, 0.03 + H * 0.52, -R * 0.86], rot: [-72, 0, 0], xf: lampAt, seg: 22, soft: true });
    return h;
};
