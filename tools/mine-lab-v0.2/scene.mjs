// 【備份】v0.2 寫實版外觀。重跑會覆蓋 assets/mine 目前的 v0.3 卡通版：依序 textures → models → 編輯器重新整理 → scene --force。
// 產生 MineLightingLab 的材質、物理材質、腳本 meta 與場景。
// 執行：node tools/mine-lab-v0.2/scene.mjs [--force]
// 場景已存在時預設拒絕覆寫，避免蓋掉在編輯器裡調過的內容；--force 才會重建。
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { uuidOf } from './lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..'), A = (p) => join(ROOT, 'assets/mine', p);
const force = process.argv.includes('--force'), SCENE = 'scenes/MineLightingLab.scene';
if (existsSync(A(SCENE)) && !force) { console.error('場景已存在；確定要重建請加 --force'); process.exit(1); }
for (const d of ['materials', 'scenes', 'scripts']) mkdirSync(A(d), { recursive: true });

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const compress = (uuid, keep) => { const h = uuid.replace(/-/g, ''); let o = h.slice(0, keep); for (let i = keep; i < 32; i += 3) { const v = parseInt(h.slice(i, i + 3), 16); o += B64[v >> 6] + B64[v & 63]; } return o; };
const metaFile = (rel, ver, importer, files, key) => {
    const f = A(rel + '.meta');
    if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8')).uuid;
    const uuid = uuidOf(key ?? rel);
    writeFileSync(f, JSON.stringify({ ver, importer, imported: true, uuid, files, subMetas: {}, userData: {} }, null, 2));
    return uuid;
};
const asset = (uuid, type) => ({ __uuid__: uuid, __expectedType__: type });
const col = (h, a = 255) => ({ __type__: 'cc.Color', r: h >> 16 & 255, g: h >> 8 & 255, b: h & 255, a });
const vec = (t, v) => ({ __type__: 'cc.Vec' + v.length, ...Object.fromEntries(v.map((n, i) => ['xyzw'[i], n])) }), v3 = (x, y, z) => vec(3, [x, y, z]);

// ---------- 材質 ----------
const STANDARD = 'c8f66d17-351a-48da-a12c-0212d28575c4', FABRIC = 'b25c7601-1d07-4a56-86c5-62e83ea7c61e', UNLIT = 'a3cd009f-0ab0-420d-9278-b9fdab939bbc';
const tex = (n) => asset(uuidOf('tex/' + n) + '@6c48a', 'cc.Texture2D');
const MAT = {};
function material(name, effect, defines, props, { tech = 0, passes = 6, states = {} } = {}) {
    const rel = `materials/${name}.mtl`;
    MAT[name] = metaFile(rel, '1.0.21', 'material', ['.json']);
    const n = Array.from({ length: passes });
    writeFileSync(A(rel), JSON.stringify({
        __type__: 'cc.Material', _name: '', _objFlags: 0, _native: '', _effectAsset: asset(effect, 'cc.EffectAsset'), _techIdx: tech,
        _defines: n.map(() => defines), _states: n.map(() => ({ rasterizerState: {}, depthStencilState: {}, blendState: { targets: [{}] }, ...states })),
        _props: n.map((_, i) => (i ? {} : props)),
    }, null, 2));
}
const VC = { USE_VERTEX_COLOR: true }, INST = { USE_INSTANCING: true };
material('Wood', STANDARD, { ...VC, ...INST, USE_ALBEDO_MAP: true, USE_NORMAL_MAP: true, USE_PBR_MAP: true }, { mainTexture: tex('WoodAlbedo'), normalMap: tex('WoodNormal'), pbrMap: tex('WoodPbr'), roughness: 1, metallic: 0, occlusion: 1, normalStrength: 0.9, specularIntensity: 0.45 });
material('Iron', STANDARD, { ...VC, ...INST, USE_ALBEDO_MAP: true, USE_NORMAL_MAP: true, USE_PBR_MAP: true }, { mainTexture: tex('IronAlbedo'), normalMap: tex('IronNormal'), pbrMap: tex('IronPbr'), roughness: 1, metallic: 1, normalStrength: 0.6 });
material('Rock', STANDARD, { ...VC, ...INST, USE_ALBEDO_MAP: true, USE_NORMAL_MAP: true }, { mainTexture: tex('RockAlbedo'), normalMap: tex('RockNormal'), roughness: 0.95, metallic: 0, normalStrength: 1, specularIntensity: 0.3 });
material('Paint', STANDARD, { ...VC, ...INST }, { roughness: 0.52, metallic: 0 });
material('Cloth', STANDARD, { ...VC, ...INST, USE_NORMAL_MAP: true }, { normalMap: tex('FurNormal'), roughness: 0.95, metallic: 0, normalStrength: 0.7, specularIntensity: 0.25 });
material('Gloss', STANDARD, VC, { roughness: 0.14, metallic: 0 });
material('Fur', FABRIC, { ...VC, USE_ALBEDO_MAP: true, USE_NORMAL_MAP: true }, { mainTexture: tex('FurAlbedo'), normalMap: tex('FurNormal'), roughness: 0.92, metallic: 0, specularIntensity: 0.2, normalStrength: 0.8, sheenColor: col(0xfff1dc), sheenRoughness: 0.55, sheenOpacity: 0.5, sheenIntensity: 1 });
const glow = (name, base, e, k, extra = {}) => material(name, STANDARD, { ...extra }, { mainColor: col(base), roughness: 0.35, metallic: 0, emissive: col(e), emissiveScale: v3(k, k, k) });
glow('LampGlass', 0xffc070, 0xffa040, 1.6, INST);
glow('Glow', 0xffc21a, 0xffb010, 0.55, INST);
glow('GuideGlow', 0x40ffd0, 0x18f0b8, 0.7, INST);
glow('BrakeOff', 0x5a0f0c, 0x200302, 0.4);
glow('BrakeOn', 0xff3020, 0xff1408, 2.2);
glow('CrystalViolet', 0xa585ff, 0x4a1cc0, 0.12, { ...VC, ...INST });
glow('CrystalAmber', 0xffae48, 0xc05a04, 0.12, { ...VC, ...INST });
material('Clay', STANDARD, INST, { mainColor: col(0xb4b0aa), roughness: 0.85, metallic: 0, specularIntensity: 0.3 });
material('ContactShadow', UNLIT, { ...VC, USE_TEXTURE: true }, { mainTexture: tex('ContactShadow') }, { tech: 1, passes: 3 });
material('Shaft', UNLIT, { USE_TEXTURE: true }, { mainTexture: tex('LightShaft'), mainColor: col(0xffe2b0, 15) }, { tech: 2, passes: 3 });

