// 長路線用的道具：指示牌、維修站、終點、絞盤、渡台上的繩柱與配重、採礦機、踏板、工作位的光圈。
// 牌子與維修站的正面朝本地 +Z（迎著開過來的人）；採礦機左右來回開，鑽頭朝本地 ±X。
import { BEAM, bolt, CORAL, DARK, glb, hex, ID, lift, Mesh, mul, norm, ORANGE, PURPLE, reseed, RIM, STEEL, wood, Xf } from './mesh.mjs';

const CREAM = hex(0xfff5e6), INK = hex(0x3d2a3c), MINT = hex(0x65f6b5), BLUE = hex(0x4c86ee), PLUM = hex(0x5b4585);
const list = [], M = (name) => { const m = new Mesh(name); list.push(m); return m; };
const beam = (m, size, o) => m.box('Wood', size, { col: BEAM, edge: lift(BEAM, 0.55), wood: wood(), c: 0.06, ...o });
const steel = (m, size, o) => m.box('Steel', size, { col: STEEL, edge: RIM, c: 0.04, ...o });
/** 沿著 X 排開的警示斜紋板，正面朝 +Z。 */
const stripes = (m, w, h, at) => {
    m.box('Paint', [w, h, 0.09], { at, col: PURPLE, edge: lift(PURPLE, 0.2), c: 0.03 });
    const n = Math.round(w / 0.8), p = w / n, e = h * 0.42, cut = (x) => Math.max(0.03 - w / 2, Math.min(w / 2 - 0.03, x));
    for (const side of [1, -1]) for (let i = 0; i < n; i++) {
        const x = -w / 2 + p * (i + 0.25);
        m.poly('Paint', new Xf(at), [[cut(x), -e, side * 0.049], [cut(x + p * 0.45), -e, side * 0.049], [cut(x + p * 0.45 + h * 0.5), e, side * 0.049], [cut(x + h * 0.5), e, side * 0.049]], [[0, 0, side]], [[0, 0], [1, 0], [1, 1], [0, 1]], CORAL);
    }
};

function signs() {
    const board = (name, col, draw, round = false) => {
        const m = M(name), ink = (w, h, x, y, turn) => m.box('Paint', [w, h, 0.05], { at: [x, 2.1 + y, 0.27], rot: [0, 0, turn], col: col === ORANGE ? INK : CREAM, c: 0.02 });
        beam(m, [0.24, 2.5, 0.2], { at: [0, 1.25, 0] });
        m.box('Paint', round ? [1.42, 1.42, 0.16] : [2.0, 1.3, 0.16], { at: [0, 2.1, 0.17], rot: [0, 0, round ? 45 : 0], col, edge: lift(col, 0.45), c: 0.06, seg: 2 });
        draw(ink);
        for (const s of [-1, 1]) bolt(m, round ? [0, 2.1 + s * 0.82, 0.25] : [s * 0.86, 2.1, 0.25], [90, 0, 0], 0.045);
    };
    for (const [name, s] of [['SignRight', 1], ['SignLeft', -1]]) board(name, ORANGE, (ink) => { for (let i = 0; i < 2; i++) for (const k of [-1, 1]) ink(0.66, 0.24, s * (-0.34 + i * 0.72), k * 0.19, s * k * -48); });
    board('SignSlow', CORAL, (ink) => { ink(0.24, 0.72, 0, 0.17, 0); ink(0.24, 0.22, 0, -0.42, 0); }, true);
    board('SignJump', hex(0x24b382), (ink) => { for (let i = 0; i < 2; i++) for (const k of [-1, 1]) ink(0.66, 0.2, k * 0.2, -0.2 + i * 0.4, k * -40); });
    board('SignMerge', BLUE, (ink) => { for (const k of [-1, 1]) ink(0.6, 0.2, k * 0.32, -0.22, k * -50); ink(0.2, 0.52, 0, 0.24, 0); for (const k of [-1, 1]) ink(0.34, 0.16, k * 0.1, 0.44, k * -45); });
}

