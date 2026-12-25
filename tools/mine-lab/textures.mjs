// 產生礦坑測試場的替代貼圖，v0.3 明亮卡通版：大色塊、少量淡筆觸，不做鏽斑、毛絲與細木紋。
// 執行：node tools/mine-lab/textures.mjs [wood rock contact shaft cave ripple chevron]，不給參數會全部重做。
// 只寫入 assets/mine/textures/*.png；.meta 若已存在就保留，不會動到 UUID。
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { uuidOf } from './lib.mjs';

const only = process.argv.slice(2);
const want = (group) => !only.length || only.includes(group);
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../assets/mine/textures');
mkdirSync(OUT, { recursive: true });

// ---------- PNG ----------
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4);
    return out;
};
function png(name, w, h, channels, pixel) {
    const raw = Buffer.alloc((w * channels + 1) * h);
    let p = 0;
    for (let y = 0; y < h; y++) {
        raw[p++] = 0;
        for (let x = 0; x < w; x++) {
            const c = pixel(x, y);
            for (let k = 0; k < channels; k++) raw[p++] = Math.max(0, Math.min(255, Math.round(c[k])));
        }
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = channels === 4 ? 6 : 2;
    writeFileSync(join(OUT, name + '.png'), Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
    ]));
    console.log(name, w + 'x' + h);
}

// ---------- meta（固定 UUID，貼圖要開 mipmap 與非等向過濾，斜看木板才不會閃） ----------
function meta(name, type, alpha, wrap) {
    const file = join(OUT, name + '.png.meta');
    if (existsSync(file)) return;
    const uuid = uuidOf('tex/' + name);
    const sub = type === 'texture' ? {
        '6c48a': {
            importer: 'texture', uuid: `${uuid}@6c48a`, displayName: name, id: '6c48a', name: 'texture',
            userData: { wrapModeS: wrap, wrapModeT: wrap, minfilter: 'linear', magfilter: 'linear', mipfilter: 'linear', anisotropy: 8, isUuid: true, imageUuidOrDatabaseUri: uuid, visible: false },
            ver: '1.0.22', imported: true, files: ['.json'], subMetas: {},
        },
    } : {};
    writeFileSync(file, JSON.stringify({
        ver: '1.0.27', importer: 'image', imported: true, uuid, files: ['.json', '.png'], subMetas: sub,
        userData: { type, fixAlphaTransparencyArtifacts: false, hasAlpha: alpha, ...(type === 'texture' ? { redirect: `${uuid}@6c48a` } : {}) },
    }, null, 2));
}

// ---------- 可平鋪雜訊 ----------
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const mod = (a, n) => ((a % n) + n) % n;
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const mix = (a, b, t) => a + (b - a) * t;
const step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function noise(x, y, px, py, s) { // -1..1，週期 px、py
    const xi = Math.floor(x), yi = Math.floor(y), u = fade(x - xi), v = fade(y - yi);
    const g = (a, b) => hash(mod(a, px), mod(b, py), s);
    return mix(mix(g(xi, yi), g(xi + 1, yi), u), mix(g(xi, yi + 1), g(xi + 1, yi + 1), u), v) * 2 - 1;
}
const fbm = (x, y, px, py, s, oct) => { let a = 0, k = 0.5, f = 1; for (let i = 0; i < oct; i++) { a += k * noise(x * f, y * f, px * f, py * f, s + i); k *= 0.5; f *= 2; } return a; };
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const scale3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

const hex = (h) => [h >> 16 & 255, h >> 8 & 255, h & 255];
let seed = 9;
const rnd = (a = 0, b = 1) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return a + (b - a) * seed / 4294967296; };
/** 一筆：中間寬、兩端收尖，邊緣略帶乾筆感。d 是橫向距離、t 是 -1..1 的長向位置，回傳 0..1。 */
const stroke = (d, t, half, rough) => { const w = half * Math.pow(Math.max(0, 1 - t * t), 0.55); return w <= 0 ? 0 : 1 - step(w * 0.62, w, Math.abs(d) + rough * half * 0.35); };