const SLICK = metaFile('materials/Slick.pmtl', '1.0.1', 'physics-material', ['.json']);
writeFileSync(A('materials/Slick.pmtl'), JSON.stringify({ __type__: 'cc.PhysicMaterial', _name: 'Slick', _objFlags: 0, _native: '', _friction: 0, _rollingFriction: 0, _spinningFriction: 0, _restitution: 0 }, null, 2));

// ---------- 腳本與模型引用 ----------
const TYPE = {};
for (const n of ['CartController', 'CartVisual', 'ChaseCamera', 'ContactShadow', 'LightingLab', 'LabHud']) TYPE[n] = compress(metaFile(`scripts/${n}.ts`, '4.0.24', 'typescript', []), 5);
TYPE.Pipeline = compress('de1c2107-70c8-4021-8459-6399f24d01c6', 5);
const MESH = {};
const stats = JSON.parse(readFileSync(join(ROOT, 'tools/mine-lab-v0.2/model-stats.json'), 'utf8'));
for (const f of ['Track', 'Props', 'MineCart', 'Hamster', 'Duck']) {
    const m = JSON.parse(readFileSync(A(`models/${f}.glb.meta`), 'utf8'));
    for (const s of Object.values(m.subMetas)) if (s.importer === 'gltf-mesh') { const name = s.name.replace(/\.mesh$/, ''); MESH[name] = { uuid: s.uuid, materials: stats.find((q) => q.mesh === name)?.materials }; }
}

