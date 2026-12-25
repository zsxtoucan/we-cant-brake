// 第三到第六位礦工：雞、青蛙、企鵝、水豚。比例與關節位置照倉鼠、鴨子，場景才能用同一套動作。
// 遊戲裡大多從背後看隊友，所以每一隻從後面看的輪廓都要不同。
import { DARK, field, glb, helmet, hex, lerp3, lift, Mesh, mul, reseed, smooth, Xf } from './mesh.mjs';
import { arm, flipper, torso, wing } from './stack.mjs';

const E = (at, r, col, rot) => ({ at, r, col, rot }), WHITE = [1, 1, 1], BLACK = hex(0x2a1c22), PINK = hex(0xf49a8e);
/** 眼睛：黑色橢圓加兩點反光。x 是離中間多遠，z 是臉的表面。 */
const eyes = (m, x, z, r, turn) => {
    for (const s of [-1, 1]) {
        m.ball('Gloss', [r * 0.8, r, 0.05], { at: [s * x, 0, z], rot: [0, s * -turn, 0], col: BLACK, seg: 16 });
        m.ball('Gloss', [r * 0.3, r * 0.32, 0.02], { at: [s * x - 0.025, r * 0.4, z - 0.043], col: WHITE, seg: 8 });
    }
};
/** 兩隻往前搭在車緣的手。 */
const arms = (m, col, hand, r = 1) => {
    for (const s of [-1, 1]) {
        m.limb('Fur', [[s * 0.46, 0.46, -0.04], [s * 0.64, 0.54, -0.12], [s * 0.78, 0.54, -0.18]], [0.145 * r, 0.13 * r, 0.115 * r], { col });
        m.ball('Fur', [0.13 * r, 0.115 * r, 0.14 * r], { at: [s * 0.83, 0.52, -0.19], col: hand, seg: 14 });
    }
};
/** 往外張的翅膀。 */
const wings = (m, col, tip) => {
    for (const s of [-1, 1]) m.blob('Fur', [E([s * 0.56, 0.50, 0], [0.14, 0.22, 0.24], col, [0, 0, s * 38]), E([s * 0.74, 0.62, -0.10], [0.13, 0.075, 0.08], tip, [0, 0, s * 34]), E([s * 0.78, 0.55, 0.05], [0.15, 0.075, 0.09], tip, [0, 0, s * 14])], { k: 0.06, seg: 28 });
};

function chicken() { // 白身體、紅雞冠立在帽子上、翹起來的尾羽
    const SNOW = hex(0xfdf6ea), CREAM = hex(0xffe9c4), RED = hex(0xe83a34), BEAK = hex(0xffb02e), head = new Mesh('ChickenHead'), eye = new Mesh('ChickenEyes');
    const build = (name) => {
        const m = new Mesh(name);
        m.blob('Fur', [E([0, 0.32, 0.02], [0.52, 0.45, 0.50], SNOW), E([0, 0.30, -0.22], [0.36, 0.34, 0.30], CREAM), E([0, 0.56, 0], [0.31, 0.26, 0.31], SNOW)], { k: 0.12, seg: 44 });
        for (const [x, lean, h] of [[0, 0, 0.34], [-0.13, 17, 0.28], [0.13, -17, 0.28]]) m.blob('Fur', [E([0, 0, 0], [0.09, h, 0.13], SNOW), E([0, h * 0.7, 0.04], [0.085, 0.13, 0.12], CREAM)], { at: [x, 0.62, 0.50], rot: [32, 0, lean], k: 0.06, seg: 22 });
        return m;
    }, body = build('ChickenBody');
    wings(body, SNOW, CREAM);
    torso(build('ChickenTorso'));
    wing('ChickenArm', SNOW, CREAM);
    const parts = [E([0, 0.34, 0], [0.45, 0.44, 0.44], SNOW), E([-0.2, 0.24, -0.18], [0.23, 0.20, 0.22], SNOW), E([0.2, 0.24, -0.18], [0.23, 0.20, 0.22], SNOW)], f = field(parts, 0.09), z = f.front(0, 0.27);
    head.blob('Fur', parts, { k: 0.09, seg: 52, paint: (p, c) => (p[2] < -0.1 ? lerp3(c, PINK, smooth(0.11, 0.06, Math.hypot(Math.abs(p[0]) - 0.30, p[1] - 0.21)) * 0.6) : c) });
    head.blob('Paint', [E([0, 0.29, z - 0.08], [0.10, 0.075, 0.17], BEAK, [14, 0, 0]), E([0, 0.27, z + 0.02], [0.13, 0.09, 0.08], BEAK)], { k: 0.05, seg: 24 });
    for (const s of [-1, 1]) head.ball('Paint', [0.055, 0.10, 0.055], { at: [s * 0.045, 0.125, z + 0.015], rot: [0, 0, s * 10], col: RED, seg: 14 });
    eyes(eye, 0.19, f.front(0.19, 0.4), 0.105, 22);
    const hat = helmet('ChickenHat', 0.35, 0.29, hex(0x3fb4e6), 0.85, 0);
    [[-0.25, 0.10, 0.10], [-0.10, 0.16, 0.13], [0.08, 0.17, 0.135], [0.25, 0.11, 0.11]].forEach(([at, h, r]) => hat.ball('Paint', [0.055, r, r * 0.92], { at: [0, 0.26 + h - Math.abs(at) * 0.2, at], col: RED, seg: 16 }));
    return [body, head, eye, hat];
}

