// 八個礦區各自的佈景，以及新機關會動的零件。外形統一：大塊、圓角、顏色乾淨；發光的地方用發光材質。
// 岩石、玄武岩、磚塊只有深淺沒有顏色，由每一區的材質上色（見 scene.mjs 的 STONES）。
// 掛在頭頂的東西原點在頂端、往 -Y 長；靠牆的東西正面朝本地 +Z。
import { add, BEAM, bolt, boulder, CORAL, cross, DARK, dot, glb, hex, ID, lerp3, lift, Mesh, mul, norm, ORANGE, PURPLE, range, reseed, RIM, STEEL, sub, wood, Xf } from './mesh.mjs';

const CREAM = hex(0xfff5e6), INK = hex(0x3d2a3c), GOLD = hex(0xffc233), WHITE = [1, 1, 1], SNOW = hex(0xf3fbff), LEAF = hex(0x62c04a), NAVY = hex(0x2c3a5e);
const list = [], M = (name) => { const m = new Mesh(name); list.push(m); return m; };
const beam = (m, size, o) => m.box('Wood', size, { col: BEAM, edge: lift(BEAM, 0.55), wood: wood(), c: 0.05, ...o });
const steel = (m, size, o) => m.box('Steel', size, { col: STEEL, edge: RIM, c: 0.04, ...o });
const paint = (m, size, col, o) => m.box('Paint', size, { col, edge: lift(col, 0.45), c: 0.05, ...o });
/** 一條沿著 X 的警示斜紋，正面朝 +Z，可以只貼一面。 */
const stripes = (m, w, h, at, rot, xf) => {
    const f = new Xf(at, rot, 1, xf), n = Math.max(1, Math.round(w / 0.8)), p = w / n, e = h / 2, cut = (x) => Math.max(-w / 2, Math.min(w / 2, x));
    m.poly('Paint', f, [[-w / 2, -e, 0], [w / 2, -e, 0], [w / 2, e, 0], [-w / 2, e, 0]], [[0, 0, 1]], [[0, 0], [1, 0], [1, 1], [0, 1]], PURPLE);
    for (let i = 0; i < n; i++) { const x = -w / 2 + p * (i + 0.2); m.poly('Paint', f, [[cut(x), -e, 0.01], [cut(x + p * 0.46), -e, 0.01], [cut(x + p * 0.46 + h * 0.5), e, 0.01], [cut(x + h * 0.5), e, 0.01]], [[0, 0, 1]], [[0, 0], [1, 0], [1, 1], [0, 1]], CORAL); }
};
/** 有稜有角的多角柱：rings 由下到上是 [半徑, 高度, 顏色]，每一面亮度差一點。 */
const facet = (m, mat, sides, rings, { at, rot, scale, xf = ID, shade = 0.22, turn = 0 } = {}) => {
    const f = new Xf(at, rot, scale ?? 1, xf), g = m.group(mat), p = (j, [r, y]) => { const a = (j + turn) * 2 * Math.PI / sides; return [Math.cos(a) * r, y, Math.sin(a) * r]; };
    for (let j = 0; j < sides; j++) for (let i = 1; i < rings.length; i++) {
        const a = rings[i - 1], b = rings[i], q = [p(j, a), p(j + 1, a), p(j + 1, b), p(j, b)], mid = (j + 0.5 + turn) * 2 * Math.PI / sides, out = [Math.cos(mid), 0, Math.sin(mid)], k = 1 - shade * (j * 7 % 5) / 4;
        let n = norm(cross(a[0] > 1e-6 ? sub(q[1], q[0]) : sub(q[2], q[3]), sub(add(q[2], q[3]), add(q[0], q[1]))));
        if (dot(n, Math.abs(dot(n, out)) > 1e-3 ? out : [0, a[0] - b[0], 0]) < 0) n = mul(n, -1);
        const id = q.map((v, c) => m.vert(g, f, v, n, [c === 1 || c === 2 ? 1 : 0, c > 1 ? 1 : 0], mul((c > 1 ? b : a)[2], k)));
        if (a[0] > 1e-6) m.tri(g, id[0], id[1], id[2]);
        if (b[0] > 1e-6) m.tri(g, id[0], id[2], id[3]);
    }
};
const lump = (m, mat, at, r, col) => facet(m, mat, 6, [[0, -r * 0.8, mul(col, 0.7)], [r * 0.8, -r * 0.45, mul(col, 0.8)], [r, r * 0.1, col], [r * 0.55, r * 0.75, lift(col, 0.3)], [0, r * 0.9, lift(col, 0.4)]], { at, rot: [range(-25, 25), range(0, 360), range(-25, 25)] });
/** 沿著 Z 往後的圓管，開口在原點、朝 +Z。 */
const along = (m, mat, profile, o) => m.lathe(mat, profile, { rot: [90, 0, 0], seg: 20, ...o });
/** 平躺在地上的多邊形。 */
const flat = (m, mat, pts, y, col) => m.poly(mat, ID, pts.map(([x, z]) => [x, y, z]), [[0, 1, 0]], pts.map(([x, z]) => [x, z]), col);