function depot() { // 有遮陽棚的小工作站，搭在路邊外面
    const wrench = (m, mat, xf, k, col) => { // 扳手，躺在 XY 平面
        const put = (w, h, x, y, turn) => m.box(mat, [w * k, h * k, 0.05], { at: [x * k, y * k, 0], rot: [0, 0, turn], xf, col, c: 0.02 });
        put(0.22, 1.0, 0, -0.1, 0);
        for (const s of [-1, 1]) { put(0.18, 0.4, s * 0.23, 0.62, 0); put(0.2, 0.3, s * 0.14, 0.42, s * -45); }
        put(0.42, 0.34, 0, -0.62, 0);
    };
    const m = M('Depot');
    for (let i = 0; i < 4; i++) beam(m, [3.4, 0.16, 0.72], { at: [0, -0.09, -1.1 + i * 0.75] });
    for (const x of [-1.55, 1.55]) for (const z of [-1.3, 1.25]) beam(m, [0.26, z < 0 ? 5.4 : 5.7, 0.26], { at: [x, z < 0 ? 0.6 : 0.75, z] });
    const roof = new Xf([0, 3.42, 0], [10, 0, 0]);
    for (let i = 0; i < 6; i++) m.box('Cloth', [0.64, 0.1, 3.1], { at: [-1.6 + i * 0.64, 0, 0], xf: roof, col: i % 2 ? CREAM : CORAL, c: 0.03 });
    for (let i = 0; i < 6; i++) m.ball('Cloth', [0.32, 0.26, 0.05], { at: [-1.6 + i * 0.64, -0.08, 1.55], xf: roof, seg: 12, col: i % 2 ? CREAM : CORAL });
    beam(m, [2.7, 0.14, 0.8], { at: [0, 0.95, -0.75] });
    for (const x of [-1.15, 1.15]) beam(m, [0.16, 0.95, 0.6], { at: [x, 0.45, -0.75] });
    for (const [x, y, z, tilt] of [[-0.75, 1.4, -0.75, 0], [0.85, 0.38, 0.35, 0], [0.85, 0.72, 0.35, 90]]) m.lathe('Rubber', [[0.19, -0.13], [0.31, -0.155], [0.36, -0.1], [0.36, 0.1], [0.31, 0.155], [0.19, 0.13], [0.19, -0.13]], { at: [x, y, z], rot: [0, 0, tilt ? 0 : 90], seg: 18, col: hex(0x3a3a46) });
    steel(m, [0.62, 0.3, 0.36], { at: [0.45, 1.17, -0.75] });
    m.lathe('LampGlass', [[0.04, -0.3], [0.2, -0.24], [0.23, 0], [0.04, 0.16]], { at: [0, 2.85, 1.1], seg: 14, soft: true });
    m.lathe('Paint', [[0, -0.07], [0.82, -0.07], [0.88, 0], [0.82, 0.07], [0, 0.07]], { at: [0, 4.35, 0.9], rot: [90, 0, 0], seg: 28, col: ORANGE, soft: false });
    wrench(m, 'Paint', new Xf([0, 4.35, 1.0], [0, 0, -38]), 0.95, INK);
    const ring = M('DepotRing');
    ring.lathe('AmberGlow', [[2.8, 0], [2.76, 0.035], [2.42, 0.035], [2.38, 0]], { seg: 48, soft: true });
    wrench(ring, 'AmberGlow', new Xf([0, 0.02, 0], [-90, 0, 0]), 1.35, [1, 1, 1]);
}

