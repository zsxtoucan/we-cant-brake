// 【備份】v0.2 寫實版外觀。重跑會覆蓋 assets/mine 目前的 v0.3 卡通版：依序 textures → models → 編輯器重新整理 → scene --force。
// 產生礦坑光影測試場用的替代貼圖。執行：node tools/mine-lab-v0.2/textures.mjs [wood rock iron fur contact shaft cave]
// 不給參數會全部重做（約 35 秒），給組別名稱就只做那幾組。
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

/** 由高度圖算法線。y 向上（OpenGL 式），影像 y 往下，所以 dy 要反向。 */
function normals(name, w, h, height, strength, xWrap = (x) => mod(x, w)) {
    png(name, w, h, 3, (x, y) => {
        const at = (a, b) => height[mod(b, h) * w + xWrap(a, x)];
        const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
        const l = Math.hypot(dx, dy, 1);
        return [(dx / l * 0.5 + 0.5) * 255, (dy / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255];
    });
}

// ---------- 木材：四條 1 m 寬、8 m 長的板子並排，V 方向可平鋪 ----------
if (want('wood')) {
    const w = 1024, h = 2048, ppm = 256;
    const strips = [
        { cx: 0.42, seed: 11, knots: [[0.70, 1.7], [0.26, 5.9]], tone: 0.0 },
        { cx: -0.55, seed: 37, knots: [[0.32, 3.4]], tone: 0.35 },
        { cx: 0.60, seed: 71, knots: [[0.18, 6.8]], tone: 0.15 },
        { cx: 1.45, seed: 97, knots: [[0.75, 4.6], [0.4, 0.8]], tone: 0.6 },
    ];
    const height = new Float32Array(w * h), col = new Array(w * h), rough = new Float32Array(w * h), ao = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const s = strips[Math.floor(x / ppm)], u = (x % ppm) / ppm, v = y / ppm, i = y * w + x;
        let r0 = u - s.cx + 0.10 * noise(u * 1.3 + 5, v * 0.5, 64, 4, s.seed) + 0.025 * noise(u * 5, v * 1.5, 64, 12, s.seed + 1);
        const depth = 0.10 + 0.42 * Math.abs(fbm(3.5, v * 0.375, 64, 3, s.seed + 2, 2)) * 1.8;
        let r = Math.hypot(r0, depth), knot = 0;
        for (const [ku, kv] of s.knots) {
            const dv = (mod(v - kv + 4, 8) - 4) * 0.55, d = Math.hypot(u - ku, dv);
            r += 0.20 * Math.exp(-(d * d) / 0.012);
            knot = Math.max(knot, 1 - step(0.02, 0.055, d + 0.008 * noise(u * 40, v * 40, 64, 320, s.seed)));
        }
        const ring = r * 17 + 0.25 * noise(u * 9, v * 2, 64, 16, s.seed + 3), f = ring - Math.floor(ring);
        const late = Math.pow(f < 0.86 ? f / 0.86 : (1 - f) / 0.14, 2.6);                       // 年輪：慢慢變深、突然變淺
        const fibre = 0.6 * noise(u * 90, v * 5, 256, 40, s.seed + 4) + 0.4 * noise(u * 200, v * 14, 256, 112, s.seed + 5);
        const pore = step(0.62, 0.95, noise(u * 130, v * 11, 256, 88, s.seed + 6));
        const wear = fbm(u * 2.2, v * 1, 64, 8, s.seed + 7, 4);
        const damp = step(0.10, 0.42, fbm(u * 1.4 + 9, v * 0.75, 64, 6, s.seed + 8, 3));
        let c = mix3([203, 156, 104], [139, 88, 48], Math.min(1, late * 0.62 + s.tone * 0.35));
        c = scale3(c, 1 + fibre * 0.075 + wear * 0.16 - pore * 0.13);
        c = mix3(c, [164, 138, 110], step(0.05, 0.5, wear) * 0.30);                               // 磨白
        c = scale3(mix3(c, [70, 40, 22], knot * 0.85), 1 - damp * 0.16);
        col[i] = c;
        height[i] = -late * 0.55 + fibre * 0.40 - pore * 0.55 - knot * 0.4 + wear * 0.5;
        rough[i] = Math.min(1, 0.72 + fibre * 0.05 - late * 0.08 + pore * 0.1 - damp * 0.24);      // 乾濕粗糙度差
        ao[i] = 1 - pore * 0.3 - 0.35 * (1 - step(0, 0.03, Math.min(u, 1 - u)));
    }
    png('WoodAlbedo', w, h, 3, (x, y) => col[y * w + x]);
    normals('WoodNormal', w, h, height, 1.1, (a, x) => Math.max(Math.floor(x / ppm) * ppm, Math.min(Math.floor(x / ppm) * ppm + ppm - 1, a)));
    png('WoodPbr', w, h, 3, (x, y) => [ao[y * w + x] * 255, rough[y * w + x] * 255, 0]);
    for (const n of ['WoodAlbedo', 'WoodNormal', 'WoodPbr']) meta(n, 'texture', false, 'repeat');
}