function stones() { // 沒有顏色的岩石：暗面偏冷、頂端偏暖
    const tone = { shade: [0.40, 0.42, 0.54], mid: [0.74, 0.72, 0.76], cap: [1, 0.99, 0.95] };
    for (const [name, seed] of [['StoneA', 1201], ['StoneB', 5477], ['StoneC', 733]]) { const low = boulder(name, seed, tone)[1]; low.name = name; list.push(low); }
    reseed(701);
    const b = M('Basalt'), H = 0.62; // 一叢六角石柱
    for (const [i, [x, z]] of [[0, 0], [1, 0], [-1, 0], [0.5, 0.87], [-0.5, 0.87], [0.5, -0.87], [-0.5, -0.87], [1.5, 0.87], [-1.5, -0.87]].entries()) {
        const tall = [4.6, 3.1, 2.4, 2.0, 3.6, 3.9, 1.5, 1.1, 1.8][i], k = range(0.86, 1);
        facet(b, 'Rock', 6, [[H * 0.97, -1.5, [0.34 * k, 0.33 * k, 0.4 * k]], [H * 0.97, tall - 0.12, [0.68 * k, 0.65 * k, 0.72 * k]], [H * 0.82, tall, [1, 0.97, 0.95]], [0, tall, [0.92, 0.89, 0.9]]], { at: [x * H * 1.78, 0, z * H * 1.78], turn: 0.5, shade: 0.34 });
    }
    M('Brick').box('Rock', [1.94, 0.94, 1.1], { col: [0.8, 0.78, 0.8], edge: WHITE, c: 0.1, seg: 2 });
}

function oldMine() {
    const cart = M('OreCart'), rust = hex(0xd97b3f); // 裝滿金礦的小台車
    paint(cart, [1.5, 0.9, 2.1], rust, { at: [0, 0.95, 0], c: 0.08, seg: 2, warp: (p) => [p[0] * (1 + p[1] * 0.28), p[1], p[2] * (1 + p[1] * 0.2)] });
    for (const y of [0.62, 1.3]) steel(cart, [y > 1 ? 1.84 : 1.5, 0.12, y > 1 ? 2.42 : 2.1], { at: [0, y, 0] });
    steel(cart, [1.1, 0.16, 2.3], { at: [0, 0.42, 0], col: DARK });
    for (const x of [-0.62, 0.62]) for (const z of [-0.7, 0.7]) cart.lathe('Steel', [[0, -0.07], [0.3, -0.07], [0.36, 0], [0.3, 0.07], [0, 0.07]], { at: [x, 0.34, z], rot: [0, 0, 90], seg: 14, col: DARK });
    for (const [x, y, z, r] of [[-0.4, 1.4, -0.5, 0.42], [0.35, 1.42, -0.45, 0.46], [0, 1.55, 0.1, 0.5], [-0.42, 1.4, 0.55, 0.4], [0.4, 1.4, 0.6, 0.42]]) lump(cart, 'Gloss', [x, y, z], r, GOLD);
    const barrel = M('Barrel');
    barrel.lathe('Wood', [[0, 0], [0.32, 0], [0.42, 0.28], [0.44, 0.55], [0.42, 0.82], [0.32, 1.1], [0, 1.1]], { seg: 16, col: BEAM });
    for (const y of [0.2, 0.9]) barrel.lathe('Steel', [[0.41, y - 0.05], [0.43, y - 0.05], [0.43, y + 0.05], [0.41, y + 0.05]], { seg: 16, col: STEEL });
    const pile = M('OrePile');
    for (const [x, y, z, r, c] of [[0, 0.35, 0, 0.8, STEEL], [0.8, 0.2, 0.3, 0.55, GOLD], [-0.8, 0.2, 0.2, 0.6, STEEL], [0.2, 0.25, -0.8, 0.55, GOLD], [-0.4, 0.2, 0.85, 0.5, hex(0xe08a4a)], [0.1, 0.95, 0.05, 0.5, GOLD], [-0.7, 0.2, -0.6, 0.45, hex(0xe08a4a)]]) lump(pile, 'Gloss', [x, y, z], r, c);
    const crane = M('Crane'); // 木造吊車，吊臂朝 +Z
    beam(crane, [3.2, 0.5, 3.2], { at: [0, 0.1, 0], c: 0.1 });
    beam(crane, [0.7, 10, 0.7], { at: [0, 5, 0], c: 0.1 });
    beam(crane, [0.55, 0.55, 8.4], { at: [0, 9.4, 2.4], rot: [-10, 0, 0], c: 0.08 });
    for (const [z, r] of [[1.6, -38], [-1.2, 38]]) beam(crane, [0.32, 3.8, 0.32], { at: [0, 8, z * 0.9], rot: [z > 0 ? 42 : -42, 0, 0] });
    for (const s of [-1, 1]) beam(crane, [0.32, 4, 0.32], { at: [s * 0.95, 1.6, 0], rot: [0, 0, s * 26] });
    paint(crane, [1.5, 1.2, 1.2], CORAL, { at: [0, 8.1, -1.7], c: 0.12, seg: 2 });
    crane.lathe('Steel', [[0, -0.12], [0.5, -0.12], [0.36, 0], [0.5, 0.12], [0, 0.12]], { at: [0, 9.9, 6.3], rot: [0, 0, 90], seg: 16, col: RIM });
    crane.tube('Cloth', [[0, 9.5, 6.75], [0, 6.2, 6.75]], 0.06, { seg: 6, col: hex(0xffe9b8) });
    beam(crane, [1.5, 1.3, 1.5], { at: [0, 5.5, 6.75], c: 0.09 });
    for (const y of [-0.4, 0.4]) steel(crane, [1.6, 0.14, 1.6], { at: [0, 5.5 + y, 6.75] });
    const s = M('Scaffold');
    for (const x of [-2, 2]) for (const z of [-1.3, 1.3]) beam(s, [0.28, 9.5, 0.28], { at: [x, 2.7, z] });
    for (const y of [2.2, 4.9, 7.2]) { for (let i = 0; i < 4; i++) beam(s, [4.8, 0.14, 0.7], { at: [0, y, -1.1 + i * 0.74] }); beam(s, [4.6, 0.16, 0.14], { at: [0, y + 0.95, 1.36] }); }
    for (const [y, k] of [[3.5, 1], [6, -1]]) beam(s, [0.18, 4.4, 0.16], { at: [0, y, 1.42], rot: [0, 0, k * 58] });
}

