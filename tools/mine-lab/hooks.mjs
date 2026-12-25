// 連接繩用的：車頭兩側的發射座、飛出去的三爪鉤、車尾的兩個鉤環、雙鑼門的大拉環。
import { bolt, DARK, glb, hex, lerp3, Mesh, ORANGE, RIM, STEEL } from './mesh.mjs';

const RED = hex(0xf0463a), TIP = hex(0xfff0d8), CORD = hex(0xffe0a0), CORD2 = hex(0xe2a24e);

/** 發射座：夾在車斗前緣，原點在上緣；後面是捲著繩子的捲筒，前面是朝 -Z 的短管。 */
function mount() {
    const m = new Mesh('HookMount');
    m.box('Steel', [0.24, 0.07, 0.34], { at: [0, 0.03, 0.02], col: STEEL, edge: RIM, seg: 2 });
    for (const x of [-0.11, 0.11]) m.box('Steel', [0.045, 0.24, 0.20], { at: [x, 0.15, 0.10], col: STEEL, edge: RIM, seg: 2 });
    m.lathe('Steel', [[0.145, -0.085], [0.145, -0.06], [0.05, -0.06], [0.05, 0.06], [0.145, 0.06], [0.145, 0.085]], { at: [0, 0.22, 0.10], rot: [0, 0, 90], seg: 20, col: ORANGE });
    for (let i = 0; i < 4; i++) m.ring('Cloth', 0.098, 0.026, { at: [-0.042 + i * 0.028, 0.22, 0.10], rot: [0, 0, 90], seg: 18, col: i % 2 ? CORD2 : CORD });
    m.lathe('Steel', [[0.055, 0], [0.085, 0], [0.085, 0.17], [0.105, 0.19], [0.105, 0.24], [0.06, 0.24], [0.05, 0.2]], { at: [0, 0.19, -0.04], rot: [-90, 0, 0], seg: 18, col: STEEL });
    bolt(m, [0.135, 0.22, 0.10], [0, 0, -90], 0.045);
    bolt(m, [-0.135, 0.22, 0.10], [0, 0, 90], 0.045);
    return m;
}

/** 三爪鉤：原點在尾端綁繩子的小環，爪子朝 -Z 張開、尖端往回彎。圓頭短胖，看起來像玩具。 */
function head() {
    const m = new Mesh('HookHead');
    m.ring('Steel', 0.06, 0.024, { at: [0, 0, 0], rot: [0, 0, 90], seg: 16, col: RIM });
    m.lathe('Steel', [[0, 0.03], [0.05, 0.03], [0.05, 0.10], [0.075, 0.12], [0.075, 0.17], [0.05, 0.19], [0.05, 0.30], [0, 0.34]], { rot: [-90, 0, 0], seg: 16, col: ORANGE });
    for (let i = 0; i < 3; i++) {
        const a = (i / 3 + 0.25) * Math.PI * 2, at = (r, z) => [Math.cos(a) * r, Math.sin(a) * r, z];
        const path = [[0, -0.28], [0.09, -0.36], [0.18, -0.355], [0.235, -0.28], [0.245, -0.19], [0.225, -0.13]];
        m.tube('Paint', path.map(([r, z]) => at(r, z)), [0.055, 0.058, 0.054, 0.048, 0.04, 0.03], { seg: 10, col: RED });
        m.ball('Paint', [0.034, 0.034, 0.05], { at: at(0.222, -0.115), col: TIP, seg: 10 });
    }
    return m;
}

/** 車尾的鉤環：原點在車斗後緣，環面朝後（+Z），後面的人一眼看得到。 */
function tail() {
    const m = new Mesh('TailRing');
    m.box('Steel', [0.17, 0.10, 0.09], { at: [0, 0, 0.02], col: DARK, edge: STEEL, seg: 2 });
    for (const x of [-0.055, 0.055]) bolt(m, [x, 0, 0.065], [90, 0, 0], 0.024);
    m.ring('Paint', 0.135, 0.036, { at: [0, -0.13, 0.085], rot: [90, 0, 0], seg: 26, col: lerp3(ORANGE, [1, 1, 1], 0.12) });
    return m;
}

/** 雙鑼門的拉環：原點在頂端，往下垂；環面朝玩家（+Z）。 */
function pull() {
    const m = new Mesh('PullRing');
    m.lathe('Steel', [[0, 0.06], [0.07, 0.06], [0.09, 0], [0.07, -0.06], [0, -0.06]], { at: [0, 0, 0], seg: 16, col: STEEL, soft: true });
    m.ring('Paint', 0.40, 0.085, { at: [0, -0.46, 0], rot: [90, 0, 0], seg: 36, col: RED });
    for (let i = 0; i < 6; i++) { const a = (i + 0.5) / 6 * Math.PI * 2; m.ring('Cloth', 0.088, 0.03, { at: [Math.cos(a) * 0.40, -0.46 + Math.sin(a) * 0.40, 0], rot: [0, 0, a * 180 / Math.PI], seg: 12, col: TIP }); }
    return m;
}

export const hooks = () => glb('Grapple', [mount(), head(), tail(), pull()]);