// ---------- 木材：四條 1 m 寬、8 m 長的板子並排，V 方向可平鋪。蜂蜜黃底，每塊板約兩三筆 ----------
if (want('wood')) {
    const w = 1024, h = 1024, ppu = 256, ppv = 128, HONEY = hex(0xe6ae63), DARK = hex(0xc98c49), LIGHT = hex(0xf3c684);
    const strips = Array.from({ length: 4 }, (_, k) => ({
        strokes: Array.from({ length: 5 }, (_, i) => ({ u: [0.24, 0.70, 0.42, 0.82, 0.16][i] + rnd(-0.06, 0.06), v: i * 1.6 + rnd(0, 0.7), len: rnd(0.7, 1.5), half: rnd(0.022, 0.04), bow: rnd(-0.05, 0.05), k: rnd(0.45, 0.75) })),
        knot: k % 2 ? null : [rnd(0.35, 0.65), rnd(1, 7)],
    }));
    png('WoodAlbedo', w, h, 3, (x, y) => {
        const k = Math.floor(x / ppu), s = strips[k], u = (x % ppu) / ppu, v = y / ppv;
        let c = mix3(HONEY, LIGHT, 0.22 + 0.22 * noise(u * 1.5, v * 0.5, 64, 4, 40 + k));
        for (const q of s.strokes) {
            const t = (mod(v - q.v + 4, 8) - 4) / q.len, d = u - q.u - q.bow * t * t, r = noise(u * 26, v * 5, 64, 40, 60 + k);
            c = mix3(c, DARK, stroke(d, t, q.half, r) * q.k * 0.8);
            c = mix3(c, LIGHT, stroke(d - q.half * 1.7, t * 1.15, q.half * 0.55, r) * 0.7);
        }
        if (s.knot) { const d = Math.hypot(u - s.knot[0], (mod(v - s.knot[1] + 4, 8) - 4) * 0.55); c = mix3(c, DARK, (1 - step(0.03, 0.045, d)) * 0.85 + (step(0.062, 0.07, d) - step(0.08, 0.09, d)) * 0.55); }
        return c;
    });
    meta('WoodAlbedo', 'texture', false, 'repeat');
}

// ---------- 岩石：顏色由頂點色決定，這裡只有接近白色的寬筆觸 ----------
if (want('rock')) {
    const n = 512, dabs = Array.from({ length: 46 }, () => ({ x: rnd(), y: rnd(), a: rnd(-0.5, 0.25), len: rnd(0.10, 0.22), half: rnd(0.018, 0.042), k: rnd(-1, 1) }));
    png('RockAlbedo', n, n, 3, (x, y) => {
        const u = x / n, v = y / n; let k = 238 + 7 * noise(u * 3, v * 3, 3, 3, 320);
        const r = noise(u * 24, v * 24, 24, 24, 340);
        for (const q of dabs) { const dx = mod(u - q.x + 0.5, 1) - 0.5, dy = mod(v - q.y + 0.5, 1) - 0.5, c = Math.cos(q.a), s = Math.sin(q.a); k += stroke(dy * c - dx * s, (dx * c + dy * s) / q.len, q.half, r) * q.k * 13; }
        return [k, k, k];
    });
    meta('RockAlbedo', 'texture', false, 'repeat');
}