function ice() {
    const spikes = M('IceSpikes'), base = hex(0xeafcff), tip = hex(0x8fdcff); // 倒掛的冰柱
    for (const [x, z, h, r] of [[0, 0, 2.7, 0.44], [0.62, 0.18, 1.8, 0.33], [-0.6, 0.12, 2.0, 0.34], [0.22, -0.52, 1.35, 0.28], [-0.3, 0.55, 1.5, 0.28], [0.95, -0.35, 0.95, 0.22], [-1.0, -0.3, 1.05, 0.23]]) facet(spikes, 'Ice', 6, [[0, -h, tip], [r * 0.5, -h * 0.55, lerp3(tip, base, 0.55)], [r, -0.05, base], [r * 0.9, 0.25, base]], { at: [x, 0, z], turn: x });
    spikes.ball('Paint', [1.5, 0.34, 1.0], { at: [0, 0.18, 0], seg: 14, col: SNOW });
    const snow = M('Snow');
    for (const [x, z, a, b, c] of [[0, 0, 1.7, 0.75, 1.1], [1.2, 0.3, 1.1, 0.5, 0.85], [-1.25, 0.15, 1.15, 0.55, 0.9]]) snow.ball('Paint', [a, b, c], { at: [x, -0.05, z], seg: 16, paint: (d) => lerp3(hex(0xa9d4ee), SNOW, Math.max(0, Math.min(1, d[1] * 1.6 + 0.25))) });
    const block = M('IceBlock'); // 把台車凍在裡面的大冰塊
    facet(block, 'Ice', 7, [[2.5, -0.6, hex(0x5fb8e6)], [2.8, 0.7, hex(0x9fe2fb)], [2.5, 2.3, hex(0xc9f3ff)], [1.4, 3.3, hex(0xf0fdff)], [0, 3.5, hex(0xf0fdff)]], { shade: 0.3, scale: [1.25, 1, 0.95] });
    block.ball('Paint', [1.7, 0.4, 1.2], { at: [0.2, 3.35, 0.1], seg: 14, col: SNOW });
}

function sewer() {
    const pipe = M('Pipe'), green = hex(0x5fae98); // 從牆裡伸出來的大水管
    along(pipe, 'Paint', [[1.5, -7], [1.5, -0.5]], { col: green });
    for (const z of [-0.3, -3.4, -6.4]) along(pipe, 'Paint', [[1.5, z - 0.3], [1.86, z - 0.3], [1.86, z + 0.3], [1.5, z + 0.3]], { col: lift(green, 0.2) });
    along(pipe, 'Paint', [[1.5, 0], [1.22, 0], [1.22, -2.6], [0, -2.6]], { col: hex(0x1f4a52) });
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; bolt(pipe, [Math.cos(a) * 1.68, Math.sin(a) * 1.68, 0], [90, 0, 0], 0.11); }
    const fall = M('Fall'), g = fall.group('Water'), path = [[0, -0.9, -0.3], [0, -0.92, 0.5], [0, -1.3, 1.2], [0, -2.4, 1.75], [0, -4.4, 2.1], [0, -8, 2.35], [0, -13, 2.5]]; let run = 0; // 水管流出來的水；貼圖的 v 是往下流了幾公尺
    const rows = path.map((p, i) => { if (i) run += Math.hypot(...sub(p, path[i - 1])); const d = sub(path[Math.min(i + 1, 6)], path[Math.max(i - 1, 0)]), n = norm([0, -d[2], d[1]].map((v) => -v)); return [-1, -0.5, 0.5, 1].map((x) => fall.vert(g, ID, [x * (1.05 + i * 0.05), p[1] - x * x * 0.12 + (i < 2 ? x * x * 0.35 : 0), p[2] - x * x * 0.25], n, [(x + 1) * 0.7, run], [1, 1, 1])); });
    for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { fall.tri(g, rows[i][j], rows[i][j + 1], rows[i + 1][j + 1]); fall.tri(g, rows[i][j], rows[i + 1][j + 1], rows[i + 1][j]); }
    const valve = M('Valve'); // 閥門座：轉輪在高 1.2、朝 +Z
    steel(valve, [1.1, 0.16, 0.9], { at: [0, 0.08, 0] });
    valve.lathe('Paint', [[0.2, 0.1], [0.16, 0.9], [0.24, 1.0], [0.24, 1.4], [0.1, 1.5], [0, 1.5]], { seg: 14, col: green });
    along(valve, 'Steel', [[0.09, 0], [0.09, 0.55], [0, 0.55]], { at: [0, 1.2, 0.05] });
    const wheel = M('ValveWheel'); // 繞本地 Z 轉
    wheel.ring('Paint', 0.55, 0.075, { rot: [90, 0, 0], seg: 22, col: CORAL });
    for (let i = 0; i < 3; i++) paint(wheel, [1.06, 0.1, 0.09], CORAL, { rot: [0, 0, i * 60], c: 0.03 });
    along(wheel, 'Steel', [[0.15, -0.09], [0.15, 0.09], [0, 0.12]], { col: RIM });
    const water = M('WaterWheel'); // 水車：繞本地 Z 轉，半徑 2.3
    for (const z of [-0.75, 0.75]) { water.ring('Wood', 2.05, 0.13, { at: [0, 0, z], rot: [90, 0, 0], seg: 28, col: BEAM }); for (let i = 0; i < 4; i++) beam(water, [4.1, 0.2, 0.14], { at: [0, 0, z], rot: [0, 0, i * 45] }); }
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; beam(water, [0.12, 0.72, 1.76], { at: [Math.cos(a) * 2.02, Math.sin(a) * 2.02, 0], rot: [0, 0, i * 30 + 90], col: lift(BEAM, 0.15) }); }
    along(water, 'Steel', [[0, -1], [0.34, -1], [0.34, 1], [0, 1]], { col: STEEL, seg: 14 });
}

