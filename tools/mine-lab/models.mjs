// 產生礦坑測試場的替代模型，v0.3 明亮 Q 版卡通（正式模型由工作單 2 的 Blender 流程取代）。
// 執行：node tools/mine-lab/models.mjs　→　assets/mine/models/*.glb
// 單位公尺、Y 向上、車頭朝本地 -Z、礦車根節點在底盤中心正下方的地面（輪胎最低點 y = 0）。
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { crew } from './crew.mjs';
import { add, beam, BEAM, bolt, CORAL, cross, DARK, dot, field, GAP, glb, helmet, hex, ID, lerp3, lift, Mesh, mul, norm, ORANGE, PURPLE, range, reseed, RIM, rnd, smooth, STEEL, sub, tint, wood, Xf } from './mesh.mjs';
import { works } from './works.mjs';

const stats = [];

// ================= 木甲板：木板橫鋪，接縫錯開，縫底是深蜂蜜色 =================
const ROW = 0.92;
function planks(m, w, z, { y = 0, xf = ID, whole = false, tone } = {}) {
    let x = -w / 2, first = true;
    while (x < w / 2 - 0.01) {
        let len = whole ? w : range(3.6, 6.6); if (first && !whole) len *= range(0.45, 1); first = false;
        if (w / 2 - (x + len) < 2) len = w / 2 - x;
        const c = tint(...(tone ?? []));
        m.box('Wood', [len - 0.025, 0.18, ROW - 0.03], { at: [x + len / 2, y - 0.09 - rnd() * 0.008, z], xf, c: 0.03, col: c, edge: lift(c, 0.65), wood: wood() });
        for (const e of [x + 0.2, x + len - 0.2]) bolt(m, [e, y - 0.004, z + range(-0.12, 0.12)], [0, 0, 0], 0.055, xf);
        x += len;
    }
}
/** 橋腳：兩根斜柱加 X 形斜撐。 */
function trestle(m, w, h, xf) {
    const T = { xf, col: mul(BEAM, 0.86), edge: BEAM, c: 0.05, seg: 1 };
    for (const s of [-1, 1]) beam(m, [0.42, h, 0.42], { at: [s * (w / 2 - 0.5), -h / 2 - 0.3, 0], ...T });
    beam(m, [w, 0.42, 0.46], { at: [0, -0.42, 0], ...T });
    for (let y = -1.2; y > -h + 3; y -= 4.2) { const l = Math.hypot(w - 1, 3.6), a = Math.atan2(3.6, w - 1) * 180 / Math.PI; for (const s of [-1, 1]) beam(m, [l, 0.3, 0.2], { at: [0, y - 1.8, s * 0.2], rot: [0, 0, s * a], ...T }); beam(m, [w - 0.6, 0.3, 0.3], { at: [0, y - 3.8, 0], ...T }); }
}
/** 甲板上緣在 y = 0，原點在中心。 */
function deck(name, w, l, { legs = [], tone } = {}) {
    const m = new Mesh(name), n = Math.round(l / ROW), k = l / n / ROW, xf = new Xf([0, 0, 0], [0, 0, 0], [1, 1, k]);
    for (let i = 0; i < n; i++) planks(m, w, -l / 2 / k + ROW * (i + 0.5), { xf, tone });
    m.box('Paint', [w - 0.06, 0.05, l - 0.06], { at: [0, -0.10, 0], col: GAP, c: 0.005 });
    for (const x of [-w / 2 + 0.6, 0, w / 2 - 0.6]) beam(m, [0.4, 0.42, l - 0.05], { at: [x, -0.40, 0], col: mul(BEAM, 0.86) });
    for (const z of [-l / 2 + 0.2, l / 2 - 0.2]) beam(m, [w - 0.1, 0.4, 0.36], { at: [0, -0.40, z], col: mul(BEAM, 0.9) });
    for (const z of legs) trestle(m, w, 16, new Xf([0, -0.4, z]));
    return m;
}
function bridge() { // 安全橋：薄荷綠邊
    const m = deck('Bridge', 6.4, BRIDGE, { tone: [0.93, 1] });
    for (const x of [-3.06, 3.06]) m.box('Paint', [0.2, 0.09, BRIDGE], { at: [x, 0.035, 0], col: hex(0x65f6b5), c: 0.03, seg: 2 });
    return m;
}
reseed(7);
const RAMP = Math.hypot(8, 1.2), BRIDGE = Math.hypot(3, 0.8);
{
    // 遠景彎橋：從測試道盡頭繞上去，接到礦洞入口。只有外觀
    const far = new Mesh('FarBridge'), P = [[0, 0.4, -54.3], [-5, 0.9, -74], [15, 1.8, -86], [3, 3.2, -104]], W = 9;
    const at = (t) => P.reduce((s, p, i) => add(s, mul(p, [1, 3, 3, 1][i] * t ** i * (1 - t) ** (3 - i))), [0, 0, 0]), pts = []; let last = at(0), run = 0, next = ROW / 2, post = 0, leg = 3;
    const frame = (t) => { const a = at(Math.max(0, t - 0.004)), b = at(Math.min(1, t + 0.004)), d = sub(b, a); return new Xf(at(t), [Math.atan2(d[1], Math.hypot(d[0], d[2])) * 180 / Math.PI, Math.atan2(-d[0], -d[2]) * 180 / Math.PI, 0]); };
    for (let i = 1; i <= 3000; i++) {
        const t = i / 3000, p = at(t); run += Math.hypot(...sub(p, last)); last = p;
        if (run >= next) { planks(far, W, 0, { xf: frame(t), whole: true }); next += ROW; }
        if (run >= post) { pts.push(frame(t)); post += 3.4; }
        if (run >= leg) { trestle(far, W, 20, new Xf([0, 0, 0], [0, 0, 0], 1, frame(t))); leg += 7; }
    }
    pts.forEach((f, i) => { for (const x of [-W / 2 + 0.1, W / 2 - 0.1]) {
        beam(far, [0.34, 1.25, 0.34], { at: [x, 0.5, 0], xf: f, seg: 1 });
        if (i) { const a = pts[i - 1].p([x, 0.86, 0]), b = f.p([x, 0.86, 0]), d = sub(b, a), flat = Math.hypot(d[0], d[2]); beam(far, [0.16, 0.26, Math.hypot(flat, d[1])], { at: mul(add(a, b), 0.5), rot: [Math.atan2(d[1], flat) * 180 / Math.PI, Math.atan2(-d[0], -d[2]) * 180 / Math.PI, 0], seg: 1 }); }
    } });
    // 礦洞入口
    const gate = new Mesh('TunnelGate');
    gate.lathe('Paint', [[0, 5], [4.6, 5], [4.6, 0]], { at: [0, 1.6, 0], rot: [-90, 0, 0], col: hex(0x1c1f3d), seg: 28 });
    for (const s of [-1, 1]) { beam(gate, [0.9, 7.4, 0.9], { at: [s * 4.7, 3.4, 0.3], rot: [0, 0, s * 3], c: 0.1 }); beam(gate, [0.5, 3, 0.5], { at: [s * 3.9, 6.0, 0.35], rot: [0, 0, s * -45] }); gate.box('Steel', [1.1, 0.8, 0.1], { at: [s * 4.55, 7.0, 0.82], col: STEEL, edge: RIM, c: 0.04 }); gate.lathe('LampGlass', [[0.05, -0.4], [0.32, -0.3], [0.36, 0.1], [0.05, 0.3]], { at: [s * 3.2, 5.2, 0.6], seg: 14, soft: true }); }
    beam(gate, [11.4, 1, 1], { at: [0, 7.1, 0.3], rot: [0, 0, -1.6], c: 0.1 });
    stats.push(...glb('Track', [deck('DeckStart', 20.2, 24, { legs: [-10, -2, 6] }), deck('DeckRamp', 20.2, RAMP), deck('DeckTop', 20.2, 8, { legs: [-3.4] }), deck('DeckLanding', 20.2, 17, { legs: [7.8, 0, -7.8] }), bridge(), far, gate]));
}