function finish() { // 終點拱門：黑白格旗布條與彩旗
    const m = M('Finish'), W = 21.4, n = 26, q = W / n, h = 0.62;
    for (const s of [-1, 1]) { beam(m, [0.8, 9.2, 0.8], { at: [s * 11.4, 3.4, 0], c: 0.1, seg: 2 }); steel(m, [1.1, 0.5, 1.0], { at: [s * 11.4, 0.3, 0] }); m.ball('Paint', [0.45, 0.45, 0.45], { at: [s * 11.4, 8.3, 0], seg: 18, col: ORANGE }); }
    beam(m, [23.6, 0.6, 0.6], { at: [0, 7.6, 0], c: 0.1, seg: 2 });
    for (const side of [1, -1]) for (let y = 0; y < 3; y++) for (let i = 0; i < n; i++) {
        const wave = (x) => side * (0.05 + Math.sin(x * 1.3) * 0.12), x = -W / 2 + q * i, y0 = 7.2 - h * (y + 1);
        m.poly('Cloth', ID, [[x, y0, wave(x)], [x + q, y0, wave(x + q)], [x + q, y0 + h, wave(x + q)], [x, y0 + h, wave(x)]].map((p) => [p[0], p[1], Math.sin(p[0] * 1.3) * 0.12 + side * 0.02]), [[0, 0, side]], [[0, 0], [1, 0], [1, 1], [0, 1]], (i + y) % 2 ? INK : [1, 1, 1]);
    }
    const sag = (x) => 5.0 - 0.45 * (1 - (x / 11) ** 2);
    m.tube('Cloth', Array.from({ length: 13 }, (_, i) => [-11 + i * 11 / 6, sag(-11 + i * 11 / 6), 0]), 0.035, { col: hex(0xffe9b8), seg: 5 });
    for (let i = 0; i < 12; i++) for (const side of [1, -1]) { const x = -10.4 + i * 1.9, y = sag(x); m.poly('Cloth', ID, [[x - 0.45, y, side * 0.02], [x + 0.45, y, side * 0.02], [x, y - 0.95, side * 0.02]], [[0, 0, side]], [[0, 0], [1, 0], [0.5, 1]], [CORAL, ORANGE, MINT, BLUE][i % 4]); }
}

function winch() {
    const base = M('WinchBase'); // 絞盤的座，捲筒的軸在高 1.15、沿本地 Z
    steel(base, [1.5, 0.16, 2.3], { at: [0, 0.08, 0] });
    for (const z of [-0.95, 0.95]) { for (const s of [-1, 1]) beam(base, [0.24, 1.42, 0.2], { at: [s * 0.34, 0.7, z], rot: [0, 0, s * 27] }); steel(base, [0.42, 0.42, 0.26], { at: [0, 1.15, z] }); }
    const drum = M('WinchDrum'); // 原點在軸心，繞本地 Z 轉
    drum.lathe('Wood', [[0, -0.8], [0.62, -0.8], [0.62, -0.68], [0.36, -0.68], [0.36, 0.68], [0.62, 0.68], [0.62, 0.8], [0, 0.8]], { rot: [90, 0, 0], seg: 20, col: lift(BEAM, 0.2) });
    for (let i = 0; i < 9; i++) drum.ring('Cloth', 0.41, 0.07, { at: [0, 0, -0.56 + i * 0.14], rot: [90, 0, 0], seg: 18, col: i % 2 ? hex(0xffe9b8) : hex(0xeec88a) });
    for (const z of [-1.1, 1.1]) for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, x = Math.cos(a), y = Math.sin(a); steel(drum, [0.95, 0.09, 0.09], { at: [x * 0.45, y * 0.45, z], rot: [0, 0, i * 90] }); drum.ball('Paint', [0.1, 0.1, 0.1], { at: [x * 0.93, y * 0.93, z], seg: 10, col: CORAL }); }
    const wheel = M('Pulley'); // 滑輪，繞本地 X 轉
    wheel.lathe('Steel', [[0, -0.1], [0.4, -0.1], [0.4, -0.06], [0.3, 0], [0.4, 0.06], [0.4, 0.1], [0, 0.1]], { rot: [0, 0, 90], seg: 20, col: RIM });
}