function factory() {
    const gear = (name, mat, col, hub) => { // 大齒輪：外徑 1，繞本地 Z 轉
        const m = M(name), r = [[0.6, -0.12], [0.84, -0.12], [0.84, 0.12], [0.6, 0.12], [0.6, -0.12]];
        m.lathe(mat, r, { rot: [90, 0, 0], seg: 24, col });
        for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; m.box(mat, [0.2, 0.24, 0.22], { at: [Math.cos(a) * 0.9, Math.sin(a) * 0.9, 0], rot: [0, 0, i * 36], col, edge: lift(col, 0.4), c: 0.03 }); }
        for (let i = 0; i < 5; i++) { const a = i * Math.PI * 0.4; m.box(mat, [0.5, 0.15, 0.14], { at: [Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0], rot: [0, 0, i * 72], col, edge: lift(col, 0.4), c: 0.03 }); }
        m.lathe('Steel', [[0, -0.17], [0.2, -0.17], [0.2, 0.17], [0, 0.17]], { rot: [90, 0, 0], seg: 16, col: hub });
    };
    gear('GearBrass', 'Paint', hex(0xf0b040), DARK);
    gear('GearSteel', 'Steel', hex(0x8ea0c4), CORAL);
    const tank = M('Tank'), blue = hex(0x6d8fd0);
    tank.lathe('Paint', [[0, -4], [1.7, -4], [1.7, 4.6], [1.45, 5.3], [0.7, 5.75], [0, 5.8]], { seg: 22, col: blue });
    for (const y of [0.4, 2.6, 4.5]) tank.lathe('Steel', [[1.7, y - 0.14], [1.8, y - 0.14], [1.8, y + 0.14], [1.7, y + 0.14]], { seg: 22, col: STEEL });
    tank.lathe('Paint', [[1.72, 1.1], [1.74, 1.1], [1.74, 1.9], [1.72, 1.9]], { seg: 22, col: ORANGE });
    tank.lathe('Paint', [[0, 0], [0.42, 0], [0.42, 0.12], [0, 0.12]], { at: [0, 3.5, 1.68], rot: [90, 0, 0], seg: 18, col: CREAM });
    paint(tank, [0.06, 0.34, 0.05], CORAL, { at: [0.08, 3.6, 1.83], rot: [0, 0, -35], c: 0.02 });
    tank.tube('Paint', [[0, 5.6, 0], [0, 7, 0], [0, 7.4, -0.5], [0, 7.4, -4]], 0.34, { seg: 12, col: ORANGE });
    const stack = M('Chimney');
    for (let i = 0; i < 6; i++) stack.lathe('Paint', [[1.15 - i * 0.07, -4 + i * 2.6], [1.08 - i * 0.07, -1.4 + i * 2.6]], { seg: 18, col: i % 2 ? CREAM : CORAL });
    stack.lathe('Steel', [[0.72, 11.6], [0.95, 11.6], [0.95, 12.1], [0.6, 12.1], [0.6, 11.4], [0, 11.4]], { seg: 18, col: DARK });
    const wall = M('Panel'), plate = hex(0x7288b4); // 鋼板牆：寬 8、高 11，正面朝 +Z
    for (const x of [-2, 2]) paint(wall, [3.94, 11, 0.4], plate, { at: [x, 3.5, 0], c: 0.08 });
    for (const x of [-4, 0, 4]) steel(wall, [0.5, 11.4, 0.6], { at: [x, 3.5, 0.12], col: hex(0x59698f) });
    for (const y of [1.1, 6.6]) steel(wall, [8.4, 0.44, 0.56], { at: [0, y, 0.14], col: hex(0x59698f) });
    stripes(wall, 8, 0.6, [0, 1.95, 0.22]);
    for (const x of [-2, 2]) { paint(wall, [2.5, 1.5, 0.12], NAVY, { at: [x, 4.4, 0.2], c: 0.05 }); wall.box('LampGlass', [2.1, 1.1, 0.1], { at: [x, 4.4, 0.25], c: 0.04 }); steel(wall, [0.1, 1.3, 0.12], { at: [x, 4.4, 0.32] }); }
    for (const x of [-3.5, -0.5, 0.5, 3.5]) for (const y of [1.1, 6.6, 8.3]) bolt(wall, [x, y, y === 8.3 ? 0.2 : 0.42], [90, 0, 0], 0.1);
    wall.tube('Paint', [[-4, 7.9, 0.75], [4, 7.9, 0.75]], 0.3, { seg: 10, col: ORANGE });
    const gantry = M('Hook'); // 掛在天花板的吊鉤
    gantry.tube('Steel', [[0, 0, 0], [0, -3.4, 0]], 0.06, { seg: 6, col: DARK });
    paint(gantry, [0.6, 0.8, 0.4], GOLD, { at: [0, -3.6, 0], c: 0.08 });
    gantry.tube('Steel', [[0, -3.9, 0], [0, -4.4, 0], [0.3, -4.7, 0], [0.6, -4.5, 0], [0.62, -4.25, 0]], 0.1, { seg: 8, col: RIM });
}