// ================= 道具 =================
const LOW = []; // 岩石的低面數版本，放進 Duo.glb
{
    reseed(11);
    const list = [], M = (n) => { const m = new Mesh(n); list.push(m); return m; };
    let m = M('FencePost');
    beam(m, [0.34, 1.2, 0.34], { at: [0, 0.6, 0] }); beam(m, [0.44, 0.14, 0.44], { at: [0, 1.2, 0], c: 0.05 });
    m = M('RailBoard'); // 4 m 長的雙層護欄板，場景依間距縮放
    beam(m, [0.16, 0.26, 4.1], { at: [0, 0.92, 0] }); beam(m, [0.13, 0.2, 4.1], { at: [0, 0.48, 0], col: mul(BEAM, 0.92) });
    m = M('Lantern'); // 原點在掛鉤
    m.ring('Steel', 0.09, 0.022, { at: [0, -0.08, 0], rot: [90, 0, 0], col: DARK, seg: 14 });
    m.lathe('Steel', [[0.30, -0.34], [0.30, -0.28], [0.16, -0.16], [0, -0.13]], { seg: 18, col: DARK, soft: true });
    m.lathe('LampGlass', [[0.04, -0.80], [0.20, -0.78], [0.235, -0.56], [0.20, -0.34], [0.04, -0.32]], { seg: 18, soft: true });
    m.lathe('Steel', [[0, -0.92], [0.24, -0.92], [0.27, -0.86], [0.24, -0.78], [0, -0.78]], { seg: 18, col: DARK });
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.785; m.tube('Steel', [[Math.cos(a) * 0.235, -0.82, Math.sin(a) * 0.235], [Math.cos(a) * 0.26, -0.56, Math.sin(a) * 0.26], [Math.cos(a) * 0.235, -0.31, Math.sin(a) * 0.235]], 0.022, { seg: 8, col: DARK }); }
    m = M('SupportFrame'); // 礦坑支架：粗木料略歪，接頭用大鋼板
    const plate = (x, y, w, h, tilt) => { for (const s of [-1, 1]) { m.box('Steel', [w, h, 0.07], { at: [x, y, s * 0.43], rot: [0, 0, tilt], col: STEEL, edge: RIM, c: 0.03, seg: 2 }); for (const a of [-1, 1]) for (const b of [-1, 1]) bolt(m, [x + a * w * 0.34, y + b * h * 0.32, s * 0.465], [s * 90, 0, 0], 0.075); } };
    for (const s of [-1, 1]) {
        beam(m, [0.78, 8.4, 0.78], { at: [s * 9.62, 3.5, 0], rot: [0, 0, s * 1.6], c: 0.1 });
        beam(m, [0.46, 3.4, 0.46], { at: [s * 8.4, 6.05, 0], rot: [0, 0, s * -45], c: 0.07 });
        plate(s * 9.5, 7.25, 1.15, 0.95, s * 2); plate(s * 9.62, 0.55, 0.98, 0.42, 0);
        beam(m, [1.5, 0.2, 0.2], { at: [s * 8.8, 4.62, 0], c: 0.05 }); beam(m, [0.95, 0.15, 0.15], { at: [s * 8.95, 4.3, 0], rot: [0, 0, s * -40], c: 0.04 });
    }
    beam(m, [21.6, 0.82, 0.82], { at: [0, 7.45, 0], rot: [0, 0, 0.9], c: 0.1 });
    m = M('Crate1m'); // 1 m 比例方塊
    m.box('Wood', [0.88, 0.88, 0.88], { at: [0, 0.5, 0], col: [0.97, 0.88, 0.78], wood: wood(), c: 0.02 });
    for (const a of [-1, 1]) for (const b of [-1, 1]) { beam(m, [0.17, 0.17, 1], { at: [a * 0.415, 0.5 + b * 0.415, 0], c: 0.04 }); beam(m, [1, 0.17, 0.17], { at: [0, 0.5 + a * 0.415, b * 0.415], c: 0.04 }); beam(m, [0.17, 1, 0.17], { at: [a * 0.415, 0.5, b * 0.415], c: 0.04 }); }
    for (const s of [-1, 1]) { beam(m, [0.95, 0.15, 0.06], { at: [0, 0.5, s * 0.46], rot: [0, 0, 45], c: 0.02 }); beam(m, [0.06, 0.15, 0.95], { at: [s * 0.46, 0.5, 0], rot: [45, 0, 0], c: 0.02 }); }
    m = M('Pole2m'); // 2 m 標尺：每 0.5 m 換色，拿來量影長
    m.lathe('Steel', [[0.3, 0], [0.3, 0.04], [0.07, 0.09]], { seg: 20, col: STEEL });
    for (let i = 0; i < 4; i++) m.lathe('Paint', [[0.07, i * 0.5], [0.07, (i + 1) * 0.5]], { seg: 16, col: i % 2 ? hex(0xfff5e6) : CORAL });
    m.ball('Paint', [0.07, 0.04, 0.07], { at: [0, 1.96, 0], seg: 14, col: hex(0xfff5e6) });
    m = M('ArrowSign'); // 往右走安全橋的箭頭牌
    beam(m, [0.26, 2.3, 0.2], { at: [0, 1.15, 0] });
    m.box('Paint', [2.0, 1.25, 0.16], { at: [0, 2.0, 0.17], rot: [0, 0, 2], col: ORANGE, edge: hex(0xffdf9c), c: 0.06, seg: 2 });
    for (let i = 0; i < 2; i++) for (const s of [-1, 1]) m.box('Paint', [0.66, 0.24, 0.05], { at: [-0.38 + i * 0.72, 2.0 + s * 0.19, 0.27], rot: [0, 0, s * -48], col: hex(0x3d2a3c), c: 0.02 });
    for (const x of [-0.86, 0.86]) for (const y of [-0.48, 0.48]) bolt(m, [x, 2.0 + y, 0.25], [90, 0, 0], 0.05);
    /** 深紫底、珊瑚紅斜紋的警示條，朝本地 +Y 的平面 w x d。 */
    const stripes = (w, d, h, o) => { const f = new Xf(o.at, o.rot); m.box('Paint', [w, h, d], { xf: f, col: PURPLE, edge: lift(PURPLE, 0.2), c: Math.min(0.05, h * 0.45), seg: 2 }); const n = Math.round(w / 0.9), p = w / n; for (let i = 0; i < n; i++) { const x = -w / 2 + p * (i + 0.3), y = h / 2 + 0.004, e = d * 0.42; m.poly('Paint', f, [[x, y, e], [x + p * 0.45, y, e], [x + p * 0.45 + d * 0.42, y, -e], [x + d * 0.42, y, -e]].map((v) => [Math.max(-w / 2 + 0.03, Math.min(w / 2 - 0.03, v[0])), v[1], v[2]]), [[0, 1, 0]], [[0, 0], [1, 0], [1, 1], [0, 1]], CORAL); } };
    m = M('GapEdge'); stripes(13.8, 0.5, 0.06, {});
    m = M('GuideStake');
    beam(m, [0.2, 0.8, 0.2], { at: [0, 0.4, 0], c: 0.05 }); m.lathe('GuideGlow', [[0.03, 0.78], [0.15, 0.84], [0.17, 0.98], [0.11, 1.10], [0.0, 1.14]], { seg: 16, soft: true });
    m = M('CheckRing'); // 存點亮圈與打勾
    m.lathe('GuideGlow', [[2.2, 0], [2.16, 0.035], [1.76, 0.035], [1.72, 0]], { seg: 48, soft: true });
    m.box('GuideGlow', [0.62, 0.03, 0.24], { at: [-0.38, 0.015, 0.18], rot: [0, -45, 0], c: 0.014 }); m.box('GuideGlow', [1.35, 0.03, 0.24], { at: [0.26, 0.015, -0.06], rot: [0, 48, 0], c: 0.014 });
    m = M('Barrier');
    for (const x of [-4, 0, 4]) { beam(m, [0.46, 1.5, 0.46], { at: [x, 0.75, 0] }); beam(m, [0.28, 1.8, 0.28], { at: [x, 0.6, -0.65], rot: [40, 0, 0] }); }
    stripes(9.6, 0.62, 0.2, { at: [0, 1.12, 0.3], rot: [90, 0, 0] });
    m = M('Crystal'); // 飽滿水晶簇：少而大
    [[0, 0, 2.3, 0.42, 0, 4], [0.55, 0.2, 1.45, 0.33, 24, 40], [-0.5, 0.25, 1.65, 0.32, 20, 200], [0.15, -0.5, 1.2, 0.28, 26, 285], [-0.35, -0.42, 0.85, 0.22, 34, 235], [0.6, -0.35, 0.75, 0.2, 38, 330]].forEach(([x, z, h, r, lean, dir]) => {
        const q = dir * Math.PI / 180, xf = new Xf([x, -0.15, z], [Math.sin(-q) * -lean, 0, -Math.cos(q) * lean]), top = h * 0.70, lo = hex(0x1fa3d0), mid = hex(0x5fe6f0), hi = hex(0xd8fffb);
        const at = (k, y, rr) => [Math.cos(k * Math.PI / 3) * rr, y, Math.sin(k * Math.PI / 3) * rr], g = m.group('Crystal');
        for (let j = 0; j < 6; j++) {
            const n = norm(add(at(j, 0, 1), at(j + 1, 0, 1))), up = norm([n[0], 0.7, n[2]]), k = [1, 0.80, 0.92, 0.72, 0.86, 0.95][j], quad = (pts, nn, cs) => { const id = pts.map((p, i) => m.vert(g, xf, p, nn, [0, 0], mul(cs[i], k))); m.tri(g, id[0], id[1], id[2]); if (id[3] !== undefined) m.tri(g, id[0], id[2], id[3]); };
            quad([at(j, 0, r * 0.82), at(j + 1, 0, r * 0.82), at(j + 1, top, r), at(j, top, r)], n, [lo, lo, mid, mid]);
            quad([at(j, top, r), at(j + 1, top, r), [0, h, 0]], up, [mid, mid, hi]);
        }
    });
    // 岩石：一顆球被十幾個平面削過，稜線修圓。每一面各給一個深淺，形成大塊亮暗
    const ico = (depth) => {
        const t = (1 + Math.sqrt(5)) / 2; let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
        let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
        for (let d = 0; d < depth; d++) { const memo = new Map(), mid = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; if (!memo.has(k)) { memo.set(k, v.length); v.push(norm(add(v[a], v[b]))); } return memo.get(k); }; f = f.flatMap(([a, b, c]) => { const x = mid(a, b), y = mid(b, c), z = mid(c, a); return [[a, x, z], [b, y, x], [c, z, y], [x, y, z]]; }); }
        return { v, f };
    };
    const { v: DIR, f: FACE } = ico(4), COARSE = ico(3).f, SHADE = hex(0x2b6689), TEAL = hex(0x359a9e), CAP = hex(0x58c4bb);
    for (const [name, s0] of [['RockA', 301], ['RockB', 77], ['RockC', 913]]) {
        m = M(name); reseed(s0);
        const cuts = Array.from({ length: 22 }, (_, i) => { const y = i < 14 ? range(-0.28, 0.34) : range(0.45, 0.95) * (i % 3 ? 1 : -1), a = i * 2.399963 + range(-0.4, 0.4), q = Math.sqrt(1 - y * y); return { n: [Math.cos(a) * q, y, Math.sin(a) * q], h: range(0.66, 0.94), t: rnd() }; });
        const P = [], C = [];
        for (const d of DIR) {
            const R = cuts.map((c) => { const k = dot(d, c.n); return k > 0.05 ? c.h / k : 9; }), lo = Math.min(...R), K = 0.022; let w = 0, t = 0, r = 0;
            R.forEach((v, i) => { const e = Math.exp(-(v - lo) / K); w += e; r += v * e; t += cuts[i].t * Math.exp(-(v - lo) / 0.012); });
            const sharp = R.reduce((q, v) => q + Math.exp(-(v - lo) / 0.012), 0), p = mul(d, Math.min(1.12, r / w - 0.03 * (w - 1))), k = t / sharp;
            P.push(p); C.push(lerp3(lerp3(SHADE, TEAL, smooth(0.05, 0.9, k)), CAP, smooth(0.45, 0.95, p[1]) * 0.55 + (k > 0.8 ? 0.18 : 0)));
        }
        const N = P.map(() => [0, 0, 0]);
        for (const t of FACE) { const n = cross(sub(P[t[1]], P[t[0]]), sub(P[t[2]], P[t[0]])); t.forEach((i) => { N[i] = add(N[i], n); }); }
        const skin = (m, tris, count) => {
            const g = m.group('Rock'), put = (i, u) => m.vert(g, ID, P[i], norm(N[i]), [u * 3, P[i][1] * 1.2], C[i]), turn = (i) => Math.atan2(P[i][2], P[i][0]) / Math.PI, ids = P.slice(0, count).map((_, i) => put(i, turn(i)));
            for (const t of tris) { // 貼圖接縫跨過的面，另一側的點要多轉一圈
                const u = t.map(turn), seam = Math.max(...u) - Math.min(...u) >= 3 / Math.PI;
                m.tri(g, ...t.map((i, k) => (seam && u[k] < 0 ? put(i, u[k] + 2) : ids[i])));
            }
        };
        skin(m, FACE, P.length);
        const low = new Mesh(name + '_Low'); skin(low, COARSE, 642); LOW.push(low); // 遊戲場景用：面數剩四分之一，法線與顏色沿用細的那顆，每盞礦燈都要重畫一次岩壁，所以差很多
    }
    m = M('Puff'); m.blob('Puff', [[0, 0, 0, 0.17], [0.15, 0.01, 0.03, 0.12], [-0.14, 0.02, 0.05, 0.13], [0.03, 0.13, -0.02, 0.13], [0.02, 0.0, -0.15, 0.115], [-0.05, 0.01, 0.16, 0.12]].map(([x, y, z, r]) => ({ at: [x, y, z], r: [r, r, r], col: [1, 1, 1] })), { k: 0.045, seg: 40 });
    m = M('Shaft'); // 光束：單位寬、單位長的十字雙面片，頂端在原點往 -Y
    for (const a of [0, 60, 120]) for (const s of [1, -1]) m.poly('Shaft', new Xf([0, 0, 0], [0, a, 0]), [[-0.5, 0, 0], [0.5, 0, 0], [0.5, -1, 0], [-0.5, -1, 0]], [[0, 0, s]], [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1]);
    stats.push(...glb('Props', list));
}