// ---------- 場景 ----------
const s = [], ref = (i) => ({ __id__: i }), add = (o) => s.push(o) - 1;
let serial = 0;
const id = () => compress(createHash('md5').update('mine-scene' + serial++).digest('hex'), 2);
add({ __type__: 'cc.SceneAsset', _name: 'MineLightingLab', _objFlags: 0, _native: '', scene: ref(1) });
const sceneUuid = metaFile(SCENE, '1.1.50', 'scene', ['.json']);
add({ __type__: 'cc.Scene', _name: 'MineLightingLab', _objFlags: 0, _parent: null, _children: [], _active: true, _components: [], _prefab: null, autoReleaseAssets: false, _globals: null, _id: sceneUuid });
const D = Math.PI / 180;
const quat = ([x, y, z]) => { // Creator 的 euler 順序：Y * Z * X
    const [a, b, c] = [x, y, z].map((v) => v * D / 2), q = (i, h) => { const r = [0, 0, 0, Math.cos(h)]; r[i] = Math.sin(h); return r; };
    const m = (p, r) => [p[3] * r[0] + p[0] * r[3] + p[1] * r[2] - p[2] * r[1], p[3] * r[1] - p[0] * r[2] + p[1] * r[3] + p[2] * r[0], p[3] * r[2] + p[0] * r[1] - p[1] * r[0] + p[2] * r[3], p[3] * r[3] - p[0] * r[0] - p[1] * r[1] - p[2] * r[2]];
    const [X, Y, Z, W] = m(m(q(1, b), q(2, c)), q(0, a)); return { __type__: 'cc.Quat', x: X, y: Y, z: Z, w: W };
};
const DEFAULT_LAYER = 1073741824, UI = 33554432;
function node(name, parent, { at = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], layer = DEFAULT_LAYER, active = true } = {}) {
    const i = add({ __type__: 'cc.Node', _name: name, _objFlags: 0, _parent: ref(parent), _children: [], _active: active, _components: [], _prefab: null, _lpos: v3(...at), _lrot: quat(rot), _lscale: v3(...(typeof scale === 'number' ? [scale, scale, scale] : scale)), _layer: layer, _euler: v3(...rot), _id: id() });
    s[parent]._children.push(ref(i));
    return i;
}
function comp(type, n, fields = {}) {
    const i = add({ __type__: type, _name: '', _objFlags: 0, node: ref(n), _enabled: true, __prefab: null, ...fields, _id: id() });
    s[n]._components.push(ref(i));
    return i;
}
const renderer = (n, mesh, { cast = true, receive = true, swap = {} } = {}) => comp('cc.MeshRenderer', n, { _materials: MESH[mesh].materials.map((m) => asset(MAT[swap[m] ?? m], 'cc.Material')), _visFlags: 0, _mesh: asset(MESH[mesh].uuid, 'cc.Mesh'), _shadowCastingMode: cast ? 1 : 0, _shadowReceivingMode: receive ? 1 : 0 });
const part = (name, parent, mesh, opt = {}) => { const n = node(name, parent, opt); renderer(n, mesh, opt); return n; };
const boxCollider = (n, center, size) => comp('cc.BoxCollider', n, { _material: null, _isTrigger: false, _center: v3(...center), _size: v3(...size) });

// 主光：左前上方，仰角 36°，2 m 物件在平地的影長約 2.75 m
const sunNode = node('Sun', 1, { at: [-20, 24, -20], rot: [-36, -126.87, 0] });
const sun = comp('cc.DirectionalLight', sunNode, {
    _color: col(0xffe9c8), _useColorTemperature: false, _colorTemperature: 6550, _staticSettings: ref(add({ __type__: 'cc.StaticLightSettings', _baked: false, _editorOnly: false, _castShadow: false })), _visibility: -325058561,
    _illuminanceHDR: 100000, _illuminance: 100000, _illuminanceLDR: 1.7, _shadowEnabled: true, _shadowPcf: 3, _shadowBias: 0.00002, _shadowNormalBias: 0.35, _shadowSaturation: 1, _shadowDistance: 60, _shadowInvisibleOcclusionRange: 80,
    _csmLevel: 4, _csmLayerLambda: 0.72, _csmOptimizationMode: 2, _csmAdvancedOptions: true, _csmLayersTransition: true, _csmTransitionRange: 0.06, _shadowFixedArea: false, _shadowNear: 0.1, _shadowFar: 10, _shadowOrthoSize: 5,
});

const cameraNode = node('P1Camera', 1, { at: [0, 3.7, 9], rot: [-12, 0, 0] });
comp('cc.Camera', cameraNode, { _projection: 1, _priority: 0, _fov: 62, _fovAxis: 0, _orthoHeight: 10, _near: 0.2, _far: 260, _color: col(0x5a6c84), _depth: 1, _stencil: 0, _clearFlags: 14, _rect: { __type__: 'cc.Rect', x: 0, y: 0, width: 1, height: 1 }, _aperture: 19, _shutter: 7, _iso: 0, _screenScale: 1, _visibility: 1822425087, _targetTexture: null });
const postMat = (u) => asset(u, 'cc.Material');
comp(TYPE.Pipeline, cameraNode, {
    _settings: {
        msaa: { enabled: true, sampleCount: 4 }, enableShadingScale: false, shadingScale: 1,
        bloom: { enabled: true, material: postMat('ffb54b0a-924d-4e26-9475-565d07d28443'), enableAlphaMask: false, iterations: 3, threshold: 1.1, intensity: 0.5 },
        toneMapping: { material: postMat('732e6703-6e2d-43d6-a5e2-6d9c0c6fe2ee') },
        colorGrading: { enabled: false, material: postMat('0609709f-6fe6-4f01-97f0-bbc700a973e8'), contribute: 1, colorGradingMap: null },
        fsr: { enabled: false, material: postMat('42ee9684-6100-4202-bc1a-90c9c440c410'), sharpness: 0.8 },
        fxaa: { enabled: false, material: postMat('025b97cc-7a78-444c-96f9-d1627ac0b44c') },
    }, _editorPreview: false,
});