function lava() {
    const vent = M('Vent'); // 噴發口：外徑 1
    vent.lathe('Rock', [[1.2, 0], [1.02, 0.16], [0.8, 0.22], [0.72, 0.05]], { seg: 14, col: [0.62, 0.55, 0.62] });
    vent.lathe('Magma', [[0, 0.07], [0.74, 0.07]], { seg: 14, col: hex(0xffc24a) });
    const jet = M('Jet'); // 噴起來的岩漿，高 1
    facet(jet, 'Magma', 9, [[0.46, 0, hex(0xfff0a0)], [0.36, 0.25, hex(0xffd860)], [0.3, 0.55, hex(0xffb03a)], [0.4, 0.78, hex(0xff8a2a)], [0.28, 0.95, hex(0xff6a1e)], [0, 1.04, hex(0xff5a1e)]], { shade: 0.14 });
    for (let i = 0; i < 6; i++) { const a = i * 1.05 + 0.3, r = 0.46 + (i % 3) * 0.14, y = 0.62 + (i * 37 % 40) / 100; jet.ball('Magma', [0.13, 0.05, 0.13], { at: [Math.cos(a) * r, y, Math.sin(a) * r], seg: 8, col: hex(0xffa030) }); }
    const steam = M('Steam'); // 噴起來的蒸氣，高 1
    for (const [x, y, z, r] of [[0, 0.08, 0, 0.2], [0.05, 0.28, 0.02, 0.26], [-0.06, 0.52, -0.03, 0.32], [0.08, 0.76, 0.05, 0.36], [-0.12, 0.92, 0.02, 0.3], [0.2, 0.98, -0.08, 0.24]]) steam.ball('Puff', [r, r * 0.42, r], { at: [x, y, z], seg: 12 });
}

function abyss() {
    const m = M('Mushroom'), stem = hex(0xf0e6ff); // 會發光的菇，高約 1.6
    for (const [x, z, k, lean] of [[0, 0, 1, 4], [0.62, 0.3, 0.55, -14], [-0.5, 0.42, 0.42, 16]]) {
        const f = new Xf([x, -0.1, z], [0, 0, lean], k);
        m.lathe('Paint', [[0.2, 0], [0.15, 0.5], [0.13, 1.1]], { xf: f, seg: 12, col: stem, soft: true });
        m.lathe('Crystal', [[0.14, 1.02], [0.6, 0.98], [0.74, 1.08], [0.66, 1.32], [0.4, 1.55], [0, 1.64]], { xf: f, seg: 18, col: hex(0x8ff0ff), soft: true });
        for (let i = 0; i < 5; i++) { const a = i * 1.257 + k; m.ball('Crystal', [0.12, 0.05, 0.12], { at: [Math.cos(a) * 0.45, 1.46, Math.sin(a) * 0.45], rot: [Math.sin(a) * 40, 0, -Math.cos(a) * 40], xf: f, seg: 8, col: WHITE }); }
    }
    const chain = M('Chain'); // 往下垂的鐵鍊，長 4
    for (let i = 0; i < 9; i++) chain.ring('Steel', 0.17, 0.055, { at: [0, -0.24 - i * 0.44, 0], rot: [90, i % 2 ? 90 : 0, 0], scale: [1, 1, 1.5], seg: 10, col: hex(0x8d9ac0) });
    const isle = M('Island'); // 浮在半空的岩塊，頂面約半徑 3
    facet(isle, 'Rock', 8, [[0, -5.2, [0.4, 0.4, 0.5]], [1.2, -3.4, [0.5, 0.5, 0.6]], [2.6, -1.1, [0.7, 0.68, 0.74]], [3.1, -0.25, [0.86, 0.84, 0.88]]], { shade: 0.3 });
    facet(isle, 'Paint', 8, [[3.1, -0.25, hex(0x3aa890)], [3.0, 0.1, hex(0x66dcb4)], [0, 0.35, hex(0x7cecc4)]], { shade: 0.12 });
}