function raft() {
    const post = M('RopePost'); // 渡台上的拉繩柱：前面一根柱子、頂端滑輪、底下握把
    steel(post, [0.9, 0.12, 0.9], { at: [0, 0.06, 0] });
    beam(post, [0.34, 2.9, 0.34], { at: [0, 1.45, 0], seg: 2 });
    beam(post, [0.22, 0.22, 1.1], { at: [0, 2.75, 0.35] });
    post.lathe('Steel', [[0, -0.08], [0.28, -0.08], [0.28, -0.04], [0.2, 0], [0.28, 0.04], [0.28, 0.08], [0, 0.08]], { at: [0, 2.5, 0.72], rot: [0, 0, 90], seg: 16, col: RIM });
    const rail = M('WeightRail'); // 配重的滑軌，中心在原點，左右各 1.6 m
    for (const x of [-1.7, 1.7]) { beam(rail, [0.24, 1.55, 0.24], { at: [x, 0.77, 0], seg: 2 }); steel(rail, [0.6, 0.1, 0.6], { at: [x, 0.05, 0] }); }
    steel(rail, [3.7, 0.13, 0.13], { at: [0, 1.5, 0] });
    steel(rail, [3.7, 0.1, 0.1], { at: [0, 0.72, 0] });
    for (let i = -4; i <= 4; i++) rail.box('Paint', [0.04, i % 2 ? 0.12 : 0.2, 0.03], { at: [i * 0.32, 1.5, 0.08], col: CREAM, c: 0.01 });
    const block = M('WeightBlock'); // 掛在滑軌上的配重，原點在軌道高度
    steel(block, [0.34, 0.26, 0.3], { at: [0, 0, 0] });
    block.lathe('Steel', [[0, -0.78], [0.36, -0.78], [0.42, -0.70], [0.42, -0.34], [0.30, -0.2], [0.10, -0.12], [0, -0.12]], { seg: 18, col: DARK, soft: true });
    block.ring('Paint', 0.425, 0.045, { at: [0, -0.52, 0], seg: 20, col: ORANGE });
    const frame = M('WeightFrame'); // 亮框：寬 1 m 的方框，場景依範圍縮放
    for (const s of [-1, 1]) { frame.box('AmberGlow', [0.07, 1.15, 0.09], { at: [s * 0.5, -0.36, 0], c: 0.02 }); frame.box('AmberGlow', [1.0, 0.07, 0.09], { at: [0, -0.36 + s * 0.57, 0], c: 0.02 }); }
}

function sweeper() { // 採礦機：寬 5.2 m、深 2 m，在軌道上左右掃
    const m = M('Sweeper'), Y = hex(0xffc233);
    m.box('Paint', [3.6, 1.05, 1.7], { at: [0, 0.98, 0], col: Y, edge: lift(Y, 0.5), c: 0.14, seg: 2 });
    m.box('Paint', [1.5, 0.75, 1.35], { at: [0, 1.82, 0], col: Y, edge: lift(Y, 0.5), c: 0.12, seg: 2 });
    for (const s of [-1, 1]) {
        stripes(m, 3.2, 0.34, [0, 0.62, s * 0.87]);
        m.box('Gloss', [1.1, 0.4, 0.05], { at: [0, 1.9, s * 0.69], col: hex(0x2c4a66), c: 0.02 });
        m.lathe('Steel', [[0.52, 0], [0.52, 0.22], [0.36, 0.34], [0, 0.34]], { at: [s * 1.72, 0.98, 0], rot: [0, 0, s * -90], seg: 18, col: DARK });
        for (const x of [-1.2, 1.2]) m.lathe('Steel', [[0, -0.07], [0.3, -0.07], [0.3, 0.07], [0, 0.07]], { at: [x, 0.32, s * 0.62], rot: [90, 0, 0], seg: 16, col: DARK });
        for (const x of [-1.5, 1.5]) bolt(m, [x, 1.3, s * 0.86], [s * 90, 0, 0], 0.06);
        m.box('Steel', [0.16, 0.5, 0.16], { at: [s * 0.55, 2.35, -0.4], col: DARK, c: 0.04 });
    }
    m.lathe('Steel', [[0.2, 0], [0.2, 0.08], [0, 0.1]], { at: [0, 2.19, 0], seg: 14, col: DARK });
    const drill = M('SweeperDrill'); // 鑽頭，尖端朝本地 +X，繞 X 轉
    drill.lathe('Steel', [[0, 0], [0.72, 0], [0.62, 0.3], [0.30, 0.68], [0.0, 0.92]], { rot: [0, 0, -90], seg: 18, col: RIM });
    for (let k = 0; k < 3; k++) drill.limb('Paint', Array.from({ length: 15 }, (_, i) => { const t = i / 14, a = t * Math.PI * 1.7 + k * Math.PI * 2 / 3, r = 0.74 * (1 - t) ** 0.9 + 0.02; return [t * 0.88, Math.cos(a) * r, Math.sin(a) * r]; }), Array(15).fill(0.065), { col: CORAL, seg: 6 });
    M('SweeperLamp').lathe('AmberGlow', [[0.17, 0], [0.18, 0.14], [0.1, 0.26], [0, 0.28]], { at: [0, 2.27, 0], seg: 14, soft: true });
}