// ---------- 接觸陰影：車斗下較寬的半影＋四個輪子最深（畫布 3.2 m x 3.6 m） ----------
if (want('contact')) png('ContactShadow', 256, 256, 4, (x, y) => {
    const px = (x / 255 - 0.5) * 3.2, pz = (y / 255 - 0.5) * 3.6;
    const box = Math.hypot(Math.max(0, Math.abs(px) - 0.62), Math.max(0, Math.abs(pz) - 0.85));
    let a = 0.56 * (1 - step(0, 0.8, box));
    for (const sx of [-0.86, 0.86]) for (const sz of [-0.78, 0.78]) a = Math.max(a, 0.84 * Math.exp(-(((px - sx) / 0.21) ** 2 + ((pz - sz) / 0.32) ** 2)));
    a *= 1 - step(0.84, 1, Math.max(Math.abs(px) / 1.6, Math.abs(pz) / 1.8));
    return [52, 26, 44, a * 255]; // 帶紫褐色，不用純黑
});
meta('ContactShadow', 'texture', true, 'clamp-to-edge');

// ---------- 洞口光束 ----------
if (want('shaft')) png('LightShaft', 64, 256, 4, (x, y) => {
    const a = Math.pow(Math.sin(Math.PI * x / 63), 2) * step(0, 0.12, y / 255) * Math.pow(1 - y / 255, 1.3);
    return [255, 255, 255, a * 255];
});
meta('LightShaft', 'texture', true, 'clamp-to-edge');

// ---------- 水波：一格一格的亮邊，兩張錯開疊起來像水面的光紋；岩漿也用它當裂縫 ----------
if (want('ripple')) {
    const n = 256, cells = 6, dot = (a, b) => [(a + 0.15 + 0.7 * hash(mod(a, cells), mod(b, cells), 71)) / cells, (b + 0.15 + 0.7 * hash(mod(a, cells), mod(b, cells), 72)) / cells];
    png('Ripple', n, n, 3, (x, y) => {
        const u = x / n + 0.02 * noise(x / n * 6, y / n * 6, 6, 6, 73), v = y / n + 0.02 * noise(x / n * 6, y / n * 6, 6, 6, 74), a = Math.floor(u * cells), b = Math.floor(v * cells), near = [];
        for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const [p, q] = dot(a + i, b + j); near.push(Math.hypot(u - p, v - q)); }
        near.sort((p, q) => p - q);
        const k = 255 * (1 - step(0, 0.055, near[1] - near[0]));
        return [k, k, k];
    });
}
meta('Ripple', 'texture', false, 'repeat');

// ---------- 往前的箭頭（貼圖的 v 往上是前方）：輸送帶與加速地板 ----------
if (want('chevron')) png('Chevron', 128, 128, 3, (x, y) => {
    const u = Math.abs(x / 127 - 0.5) * 2, v = mod(1 - y / 128 + u * 0.42, 1), k = 255 * step(0.12, 0.16, v) * (1 - step(0.4, 0.44, v)) * (1 - step(0.80, 0.86, u));
    return [k, k, k];
});
meta('Chevron', 'texture', false, 'repeat');

// ---------- 洞窟全景：青綠岩頂、淡青冷霧，左前上方的洞口透出暖光。-Z 在畫面中央 ----------
if (want('cave')) png('CavePanorama', 1024, 512, 3, (x, y) => {
    const lon = (x / 1024 - 0.5) * 360, lat = 90 - y / 512 * 180, u = x / 1024;
    const rock = fbm(u * 14, y / 512 * 7, 14, 7, 601, 3);
    let c = mix3([126, 206, 216], [78, 166, 184], step(-4, 26, lat + rock * 9));       // 霧往上變深
    c = mix3(c, [36, 104, 124], step(22, 60, lat + rock * 26));                           // 岩頂
    c = mix3(c, [40, 112, 146], step(0, 60, -lat + rock * 8));                            // 深谷
    const a = (lon + 52) / 30, b = (lat - 40 - rock * 10 - (lon + 52) * 0.22) / 14, d = Math.hypot(a, b) + rock * 0.4;
    c = mix3(c, [255, 238, 200], (1 - step(0.55, 2.4, d)) * 0.7);
    return mix3(c, [255, 251, 236], 1 - step(0.45, 0.72, d));
});
meta('CavePanorama', 'texture cube', false, 'repeat');
