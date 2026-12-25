// 疊在隊友頭上時用的：拆掉手臂的身體、自己會動的手臂與翅膀、被敲出來的紅印與腫包、快要復活時帽燈的光暈。
import { glb, hex, ID, lerp3, Mesh, smooth } from './mesh.mjs';

const E = (at, r, col, rot) => ({ at, r, col, rot }), RED = hex(0xe8463c), SKIN = hex(0xffb39c), WHITE = [1, 1, 1];
/** 每一隻的身體與手臂，由做身體的地方放進來。 */
const parts = [];
/** 圓滾滾的手臂：原點在肩膀，往 +Y 伸 0.42 m，左右共用；往哪裡伸、拉多長由程式決定。 */
export function arm(name, col, hand, r = 1) {
    const m = new Mesh(name);
    m.limb('Fur', [[0, 0, 0], [0, 0.2, 0], [0, 0.36, 0]], [0.145 * r, 0.13 * r, 0.115 * r], { col });
    m.ball('Fur', [0.135 * r, 0.13 * r, 0.145 * r], { at: [0, 0.42, 0], col: hand, seg: 16 });
    parts.push(m);
}
/** 翅膀：和手臂同樣的原點與方向，三根羽毛前後排開。 */
export function wing(name, col, tip) {
    const m = new Mesh(name);
    m.blob('Fur', [E([0, 0.08, 0], [0.13, 0.20, 0.21], col), E([0, 0.32, -0.12], [0.07, 0.16, 0.085], tip), E([0, 0.36, 0.01], [0.07, 0.18, 0.085], tip), E([0, 0.30, 0.14], [0.07, 0.15, 0.085], tip)], { k: 0.07, seg: 28 });
    parts.push(m);
}
/** 企鵝的鰭：一整片。 */
export function flipper(name, col) {
    const m = new Mesh(name);
    m.blob('Fur', [E([0, 0.08, 0], [0.12, 0.17, 0.17], col), E([0, 0.28, 0], [0.06, 0.24, 0.13], col)], { k: 0.07, seg: 26 });
    parts.push(m);
}
export const torso = (mesh) => { parts.push(mesh); };

/** 被敲的痕跡，原點貼在頭皮上、+Y 朝外：手印的顏色由材質決定；腫包越大顏色越紅，上面貼著交叉的繃帶。 */
function marks() {
    const slap = new Mesh('SlapMark'), lump = new Mesh('Lump'), halo = new Mesh('Halo');
    slap.ball('Paint', [0.095, 0.02, 0.08], { at: [0, 0, 0.03], seg: 16 });
    for (const [x, z, turn] of [[-0.105, -0.035, 26], [-0.038, -0.088, 8], [0.038, -0.088, -8], [0.105, -0.035, -26]]) slap.ball('Paint', [0.031, 0.018, 0.042], { at: [x, 0, z], rot: [0, turn, 0], seg: 12 });
    lump.ball('Paint', [0.17, 0.20, 0.17], { at: [0, 0.05, 0], seg: 22, paint: (d) => lerp3(SKIN, RED, smooth(-0.1, 0.9, d[1])) });
    lump.ball('Gloss', [0.034, 0.022, 0.034], { at: [-0.075, 0.195, 0.055], rot: [0, 0, 32], col: WHITE, seg: 10 });
    for (const turn of [45, -45]) lump.box('Cloth', [0.25, 0.016, 0.062], { at: [0, 0.252 + (turn < 0 ? 0.008 : 0), 0], rot: [0, turn, 0], col: hex(0xffe2b8), c: 0.007, seg: 1, warp: (p) => [p[0], p[1] - p[0] * p[0] * 3, p[2]] });
    const g = halo.group('Halo'), rings = [[0, 1], [0.14, 0.62], [0.32, 0.27], [0.58, 0.08], [1, 0]], N = 28; // 正面朝 +Z；中間亮、邊緣全黑，用加亮的方式畫
    const rows = rings.map(([r, k]) => Array.from({ length: N + 1 }, (_, i) => { const a = i / N * Math.PI * 2; return halo.vert(g, ID, [Math.cos(a) * r, Math.sin(a) * r, 0], [0, 0, 1], [0.5, 0.5], [k, k, k]); }));
    for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < N; j++) { halo.tri(g, rows[i][j], rows[i + 1][j], rows[i + 1][j + 1]); halo.tri(g, rows[i][j], rows[i + 1][j + 1], rows[i][j + 1]); }
    return [slap, lump, halo];
}

/** 前面的身體與手臂都放進來之後才呼叫。 */
export const stack = () => glb('Stack', [...parts, ...marks()]);