// ---------- 測試道：60 m（z = +6 → -54），寬 20.2 m ----------
const world = node('World', 1), track = node('Track', world), ramp = Math.atan(1.2 / 8) / D, drop = -Math.atan(0.8 / 3) / D;
const deck = (mesh, at, len, rot = 0, w = 20.2) => { const n = part(mesh, track, mesh, { at, rot: [rot, 0, 0] }); boxCollider(n, [0, -0.25, 0], [w, 0.5, len]); return n; };
deck('DeckStart', [0, 0, -6], 24); deck('DeckRamp', [0, 0.6, -22], Math.hypot(8, 1.2), ramp); deck('DeckTop', [0, 1.2, -30], 8);
deck('Bridge', [6.9, 0.8, -35.5], Math.hypot(3, 0.8), drop, 6.4); deck('DeckLanding', [0, 0.4, -45.5], 17);
for (const [m, at, r] of [['RailsStart', [0, 0, -6], 0], ['RailsRamp', [0, 0.6, -22], ramp], ['RailsTop', [0, 1.2, -29.8], 0], ['RailsLanding', [0, 0.4, -45.7], 0]]) part(m, track, m, { at, rot: [r, 0, 0] });
part('GapEdgeNear', track, 'GapEdge', { at: [-3.2, 1.212, -33.78] }); part('GapEdgeFar', track, 'GapEdge', { at: [-3.2, 0.412, -37.24] });

const props = node('Props', world), FRAMES = [[3, 0], [-5, 0], [-13, 0], [-28.5, 1.2], [-41, 0.4], [-47, 0.4], [-53, 0.4]];
for (const [z, y] of FRAMES) {
    const f = part('SupportFrame', props, 'SupportFrame', { at: [0, y, z] });
    for (const x of [-1, 1]) { boxCollider(f, [x * 9.55, 3.7, 0], [0.55, 8, 0.55]); part('Lantern', f, 'Lantern', { at: [x * 8.58, 3.19, 0] }); }
}
// 兩側繩索護欄；支架柱子也當成端點
const RAIL = [[5.8, 0], [3, 0], [-1, 0], [-5, 0], [-9, 0], [-13, 0], [-17, 0], [-20, 0.3], [-24, 0.9], [-28.5, 1.2], [-33.5, 1.2]], RAIL2 = [[-37.6, 0.4], [-41, 0.4], [-44, 0.4], [-47, 0.4], [-50, 0.4], [-53, 0.4]];
const isFrame = (z) => FRAMES.some((f) => f[0] === z), fence = node('Fence', props);
const rope = (a, b) => { const d = b.map((v, i) => v - a[i]), flat = Math.hypot(d[0], d[2]), len = Math.hypot(flat, d[1]); part('Rope', fence, 'Rope', { at: a.map((v, i) => (v + b[i]) / 2), rot: [Math.atan2(d[1], flat) / D, Math.atan2(-d[0], -d[2]) / D, 0], scale: [1, 1, len / 4] }); };
for (const x of [-9.7, 9.7]) for (const list of [RAIL, RAIL2]) list.forEach(([z, y], i) => { if (!isFrame(z)) part('FencePost', fence, 'FencePost', { at: [x, y, z] }); if (i) rope([x, list[i - 1][1], list[i - 1][0]], [x, y, z]); });
const BACK = [-9.7, -5.82, -1.94, 1.94, 5.82, 9.7];
BACK.forEach((x, i) => { if (i && i < 5) part('FencePost', fence, 'FencePost', { at: [x, 0, 5.8] }); if (i) rope([BACK[i - 1], 0, 5.8], [x, 0, 5.8]); });
for (const x of [-10, 10]) for (const [z, len] of [[-14, 40], [-45.3, 17]]) boxCollider(fence, [x, 2, z], [0.4, 7, len]);
boxCollider(fence, [0, 2, 6], [20.4, 7, 0.3]);
const barrier = part('Barrier', props, 'Barrier', { at: [0, 0.4, -53.1] }); boxCollider(barrier, [0, 2, 0], [20.2, 5, 0.6]);
part('ArrowSign', props, 'ArrowSign', { at: [-7, 0, -15.2], rot: [0, 12, 0] }); part('ArrowSign', props, 'ArrowSign', { at: [-6.6, 1.2, -27.2], rot: [0, 12, 0] });
for (const [x, y, z] of [[3.55, 1.2, -33.4], [3.55, 1.2, -30.6], [3.55, 1.2, -27.8], [3.55, 0.4, -37.6]]) part('GuideStake', props, 'GuideStake', { at: [x, y, z] });
for (const [at, r] of [[[-7.6, 0, -8.2], 8], [[-6.5, 0, -8.5], -11], [[-7.1, 1, -8.35], 24], [[7.6, 0.4, -50.2], 15], [[-8, 1.2, -31.6], 5]]) { const c = part('Crate1m', props, 'Crate1m', { at, rot: [0, r, 0] }); boxCollider(c, [0, 0.5, 0], [1, 1, 1]); }
const pole = part('Pole2m', props, 'Pole2m', { at: [-5, 0, -3.4] }); boxCollider(pole, [0, 1, 0], [0.4, 2, 0.4]);