// ================= 礦車：整台單色烤漆（顏色由材質決定）、寬鋼件、短胖粗胎 =================
const WHEEL = { x: 0.88, z: 0.74, r: 0.38 };
{
    reseed(21);
    const b = new Mesh('CartBody'), C = [0.88, 0.88, 0.88], E = [1, 1, 1], paint = (size, o) => b.box('CartPaint', size, { col: C, edge: E, c: 0.04, seg: 2, ...o });
    const Y0 = 0.42, Y1 = 1.20, X0 = 0.56, X1 = 0.84, Z0 = 0.74, Z1 = 0.99, H = Y1 - Y0, sx = Math.atan((X1 - X0) / H) * 180 / Math.PI, sz = Math.atan((Z1 - Z0) / H) * 180 / Math.PI;
    for (const s of [-1, 1]) { // 四面外張的車斗
        const lx = H / Math.cos(sx * Math.PI / 180), lz = H / Math.cos(sz * Math.PI / 180);
        paint([0.09, lx, 2 * Z0], { at: [s * (X0 + X1) / 2, (Y0 + Y1) / 2, 0], rot: [0, 0, -s * sx], warp: (p) => [p[0], p[1], p[2] * (1 + (Z1 / Z0 - 1) * (p[1] / lx + 0.5))] });
        paint([2 * X0, lz, 0.09], { at: [0, (Y0 + Y1) / 2, s * (Z0 + Z1) / 2], rot: [s * sz, 0, 0], warp: (p) => [p[0] * (1 + (X1 / X0 - 1) * (p[1] / lz + 0.5)), p[1], p[2]] });
        paint([0.18, 0.17, 2 * Z1 + 0.18], { at: [s * X1, Y1, 0], c: 0.055 }); paint([2 * X1 + 0.18, 0.17, 0.18], { at: [0, Y1, s * Z1], c: 0.055 });
        paint([0.13, 0.13, 2 * Z0 + 0.12], { at: [s * X0, Y0, 0] }); paint([2 * X0 + 0.12, 0.13, 0.13], { at: [0, Y0, s * Z0] });
        for (const t of [-1, 1]) b.tube('CartPaint', [[s * X0, Y0, t * Z0], [s * X1, Y1, t * Z1]], 0.07, { seg: 10, col: C });
        for (const x of [-0.70, 0.70]) bolt(b, [x, Y1, s * (Z1 + 0.09)], [s * 90, 0, 0], 0.052);
        for (const x of [-0.44, 0.44]) bolt(b, [x, 0.60, s * (Z0 + 0.105)], [s * (90 + sz) * 1, 0, 0], 0.052);
        for (const z of [-0.72, 0, 0.72]) bolt(b, [s * (X1 + 0.09), Y1, z], [0, 0, -s * 90], 0.052);
        for (const z of [0]) bolt(b, [s * (X0 + 0.115), 0.62, z], [0, 0, -s * (90 + sx)], 0.052);
    }
    b.box('Paint', [2 * X0, 0.08, 2 * Z0], { at: [0, 0.45, 0], col: hex(0x6b4a45) });
    b.box('Steel', [0.62, 0.16, 1.7], { at: [0, 0.35, 0], col: DARK, edge: STEEL });
    for (const z of [-WHEEL.z, WHEEL.z]) b.lathe('Steel', [[0.055, -0.84], [0.055, 0.84]], { at: [0, WHEEL.r, z], rot: [0, 0, 90], seg: 12, col: STEEL });
    // 車尾拖鉤
    b.box('Steel', [0.34, 0.2, 0.09], { at: [0, 0.60, 0.86], rot: [sz, 0, 0], col: STEEL, edge: RIM, seg: 2 });
    for (const x of [-0.11, 0.11]) bolt(b, [x, 0.62, 0.915], [90 + sz, 0, 0], 0.035);
    b.box('Steel', [0.1, 0.2, 0.1], { at: [0, 0.53, 0.95], col: STEEL, edge: RIM }); b.ring('Steel', 0.095, 0.032, { at: [0, 0.40, 0.98], rot: [90, 0, 0], seg: 20, col: RIM });
    // 頭燈、煞車燈座
    b.lathe('Steel', [[0, 0], [0.12, 0], [0.19, 0.10], [0.19, 0.16], [0.15, 0.16]], { at: [0, 0.86, -0.90], rot: [-90 , 0, 0], seg: 20, col: STEEL, soft: true });
    b.lathe('LampGlass', [[0.15, 0.15], [0.09, 0.19], [0, 0.205]], { at: [0, 0.86, -0.90], rot: [-90, 0, 0], seg: 20, soft: true });
    const lz = Z0 + (0.88 - Y0) * (Z1 - Z0) / H + 0.045, lamp = new Mesh('BrakeLamp');
    for (const x of [-0.46, 0.46]) { b.lathe('Steel', [[0, -0.02], [0.145, -0.02], [0.145, 0.045], [0.115, 0.06]], { at: [x, 0.88, lz], rot: [90 + sz, 0, 0], seg: 20, col: DARK }); lamp.lathe('BrakeOff', [[0.118, 0.045], [0.09, 0.09], [0, 0.11]], { at: [x, 0.88, lz], rot: [90 + sz, 0, 0], seg: 20, soft: true }); }

    const w = new Mesh('Wheel'), side = new Xf([0, 0, 0], [0, 0, 90]), TIRE = hex(0x3a3a46), TREAD = hex(0x4c4c5a); // 軸向 X
    w.lathe('Rubber', [[0.19, -0.13], [0.21, -0.155], [0.31, -0.155], [0.35, -0.11], [0.35, 0.11], [0.31, 0.155], [0.21, 0.155], [0.19, 0.13]], { xf: side, seg: 28, col: TIRE });
    for (let i = 0; i < 11; i++) for (const s of [-1, 1]) { const a = (i + (s > 0 ? 0.5 : 0)) / 11 * 360, r = a * Math.PI / 180; w.box('Rubber', [0.145, 0.07, 0.15], { at: [s * 0.078, Math.cos(r) * 0.343, Math.sin(r) * 0.343], rot: [a, 0, 0], col: TREAD, edge: lift(TREAD, 0.18), c: 0.018 }); }
    w.lathe('Steel', [[0, -0.15], [0.07, -0.15], [0.09, -0.12], [0.20, -0.125], [0.205, 0], [0.20, 0.125], [0.09, 0.12], [0.07, 0.15], [0, 0.15]], { xf: side, seg: 22, col: hex(0xd8953a) });
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { const r = i / 5 * Math.PI * 2; bolt(w, [s * 0.12, Math.cos(r) * 0.145, Math.sin(r) * 0.145], [0, 0, -s * 90], 0.026); }

    const glove = (name, s) => { // 收起的彈簧拳套，原點在掛點
        const g = new Mesh(name), RED = hex(0xee3a34), x = s * 0.13;
        g.box('Steel', [0.16, 0.24, 0.22], { at: [s * 0.04, 0, 0.40], col: STEEL, edge: RIM, seg: 2 });
        for (let i = 0; i < 5; i++) g.ring('Steel', 0.095, 0.026, { at: [x, 0, 0.27 - i * 0.062], rot: [90, 0, 0], seg: 18, col: RIM });
        g.lathe('Glove', [[0.10, 0], [0.13, 0.015], [0.13, 0.075], [0.10, 0.09]], { at: [x, 0, -0.01], rot: [-90, 0, 0], seg: 20, col: mul(RED, 0.82), soft: true });
        g.blob('Glove', [[0, 0, -0.27, 0.165, 0.165, 0.17], [-0.08, 0.05, -0.37, 0.075, 0.09, 0.09], [0.03, 0.06, -0.39, 0.075, 0.09, 0.09], [0.10, 0.04, -0.35, 0.065, 0.085, 0.09], [-s * 0.10, 0.11, -0.22, 0.07, 0.065, 0.11]].map(([a, c, d, ...r]) => ({ at: [x + a, c, d], r, col: RED })), { k: 0.035, seg: 36 });
        return g;
    };
    stats.push(...glb('MineCart', [b, lamp, w, glove('Glove_L', -1), glove('Glove_R', 1)]));
}