function frog() { // 綠色、頭又寬又扁，兩顆眼睛凸在頭頂
    const LEAF = hex(0x67bf4b), BELLY = hex(0xe9f3b8), SHADE = hex(0x3f8f36), head = new Mesh('FrogHead'), eye = new Mesh('FrogEyes'), PALM = lerp3(LEAF, BELLY, 0.35);
    const build = (name) => {
        const m = new Mesh(name);
        m.blob('Fur', [E([0, 0.31, 0], [0.55, 0.44, 0.48], LEAF), E([0, 0.25, -0.21], [0.37, 0.35, 0.31], BELLY), E([-0.36, 0.44, -0.02], [0.22, 0.17, 0.21], LEAF), E([0.36, 0.44, -0.02], [0.22, 0.17, 0.21], LEAF)], { k: 0.12, seg: 44 });
        for (const [x, y, z] of [[-0.18, 0.52, 0.36], [0.16, 0.40, 0.44], [0.02, 0.62, 0.30]]) m.ball('Fur', [0.075, 0.06, 0.04], { at: [x, y, z], rot: [-35, 0, 0], col: SHADE, seg: 12 });
        return m;
    }, body = build('FrogBody');
    arms(body, LEAF, PALM, 0.86);
    torso(build('FrogTorso'));
    arm('FrogArm', LEAF, PALM, 0.86);
    const parts = [E([0, 0.32, 0], [0.63, 0.39, 0.52], LEAF), E([0, 0.20, -0.20], [0.50, 0.24, 0.36], BELLY), E([-0.31, 0.66, -0.06], [0.21, 0.21, 0.20], LEAF), E([0.31, 0.66, -0.06], [0.21, 0.21, 0.20], LEAF)], f = field(parts, 0.09);
    const lip = (x) => 0.25 + 0.55 * x * x;
    head.blob('Fur', parts, { k: 0.09, seg: 60, paint: (p) => { // 嘴線以下是淺色的下巴
        const x = p[0], face = smooth(0.1, -0.1, p[2]), line = p[1] - lip(x), o = lerp3(LEAF, BELLY, smooth(0.012, -0.012, line) * face);
        return lerp3(o, PINK, smooth(0.10, 0.05, Math.hypot(Math.abs(x) - 0.42, p[1] - 0.42)) * smooth(-0.1, -0.25, p[2]) * 0.55);
    } });
    head.tube('Paint', Array.from({ length: 15 }, (_, i) => { const x = (i / 14 - 0.5) * 0.76; return [x, lip(x), f.front(x, lip(x)) - 0.002]; }), 0.017, { col: mul(SHADE, 0.7), seg: 6 });
    for (const s of [-1, 1]) head.ball('Paint', [0.016, 0.02, 0.012], { at: [s * 0.055, 0.40, f.front(0.055, 0.40) - 0.004], col: mul(SHADE, 0.7), seg: 8 });
    const z = f.front(0.31, 0.68);
    for (const s of [-1, 1]) { // 節點放在眼睛的高度，眨眼時才會縮到中間
        eye.ball('Gloss', [0.155, 0.155, 0.07], { at: [s * 0.32, 0, z + 0.025], rot: [0, s * -14, 0], col: hex(0xfff6d6), seg: 20 });
        eye.ball('Gloss', [0.082, 0.10, 0.03], { at: [s * 0.315, -0.005, z - 0.035], rot: [0, s * -14, 0], col: BLACK, seg: 16 });
        eye.ball('Gloss', [0.028, 0.03, 0.012], { at: [s * 0.315 - 0.03, 0.04, z - 0.062], col: WHITE, seg: 8 });
    }
    return [body, head, eye, helmet('FrogHat', 0.27, 0.25, hex(0xff7d4d), 0.8, 0)];
}