// ---------- 洞窟 ----------
const cave = node('Cave', 1), wall = node('Backdrop', cave), shade = node('TunnelShade', cave), gems = node('Crystals', cave);
let seed = 5; const rnd = (a, b) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return a + (b - a) * seed / 4294967296; };
const ROCKS = ['RockA', 'RockB', 'RockC']; let rk = 0;
const rock = (parent, at, scale, cast = false) => part('Rock', parent, ROCKS[rk++ % 3], { at, scale, rot: [rnd(-25, 25), rnd(0, 360), rnd(-25, 25)], cast });
for (let i = 0; i < 10; i++) { const z = 16 - i * 8.5; rock(wall, [-19.5 + rnd(-2, 1.5), rnd(-3, 0), z], [rnd(6, 8), rnd(9, 12.5), rnd(6, 8)]); rock(wall, [20 + rnd(-1.5, 2), rnd(1, 4), z + 3], [rnd(6.5, 8.5), rnd(12, 17), rnd(6, 8)]); }
for (let i = 0; i < 12; i++) { const z = 8 - i * 5.6; for (const x of [-1, 1]) rock(wall, [x * rnd(12.6, 13.6), rnd(-3.2, -2.2), z + rnd(-1.5, 1.5)], [rnd(2.2, 3.1), rnd(2.4, 3.4), rnd(2.4, 3.2)]); }
for (const [x, y, z, a, b, c] of [[10, 21, -20, 14, 5, 12], [16, 19, -38, 13, 6, 12], [2, 22, -44, 12, 5, 10], [-6, 21, -70, 16, 7, 12], [14, 18, -82, 14, 8, 14], [-34, 14, -66, 12, 16, 12], [30, 6, -80, 14, 22, 14], [4, 10, -118, 26, 24, 10], [-46, 6, -104, 16, 20, 14]]) rock(wall, [x, y, z], [a, b, c]);
// 只有這一段岩頂會投影，把主光擋在外面，讓礦燈接手
rock(shade, [-15.2, 4, -51.5], [4.8, 10, 9], true); rock(shade, [18, 4, -51.5], [4.8, 10, 9], true); rock(shade, [-5, 14, -51.5], [12, 4.8, 8.5], true); rock(shade, [6, 14.3, -52], [12, 4.9, 8.5], true);
for (const [z, amber] of [[2, 1], [-3.5, 1], [-9, 1], [-15.5, 1], [-22, 0], [-31, 0], [-40, 0], [-44, 0], [-50, 0]]) for (const x of [-1, 1]) part('Crystal', gems, 'Crystal', { at: [x * rnd(11, 11.6), z < -36 ? -0.3 : -0.7, z + rnd(-1, 1)], rot: [0, rnd(0, 360), x * rnd(4, 14)], scale: rnd(0.9, 1.5), swap: { Crystal: amber ? 'CrystalAmber' : 'CrystalViolet' } });
const far = node('FarTrack', cave); // 遠景的下一段彎道，只有外觀
for (const [at, y] of [[[-6, 1.6, -72], 16], [[-15, 3.4, -83], 42], [[-27, 5.6, -89], 66]]) part('DeckFar', far, 'DeckFar', { at, rot: [0, y, 0], cast: true });