// ---------- 岩石 ----------
if (want('rock')) {
    const n = 1024, height = new Float32Array(n * n);
    const ridge = (x, y, p, s) => { let a = 0, k = 0.5, f = 1; for (let i = 0; i < 6; i++) { a += k * (1 - Math.abs(noise(x * f, y * f, p * f, p * f, s + i)) * 2); k *= 0.52; f *= 2; } return a; };
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const u = x / n * 5, v = y / n * 5;
        const wx = 0.5 * fbm(u, v, 5, 5, 201, 3), wy = 0.5 * fbm(u, v, 5, 5, 231, 3);
        height[y * n + x] = ridge(u + wx, v * 1 + wy, 5, 260) * 0.7 + 0.3 * fbm(u * 8, v * 8, 40, 40, 290, 3);
    }
    png('RockAlbedo', n, n, 3, (x, y) => {
        const u = x / n * 5, v = y / n * 5, t = height[y * n + x];
        const c = mix3([74, 72, 78], [142, 134, 126], step(-0.25, 0.75, t));
        return scale3(mix3(c, [128, 104, 80], step(0.05, 0.45, fbm(u, v, 5, 5, 320, 4)) * 0.45), 1 + 0.12 * noise(u * 60, v * 60, 300, 300, 340));
    });
    normals('RockNormal', n, n, height, 5);
    for (const k of ['RockAlbedo', 'RockNormal']) meta(k, 'texture', false, 'repeat');
}

// ---------- 舊鋼：磨亮處才是金屬，鏽斑按非金屬處理 ----------
if (want('iron')) {
    const n = 512, rust = new Float32Array(n * n), height = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const u = x / n * 6, v = y / n * 6;
        rust[y * n + x] = step(0.02, 0.28, fbm(u, v, 6, 6, 401, 5));
        height[y * n + x] = rust[y * n + x] * (0.5 + 0.5 * noise(u * 16, v * 16, 96, 96, 420)) + 0.25 * noise(u * 5, v * 5, 30, 30, 430);
    }
    png('IronAlbedo', n, n, 3, (x, y) => {
        const r = rust[y * n + x], g = 1 + 0.12 * noise(x / n * 90, y / n * 90, 90, 90, 440);
        return scale3(mix3([112, 110, 108], [96, 56, 34], r), g);
    });
    normals('IronNormal', n, n, height, 1.6);
    png('IronPbr', n, n, 3, (x, y) => { const r = rust[y * n + x]; return [255, mix(0.46, 0.88, r) * 255, (1 - r) * 235]; });
    for (const k of ['IronAlbedo', 'IronNormal', 'IronPbr']) meta(k, 'texture', false, 'repeat');
}

// ---------- 毛絨：短纖維，顏色由頂點色決定，這裡只有明暗 ----------
if (want('fur')) {
    const n = 512, height = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const u = x / n, v = y / n, bend = 0.35 * noise(u * 6, v * 6, 6, 6, 501);
        height[y * n + x] = 0.6 * noise((u + bend * 0.06) * 80, v * 16, 80, 16, 510) + 0.4 * noise((u - bend * 0.05) * 150, v * 34, 150, 34, 520);
    }
    png('FurAlbedo', n, n, 3, (x, y) => { const k = 226 + 26 * height[y * n + x] + 8 * noise(x / n * 5, y / n * 5, 5, 5, 530); return [k, k, k]; });
    normals('FurNormal', n, n, height, 1.5);
    for (const k of ['FurAlbedo', 'FurNormal']) meta(k, 'texture', false, 'repeat');
}

// ---------- 接觸陰影：車斗下較寬的半影＋四個輪子最深（畫布 3.2 m x 3.6 m） ----------
if (want('contact')) png('ContactShadow', 256, 256, 4, (x, y) => {
    const px = (x / 255 - 0.5) * 3.2, pz = (y / 255 - 0.5) * 3.6;
    const box = Math.hypot(Math.max(0, Math.abs(px) - 0.62), Math.max(0, Math.abs(pz) - 0.85));
    let a = 0.62 * (1 - step(0, 0.75, box));
    for (const sx of [-0.86, 0.86]) for (const sz of [-0.78, 0.78]) a = Math.max(a, 0.92 * Math.exp(-(((px - sx) / 0.17) ** 2 + ((pz - sz) / 0.30) ** 2)));
    a *= 1 - step(0.84, 1, Math.max(Math.abs(px) / 1.6, Math.abs(pz) / 1.8));
    return [0, 0, 0, a * 255];
});
meta('ContactShadow', 'texture', true, 'clamp-to-edge');

// ---------- 洞口光束 ----------
if (want('shaft')) png('LightShaft', 64, 256, 4, (x, y) => {
    const a = Math.pow(Math.sin(Math.PI * x / 63), 2) * step(0, 0.12, y / 255) * Math.pow(1 - y / 255, 1.3);
    return [255, 255, 255, a * 255];
});
meta('LightShaft', 'texture', true, 'clamp-to-edge');

// ---------- 洞窟全景：下方冷霧、上方岩頂，左前上方一道裂隙透出暖光。-Z 在畫面中央 ----------
if (want('cave')) png('CavePanorama', 2048, 1024, 3, (x, y) => {
    const lon = (x / 2048 - 0.5) * 360, lat = 90 - y / 1024 * 180, u = x / 2048;
    const rock = fbm(u * 24, y / 1024 * 12, 24, 12, 601, 6);
    let c = mix3([150, 170, 190], [96, 116, 140], step(-4, 24, lat + rock * 9));       // 霧往上變深
    c = mix3(c, [44, 50, 64], step(20, 58, lat + rock * 26));                             // 岩頂
    c = mix3(c, [58, 78, 104], step(0, 60, -lat + rock * 8));                             // 深谷
    c = scale3(c, 1 + rock * 0.28 * step(2, 26, Math.abs(lat)));
    const a = (lon + 52) / 30, b = (lat - 38 - rock * 10 - (lon + 52) * 0.22) / 13, d = Math.hypot(a, b) + rock * 0.55;
    c = mix3(c, [255, 226, 178], (1 - step(0.55, 2.3, d)) * 0.55);
    return mix3(c, [255, 247, 226], 1 - step(0.45, 0.72, d));
});
meta('CavePanorama', 'texture cube', false, 'repeat');