function collapse() {
    const rubble = M('Rubble');
    for (const [x, z, r] of [[0, 0, 0.95], [1.05, 0.3, 0.65], [-0.95, 0.35, 0.7], [0.3, -0.85, 0.6]]) facet(rubble, 'Rock', 7, [[0, -r * 0.6, [0.4, 0.4, 0.46]], [r, -r * 0.2, [0.6, 0.58, 0.64]], [r * 0.9, r * 0.45, [0.85, 0.82, 0.85]], [0, r * 0.8, WHITE]], { at: [x, r * 0.35, z], rot: [range(-16, 16), range(0, 360), range(-16, 16)], shade: 0.3 });
    beam(rubble, [0.3, 0.3, 3.2], { at: [0.35, 0.95, 0.4], rot: [-24, 38, 0] });
    beam(rubble, [0.26, 0.26, 2.6], { at: [-0.7, 0.8, -0.2], rot: [28, -52, 0] });
    const lamp = M('Alarm'); // 警示燈
    lamp.lathe('Steel', [[0.34, 0], [0.34, 0.16], [0.24, 0.2]], { seg: 14, col: DARK });
    lamp.lathe('BrakeOn', [[0.24, 0.18], [0.25, 0.42], [0.16, 0.58], [0, 0.62]], { seg: 14, soft: true });
    const tree = M('Tree');
    tree.lathe('Wood', [[0.42, -0.3], [0.28, 0.6], [0.22, 2.4], [0, 2.6]], { seg: 10, col: [0.72, 0.55, 0.45] });
    for (const [x, y, z, r, k] of [[0, 3.3, 0, 1.5, 0], [0.9, 2.7, 0.4, 1.0, 0.15], [-0.85, 2.8, -0.3, 1.05, 0.1], [0.1, 4.4, 0.1, 1.0, 0.3]]) tree.ball('Cloth', [r, r * 0.86, r], { at: [x, y, z], seg: 14, paint: (d) => lerp3(hex(0x3f9a45), lift(LEAF, k), Math.max(0, Math.min(1, d[1] * 0.8 + 0.5))) });
    const bush = M('Bush');
    for (const [x, z, r] of [[0, 0, 0.8], [0.8, 0.2, 0.58], [-0.75, 0.15, 0.62]]) bush.ball('Cloth', [r, r * 0.8, r], { at: [x, r * 0.4, z], seg: 12, paint: (d) => lerp3(hex(0x3f9a45), LEAF, Math.max(0, Math.min(1, d[1] * 0.8 + 0.5))) });
    for (const [x, y, z, c] of [[0.2, 0.86, 0.5, hex(0xff7fb0)], [-0.5, 0.75, 0.55, GOLD], [0.85, 0.6, 0.55, WHITE], [-0.1, 0.98, -0.1, hex(0xff7fb0)]]) bush.ball('Paint', [0.13, 0.1, 0.13], { at: [x, y, z], seg: 8, col: c });
    const cloud = M('Cloud');
    for (const [x, y, r] of [[0, 0, 1.6], [1.6, -0.2, 1.15], [-1.6, -0.15, 1.2], [2.7, -0.4, 0.7], [-2.7, -0.4, 0.75]]) cloud.ball('Puff', [r, r * 0.68, r * 0.8], { at: [x, y, 0], seg: 14 });
}