// ================= 倉鼠與鴨子：約兩頭身，頭與臉頰一體成形 =================
{
    const HONEY = hex(0xd68c44), CREAM = hex(0xffe4bd), PINK = hex(0xf49a8e), BLACK = hex(0x2a1c22), WHITE = [1, 1, 1], HAT = hex(0xffc21c);
    const E = (at, r, col, rot) => ({ at, r, col, rot });

    // ---- 倉鼠 ----
    const body = new Mesh('HamsterBody'); // 原點在座位
    body.blob('Fur', [E([0, 0.32, 0], [0.54, 0.46, 0.48], HONEY), E([0, 0.24, -0.20], [0.36, 0.36, 0.32], CREAM), E([-0.36, 0.46, -0.02], [0.22, 0.18, 0.22], HONEY), E([0.36, 0.46, -0.02], [0.22, 0.18, 0.22], HONEY)], { k: 0.12 });
    for (const s of [-1, 1]) { body.limb('Fur', [[s * 0.46, 0.46, -0.04], [s * 0.64, 0.54, -0.12], [s * 0.78, 0.54, -0.18]], [0.15, 0.135, 0.12], { col: HONEY }); body.ball('Fur', [0.135, 0.12, 0.145], { at: [s * 0.83, 0.52, -0.19], col: lerp3(HONEY, CREAM, 0.25), seg: 18 }); }
    const head = new Mesh('HamsterHead'); // 原點在脖子
    const hp = [E([0, 0.34, 0], [0.60, 0.48, 0.54], HONEY), E([-0.34, 0.20, -0.16], [0.33, 0.27, 0.36], CREAM), E([0.34, 0.20, -0.16], [0.33, 0.27, 0.36], CREAM), E([0, 0.24, -0.46], [0.20, 0.15, 0.14], CREAM),
        E([-0.60, 0.26, 0.04], [0.13, 0.07, 0.10], CREAM, [0, 0, 24]), E([0.60, 0.26, 0.04], [0.13, 0.07, 0.10], CREAM, [0, 0, -24]), E([-0.56, 0.14, 0.02], [0.12, 0.06, 0.09], CREAM, [0, 0, 40]), E([0.56, 0.14, 0.02], [0.12, 0.06, 0.09], CREAM, [0, 0, -40])], hk = 0.09, hf = field(hp, hk);
    head.blob('Fur', hp, { k: hk, seg: 88, paint: (p, c) => {
        const x = Math.abs(p[0]), side = smooth(0.025, -0.025, p[1] - Math.min(0.33, (x - 0.33) * 1.25)), front = smooth(0.02, -0.03, p[1] - (0.44 - 1.1 * x)) * smooth(-0.25, -0.33, p[2]);
        let o = lerp3(HONEY, CREAM, Math.max(side, front)); if (p[2] < -0.2) o = lerp3(o, PINK, smooth(0.13, 0.08, Math.hypot(x - 0.42, p[1] - 0.24)) * 0.75);
        return o;
    } });
    for (const s of [-1, 1]) {
        head.ball('Fur', [0.20, 0.21, 0.10], { at: [s * 0.50, 0.70, 0.04], rot: [0, s * -14, s * -30], col: mul(HONEY, 0.94), seg: 24 });
        head.ball('Fur', [0.135, 0.145, 0.05], { at: [s * 0.497, 0.70, -0.045], rot: [0, s * -14, s * -30], col: PINK, seg: 20 });
        head.box('Gloss', [0.055, 0.085, 0.03], { at: [s * 0.03, 0.155, hf.front(0, 0.17) - 0.005], col: WHITE, c: 0.013, seg: 2 });
    }
    head.ball('Gloss', [0.062, 0.045, 0.045], { at: [0, 0.315, hf.front(0, 0.315) - 0.005], col: hex(0xe0675f), seg: 16 });
    const EYE = 0.40; // 眼睛節點的高度（場景裡 Eyes 放在 y = 0.40）
    const he = new Mesh('HamsterEyes'), ez = hf.front(0.23, EYE);
    for (const s of [-1, 1]) { he.ball('Gloss', [0.088, 0.115, 0.05], { at: [s * 0.23, 0, ez], rot: [0, s * -24, 0], col: BLACK, seg: 20 }); he.ball('Gloss', [0.032, 0.036, 0.02], { at: [s * 0.23 - 0.025, 0.045, ez - 0.045], col: WHITE, seg: 10 }); he.ball('Gloss', [0.014, 0.016, 0.01], { at: [s * 0.23 + 0.03, -0.04, ez - 0.044], col: WHITE, seg: 8 }); }
    stats.push(...glb('Hamster', [body, head, he, helmet('HamsterHat', 0.42, 0.36, HAT, 1, 112)]));

    // ---- 鴨子 ----
    const YOLK = hex(0xffd53a), LIGHT = hex(0xffe680), ORG = hex(0xff8f24), RED = hex(0xe5332e);
    const db = new Mesh('DuckBody');
    db.blob('Fur', [E([0, 0.32, 0.02], [0.52, 0.44, 0.50], YOLK), E([0, 0.26, -0.22], [0.36, 0.34, 0.30], LIGHT), E([0, 0.58, 0.50], [0.15, 0.09, 0.20], YOLK, [-42, 0, 0]), E([0, 0.56, 0], [0.32, 0.26, 0.32], YOLK)], { k: 0.12 });
    for (const s of [-1, 1]) db.blob('Fur', [E([s * 0.56, 0.50, 0], [0.14, 0.22, 0.24], YOLK, [0, 0, s * 38]), E([s * 0.74, 0.62, -0.10], [0.13, 0.075, 0.08], YOLK, [0, 0, s * 34]), E([s * 0.78, 0.56, 0.03], [0.15, 0.075, 0.08], YOLK, [0, 0, s * 18]), E([s * 0.74, 0.50, 0.15], [0.13, 0.07, 0.08], YOLK, [0, 0, s * 6])], { k: 0.06, seg: 40 });
    db.ring('Cloth', 0.33, 0.115, { at: [0, 0.66, -0.01], rot: [7, 0, 0], scale: [1.05, 0.92, 1.05], col: RED, seg: 36 });
    const dh = new Mesh('DuckHead');
    const dp = [E([0, 0.34, 0], [0.47, 0.43, 0.45], YOLK), E([-0.22, 0.24, -0.20], [0.24, 0.20, 0.22], YOLK), E([0.22, 0.24, -0.20], [0.24, 0.20, 0.22], YOLK)], df = field(dp, 0.09);
    dh.blob('Fur', dp, { k: 0.09, seg: 72, paint: (p, c) => (p[2] < -0.1 ? lerp3(c, hex(0xffa45a), smooth(0.11, 0.06, Math.hypot(Math.abs(p[0]) - 0.32, p[1] - 0.21)) * 0.7) : c) });
    const bz = df.front(0, 0.24);
    dh.blob('Paint', [E([0, 0.255, bz - 0.06], [0.22, 0.065, 0.20], ORG, [-6, 0, 0]), E([0, 0.30, bz - 0.02], [0.13, 0.07, 0.12], ORG)], { k: 0.06, seg: 36 }); dh.ball('Paint', [0.17, 0.045, 0.15], { at: [0, 0.185, bz - 0.04], rot: [9, 0, 0], col: mul(ORG, 0.82), seg: 20 });
    const de = new Mesh('DuckEyes'), dz = df.front(0.19, EYE);
    for (const s of [-1, 1]) { de.ball('Gloss', [0.098, 0.115, 0.05], { at: [s * 0.19, 0, dz], rot: [0, s * -22, 0], col: WHITE, seg: 20 }); de.ball('Gloss', [0.05, 0.062, 0.03], { at: [s * 0.18, 0, dz - 0.04], rot: [0, s * -22, 0], col: BLACK, seg: 16 }); de.ball('Gloss', [0.017, 0.019, 0.012], { at: [s * 0.18 - 0.015, 0.025, dz - 0.068], col: WHITE, seg: 8 }); }
    const tail = new Mesh('DuckScarfTail'); // 原點在圍巾結，往 +Z 飄；兩條布帶，末端加寬
    for (const [x, a, l] of [[-0.05, -16, 0.85], [0.07, 14, 0.62]]) { const f = new Xf([x, 0, 0], [16, a, 0]), n = 7; for (let i = 0; i < n; i++) tail.box('Cloth', [0.15 + i * 0.022, 0.05, l / n + 0.05], { at: [0, Math.sin(i * 0.95) * 0.05, l / n * (i + 0.5)], rot: [Math.cos(i * 0.95) * -20, 0, 0], xf: f, col: RED, c: 0.022, seg: 2 }); }
    tail.ball('Cloth', [0.13, 0.11, 0.12], { col: mul(RED, 0.9), seg: 18 });
    stats.push(...glb('Duck', [db, dh, de, helmet('DuckHat', 0.35, 0.30, hex(0xffa81e), 0.85, 18), tail]));
}