// ---------- 補光 ----------
const fill = node('FillLights', 1);
const lamp = (name, at, color, lm, range) => { const n = node(name, fill, { at }); comp('cc.SphereLight', n, { _color: col(color), _useColorTemperature: false, _colorTemperature: 6550, _staticSettings: ref(add({ __type__: 'cc.StaticLightSettings', _baked: false, _editorOnly: false, _castShadow: false })), _visibility: -325058561, _size: 0.15, _luminanceHDR: lm / 0.888, _luminance: lm / 0.888, _luminanceLDR: lm / 0.888 / 38400, _term: 0, _range: range }); };
// 光源放在燈罩內側 1.4 m，避免緊貼的岩壁過曝
lamp('Lamp_41L', [-7.2, 3.2, -41], 0xffa95a, 1.3e4, 14); lamp('Lamp_47R', [6.6, 3.2, -47], 0xffa95a, 1.7e4, 16); lamp('Lamp_47L', [-7.2, 3.2, -47], 0xffa95a, 1.7e4, 16); lamp('Lamp_53R', [5.6, 3.8, -50.6], 0xffa95a, 1.3e4, 14);
lamp('Crystal_L', [-8.8, 1.7, -43.6], 0x9a6cff, 4e3, 9); lamp('Crystal_R', [7.8, 2.2, -39.4], 0x9a6cff, 3.4e3, 9);
const shafts = node('LightShafts', 1); // 洞口光束，順著主光方向
for (const [x, z, w, len] of [[-20, -28, 7.5, 34], [-23, -18, 5, 32], [-17, -38, 6, 34]]) part('Shaft', shafts, 'Shaft', { at: [x, 22, z], rot: [54, -126.87 + 180, 0], scale: [w, len, w], cast: false, receive: false });

// ---------- 礦車 ----------
// 起點避開支架橫樑的影子（影子落在支架後方約 6 m），離地比較時才看得到車子自己的投影
const START = [0, 0, -2.5];
function cart(name, rider, opt) {
    const root = node(name, 1, opt), visual = node('VisualRoot', root), tumble = node('Tumble', visual, { at: [0, 0.8, 0] }), parts = node('Parts', tumble, { at: [0, -0.8, 0] });
    part('Body', parts, 'CartBody');
    const lampNode = node('BrakeLamp', parts), lampR = renderer(lampNode, 'BrakeLamp', { cast: false });
    const wheels = [['Wheel_FL', -1, -1], ['Wheel_FR', 1, -1], ['Wheel_BL', -1, 1], ['Wheel_BR', 1, 1]].map(([n, x, z]) => part(n, parts, 'Wheel', { at: [x * 0.85, 0.32, z * 0.72] }));
    part('Glove_L', parts, 'Glove_L', { at: [-0.86, 0.78, -0.62] }); part('Glove_R', parts, 'Glove_R', { at: [0.86, 0.78, -0.62] });
    node('CamTarget', parts, { at: [0, 1.75, 0] });
    const H = rider === 'Hamster', seat = node('Seat', parts, { at: [0, 0.80, 0.05] });
    part(rider + 'Body', seat, rider + 'Body');
    const head = node('Head', seat, { at: H ? [0, 0.80, -0.06] : [0, 0.90, -0.04] });
    part(rider + 'Head', head, rider + 'Head');
    const eyes = part('Eyes', head, rider + 'Eyes', { at: H ? [0, 0.42, 0] : [0, 0.42, 0], cast: false });
    const hat = part('Hat', head, rider + 'Hat', { at: H ? [0.03, 0.60, 0.0] : [0, 0.53, 0.02], rot: H ? [4, 0, -11] : [3, 0, 7] });
    const scarf = H ? null : part('ScarfTail', seat, 'DuckScarfTail', { at: [0.08, 0.80, 0.24] });
    return { root, visual, tumble, wheels, seat, head, eyes, hat, scarf, lampR };
}
const visualComp = (c, controller, look) => comp(TYPE.CartVisual, c.visual, { cart: controller === null ? null : ref(controller), tumble: ref(c.tumble), wheels: c.wheels.map(ref), seat: ref(c.seat), head: ref(c.head), hat: ref(c.hat), eyes: ref(c.eyes), scarf: c.scarf === null ? null : ref(c.scarf), lookAt: ref(look), brakeLamp: ref(c.lampR), lampOff: asset(MAT.BrakeOff, 'cc.Material'), lampOn: asset(MAT.BrakeOn, 'cc.Material') });
// 車身用球形：底部是圓的，低速衝進斷口時才不會平掛在對面甲板邊緣
const hull = (n, slick) => comp('cc.SphereCollider', n, { _material: slick, _isTrigger: false, _center: v3(0, 1.5, 0), _radius: 1.1 });
const slick = asset(SLICK, 'cc.PhysicsMaterial');