function penguin() { // 深藍背、白肚皮，帽子上戴著藍色護目鏡
    const NAVY = hex(0x33457a), SNOW = hex(0xfdf8ee), BEAK = hex(0xff9d2e), GLASS = hex(0x39b7f0), head = new Mesh('PenguinHead'), eye = new Mesh('PenguinEyes');
    const build = (name) => {
        const m = new Mesh(name);
        m.blob('Fur', [E([0, 0.33, 0.02], [0.53, 0.47, 0.48], NAVY), E([0, 0.56, 0], [0.33, 0.26, 0.32], NAVY), E([0, 0.20, 0.50], [0.11, 0.07, 0.15], NAVY, [-24, 0, 0])], { k: 0.12, seg: 48, paint: (p, c) => lerp3(c, SNOW, smooth(-0.10, -0.17, p[2] + Math.max(0, Math.abs(p[0]) - 0.22) * 0.75)) });
        return m;
    }, body = build('PenguinBody');
    torso(build('PenguinTorso'));
    flipper('PenguinArm', NAVY);
    for (const s of [-1, 1]) body.blob('Fur', [E([s * 0.52, 0.52, 0], [0.13, 0.15, 0.17], NAVY), E([s * 0.68, 0.58, 0], [0.22, 0.065, 0.13], NAVY, [0, 0, s * 26]), E([s * 0.82, 0.66, 0], [0.12, 0.05, 0.10], NAVY, [0, 0, s * 32])], { k: 0.07, seg: 28 });
    const parts = [E([0, 0.34, 0], [0.48, 0.44, 0.45], NAVY), E([-0.21, 0.23, -0.19], [0.23, 0.20, 0.22], SNOW), E([0.21, 0.23, -0.19], [0.23, 0.20, 0.22], SNOW)], f = field(parts, 0.09), z = f.front(0, 0.26);
    head.blob('Fur', parts, { k: 0.09, seg: 60, paint: (p) => { // 臉的白色是兩個圓連起來，額頭中間留一撮深藍
        const x = Math.abs(p[0]), mask = Math.max(smooth(0.24, 0.215, Math.hypot(x - 0.19, p[1] - 0.36)), smooth(0.33, 0.30, Math.hypot(x * 0.9, p[1] - 0.14))) * smooth(-0.12, -0.18, p[2]);
        return lerp3(lerp3(NAVY, SNOW, mask), PINK, smooth(0.10, 0.05, Math.hypot(x - 0.31, p[1] - 0.22)) * mask * 0.65);
    } });
    head.blob('Paint', [E([0, 0.265, z - 0.07], [0.105, 0.05, 0.15], BEAK, [8, 0, 0]), E([0, 0.27, z + 0.02], [0.12, 0.07, 0.07], BEAK)], { k: 0.05, seg: 24 });
    eyes(eye, 0.19, f.front(0.19, 0.4), 0.1, 22);
    const hat = helmet('PenguinHat', 0.36, 0.30, hex(0xfff1d2), 0.8, 180); // 頭燈轉到後面，前面讓給護目鏡
    hat.ring('Rubber', 0.368, 0.05, { at: [0, 0.13, 0], col: hex(0x2f6fd0), seg: 28, scale: [1, 1.2, 1] });
    for (const s of [-1, 1]) {
        const at = new Xf([s * 0.155, 0.16, -0.335], [-78, 0, 0], 1, new Xf([0, 0, 0], [0, s * -8, 0]));
        hat.lathe('Steel', [[0, -0.02], [0.135, -0.02], [0.145, 0.03], [0.135, 0.075], [0.105, 0.08]], { xf: at, seg: 20, col: DARK, soft: true });
        hat.lathe('Gloss', [[0.108, 0.07], [0.07, 0.09], [0, 0.098]], { xf: at, seg: 20, col: GLASS, soft: true });
    }
    return [body, head, eye, hat];
}