// ================= 雙人互動：可伸縮的彈簧拳套、車鉤、撞擊星星 =================
{
    reseed(77);
    const RED = hex(0xee3a34), HOOK = hex(0xffb334), list = [], M = (n) => { const m = new Mesh(n); list.push(m); return m; };
    M('PunchMount').box('Steel', [0.16, 0.24, 0.22], { col: STEEL, edge: RIM, seg: 2 }); // 固定在車側的座
    const coil = (m, R, r, turns, col, axis) => m.tube('Steel', Array.from({ length: turns * 14 + 1 }, (_, i) => { const a = i / 14 * Math.PI * 2, t = i / (turns * 14); return axis === 'x' ? [t, Math.cos(a) * R, Math.sin(a) * R] : [Math.cos(a) * R, Math.sin(a) * R, -t]; }), r, { seg: 7, col });
    coil(M('PunchSpring'), 0.10, 0.026, 9, RIM, 'z'); // 往 -Z 長 1 m，由程式拉伸
    for (const [name, s] of [['PunchFist_L', -1], ['PunchFist_R', 1]]) { // 原點在護腕底，拳頭朝 -Z
        const g = M(name);
        g.lathe('Glove', [[0.10, 0], [0.13, 0.015], [0.13, 0.075], [0.10, 0.09]], { rot: [-90, 0, 0], seg: 20, col: mul(RED, 0.82), soft: true });
        g.blob('Glove', [[0, 0, -0.26, 0.165, 0.165, 0.17], [-0.08, 0.05, -0.36, 0.075, 0.09, 0.09], [0.03, 0.06, -0.38, 0.075, 0.09, 0.09], [0.10, 0.04, -0.34, 0.065, 0.085, 0.09], [-s * 0.10, 0.11, -0.21, 0.07, 0.065, 0.11]].map(([a, c, d, ...r]) => ({ at: [a, c, d], r, col: RED })), { k: 0.035, seg: 36 });
    }
    const clamp = M('CouplerClamp'); // 夾在車斗上緣，原點在上緣外側，+X 朝隊友
    clamp.box('Steel', [0.34, 0.07, 0.36], { at: [-0.10, 0.115, 0], col: STEEL, edge: RIM, seg: 2 }); clamp.box('Steel', [0.08, 0.34, 0.36], { at: [0.05, -0.02, 0], col: STEEL, edge: RIM, seg: 2 });
    for (const z of [-0.11, 0.11]) bolt(clamp, [-0.12, 0.15, z], [0, 0, 0], 0.036);
    clamp.lathe('Steel', [[0, 0.08], [0.15, 0.08], [0.15, 0.12], [0.11, 0.14], [0, 0.14]], { rot: [0, 0, -90], seg: 20, col: HOOK });
    const link = M('CouplerSpring'); coil(link, 0.105, 0.034, 5, RIM, 'x'); // 往 +X 長 1 m，由程式拉伸
    link.tube('Steel', [[0, 0, 0], [1, 0, 0]], 0.045, { seg: 10, col: HOOK });
    const star = M('HitStar'); // 漫畫式撞擊星，XY 平面、兩面都看得到
    for (const [R, r, col, lift] of [[1, 0.52, hex(0xffb21f), 0], [0.66, 0.36, [1, 1, 1], 0.03]]) for (const side of [1, -1]) for (let i = 0; i < 20; i++) {
        const P = (k) => { const a = k / 20 * Math.PI * 2, q = k % 2 ? r : R * (k % 4 ? 0.84 : 1); return [Math.cos(a) * q, Math.sin(a) * q, side * lift]; };
        star.poly('Hit', ID, [[0, 0, side * (lift + 0.05)], P(i), P(i + 1)], [[0, 0, side]], [[0, 0], [1, 0], [1, 1]], col);
    }
    // ---- 救援與搭便車：繩子、崖邊掛鉤、解體碎片、下車後才看得到的腳 ----
    const rope = M('Rope'); // 往 +X 長 1 m，由程式拉伸
    for (const [phase, col] of [[0, hex(0xffe9b8)], [Math.PI, hex(0xe2a24e)]]) rope.tube('Cloth', Array.from({ length: 33 }, (_, i) => { const a = i / 32 * Math.PI * 4 + phase; return [i / 32, Math.cos(a) * 0.034, Math.sin(a) * 0.034]; }), 0.042, { seg: 7, col });
    const peg = M('RopeHook'); // 釘在木板上的掛鉤，原點在板面
    peg.box('Steel', [0.44, 0.07, 0.36], { at: [0, 0.035, 0], col: STEEL, edge: RIM, seg: 2 }); peg.ring('Steel', 0.13, 0.04, { at: [0, 0.16, 0], rot: [0, 90, 0], seg: 20, col: HOOK });
    for (const x of [-0.15, 0.15]) bolt(peg, [x, 0.07, 0.10], [0, 0, 0], 0.034);
    const chunk = M('CartChunk'); // 車斗碎片，顏色由材質決定
    chunk.box('CartPaint', [0.62, 0.46, 0.09], { col: [0.88, 0.88, 0.88], edge: [1, 1, 1], c: 0.035, seg: 2, warp: (p) => [p[0] * (1 + p[1] * 0.5), p[1], p[2] + p[0] * p[0] * 0.35] });
    chunk.box('CartPaint', [0.70, 0.14, 0.15], { at: [0, 0.25, 0.03], col: [0.88, 0.88, 0.88], edge: [1, 1, 1], c: 0.05, seg: 2 }); bolt(chunk, [0.18, 0.04, -0.045], [-90, 0, 0], 0.05);
    const PAW = hex(0xffd3a2), WEB = hex(0xff8f24);
    M('HamsterFoot').ball('Fur', [0.135, 0.085, 0.20], { at: [0, 0, -0.04], col: PAW, seg: 20 });
    M('DuckFoot').blob('Paint', [[0, 0, 0.03, 0.09, 0.05, 0.10], [-0.09, -0.01, -0.14, 0.06, 0.035, 0.11], [0, -0.01, -0.17, 0.06, 0.035, 0.12], [0.09, -0.01, -0.14, 0.06, 0.035, 0.11]].map(([x, y, z, ...r]) => ({ at: [x, y, z], r, col: WEB })), { k: 0.07, seg: 28, center: [0, 0, -0.05] });
    list.push(...LOW);
    stats.push(...glb('Duo', list));
}
stats.push(...crew(), ...works());
console.table(stats.map((s) => ({ mesh: s.mesh, tris: s.triangles, materials: s.materials.join(' '), size: s.size.join(' x '), min: s.min.join(' ') })));
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), 'model-stats.json'), JSON.stringify(stats, null, 1));