const p1 = cart('P1Cart', 'Hamster', { at: START });
comp('cc.RigidBody', p1.root, { _group: 1, _type: 1, _mass: 10, _allowSleep: false, _linearDamping: 0, _angularDamping: 0, _useGravity: true, _linearFactor: v3(1, 1, 1), _angularFactor: v3(0, 0, 0) });
comp('cc.SphereCollider', p1.root, { _material: slick, _isTrigger: false, _center: v3(0, 0.5, 0), _radius: 0.5 });
hull(p1.root, slick);
const controller = comp(TYPE.CartController, p1.root, { view: ref(cameraNode), checkpoints: [v3(...START), v3(0, 0, -14), v3(0, 0.4, -48.5)] });
const chase = comp(TYPE.ChaseCamera, cameraNode, { cart: ref(controller), pitZ: -35.5 });
const p1Visual = visualComp(p1, controller, cameraNode);
const duck = cart('DuckCart', 'Duck', { at: [3.6, 0, -9.8], rot: [0, 9, 0] });
hull(duck.root, slick);
const duckVisual = visualComp(duck, null, p1.root);
const blob = (name, target) => { const n = node(name, 1); comp('cc.MeshRenderer', n, { _materials: [asset(MAT.ContactShadow, 'cc.Material')], _visFlags: 0, _mesh: null, _shadowCastingMode: 0, _shadowReceivingMode: 0 }); return [n, comp(TYPE.ContactShadow, n, { target: ref(target) })]; };
const [, blob1] = blob('P1ContactShadow', p1.visual), [, blob2] = blob('DuckContactShadow', duck.visual);

const labNode = node('Lab', 1);
const lab = comp(TYPE.LightingLab, labNode, { sun: ref(sun), world: ref(world), models: [world, cave, p1.root, duck.root].map(ref), fillOnly: [fill, shafts].map(ref), clay: asset(MAT.Clay, 'cc.Material'), cart: ref(controller), chase: ref(chase), visuals: [p1Visual, duckVisual].map(ref), shadows: [blob1, blob2].map(ref) });

// ---------- HUD ----------
const ui = (name, parent, opt, size = [100, 100], anchor = [0.5, 0.5]) => { const n = node(name, parent, { ...opt, layer: UI }); comp('cc.UITransform', n, { _contentSize: { __type__: 'cc.Size', width: size[0], height: size[1] }, _anchorPoint: vec(2, anchor) }); return n; };
const widget = (n, flags, o = {}) => comp('cc.Widget', n, { _alignFlags: flags, _target: null, _left: 0, _right: 0, _top: 0, _bottom: 0, _horizontalCenter: 0, _verticalCenter: 0, _isAbsLeft: true, _isAbsRight: true, _isAbsTop: true, _isAbsBottom: true, _isAbsHorizontalCenter: true, _isAbsVerticalCenter: true, _originalWidth: 0, _originalHeight: 0, _alignMode: 2, _lockFlags: 0, ...o });
const canvas = ui('Canvas', 1, { at: [640, 360, 0] }, [1280, 720]);
const uiCamNode = node('UICamera', canvas, { at: [0, 0, 1000] });
const uiCam = comp('cc.Camera', uiCamNode, { _projection: 0, _priority: 1073741824, _fov: 45, _fovAxis: 0, _orthoHeight: 360, _near: 0, _far: 2000, _color: col(0), _depth: 1, _stencil: 0, _clearFlags: 6, _rect: { __type__: 'cc.Rect', x: 0, y: 0, width: 1, height: 1 }, _aperture: 19, _shutter: 7, _iso: 0, _screenScale: 1, _visibility: 41943040, _targetTexture: null });
comp('cc.Canvas', canvas, { _cameraComponent: ref(uiCam), _alignCanvasWithScreen: true });
widget(canvas, 45);
const content = ui('Content', canvas, {}, [1280, 720]); widget(content, 45);
const panelNode = ui('Panels', content, {}, [1280, 720]);
const graphics = comp('cc.Graphics', panelNode, { _customMaterial: null, _srcBlendFactor: 2, _dstBlendFactor: 4, _color: col(0xffffff), _lineWidth: 1, _strokeColor: col(0), _lineJoin: 2, _lineCap: 0, _fillColor: col(0xffffff), _miterLimit: 10 });
const label = (name, at, text, size, { anchor = [0.5, 0.5], align = 1, color = 0xffffff, outline = 0, flags, ...edge }) => {
    const n = ui(name, content, { at }, [400, 40], anchor);
    const l = comp('cc.Label', n, { _customMaterial: null, _srcBlendFactor: 2, _dstBlendFactor: 4, _color: col(color), _string: text, _horizontalAlign: align, _verticalAlign: 1, _actualFontSize: size, _fontSize: size, _fontFamily: 'Microsoft JhengHei', _lineHeight: Math.round(size * 1.4), _overflow: 0, _enableWrapText: true, _font: null, _isSystemFontUsed: true, _spacingX: 0, _isItalic: false, _isBold: true, _isUnderline: false, _underlineHeight: 2, _cacheMode: 0, _enableOutline: outline > 0, _outlineColor: col(0x18141c), _outlineWidth: outline || 2 });
    widget(n, flags, edge);
    return l;
};
const speed = label('Speed', [0, -262, 0], '0 km/h', 27, { flags: 20, _bottom: 78 });
const status = label('Status', [-600, 330, 0], '光影', 17, { anchor: [0, 1], align: 0, flags: 9, _left: 34, _top: 26 });
const statsL = label('Stats', [600, 330, 0], 'FPS', 17, { anchor: [1, 1], align: 2, flags: 33, _right: 34, _top: 26 });
label('Help', [0, -340, 0], 'WASD 駕駛　Shift 煞車　滑鼠／Q E 轉鏡頭　C 回正　R 回存點　｜　1 2 3 光影　4 5 6 離地高度　V 鎖機位　H 隱藏', 16, { color: 0xf3ead8, outline: 2, flags: 20, _bottom: 14 });
comp(TYPE.LabHud, canvas, { lab: ref(lab), content: ref(content), panels: ref(graphics), speed: ref(speed), status: ref(status), stats: ref(statsL) });