function capybara() { // 棕色、方方的長鼻子、眼睛半閉，帽子上放一顆橘子
    const BROWN = hex(0xa8764c), LIGHT = hex(0xc9986a), NOSE = hex(0x5d4038), head = new Mesh('CapybaraHead'), eye = new Mesh('CapybaraEyes');
    const build = (name) => {
        const m = new Mesh(name);
        m.blob('Fur', [E([0, 0.32, 0.02], [0.57, 0.46, 0.50], BROWN), E([0, 0.24, -0.21], [0.37, 0.35, 0.31], LIGHT), E([-0.36, 0.46, -0.02], [0.22, 0.18, 0.22], BROWN), E([0.36, 0.46, -0.02], [0.22, 0.18, 0.22], BROWN)], { k: 0.12, seg: 44 });
        return m;
    }, body = build('CapybaraBody');
    arms(body, BROWN, mul(BROWN, 0.8));
    torso(build('CapybaraTorso'));
    arm('CapybaraArm', BROWN, mul(BROWN, 0.8));
    const parts = [E([0, 0.38, 0.06], [0.47, 0.42, 0.45], BROWN), E([0, 0.27, -0.26], [0.34, 0.28, 0.34], LIGHT), E([-0.17, 0.24, -0.42], [0.19, 0.20, 0.17], LIGHT), E([0.17, 0.24, -0.42], [0.19, 0.20, 0.17], LIGHT)], f = field(parts, 0.1);
    head.blob('Fur', parts, { k: 0.1, seg: 60, paint: (p, c) => lerp3(c, NOSE, smooth(0.30, 0.38, p[1] + (Math.abs(p[0]) > 0.16 ? -(Math.abs(p[0]) - 0.16) * 1.2 : 0)) * smooth(-0.40, -0.47, p[2])) });
    for (const s of [-1, 1]) {
        head.ball('Fur', [0.115, 0.13, 0.075], { at: [s * 0.39, 0.72, 0.16], rot: [0, s * -20, s * -28], col: BROWN, seg: 18 });
        head.ball('Fur', [0.07, 0.08, 0.04], { at: [s * 0.385, 0.715, 0.10], rot: [0, s * -20, s * -28], col: NOSE, seg: 14 });
        head.ball('Gloss', [0.026, 0.034, 0.014], { at: [s * 0.075, 0.385, f.front(0.075, 0.385) - 0.002], col: mul(NOSE, 0.45), seg: 10 });
        head.ball('Fur', [0.10, 0.052, 0.05], { at: [s * 0.29, 0.515, f.front(0.29, 0.5) + 0.004], rot: [0, s * -34, s * -8], col: mul(BROWN, 0.93), seg: 16 }); // 半閉的眼皮
    }
    head.tube('Paint', Array.from({ length: 9 }, (_, i) => { const x = (i / 8 - 0.5) * 0.3, y = 0.155 + x * x * 1.4; return [x, y, f.front(x, y) - 0.001]; }), 0.012, { col: NOSE, seg: 6 });
    for (const s of [-1, 1]) {
        const z = f.front(0.29, 0.46);
        eye.ball('Gloss', [0.062, 0.062, 0.04], { at: [s * 0.29, 0, z], rot: [0, s * -34, 0], col: BLACK, seg: 14 });
        eye.ball('Gloss', [0.02, 0.02, 0.012], { at: [s * 0.29 - 0.018, 0.014, z - 0.036], col: WHITE, seg: 8 });
    }
    const hat = helmet('CapybaraHat', 0.35, 0.26, hex(0x25b3a0), 0.9, 0), ORG = hex(0xff9a28);
    hat.ball('Paint', [0.185, 0.165, 0.185], { at: [0, 0.43, 0.03], seg: 24, paint: (d) => lerp3(ORG, mul(ORG, 0.86), smooth(0.86, 1, d[1])) });
    hat.box('Wood', [0.035, 0.07, 0.035], { at: [0, 0.61, 0.03], col: hex(0x7a5a3a), c: 0.01 });
    hat.ball('Paint', [0.115, 0.018, 0.055], { at: [0.10, 0.625, 0.03], rot: [0, 20, 16], col: hex(0x5cc24c), seg: 14 });
    return [body, head, eye, hat];
}

export function crew() {
    reseed(401);
    const frogFoot = new Mesh('FrogFoot'), LEAF = hex(0x67bf4b), paw = new Mesh('CapybaraFoot');
    frogFoot.blob('Paint', [[0, 0, 0.03, 0.09, 0.05, 0.10], [-0.10, -0.01, -0.14, 0.065, 0.035, 0.11], [0, -0.01, -0.18, 0.065, 0.035, 0.12], [0.10, -0.01, -0.14, 0.065, 0.035, 0.11]].map(([x, y, z, ...r]) => ({ at: [x, y, z], r, col: lift(LEAF, 0.12) })), { k: 0.07, seg: 24, center: [0, 0, -0.05] });
    paw.ball('Fur', [0.135, 0.085, 0.19], { at: [0, 0, -0.03], col: hex(0x8a5f3d), seg: 16 });
    return glb('Crew', [...chicken(), ...frog(), ...penguin(), ...capybara(), frogFoot, paw]);
}
