// 從場景導出規則用的地圖：node tools/net/export-map.mjs [--check]
// 讀 MineDuoLab.scene 裡 World 底下的方塊碰撞體與存點光圈，寫成 assets/mine/scripts/sim/DuoYard.ts。
// 伺服器和每台電腦都用這一份，所以在編輯器裡搬了木箱、光圈或改了地板之後要重跑；--check 只檢查有沒有過期。
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = (p) => fileURLToPath(new URL(`../../assets/mine/${p}`, import.meta.url));
const OUT = path('scripts/sim/DuoYard.ts');
/** 起點，以及光圈比地板高多少（貼在同一個高度會閃爍） */
const START = [0, 0, -4.5], LIFT = 0.004;

const mul = ([a, b, c, d], [e, f, g, h]) => [d * e + a * h + b * g - c * f, d * f - a * g + b * h + c * e, d * g + a * f - b * e + c * h, d * h - a * e - b * f - c * g];
const spin = ([x, y, z, w], [a, b, c]) => { const u = 2 * (y * c - z * b), v = 2 * (z * a - x * c), t = 2 * (x * b - y * a); return [a + w * u + y * t - z * v, b + w * v + z * u - x * t, c + w * t + x * v - y * u]; };
const xyz = (v) => [v.x, v.y, v.z], round = (v) => Math.round(v * 1e6) / 1e6 + 0;

export function exportMap() {
    const all = JSON.parse(readFileSync(path('scenes/MineDuoLab.scene'), 'utf8'));
    const parent = (n) => (n._parent ? all[n._parent.__id__] : null);
    /** 節點在世界中的位置、旋轉、縮放；用到的節點都沒有「父層不等比縮放又旋轉」的情況 */
    const world = (n) => {
        if (!n || n.__type__ === 'cc.Scene') return { at: [0, 0, 0], turn: [0, 0, 0, 1], scale: [1, 1, 1] };
        const up = world(parent(n)), q = n._lrot, local = xyz(n._lpos).map((v, i) => v * up.scale[i]);
        return { at: spin(up.turn, local).map((v, i) => v + up.at[i]), turn: mul(up.turn, [q.x, q.y, q.z, q.w]), scale: xyz(n._lscale).map((v, i) => v * up.scale[i]) };
    };
    const inside = (n) => n && (n._name === 'World' || inside(parent(n))), shown = (n) => !n || n._active !== false && shown(parent(n));
    const parts = all.filter((c) => /^cc\.\w*Collider$/.test(c.__type__) && c._enabled && !c._isTrigger && inside(all[c.node.__id__]) && shown(all[c.node.__id__]));
    const other = parts.find((c) => c.__type__ !== 'cc.BoxCollider');
    if (other) throw new Error(`規則只認得方塊碰撞體，場景裡有 ${other.__type__}（${all[other.node.__id__]._name}）`);
    const boxes = parts.map((c) => {
        const { at, turn, scale } = world(all[c.node.__id__]), centre = spin(turn, xyz(c._center).map((v, i) => v * scale[i]));
        return [...centre.map((v, i) => v + at[i]), ...xyz(c._size).map((v, i) => Math.abs(v * scale[i]) / 2), ...turn].map(round);
    });
    const rings = all.filter((n) => n.__type__ === 'cc.Node' && n._name === 'CheckRing' && inside(n) && shown(n)).map((n) => world(n).at).sort((a, b) => b[2] - a[2]);
    if (!rings.length) throw new Error('場景裡找不到存點光圈 CheckRing');
    const checkpoints = [START, ...rings.map(([x, y, z]) => [x, y - LIFT, z].map(round))];
    const version = createHash('md5').update(JSON.stringify([boxes, checkpoints])).digest('hex').slice(0, 8);
    return { version, boxes, text: `import type { MapData } from './Course';

// 由 tools/net/export-map.mjs 從 MineDuoLab.scene 產生，不要手改。場景的碰撞體或存點改了要重跑。
export const DUO_YARD: MapData = {
    name: 'duo-yard',
    version: '${version}',
    checkpoints: ${JSON.stringify(checkpoints)},
    boxes: [
${boxes.map((b) => `        [${b.join(', ')}],`).join('\n')}
    ],
};
` };
}

const { version, boxes, text } = exportMap(), current = existsSync(OUT) && readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') === text;
if (process.argv.includes('--check')) {
    if (!current) { console.error('場景的碰撞體改過了，請執行 node tools/net/export-map.mjs 重新導出地圖。'); process.exit(1); }
} else {
    if (!current) writeFileSync(OUT, text);
    console.log(`地圖 ${version}：${boxes.length} 塊${current ? '，沒有變動' : ''}`);
}