function plate() {
    const base = M('PlateBase');
    base.lathe('Steel', [[1.98, 0], [1.92, 0.08], [1.72, 0.08], [1.70, 0.0]], { seg: 32, col: DARK, soft: true });
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; bolt(base, [Math.cos(a) * 1.82, 0.07, Math.sin(a) * 1.82], [0, 0, 0], 0.055); }
    const cap = M('PlateCap'); // 踩下去會沉；中間一個往下的箭頭
    cap.lathe('Paint', [[1.68, 0], [1.66, 0.13], [1.55, 0.17], [0, 0.17]], { seg: 32, col: CORAL });
    for (const k of [-1, 1]) cap.box('Paint', [0.95, 0.02, 0.26], { at: [k * 0.29, 0.18, 0.16], rot: [0, k * 45, 0], col: CREAM, c: 0.008 });
    cap.box('Paint', [0.26, 0.02, 1.0], { at: [0, 0.18, -0.26], col: CREAM, c: 0.008 });
}

function marks() {
    const ring = M('PostRing'); // 工作位：地上的圈
    ring.lathe('AmberGlow', [[1.72, 0], [1.68, 0.035], [1.40, 0.035], [1.36, 0]], { seg: 40, soft: true });
    const arrow = M('PostArrow'); // 浮在自己工作位上方的箭頭，尖端朝下、原點在尖端
    const tip = (h) => [[-0.42, h, 0.13], [0.42, h, 0.13], [0, 0, 0.13]];
    for (const s of [1, -1]) arrow.poly('GuideGlow', ID, tip(0.52).map(([x, y]) => [x, y, s * 0.13]), [[0, 0, s]], [[0, 0], [1, 0], [0, 1]], [1, 1, 1]);
    for (const [a, b] of [[[-0.42, 0.52], [0, 0]], [[0, 0], [0.42, 0.52]], [[0.42, 0.52], [-0.42, 0.52]]]) arrow.poly('GuideGlow', ID, [[a[0], a[1], 0.13], [b[0], b[1], 0.13], [b[0], b[1], -0.13], [a[0], a[1], -0.13]], [norm([b[1] - a[1], a[0] - b[0], 0])], [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1]);
    arrow.box('GuideGlow', [0.34, 0.5, 0.26], { at: [0, 0.77, 0], c: 0.03 });
    M('Puff_Low').blob('Puff', [[0, 0, 0, 0.17], [0.15, 0.01, 0.03, 0.12], [-0.14, 0.02, 0.05, 0.13], [0.03, 0.13, -0.02, 0.13], [0.02, 0.0, -0.15, 0.115], [-0.05, 0.01, 0.16, 0.12]].map(([x, y, z, r]) => ({ at: [x, y, z], r: [r, r, r], col: [1, 1, 1] })), { k: 0.045, seg: 22 }); // 六台車一起揚塵時用；形狀和 Props 的 Puff 一樣，面數少很多
}

export function works() {
    reseed(601);
    signs(); depot(); finish(); winch(); raft(); sweeper(); plate(); marks();
    return glb('Works', list);
}