// ---------- 環境 ----------
const cube = asset(uuidOf('tex/CavePanorama') + '@b47c0', 'cc.TextureCube');
s[1]._globals = ref(add({ __type__: 'cc.SceneGlobals', ambient: null, shadows: null, _skybox: null, fog: null, octree: null, skin: null, lightProbeInfo: null, postSettings: null, bakedWithStationaryMainLight: false, bakedWithHighpLightmap: false }));
const g = s[s[1]._globals.__id__], put = (k, o) => { g[k] = ref(add(o)); };
put('ambient', { __type__: 'cc.AmbientInfo', _skyColorHDR: vec(4, [0.36, 0.46, 0.62, 0]), _skyColor: vec(4, [0.36, 0.46, 0.62, 0]), _skyIllumHDR: 26000, _skyIllum: 26000, _groundAlbedoHDR: vec(4, [0.24, 0.24, 0.27, 0]), _groundAlbedo: vec(4, [0.24, 0.24, 0.27, 0]), _skyColorLDR: vec(4, [0.36, 0.46, 0.62, 0]), _skyIllumLDR: 0.5, _groundAlbedoLDR: vec(4, [0.24, 0.24, 0.27, 0]) });
put('shadows', { __type__: 'cc.ShadowsInfo', _enabled: true, _type: 1, _normal: v3(0, 1, 0), _distance: 0, _planeBias: 1, _shadowColor: col(0, 76), _maxReceived: 4, _size: vec(2, [2048, 2048]) });
put('_skybox', { __type__: 'cc.SkyboxInfo', _envLightingType: 1, _envmapHDR: cube, _envmap: cube, _envmapLDR: cube, _diffuseMapHDR: null, _diffuseMapLDR: null, _enabled: true, _useHDR: true, _editableMaterial: null, _reflectionHDR: null, _reflectionLDR: null, _rotationAngle: 0 });
put('fog', { __type__: 'cc.FogInfo', _type: 0, _fogColor: col(0x8296b0), _enabled: true, _fogDensity: 0.3, _fogStart: 32, _fogEnd: 170, _fogAtten: 5, _fogTop: 1.5, _fogRange: 1.2, _accurate: true });
put('octree', { __type__: 'cc.OctreeInfo', _enabled: false, _minPos: v3(-1024, -1024, -1024), _maxPos: v3(1024, 1024, 1024), _depth: 8 });
put('skin', { __type__: 'cc.SkinInfo', _enabled: false, _blurRadius: 0.01, _sssIntensity: 3 });
put('lightProbeInfo', { __type__: 'cc.LightProbeInfo', _giScale: 1, _giSamples: 1024, _bounces: 2, _reduceRinging: 0, _showProbe: true, _showWireframe: true, _showConvex: false, _data: null, _lightProbeSphereVolume: 1 });
put('postSettings', { __type__: 'cc.PostSettingsInfo', _toneMappingType: 0 });

writeFileSync(A(SCENE), JSON.stringify(s, null, 2));
console.log(`nodes ${s.filter((o) => o.__type__ === 'cc.Node').length}, renderers ${s.filter((o) => o.__type__ === 'cc.MeshRenderer').length}, objects ${s.length}`);