function gadgets() { // 會動的危險與機關
    const spring = M('Bumper'); // 彈射水晶：底下是彈簧，原點在地面
    spring.lathe('Steel', [[0, 0], [0.86, 0], [0.86, 0.1], [0.7, 0.16], [0, 0.16]], { seg: 20, col: DARK });
    spring.tube('Steel', Array.from({ length: 49 }, (_, i) => { const a = i / 48 * Math.PI * 7; return [Math.cos(a) * 0.52, 0.16 + i / 48 * 0.6, Math.sin(a) * 0.52]; }), 0.075, { seg: 6, col: RIM });
    facet(spring, 'CrystalPink', 7, [[0.4, 0.74, hex(0xff5fb4)], [0.9, 1.15, hex(0xff8ccc)], [0.78, 1.8, hex(0xffb4e0)], [0, 2.6, WHITE]], { shade: 0.26 });
    for (const [a, h] of [[0.6, 1.5], [2.7, 1.35], [4.6, 1.6]]) facet(spring, 'CrystalPink', 5, [[0.2, 0, hex(0xff5fb4)], [0.26, 0.55, hex(0xffa0d8)], [0, h - 0.6, WHITE]], { at: [Math.cos(a) * 0.55, 0.75, Math.sin(a) * 0.55], rot: [Math.sin(a) * 26, 0, -Math.cos(a) * 26] });

    const press = M('Crusher'), Y = GOLD; // 壓碎機的鎚頭：左右、前後各 1，原點在底面
    press.box('Steel', [2, 1.5, 2], { at: [0, 0.75, 0], col: DARK, edge: STEEL, c: 0.08 });
    press.box('Paint', [1.7, 0.5, 1.7], { at: [0, 1.7, 0], col: Y, edge: lift(Y, 0.5), c: 0.08 });
    for (const [turn, x, z] of [[0, 0, 1.01], [180, 0, -1.01], [90, 1.01, 0], [-90, -1.01, 0]]) stripes(press, 1.96, 0.5, [x, 0.32, z], [0, turn, 0]);
    for (const x of [-0.5, 0.5]) press.lathe('Steel', [[0.13, 1.9], [0.13, 9]], { at: [x, 0, 0], seg: 10, col: RIM });

    const roller = M('Roller'); // 減速滾輪：左右各 1，繞本地 X 轉
    roller.lathe('Rubber', [[0, -1], [0.17, -1], [0.17, 1], [0, 1]], { rot: [0, 0, 90], seg: 12, col: hex(0x4a4a5c) });
    for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; roller.box('Paint', [1.96, 0.05, 0.06], { at: [0, Math.cos(a) * 0.165, Math.sin(a) * 0.165], rot: [a * 180 / Math.PI, 0, 0], col: CREAM, c: 0.01 }); }

    const disc = M('SpinDisc'), arc = (n, r0, r1, y, col, from = 0, to = 1) => { for (let i = 0; i < n; i++) { const a = (from + (to - from) * i / n) * Math.PI * 2, b = (from + (to - from) * (i + 1) / n) * Math.PI * 2, c = typeof col === 'function' ? col(i) : col; flat(disc, 'Paint', [[Math.cos(a) * r0, Math.sin(a) * r0], [Math.cos(b) * r0, Math.sin(b) * r0], [Math.cos(b) * r1, Math.sin(b) * r1], [Math.cos(a) * r1, Math.sin(a) * r1]], y, c); } }; // 地上的大齒輪，外徑 1
    arc(32, 0.12, 0.8, 0, (i) => (i >> 1 & 1 ? hex(0x8798bd) : hex(0x7a8bb2)));
    arc(32, 0.8, 0.87, 0.001, GOLD);
    for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, w = 0.075, at = (r, k) => [Math.cos(a + k / r) * r, Math.sin(a + k / r) * r]; flat(disc, 'Paint', [at(0.87, -w), at(0.87, w), at(0.99, w * 0.72), at(0.99, -w * 0.72)], 0, i % 2 ? GOLD : hex(0xe09a2c)); }
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, f = (r, t) => [Math.cos(a + t) * r, Math.sin(a + t) * r]; for (const s of [-1, 1]) flat(disc, 'Paint', [f(0.56, 0.16), f(0.56 + s * 0.13, 0), f(0.56 + s * 0.13, -0.09), f(0.56, 0.07)], 0.002, CREAM); }
    const swirl = M('Swirl'); // 漩渦，外徑 1
    for (let j = 0; j < 40; j++) { const a = j * Math.PI / 20, b = (j + 1) * Math.PI / 20; for (const [r0, r1, c] of [[0.1, 0.4, hex(0x1f8fb4)], [0.4, 0.75, hex(0x34acc8)], [0.75, 1, hex(0x4cc4d6)]]) flat(swirl, 'Paint', [[Math.cos(a) * r0, Math.sin(a) * r0], [Math.cos(b) * r0, Math.sin(b) * r0], [Math.cos(b) * r1, Math.sin(b) * r1], [Math.cos(a) * r1, Math.sin(a) * r1]], 0, c); }
    for (let k = 0; k < 5; k++) for (let i = 0; i < 14; i++) { const at = (t, w) => { const r = 0.14 + t * 0.83, a = k * Math.PI * 0.4 - t * 2.6; return [Math.cos(a) * r - Math.sin(a) * w, Math.sin(a) * r + Math.cos(a) * w]; }, t0 = i / 14, t1 = (i + 1) / 14, w = (t) => 0.012 + 0.05 * Math.sin(t * Math.PI); flat(swirl, 'Paint', [at(t0, -w(t0)), at(t1, -w(t1)), at(t1, w(t1)), at(t0, w(t0))], 0.002, hex(0xe6fbff)); }

    const magnet = M('Magnet'); // 馬蹄形磁鐵，開口朝 +X
    steel(magnet, [1.2, 0.3, 1.2], { at: [0, 0.15, 0], col: DARK });
    beam(magnet, [0.36, 1.2, 0.36], { at: [0, 0.8, 0] });
    magnet.tube('Paint', Array.from({ length: 13 }, (_, i) => { const a = Math.PI / 2 + i / 12 * Math.PI; return [Math.cos(a) * 0.75, 2.1 + Math.sin(a) * 0.75, 0]; }), 0.27, { seg: 10, col: CORAL });
    for (const s of [-1, 1]) { magnet.tube('Paint', [[0, 2.1 + s * 0.75, 0], [0.45, 2.1 + s * 0.75, 0]], 0.27, { seg: 10, col: CORAL }); magnet.lathe('Steel', [[0, 0.45], [0.29, 0.45], [0.29, 0.85], [0, 0.85]], { at: [0, 2.1 + s * 0.75, 0], rot: [0, 0, -90], seg: 12, col: hex(0xe4ecf6) }); }

    const post = M('SensorPost'); // 感應帶兩端的柱子，頂端另外放燈
    steel(post, [0.7, 0.2, 0.7], { at: [0, 0.1, 0], col: DARK });
    paint(post, [0.4, 2.2, 0.4], NAVY, { at: [0, 1.2, 0], c: 0.07 });
    for (const y of [0.7, 1.2, 1.7]) paint(post, [0.44, 0.16, 0.44], GOLD, { at: [0, y, 0], c: 0.04 });
    M('Bulb').ball('AmberGlow', [0.34, 0.34, 0.34], { seg: 14 });
    M('Bar').box('AmberGlow', [1, 0.05, 1], { c: 0.02 }); // 貼在地上的光條，場景依長寬縮放

    const giant = M('GiantCart'), G = hex(0xc8553d); // 失控的巨型礦車：車頭朝 -Z，正面有一張臉
    giant.box('Paint', [6, 3.2, 5], { at: [0, 2.9, 0], col: G, edge: lift(G, 0.4), c: 0.3, seg: 2, warp: (p) => [p[0] * (1 + p[1] * 0.06), p[1], p[2] * (1 + p[1] * 0.04)] });
    for (const [y, w, l] of [[1.6, 6, 5], [4.35, 7, 5.6]]) steel(giant, [w, 0.5, l], { at: [0, y, 0], c: 0.12 });
    steel(giant, [4.6, 0.6, 5.4], { at: [0, 1.0, 0], col: DARK, c: 0.12 });
    for (const [x, y, z, r] of [[-1.7, 4.9, -1.2, 1.4], [1.6, 5, -1.1, 1.5], [0, 5.5, 0.2, 1.7], [-1.6, 4.9, 1.4, 1.3], [1.7, 4.9, 1.4, 1.35]]) facet(giant, 'Rock', 7, [[0, -r * 0.8, [0.4, 0.4, 0.46]], [r, -r * 0.2, [0.55, 0.53, 0.6]], [r * 0.9, r * 0.4, [0.8, 0.78, 0.82]], [0, r * 0.85, WHITE]], { at: [x, y, z], rot: [range(-20, 20), range(0, 360), range(-20, 20)], shade: 0.3 });
    for (const s of [-1, 1]) for (const z of [-1, 1]) {
        giant.lathe('Paint', [[0, 0], [0.72, 0], [0.72, 0.14], [0, 0.14]], { at: [s * 1.35, 3.3, z * 2.6], rot: [z * 90, 0, 0], seg: 20, col: CREAM });
        giant.lathe('Paint', [[0, 0], [0.3, 0], [0.3, 0.1], [0, 0.1]], { at: [s * 1.15, 3.15, z * 2.72], rot: [z * 90, 0, 0], seg: 14, col: INK });
        paint(giant, [1.7, 0.34, 0.24], INK, { at: [s * 1.35, 4.0, z * 2.72], rot: [0, 0, s * 20], c: 0.08 });
    }
    for (const z of [-1, 1]) { paint(giant, [3.4, 0.7, 0.14], INK, { at: [0, 2.05, z * 2.56], c: 0.06 }); for (let i = 0; i < 6; i++) paint(giant, [0.44, 0.36, 0.16], CREAM, { at: [-1.35 + i * 0.54, 2.05 + (i % 2 ? 0.14 : -0.14), z * 2.6], c: 0.05 }); }
    const gw = M('GiantWheel'); // 繞本地 X 轉
    gw.lathe('Rubber', [[0, -0.42], [0.95, -0.42], [1.2, -0.28], [1.2, 0.28], [0.95, 0.42], [0, 0.42]], { rot: [0, 0, 90], seg: 24, col: hex(0x3a3a46) });
    for (const s of [-1, 1]) { gw.lathe('Steel', [[0.7, 0], [0.62, 0.08], [0, 0.12]], { at: [s * 0.42, 0, 0], rot: [0, 0, s * -90], seg: 18, col: RIM }); for (let i = 0; i < 5; i++) { const a = i * Math.PI * 0.4; bolt(gw, [s * 0.5, Math.cos(a) * 0.4, Math.sin(a) * 0.4], [0, 0, s * -90], 0.1); } }

    const ball = M('WreckBall'); // 吊車的鐵球，原點在球心，鋼索往上 9
    ball.ball('Steel', [1.45, 1.45, 1.45], { seg: 22, col: hex(0x566287) });
    ball.lathe('Paint', [[1.46, -0.24], [1.5, -0.24], [1.5, 0.24], [1.46, 0.24]], { seg: 24, col: GOLD });
    steel(ball, [0.6, 0.6, 0.6], { at: [0, 1.6, 0], c: 0.1 });
    ball.tube('Steel', [[0, 1.8, 0], [0, 9, 0]], 0.09, { seg: 6, col: DARK });

    M('SignalLamp').ball('GuideGlow', [0.48, 0.48, 0.16], { seg: 16 });
}

export function areas() {
    reseed(907);
    oldMine(); stones(); ice(); sewer(); factory(); lava(); abyss(); collapse(); gadgets();
    return glb('Areas', list);
}
