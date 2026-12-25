// 產生材質、物理材質、腳本 meta 與場景：預設是光影樣板 MineLightingLab，加 --duo 則是 2～6 人的遊戲場景 MineDuoLab。
// 遊戲場景裡沒有路：路、岩壁與機關由 RoadView、GateView 依路線資料在執行時搭，用 Templates 底下的模型。
// 執行：node tools/mine-lab/scene.mjs [--duo] [--force]
// 場景已存在時預設拒絕覆寫，避免蓋掉在編輯器裡調過的內容；--force 才會重建。
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { uuidOf } from './lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..'), A = (p) => join(ROOT, 'assets/mine', p);
const force = process.argv.includes('--force'), DUO = process.argv.includes('--duo'), NAME = DUO ? 'MineDuoLab' : 'MineLightingLab', SCENE = `scenes/${NAME}.scene`;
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
const STANDARD = 'c8f66d17-351a-48da-a12c-0212d28575c4', UNLIT = 'a3cd009f-0ab0-420d-9278-b9fdab939bbc';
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
// 標準材質一律開合批：開與不開是兩組著色器，少數沒開的會等到車第一次靠近礦燈才編譯，玩到一半卡住約 0.3 秒
// v0.3：不用法線與粗糙度貼圖，靠頂點色、圓角亮邊與柔和高光分出木頭、烤漆、鋼、橡膠與布
material('Wood', STANDARD, { ...VC, ...INST, USE_ALBEDO_MAP: true }, { mainTexture: tex('WoodAlbedo'), roughness: 0.66, metallic: 0, specularIntensity: 0.4 });
material('Rock', STANDARD, { ...VC, ...INST, USE_ALBEDO_MAP: true }, { mainTexture: tex('RockAlbedo'), roughness: 0.88, metallic: 0, specularIntensity: 0.25 });
material('Steel', STANDARD, { ...VC, ...INST }, { roughness: 0.4, metallic: 0.25, specularIntensity: 0.6 });
material('Rubber', STANDARD, { ...VC, ...INST }, { roughness: 0.78, metallic: 0, specularIntensity: 0.35 });
material('Paint', STANDARD, { ...VC, ...INST }, { roughness: 0.46, metallic: 0, specularIntensity: 0.5 });
material('Glove', STANDARD, { ...VC, ...INST }, { roughness: 0.32, metallic: 0, specularIntensity: 0.6 });
for (const [n, c] of [['CartOrange', 0xff6f1f], ['CartBlue', 0x4c86ee], ['CartGreen', 0x58b947], ['CartPurple', 0x9b5de5], ['CartPink', 0xff6fa3], ['CartCream', 0xf3ead9]]) material(n, STANDARD, { ...VC, ...INST }, { mainColor: col(c), roughness: 0.4, metallic: 0, specularIntensity: 0.55 });
material('Cloth', STANDARD, { ...VC, ...INST }, { roughness: 0.85, metallic: 0, specularIntensity: 0.25 });
material('Gloss', STANDARD, { ...VC, ...INST }, { roughness: 0.12, metallic: 0 });
material('Fur', STANDARD, { ...VC, ...INST }, { roughness: 0.82, metallic: 0, specularIntensity: 0.25 });
const glow = (name, base, e, k, extra = {}) => material(name, STANDARD, { ...extra }, { mainColor: col(base), roughness: 0.35, metallic: 0, emissive: col(e), emissiveScale: v3(k, k, k) });
glow('LampGlass', 0xffd27a, 0xffb13c, 1.5, INST);
glow('GuideGlow', 0x65f6b5, 0x2ff0a0, 0.55, INST);
glow('AmberGlow', 0xffc45a, 0xff9a1f, 0.7, INST);
glow('BrakeOff', 0x9c2a2c, 0x300406, 0.4, INST);
glow('BrakeOn', 0xff4a3c, 0xff1f14, 2.2, INST);
glow('Crystal', 0xffffff, 0x14c4e0, 0.75, { ...VC, ...INST });
glow('CrystalPink', 0xff86d9, 0xc81484, 0.48, { ...VC, ...INST }); // 第二幕、第三幕換色
glow('CrystalGold', 0xffc24d, 0xe07a08, 0.5, { ...VC, ...INST });
glow('Puff', 0xf2d8b8, 0xe8c49a, 0.16, INST);
glow('Foam', 0xf4fbff, 0xd8ecf4, 0.2, INST); // 水花、蒸氣與雲
glow('Hit', 0xffffff, 0xffb648, 0.55, { ...VC, ...INST });
material('Clay', STANDARD, INST, { mainColor: col(0xb4b0aa), roughness: 0.85, metallic: 0, specularIntensity: 0.3 });
material('ContactShadow', UNLIT, { ...VC, USE_TEXTURE: true }, { mainTexture: tex('ContactShadow') }, { tech: 1, passes: 3 });
material('Shaft', UNLIT, { USE_TEXTURE: true }, { mainTexture: tex('LightShaft'), mainColor: col(0xfff0cc, 62) }, { tech: 2, passes: 3 });
material('Halo', UNLIT, VC, { mainColor: col(0xffc861) }, { tech: 2, passes: 3 }); // 帽燈的光暈：加亮，邊緣全黑所以看不到邊
for (const [n, c] of [['SlapLight', 0xff8a78], ['SlapDeep', 0xe2362e]]) material(n, STANDARD, { ...VC, ...INST }, { mainColor: col(c), roughness: 0.7, metallic: 0, specularIntensity: 0.3 });

const SLICK = metaFile('materials/Slick.pmtl', '1.0.1', 'physics-material', ['.json']);
writeFileSync(A('materials/Slick.pmtl'), JSON.stringify({ __type__: 'cc.PhysicMaterial', _name: 'Slick', _objFlags: 0, _native: '', _friction: 0, _rollingFriction: 0, _spinningFriction: 0, _restitution: 0 }, null, 2));

// ---------- 礦區的岩石、冰，以及會流動的表面 ----------
for (const [k, c] of [[2, 0x9d84ee], [3, 0xd6effc], [4, 0x6fb09c], [5, 0x8f86a8], [6, 0x86566a], [7, 0x5f70bc], [8, 0xc08a76]]) material('Rock' + k, STANDARD, { ...VC, ...INST, USE_ALBEDO_MAP: true }, { mainTexture: tex('RockAlbedo'), mainColor: col(c), roughness: 0.88, metallic: 0, specularIntensity: 0.25 });
material('Ice', STANDARD, { ...VC, ...INST }, { roughness: 0.14, metallic: 0, specularIntensity: 0.7 });
material('Moss', STANDARD, INST, { mainColor: col(0x7fb14a), roughness: 0.95, metallic: 0, specularIntensity: 0.15 });
glow('Warn', 0xff6a5c, 0xff2a1e, 0.4, INST);
glow('Dark', 0x4a4a66, 0x000000, 0, INST);
const EFFECT = Object.fromEntries(['Flow', 'Sky'].map((n) => [n, metaFile(`effects/${n}.effect`, '1.7.1', 'effect', ['.json'])]));
/** 花紋每單位重複幾次（兩層）、每秒移動幾次、底色、花紋的顏色、花紋從多亮到多亮、底色與花紋的亮度 */
const flow = (name, texture, tiling, speed, low, high, shape, { clear = false, world = false, tint = true } = {}) => material(name, EFFECT.Flow, { ...(tint ? VC : {}), ...INST, ...(world ? { USE_WORLD_UV: true } : {}) }, { mainTexture: tex(texture), tiling: vec(4, tiling), speed: vec(4, speed), low: col(...low), high: col(...high), shape: vec(4, shape) }, { tech: clear ? 1 : 0, passes: 1 });
flow('Pond', 'Ripple', [0.085, 0.085, 0.13, 0.13], [0.02, 0.05, -0.03, 0.03], [0x2596ae], [0xc8fbff], [0.34, 0.62, 0.8, 1], { world: true });
flow('Lava', 'Ripple', [0.06, 0.06, 0.1, 0.1], [0.008, 0.016, -0.012, 0.008], [0xf0561a], [0xffd45a], [0.18, 0.6, 1, 1.5], { world: true });
flow('Stream', 'Ripple', [1, 1, 1.6, 0.8], [0, 0.83, 0, 0.7], [0x34aecb, 150], [0xf0feff, 235], [0.3, 0.6, 1, 1.05], { clear: true });
flow('Belt', 'Chevron', [1, 1, 1, 1], [0, 2, 0, 2], [0x464961], [0xd99a45], [0.4, 0.6, 1, 0.95]);
flow('Boost', 'Chevron', [1, 1, 1, 1], [0, 2.6, 0, 2.6], [0x146a5c], [0x7dffd0], [0.4, 0.6, 1, 1.45]);
flow('BoostOff', 'Chevron', [1, 1, 1, 1], [0, 0, 0, 0], [0x3c3c50], [0x66667e], [0.4, 0.6, 1, 1]);
flow('Magnetic', 'Ripple', [1, 1, 1.4, 1.4], [0.1, 0.24, -0.12, 0.2], [0x6a3fd0, 120], [0xe6c4ff, 230], [0.3, 0.6, 1, 1.25], { clear: true });
flow('Water', 'Ripple', [0.5, 0.3, 0.9, 0.42], [0, -1.1, 0, -1.7], [0x49bdd2], [0xf2ffff], [0.26, 0.56, 0.95, 1.05], { tint: false });
flow('Lavafall', 'Ripple', [0.5, 0.22, 0.8, 0.3], [0, -0.35, 0, -0.55], [0xff6a1a], [0xffe27a], [0.2, 0.6, 1, 1.5], { tint: false });
flow('Magma', 'Ripple', [1, 1, 1, 1], [0, 0, 0, 0], [0xffffff], [0xffffff], [0.4, 0.6, 1.35, 1.6]);
material('Sky', EFFECT.Sky, {}, {}, { passes: 1 });

// ---------- 腳本與模型引用 ----------
const TYPE = {};
for (const n of ['CartController', 'CartVisual', 'ChaseCamera', 'ContactShadow', 'LightingLab', 'LabHud', 'DustPuffs', 'MineStage', 'HudPaint', 'PunchGloves', 'CouplerVisual', 'HitBurst', 'DuoMatch', 'SplitView', 'DuoHud', 'RopeLine', 'WreckDebris', 'RescueVisual', 'Lobby', 'TouchPad', 'FitScreen', 'AutoQuality', 'RoadView', 'GateView', 'HazardView', 'Scenery']) TYPE[n] = compress(metaFile(`scripts/${n}.ts`, '4.0.24', 'typescript', []), 5);
TYPE.Pipeline = compress('de1c2107-70c8-4021-8459-6399f24d01c6', 5);
const MESH = {};
const stats = JSON.parse(readFileSync(join(ROOT, 'tools/mine-lab/model-stats.json'), 'utf8'));
for (const f of ['Track', 'Props', 'MineCart', 'Hamster', 'Duck', 'Duo', 'Crew', 'Works', 'Areas', 'Stack']) {
    const m = JSON.parse(readFileSync(A(`models/${f}.glb.meta`), 'utf8'));
    for (const s of Object.values(m.subMetas)) if (s.importer === 'gltf-mesh') { const name = s.name.replace(/\.mesh$/, ''); MESH[name] = { uuid: s.uuid, materials: stats.find((q) => q.mesh === name)?.materials }; }
}

// ---------- 場景 ----------
const s = [], ref = (i) => ({ __id__: i }), add = (o) => s.push(o) - 1;
let serial = 0;
const id = () => compress(createHash('md5').update((DUO ? 'duo-scene' : 'mine-scene') + serial++).digest('hex'), 2);
add({ __type__: 'cc.SceneAsset', _name: NAME, _objFlags: 0, _native: '', scene: ref(1) });
const sceneUuid = metaFile(SCENE, '1.1.50', 'scene', ['.json']);
add({ __type__: 'cc.Scene', _name: NAME, _objFlags: 0, _parent: null, _children: [], _active: true, _components: [], _prefab: null, autoReleaseAssets: false, _globals: null, _id: sceneUuid });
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

// 主光：左前上方偏暖白，仰角 45°，2 m 物件在平地的影長約 2 m
const sunNode = node('Sun', 1, { at: [-20, 24, -20], rot: [-45, -126.87, 0] });
const sun = comp('cc.DirectionalLight', sunNode, {
    _color: col(0xffe3ba), _useColorTemperature: false, _colorTemperature: 6550, _staticSettings: ref(add({ __type__: 'cc.StaticLightSettings', _baked: false, _editorOnly: false, _castShadow: false })), _visibility: -325058561,
    _illuminanceHDR: 122000, _illuminance: 122000, _illuminanceLDR: 1.7, _shadowEnabled: true, _shadowPcf: 3, _shadowBias: 0.00002, _shadowNormalBias: 0.35, _shadowSaturation: 1, _shadowDistance: 60, _shadowInvisibleOcclusionRange: 80,
    _csmLevel: 4, _csmLayerLambda: 0.72, _csmOptimizationMode: 2, _csmAdvancedOptions: true, _csmLayersTransition: true, _csmTransitionRange: 0.06, _shadowFixedArea: false, _shadowNear: 0.1, _shadowFar: 10, _shadowOrthoSize: 5,
});

const postMat = (u) => asset(u, 'cc.Material');
function gameCamera(name, enabled = true) {
const cameraNode = node(name, 1, { at: [0, 3.7, 9], rot: [-12, 0, 0] });
const camera = comp('cc.Camera', cameraNode, { _enabled: enabled, _projection: 1, _priority: 0, _fov: 62, _fovAxis: 0, _orthoHeight: 10, _near: DUO ? 0.35 : 0.2, _far: 260, _color: col(0x52aebf), _depth: 1, _stencil: 0, _clearFlags: DUO ? 7 : 14, _rect: { __type__: 'cc.Rect', x: 0, y: 0, width: 1, height: 1 }, _aperture: 19, _shutter: 7, _iso: 0, _screenScale: 1, _visibility: 1822425087, _targetTexture: null });
comp(TYPE.Pipeline, cameraNode, {
    _settings: {
        msaa: { enabled: true, sampleCount: 4 }, enableShadingScale: false, shadingScale: 1,
        bloom: { enabled: true, material: postMat('ffb54b0a-924d-4e26-9475-565d07d28443'), enableAlphaMask: false, iterations: 3, threshold: 1.1, intensity: 0.35 },
        toneMapping: { material: postMat('732e6703-6e2d-43d6-a5e2-6d9c0c6fe2ee') },
        colorGrading: { enabled: false, material: postMat('0609709f-6fe6-4f01-97f0-bbc700a973e8'), contribute: 1, colorGradingMap: null },
        fsr: { enabled: false, material: postMat('42ee9684-6100-4202-bc1a-90c9c440c410'), sharpness: 0.8 },
        fxaa: { enabled: false, material: postMat('025b97cc-7a78-444c-96f9-d1627ac0b44c') },
    }, _editorPreview: false,
});
return [cameraNode, camera];
}
const [cameraNode, camera1] = gameCamera('P1Camera'), [camera2Node, camera2] = DUO ? gameCamera('P2Camera', false) : [];

// ---------- 世界 ----------
const world = node('World', 1);
let cave = null, shafts = null, road = null, hazards = null, gates = null, scenery = null, pool = [];
if (!DUO) { // 光影樣板的測試道：60 m（z = +6 → -54），寬 20.2 m
    const track = node('Track', world), ramp = Math.atan(1.2 / 8) / D, drop = -Math.atan(0.8 / 3) / D;
    const deck = (mesh, at, len, rot = 0, w = 20.2) => { const n = part(mesh, track, mesh, { at, rot: [rot, 0, 0] }); boxCollider(n, [0, -0.25, 0], [w, 0.5, len]); return n; };
    deck('DeckStart', [0, 0, -6], 24); deck('DeckRamp', [0, 0.6, -22], Math.hypot(8, 1.2), ramp); deck('DeckTop', [0, 1.2, -30], 8);
    deck('Bridge', [6.9, 0.8, -35.5], Math.hypot(3, 0.8), drop, 6.4); deck('DeckLanding', [0, 0.4, -45.5], 17);
    part('GapEdgeNear', track, 'GapEdge', { at: [-3.2, 1.215, -33.70] }); part('GapEdgeFar', track, 'GapEdge', { at: [-3.2, 0.415, -37.32] });

    const props = node('Props', world), FRAMES = [[3, 0], [-5, 0], [-13, 0], [-28.5, 1.2], [-41, 0.4], [-47, 0.4], [-53, 0.4]];
    for (const [z, y] of FRAMES) {
        const f = part('SupportFrame', props, 'SupportFrame', { at: [0, y, z] });
        for (const x of [-1, 1]) { boxCollider(f, [x * 9.6, 3.7, 0], [0.78, 8, 0.78]); part('Lantern', f, 'Lantern', { at: [x * 8.25, 4.52, 0] }); }
    }
    // 兩側木板護欄；支架柱子也當成端點
    const RAIL = [[5.8, 0], [3, 0], [-1, 0], [-5, 0], [-9, 0], [-13, 0], [-17, 0], [-20, 0.3], [-24, 0.9], [-28.5, 1.2], [-33.5, 1.2]], RAIL2 = [[-37.6, 0.4], [-41, 0.4], [-44, 0.4], [-47, 0.4], [-50, 0.4], [-53, 0.4]];
    const isFrame = (z) => FRAMES.some((f) => f[0] === z), fence = node('Fence', props);
    const rope = (a, b) => { const d = b.map((v, i) => v - a[i]), flat = Math.hypot(d[0], d[2]), len = Math.hypot(flat, d[1]); part('RailBoard', fence, 'RailBoard', { at: a.map((v, i) => (v + b[i]) / 2), rot: [Math.atan2(d[1], flat) / D, Math.atan2(-d[0], -d[2]) / D, 0], scale: [1, 1, len / 4] }); };
    for (const x of [-9.7, 9.7]) for (const list of [RAIL, RAIL2]) list.forEach(([z, y], i) => { if (!isFrame(z)) part('FencePost', fence, 'FencePost', { at: [x, y, z] }); if (i) rope([x, list[i - 1][1], list[i - 1][0]], [x, y, z]); });
    const BACK = [-9.7, -5.82, -1.94, 1.94, 5.82, 9.7];
    BACK.forEach((x, i) => { if (i && i < 5) part('FencePost', fence, 'FencePost', { at: [x, 0, 5.8] }); if (i) rope([BACK[i - 1], 0, 5.8], [x, 0, 5.8]); });
    for (const x of [-10, 10]) for (const [z, len] of [[-14, 40], [-45.3, 17]]) boxCollider(fence, [x, 2, z], [0.4, 7, len]);
    boxCollider(fence, [0, 2, 6], [20.4, 7, 0.3]);
    const barrier = part('Barrier', props, 'Barrier', { at: [0, 0.4, -53.1] }); boxCollider(barrier, [0, 2, 0], [20.2, 5, 0.6]);
    part('ArrowSign', props, 'ArrowSign', { at: [-7.4, 0, -16.2], rot: [0, 12, 0] });
    part('ArrowSign', props, 'ArrowSign', { at: [-7.2, 1.2, -27.2], rot: [0, 12, 0] });
    for (const [y, z] of [[0, -14], [0.4, -48.5]]) part('CheckRing', props, 'CheckRing', { at: [0, y + 0.004, z], cast: false }); // 存點
    for (const [x, y, z] of [[3.55, 1.2, -33.4], [3.55, 1.2, -30.6], [3.55, 1.2, -27.8], [3.55, 0.4, -37.6]]) part('GuideStake', props, 'GuideStake', { at: [x, y, z] });
    for (const [at, r] of [[[-7.6, 0, -8.2], 8], [[-6.5, 0, -8.5], -11], [[-7.1, 1, -8.35], 24], [[7.6, 0.4, -50.2], 15], [[-8, 1.2, -31.6], 5]]) { const c = part('Crate1m', props, 'Crate1m', { at, rot: [0, r, 0] }); boxCollider(c, [0, 0.5, 0], [1, 1, 1]); }
    const pole = part('Pole2m', props, 'Pole2m', { at: [-4.2, 0, -5.2] }); boxCollider(pole, [0, 1, 0], [0.4, 2, 0.4]);

    // ---------- 洞窟 ----------
    cave = node('Cave', 1);
    const wall = node('Backdrop', cave), shade = node('TunnelShade', cave), gems = node('Crystals', cave);
    let seed = 5; const rnd = (a, b) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return a + (b - a) * seed / 4294967296; };
    const ROCKS = ['RockA', 'RockB', 'RockC']; let rk = 0;
    const rock = (parent, at, scale, cast = false) => part('Rock', parent, ROCKS[rk++ % 3], { at, scale, rot: [rnd(-25, 25), rnd(0, 360), rnd(-25, 25)], cast });
    for (let i = 0; i < 10; i++) { const z = 16 - i * 8.5; rock(wall, [-19.5 + rnd(-2, 1.5), rnd(-3, 0), z], [rnd(6, 8), rnd(9, 12.5), rnd(6, 8)]); rock(wall, [20 + rnd(-1.5, 2), rnd(1, 4), z + 3], [rnd(6.5, 8.5), rnd(12, 17), rnd(6, 8)]); }
    for (let i = 0; i < 12; i++) { const z = 8 - i * 5.6; for (const x of [-1, 1]) rock(wall, [x * rnd(12.6, 13.6), rnd(-3.2, -2.2), z + rnd(-1.5, 1.5)], [rnd(2.2, 3.1), rnd(2.4, 3.4), rnd(2.4, 3.2)]); }
    for (const [x, y, z, a, b, c] of [[10, 21, -20, 14, 5, 12], [16, 19, -38, 13, 6, 12], [2, 22, -44, 12, 5, 10], [-6, 21, -70, 16, 7, 12], [-14, 18, -82, 14, 8, 14], [-34, 14, -66, 12, 16, 12], [37, 6, -84, 13, 22, 16], [-46, 6, -104, 16, 20, 14]]) rock(wall, [x, y, z], [a, b, c]);
    // 只有這一段岩頂會投影，把主光擋在外面，讓礦燈接手
    rock(shade, [-15.2, 4, -51.5], [4.8, 10, 9], true); rock(shade, [18, 4, -51.5], [4.8, 10, 9], true); rock(shade, [-5, 16.2, -51.5], [12, 4.8, 8.5], true); rock(shade, [6, 14.3, -52], [12, 4.9, 8.5], true);
    const gem = (at, k, rot = [0, rnd(0, 360), 0]) => part('Crystal', gems, 'Crystal', { at, rot, scale: k, cast: false });
    for (const z of [3, -8, -20, -31, -42, -50]) for (const x of [-1, 1]) gem([x * rnd(11.2, 12), (z < -36 ? -0.4 : -0.8) + (z < -18 && z > -34 ? 0.9 : 0), z + rnd(-1.5, 1.5)], rnd(1.2, 1.9), [0, rnd(0, 360), x * rnd(4, 14)]);
    for (const [x, y, z, k] of [[-13.3, 3.2, -12, 2.6], [13.7, 4.8, -17, 2.8], [-13.7, 4.2, -27, 2.8], [14.5, 3.6, -35, 2.4], [-14, 6, -44, 2.6], [-15, 2, -64, 4.2], [24, 3, -72, 4.6], [-9, 1, -92, 5], [27, 7, -98, 5]]) gem([x, y, z], k, [0, rnd(0, 360), -Math.sign(x) * rnd(8, 24)]);
    for (const [x, y, z, k] of [[-6, 17.2, -24, 2.2], [7, 17, -30, 2.8], [1, 18, -42, 2.4], [-9, 17, -52, 2.6], [10, 17.5, -58, 3.2], [-3, 18, -70, 3.6]]) gem([x, y, z], k, [180, rnd(0, 360), 0]); // 垂在岩頂的水晶
    const far = node('FarTrack', cave); // 遠景彎橋與礦洞入口，只有外觀
    for (const [m, at, scale] of [['RockB', [3, 12, -122], [30, 27, 11]], ['RockA', [-9.5, 6, -111], [7.5, 15, 6]], ['RockC', [15, 5, -112.5], [7.5, 14, 6]], ['RockA', [3, 20, -111], [14, 8, 6]]]) part('GateRock', far, m, { at, scale, cast: false }); // 圍住洞口，不隨機旋轉以免擋住入口
    part('FarBridge', far, 'FarBridge'); part('TunnelGate', far, 'TunnelGate', { at: [3, 3.2, -104], rot: [0, 33, 0] });
}

// ---------- 補光 ----------
const fill = node('FillLights', 1);
const lamp = (name, at, color, lm, range) => { const n = node(name, fill, { at }); return comp('cc.SphereLight', n, { _color: col(color), _useColorTemperature: false, _colorTemperature: 6550, _staticSettings: ref(add({ __type__: 'cc.StaticLightSettings', _baked: false, _editorOnly: false, _castShadow: false })), _visibility: -325058561, _size: 0.15, _luminanceHDR: lm / 0.888, _luminance: lm / 0.888, _luminanceLDR: lm / 0.888 / 38400, _term: 0, _range: range }); };
if (!DUO) {
    // 光源放在燈罩內側 1.4 m，避免緊貼的岩壁過曝
    lamp('Lamp_41L', [-7.2, 3.2, -41], 0xffa95a, 7e3, 14); lamp('Lamp_47R', [6.6, 3.2, -47], 0xffa95a, 9e3, 16); lamp('Lamp_47L', [-7.2, 3.2, -47], 0xffa95a, 9e3, 16); lamp('Lamp_53R', [5.6, 3.8, -50.6], 0xffa95a, 7e3, 14);
    lamp('Crystal_L', [-8.8, 1.7, -43.6], 0x38e0ee, 4e3, 9); lamp('Crystal_R', [7.8, 2.2, -39.4], 0x38e0ee, 3.4e3, 9);
    shafts = node('LightShafts', 1); // 洞口光束，順著主光方向
    for (const [x, z, w, len] of [[-20, -28, 7.5, 34], [-23, -18, 5, 32], [-17, -38, 6, 34]]) part('Shaft', shafts, 'Shaft', { at: [x, 22, z], rot: [54, -126.87 + 180, 0], scale: [w, len, w], cast: false, receive: false });
} else pool = ['A', 'B'].map((n) => lamp('Lamp_' + n, [0, 3.2, 0], 0xffa95a, 9e3, 10)); // 一直跟著最近的一對燈籠搬；燈會把照到的東西重畫一次，所以盞數和範圍都越小越好

// ---------- 路與機關的模型樣板 ----------
if (DUO) {
    const templates = node('Templates', 1, { active: false }), still = { cast: false }, bare = { cast: false, receive: false }, model = (name, mesh = name, opt = {}) => part(name, templates, mesh, opt);
    for (const n of ['Lantern', 'SignRight', 'SignLeft', 'SignSlow', 'SignJump', 'SignMerge', 'Depot', 'Finish', 'WinchBase', 'WinchDrum', 'Pulley', 'RopePost', 'WeightRail', 'WeightBlock', 'PlateBase', 'PlateCap', 'Rope']) model(n);
    for (const n of ['CheckRing', 'DepotRing', 'WeightFrame', 'PostRing', 'PostArrow', 'Crystal']) model(n, n, still);
    for (const n of ['CrystalPink', 'CrystalGold']) model(n, 'Crystal', { ...still, swap: { Crystal: n } });
    model('Crate', 'Crate1m');
    for (const n of ['Shaft', 'Halo']) model(n, n, bare);
    const sweeper = model('Sweeper');
    for (const [n, x] of [['DrillL', -1.9], ['DrillR', 1.9]]) part(n, sweeper, 'SweeperDrill', { at: [x, 0.98, 0] });
    part('Lamp', sweeper, 'SweeperLamp', still);
    // 八個礦區的岩石：第一區是原本的青綠岩石，其他區是同一組灰石頭換顏色
    for (const c of 'ABC') { model('Rock1' + c, `Rock${c}_Low`, still); for (let k = 2; k <= 8; k++) model(`Rock${k}${c}`, 'Stone' + c, { ...still, swap: { Rock: 'Rock' + k } }); }
    for (const n of ['OreCart', 'Barrel', 'OrePile', 'Crane', 'Scaffold', 'Snow', 'IceBlock', 'Pipe', 'Valve', 'ValveWheel', 'WaterWheel', 'GearBrass', 'GearSteel', 'Tank', 'Chimney', 'Panel', 'Hook', 'Mushroom', 'Chain', 'Alarm', 'Tree', 'Bush', 'Magnet', 'SensorPost']) model(n, n, still);
    for (const n of ['Bumper', 'Crusher', 'Roller', 'WreckBall']) model(n);
    model('Basalt', 'Basalt', { ...still, swap: { Rock: 'Rock6' } });
    model('Island', 'Island', { ...still, swap: { Rock: 'Rock7' } });
    model('Rubble', 'Rubble', { ...still, swap: { Rock: 'Rock8' } });
    model('Moss', 'Snow', { ...still, swap: { Paint: 'Moss' } });
    model('Boulder', 'StoneB', { swap: { Rock: 'Rock8' } });
    model('Brick', 'Brick', { swap: { Rock: 'Rock8' } });
    model('IceBrick', 'Brick', { swap: { Rock: 'Ice' } });
    model('IceSpikes');
    model('IceTooth', 'Crystal', { ...still, swap: { Crystal: 'Ice' } });
    model('Foam', 'Cloud', { ...bare, swap: { Puff: 'Foam' } });
    model('Cloud', 'Cloud', { ...bare, swap: { Puff: 'Foam' } });
    model('Fall', 'Fall', bare);
    model('LavaFall', 'Fall', { ...bare, swap: { Water: 'Lavafall' } });
    model('Vent', 'Vent', { ...still, swap: { Rock: 'Rock6' } });
    model('Mound', 'Vent', { ...still, swap: { Rock: 'Rock6' } });
    model('SteamVent', 'Vent', { ...still, swap: { Rock: 'Steel', Magma: 'Dark' } });
    model('Jet', 'Jet', bare);
    model('Steam', 'Steam', { ...bare, swap: { Puff: 'Foam' } });
    for (const n of ['SpinDisc', 'Swirl', 'Bar', 'Bulb']) model(n, n, still);
    model('Warn', 'Bar', { ...still, swap: { AmberGlow: 'Warn' } });
    model('SignalLamp', 'SignalLamp', { ...still, swap: { GuideGlow: 'Dark' } });
    for (const n of ['GiantCart', 'GiantWheel']) model(n);
    const glowing = (n) => asset(MAT[n], 'cc.Material'), shared = { materials: ['Wood', 'Steel', 'Paint', 'Rock', 'Ice', 'Pond', 'Lava', 'Stream', 'Belt', 'Boost', 'BoostOff', 'Magnetic'].map(glowing), templates: ref(templates) }, lights = { waiting: glowing('AmberGlow'), good: glowing('GuideGlow'), danger: glowing('Warn') };
    road = comp(TYPE.RoadView, node('Road', world), { ...shared, sun: ref(sunNode), lamps: pool.map(ref) });
    hazards = comp(TYPE.HazardView, node('Hazards', world), { ...shared, ...lights });
    gates = comp(TYPE.GateView, node('Gates', world), { ...shared, ...lights, dark: glowing('Dark') });
    const skyNode = node('Sky', 1), sky = comp('cc.MeshRenderer', skyNode, { _materials: [glowing('Sky')], _visFlags: 0, _mesh: null, _shadowCastingMode: 0, _shadowReceivingMode: 0 });
    scenery = comp(TYPE.Scenery, skyNode, { sky: ref(sky), sun: ref(sun), lamps: pool.map(ref), cameras: [camera1, camera2].map(ref) });
}

// ---------- 礦車 ----------
// 起點避開支架橫樑的影子（影子落在支架後方約 4.5 m），離地比較時才看得到車子自己的投影
const START = [0, 0, -4.5];
/** 頭離座位多高、眼睛與帽子在頭上的位置、哪一種腳；圍巾尾巴只有鴨子有。
 *  肩膀在身體的哪裡（右邊）；被敲的手印、腫包貼在頭皮的哪裡（右後方） */
const RIDERS = {
    Hamster: { neck: 0.56, eyes: 0.40, hat: { at: [-0.09, 0.70, 0.02], rot: [4, 0, 13] }, foot: 'HamsterFoot', arm: [0.46, 0.46, -0.04], slap: [0.358, 0.459, 0.413], lump: [0.296, 0.566, 0.395] },
    Duck: { neck: 0.64, eyes: 0.40, hat: { at: [0.05, 0.66, 0.02], rot: [3, 0, -9] }, foot: 'DuckFoot', scarf: { at: [0.12, 0.66, 0.36] }, arm: [0.45, 0.48, 0], slap: [0.289, 0.419, 0.345], lump: [0.235, 0.531, 0.335] },
    Chicken: { neck: 0.64, eyes: 0.40, hat: { at: [0, 0.67, 0.02], rot: [2, 0, 5] }, foot: 'DuckFoot', arm: [0.45, 0.48, 0], slap: [0.286, 0.446, 0.323], lump: [0.223, 0.546, 0.323] },
    Frog: { neck: 0.56, eyes: 0.69, hat: { at: [0, 0.62, 0.20], rot: [16, 0, 0] }, foot: 'FrogFoot', arm: [0.46, 0.46, -0.04], slap: [0.359, 0.434, 0.399], lump: [0.274, 0.528, 0.378] },
    Penguin: { neck: 0.64, eyes: 0.40, hat: { at: [0, 0.67, 0.02], rot: [0, 0, -4] }, foot: 'DuckFoot', arm: [0.46, 0.50, 0], slap: [0.302, 0.436, 0.336], lump: [0.245, 0.526, 0.337] },
    Capybara: { neck: 0.56, eyes: 0.46, hat: { at: [0, 0.73, 0.08], rot: [3, 0, 0] }, foot: 'CapybaraFoot', arm: [0.46, 0.46, -0.04], slap: [0.305, 0.428, 0.399], lump: [0.276, 0.564, 0.367] },
};
/** 坐在頭上時陷進帽子幾公尺；帽子上的雞冠、橘子不算，超過這麼高的部分直接插進上面那個人的肚子 */
const SINK = 0.05, DOME = 0.43;
function cart(name, rider, paint, opt) {
    const root = node(name, 1, opt), visual = node('VisualRoot', root), tumble = node('Tumble', visual, { at: [0, 0.8, 0] }), parts = node('Parts', tumble, { at: [0, -0.8, 0] });
    const shell = DUO ? node('Shell', parts) : parts; // 下車後整組隱藏
    part('Body', shell, 'CartBody', { swap: { CartPaint: paint } });
    const lampNode = node('BrakeLamp', shell), lampR = renderer(lampNode, 'BrakeLamp', { cast: false });
    const wheels = [['Wheel_FL', -1, -1], ['Wheel_FR', 1, -1], ['Wheel_BL', -1, 1], ['Wheel_BR', 1, 1]].map(([n, x, z]) => part(n, shell, 'Wheel', { at: [x * 0.88, 0.38, z * 0.74] }));
    let gloves = null;
    if (DUO) { // 可伸縮的拳套：座、彈簧、拳頭分開
        const pick = (f) => [['L', -1], ['R', 1]].map(([n, x]) => ref(f(n, x)));
        gloves = comp(TYPE.PunchGloves, shell, {
            mounts: pick((n, x) => part('PunchMount_' + n, shell, 'PunchMount', { at: [x * 0.94, 1.0, 0.10] })),
            springs: pick((n, x) => part('PunchSpring_' + n, shell, 'PunchSpring', { at: [x * 1.03, 1.0, 0], scale: [1, 1, 0.31] })),
            fists: pick((n, x) => part('PunchFist_' + n, shell, 'PunchFist_' + n, { at: [x * 1.03, 1.0, -0.31] })),
        });
    } else { part('Glove_L', parts, 'Glove_L', { at: [-0.90, 1.0, -0.30] }); part('Glove_R', parts, 'Glove_R', { at: [0.90, 1.0, -0.30] }); }
    node('CamTarget', parts, { at: [0, 1.75, 0] });
    const { neck, eyes: eyeY, hat: wear, foot, scarf: tail, arm, slap: sore, lump: bump } = RIDERS[rider], seat = node('Seat', parts, { at: [0, 0.80, 0.05] });
    part(rider + 'Body', seat, rider + (DUO ? 'Torso' : 'Body')); // 遊戲場景的手臂會自己動，身體用沒有手的
    const arms = DUO ? [-1, 1].map((x) => part(x < 0 ? 'Arm_L' : 'Arm_R', seat, rider + 'Arm', { at: [x * arm[0], arm[1], arm[2]], rot: [0, 22 * x, -81.4 * x] })) : [];
    const head = node('Head', seat, { at: [0, neck, -0.04] });
    part(rider + 'Head', head, rider + 'Head');
    const eyes = part('Eyes', head, rider + 'Eyes', { at: [0, eyeY, 0], cast: false });
    const hat = part('Hat', head, rider + 'Hat', wear);
    const scarf = tail ? part('ScarfTail', seat, rider + 'ScarfTail', tail) : null;
    const quiet = { active: false, cast: false }, extras = DUO ? { // 平常都不顯示
        slap: part('SlapMark', head, 'SlapMark', { ...quiet, at: sore, swap: { Paint: 'SlapLight' } }), lump: part('Lump', head, 'Lump', { ...quiet, at: bump }),
        halo: part('Halo', hat, 'Halo', { ...quiet, receive: false, at: [0, 0.16, -0.46] }), stars: [0, 1, 2].map((i) => part('Star' + (i + 1), head, 'HitStar', { ...quiet, scale: 0.17 })),
        crown: neck + wear.at[1] + Math.min(DOME, stats.find((q) => q.mesh === rider + 'Hat').size[1] - 0.05) - SINK,
    } : {};
    const feet = DUO ? [-1, 1].map((x) => part(x < 0 ? 'Foot_L' : 'Foot_R', parts, foot, { at: [x * 0.23, 0.66, -0.06], active: false })) : [];
    return { root, visual, tumble, parts, shell, feet, gloves, wheels, seat, head, eyes, hat, scarf, lampR, arms, ...extras };
}
const visualComp = (c, controller, look) => comp(TYPE.CartVisual, c.visual, { cart: controller === null ? null : ref(controller), tumble: ref(c.tumble), wheels: c.wheels.map(ref), seat: ref(c.seat), head: ref(c.head), hat: ref(c.hat), eyes: ref(c.eyes), scarf: c.scarf === null ? null : ref(c.scarf), ...(DUO ? { shell: ref(c.shell), feet: c.feet.map(ref), arms: c.arms.map(ref), slap: ref(c.slap), lump: ref(c.lump), inks: ['SlapLight', 'SlapDeep'].map((n) => asset(MAT[n], 'cc.Material')), halo: ref(c.halo), stars: c.stars.map(ref), crown: c.crown } : {}), lookAt: ref(look), brakeLamp: ref(c.lampR), lampOff: asset(MAT.BrakeOff, 'cc.Material'), lampOn: asset(MAT.BrakeOn, 'cc.Material') });
// 車身用球形：底部是圓的，低速衝進斷口時才不會平掛在對面甲板邊緣
const hull = (n, slick) => comp('cc.SphereCollider', n, { _material: slick, _isTrigger: false, _center: v3(0, 1.5, 0), _radius: 1.1 });
const slick = asset(SLICK, 'cc.PhysicsMaterial');

const dynamic = (root) => {
comp('cc.RigidBody', root, { _group: 1, _type: 1, _mass: 10, _allowSleep: false, _linearDamping: 0, _angularDamping: 0, _useGravity: true, _linearFactor: v3(1, 1, 1), _angularFactor: v3(0, 0, 0) });
comp('cc.SphereCollider', root, { _material: slick, _isTrigger: false, _center: v3(0, 0.5, 0), _radius: 0.5 });
hull(root, slick);
};
// 雙人場的位置由共用規則（scripts/sim）決定，車上不放剛體與碰撞體；光影場沒有裁判，自己用剛體推進
const drive = (root, view, seat) => comp(TYPE.CartController, root, { view: ref(view), seat, ...(DUO ? {} : { checkpoints: [v3(...START), v3(0, 0, -14), v3(0, 0.4, -48.5)] }) });
const blob = (name, target) => { const n = node(name, 1); comp('cc.MeshRenderer', n, { _materials: [asset(MAT.ContactShadow, 'cc.Material')], _visFlags: 0, _mesh: null, _shadowCastingMode: 0, _shadowReceivingMode: 0 }); return [n, comp(TYPE.ContactShadow, n, { target: ref(target) })]; };
const dusty = (n, controller, wheels, puff, spark) => comp(TYPE.DustPuffs, n, { cart: ref(controller), wheels: wheels.slice(2).map(ref), template: ref(puff), ...(spark ? { spark: ref(spark) } : {}) });
let lab, match;
if (DUO) {
    // 每個座位一台車，順序就是座位的順序；沒有人坐的由 DuoMatch 收起來
    const PAINTS = { Hamster: 'CartOrange', Duck: 'CartBlue', Chicken: 'CartGreen', Frog: 'CartPurple', Penguin: 'CartPink', Capybara: 'CartCream' }, views = [cameraNode, camera2Node], refs = (list) => list.map(ref);
    const crew = Object.entries(PAINTS).map(([rider, paint], i) => { const c = cart(`P${i + 1}Cart`, rider, paint, { at: [i * 2.4 - 6, 0, -4.5] }), view = views[i] ?? cameraNode; return { ...c, paint, controller: drive(c.root, view, Math.min(i + 1, 3)), view }; });
    const chases = views.map((view, i) => comp(TYPE.ChaseCamera, view, { cart: ref(crew[i].controller) })), visuals = crew.map((c) => visualComp(c, c.controller, c.view));
    const shadows = crew.map((c, i) => blob(`P${i + 1}ContactShadow`, c.visual)[1]), effects = node('Effects', 1), puff = part('PuffTemplate', effects, 'Puff_Low', { active: false, cast: false }), star = part('StarTemplate', effects, 'HitStar', { active: false, cast: false });
    const dust = crew.map((c, i) => dusty(node(`P${i + 1}Dust`, effects), c.controller, c.wheels, puff, star)), labNode = node('Lab', 1);
    lab = comp(TYPE.MineStage, labNode, { world: ref(world), chases: refs(chases), visuals: refs(visuals), shadows: refs(shadows), dust: refs(dust) });
    const couplers = [1, 2, 3].map((k) => { const n = node('Coupler' + k, 1), pieces = (mesh, count) => Array.from({ length: count }, (_, i) => ref(part(mesh + i, n, mesh))); return comp(TYPE.CouplerVisual, n, { clamps: pieces('CouplerClamp', 4), springs: pieces('CouplerSpring', 2) }); });
    // 星星也接收陰影：和其他東西用同一份著色器，第一次撞車時才不會為了編譯頓一下
    const burst = comp(TYPE.HitBurst, node('HitBurst', effects), { star: ref(star), puff: ref(puff), view: ref(cameraNode) });
    const ropes = node('Ropes', 1), ropeLine = (name, hook) => { const n = node(name, ropes); return comp(TYPE.RopeLine, n, { links: Array.from({ length: 6 }, (_, i) => ref(part('Link' + i, n, 'Rope'))), hook: hook ? ref(part('Hook', n, 'RopeHook')) : null }); };
    const wrecks = node('Wrecks', 1), wreck = (name, paint) => { // 四個輪子加六片車斗，位置就是在車上的位置
        const n = node(name, wrecks), swap = { CartPaint: paint };
        const pieces = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => part('Wheel', n, 'Wheel', { at: [x * 0.88, 0.38, z * 0.74] })).concat([[-0.8, -0.4, 90], [-0.8, 0.45, 90], [0.8, -0.4, -90], [0.8, 0.45, -90], [0, -0.95, 0], [0, 0.95, 180]].map(([x, z, r]) => part('Chunk', n, 'CartChunk', { at: [x, 0.9, z], rot: [0, r, 0], swap })));
        return comp(TYPE.WreckDebris, n, { pieces: refs(pieces) });
    };
    const rescue = comp(TYPE.RescueVisual, labNode, { safety: refs(crew.map((_, i) => ropeLine(`P${i + 1}Safety`, true))), tows: refs([1, 2, 3].map((k) => ropeLine('TowRope' + k, false))), links: refs([1, 2, 3, 4, 5].map((k) => ropeLine('LinkRope' + k, false))), taut: asset(MAT.AmberGlow, 'cc.Material'), danger: asset(MAT.Warn, 'cc.Material'), debris: refs(crew.map((c, i) => wreck(`P${i + 1}Debris`, c.paint))) });
    match = comp(TYPE.DuoMatch, labNode, { stage: ref(lab), carts: refs(crew.map((c) => c.controller)), gloves: refs(crew.map((c) => c.gloves)), bodies: refs(crew.map((c) => c.parts)), couplers: refs(couplers), burst: ref(burst), crew: ref(rescue), road: ref(road), hazards: ref(hazards), gates: ref(gates), scenery: ref(scenery) });
    comp(TYPE.AutoQuality, labNode, { cameras: refs([camera1, camera2]), sun: ref(sun), lamps: refs(pool) });
} else {
    const follow = (view, target) => comp(TYPE.ChaseCamera, view, { cart: ref(target), pitZ: -35.5 });
    const p1 = cart('P1Cart', 'Hamster', 'CartOrange', { at: START });
    dynamic(p1.root);
    const controller = drive(p1.root, cameraNode, 0), chase = follow(cameraNode, controller), p1Visual = visualComp(p1, controller, cameraNode);
    const duck = cart('DuckCart', 'Duck', 'CartBlue', { at: [3.7, 0, -11.6], rot: [0, 9, 0] });
    hull(duck.root, slick);
    const duckVisual = visualComp(duck, null, p1.root), [, blob1] = blob('P1ContactShadow', p1.visual), [, blob2] = blob('DuckContactShadow', duck.visual);
    const dustNode = node('P1Dust', 1), puff = part('PuffTemplate', dustNode, 'Puff', { active: false, cast: false }), dust = dusty(dustNode, controller, p1.wheels, puff);
    lab = comp(TYPE.LightingLab, node('Lab', 1), { sun: ref(sun), world: ref(world), models: [world, cave, p1.root, duck.root].map(ref), fillOnly: [fill, shafts].map(ref), clay: asset(MAT.Clay, 'cc.Material'), cart: ref(controller), chase: ref(chase), visuals: [p1Visual, duckVisual].map(ref), shadows: [blob1, blob2].map(ref), dust: [ref(dust)] });
}

// ---------- HUD ----------
const ui = (name, parent, opt, size = [100, 100], anchor = [0.5, 0.5]) => { const n = node(name, parent, { ...opt, layer: UI }); comp('cc.UITransform', n, { _contentSize: { __type__: 'cc.Size', width: size[0], height: size[1] }, _anchorPoint: vec(2, anchor) }); return n; };
const widget = (n, flags, o = {}) => comp('cc.Widget', n, { _alignFlags: flags, _target: null, _left: 0, _right: 0, _top: 0, _bottom: 0, _horizontalCenter: 0, _verticalCenter: 0, _isAbsLeft: true, _isAbsRight: true, _isAbsTop: true, _isAbsBottom: true, _isAbsHorizontalCenter: true, _isAbsVerticalCenter: true, _originalWidth: 0, _originalHeight: 0, _alignMode: 2, _lockFlags: 0, ...o });
const canvas = ui('Canvas', 1, { at: [640, 360, 0] }, [1280, 720]);
const uiCamNode = node('UICamera', canvas, { at: [0, 0, 1000] });
const uiCam = comp('cc.Camera', uiCamNode, { _projection: 0, _priority: 1073741824, _fov: 45, _fovAxis: 0, _orthoHeight: 360, _near: 0, _far: 2000, _color: col(0), _depth: 1, _stencil: 0, _clearFlags: 6, _rect: { __type__: 'cc.Rect', x: 0, y: 0, width: 1, height: 1 }, _aperture: 19, _shutter: 7, _iso: 0, _screenScale: 1, _visibility: 41943040, _targetTexture: null });
comp('cc.Canvas', canvas, { _cameraComponent: ref(uiCam), _alignCanvasWithScreen: true });
widget(canvas, 45);
if (DUO) comp(TYPE.FitScreen, canvas, {});
const splitLayer = DUO ? ui('SplitLayer', canvas, {}, [1280, 720]) : null; // 分割畫面，墊在介面底下
const content = ui('Content', canvas, {}, [1280, 720]); widget(content, 45);
const panelNode = ui('Panels', content, {}, [1280, 720]);
const graphics = comp('cc.Graphics', panelNode, { _customMaterial: null, _srcBlendFactor: 2, _dstBlendFactor: 4, _color: col(0xffffff), _lineWidth: 1, _strokeColor: col(0), _lineJoin: 2, _lineCap: 0, _fillColor: col(0xffffff), _miterLimit: 10 });
const FONT = DUO ? 'Microsoft JhengHei, PingFang TC, sans-serif' : 'Microsoft JhengHei'; // iPad 與 Android 沒有正黑體，要指定後備字型
const label = (name, at, text, size, { parent = content, anchor = [0.5, 0.5], align = 1, color = 0xffffff, outline = 0, box, flags, ...edge }) => { // box 是固定大小（按鈕、輸入框），字超出就裁掉
    const n = ui(name, parent, { at }, box ?? [400, 40], anchor);
    const l = comp('cc.Label', n, { _customMaterial: null, _srcBlendFactor: 2, _dstBlendFactor: 4, _color: col(color), _string: text, _horizontalAlign: align, _verticalAlign: 1, _actualFontSize: size, _fontSize: size, _fontFamily: FONT, _lineHeight: Math.round(size * 1.4), _overflow: box ? 1 : 0, _enableWrapText: !box, _font: null, _isSystemFontUsed: true, _spacingX: 0, _isItalic: false, _isBold: true, _isUnderline: false, _underlineHeight: 2, _cacheMode: 0, _enableOutline: outline > 0, _outlineColor: col(0x18141c), _outlineWidth: outline || 2 });
    if (flags) widget(n, flags, edge);
    return l;
};
if (DUO) {
    const two = (f) => [0, 1].map((i) => ref(f(i)));
    const speeds = two((i) => label(`Speed${i + 1}`, [0, 0, 0], '0', 54, {})), modes = two((i) => label(`Mode${i + 1}`, [0, 0, 0], 'km/h', 17, {})), notes = two((i) => label(`Note${i + 1}`, [0, -250, 0], '', 26, {})), rears = two((i) => label(`Rear${i + 1}`, [0, -140, 0], '', 22, {})), marks = Array.from({ length: 10 }, (_, i) => ref(label(`Mark${i + 1}`, [0, 0, 0], '', 17, {}))); // 每個畫面五張名牌
    const route = label('Route', [0, 306, 0], '', 17, { color: 0xfff5cd, outline: 3 }), gate = label('Gate', [0, 262, 0], '', 21, { color: 0xffd36b }), card = label('Card', [0, 230, 0], '', 31, { color: 0xffd36b }), cardText = label('CardText', [0, 200, 0], '', 19, { color: 0xfff5cd }), toast = label('Toast', [0, 260, 0], '', 28, { color: 0xfff5cd });
    const status = label('Status', [-600, 330, 0], 'P2', 17, { anchor: [0, 1], align: 0, flags: 9, _left: 34, _top: 26 }), statsL = label('Stats', [600, 330, 0], 'FPS', 17, { anchor: [1, 1], align: 2, flags: 33, _right: 34, _top: 26 });
    const count = label('Count', [0, 112, 0], '', 120, { outline: 8 }), mouse = label('MouseHint', [0, 236, 0], '', 20, { color: 0xfff5cd });
    const help = label('Help', [0, -325, 0], 'WASD 駕駛', 15, { color: 0xfff5cd, outline: 2, flags: 12, anchor: [0, 0.5], align: 0, _left: 34, _bottom: 24 });
    const screens = comp(TYPE.SplitView, canvas, { cameras: [camera1, camera2].map(ref), layer: ref(splitLayer) });
    s[match].screens = ref(screens);
    const hud = comp(TYPE.DuoHud, canvas, { match: ref(match), content: ref(content), panels: ref(graphics), speeds, modes, notes, rears, marks, route: ref(route), gate: ref(gate), card: ref(card), cardText: ref(cardText), toast: ref(toast), count: ref(count), mouse: ref(mouse), help: ref(help), status: ref(status), stats: ref(statsL) });

    // 觸控操作：外形由 TouchPad 畫在 paint 上，位置依畫面大小決定
    const brush = (parent) => comp('cc.Graphics', ui('Paint', parent, {}, [1280, 720]), { _customMaterial: null, _srcBlendFactor: 2, _dstBlendFactor: 4, _color: col(0xffffff), _lineWidth: 1, _strokeColor: col(0), _lineJoin: 2, _lineCap: 0, _fillColor: col(0xffffff), _miterLimit: 10 });
    const pad = ui('Pad', canvas, {}, [1280, 720]); widget(pad, 45);
    const padPaint = brush(pad), [padLeft, padRight, padAct, padCenter, padTurbo] = [['Left', '撥', 24], ['Right', '撥', 24], ['Act', '拉他', 30], ['Center', '回正', 20], ['Turbo', '超載', 30]].map(([n, text, size]) => label(n, [0, 0, 0], text, size, { parent: pad }));
    comp(TYPE.TouchPad, pad, { match: ref(match), paint: ref(padPaint), left: ref(padLeft), right: ref(padRight), act: ref(padAct), center: ref(padCenter), turbo: ref(padTurbo) });

    // 房間介面：六頁疊在一起，一次只開一頁；底色與按鈕外形由 Lobby 畫在 paint 上
    const INK = 0x2f2947, lobby = ui('Lobby', canvas, {}, [1280, 720]); widget(lobby, 45);
    const paint = brush(lobby);
    const [home, room, dialog, play, menuPage, plan] = ['Home', 'Room', 'Dialog', 'Play', 'Menu', 'Practice'].map((n) => ui(n, lobby, { active: n === 'Home' }, [1280, 720]));
    const words = (parent, name, at, text, size, opt) => label(name, at, text, size, { parent, ...opt });
    const button = (parent, name, x, y, w, h, text, size, dark = true) => ref(words(parent, name, [x, y, 0], text, size, { box: [w, h], color: dark ? INK : 0xffffff }));
    const field = (parent, name, x, y, w, h, hint, max, flag, tab) => { // flag 4 是全部大寫、5 是照原樣；模式 6 是單行
        const n = ui(name, parent, { at: [x, y, 0] }, [w, h]), line = (k, text, color) => ref(words(n, k, [-w / 2, h / 2, 0], text, 24, { anchor: [0, 1], align: 0, box: [w, h], color }));
        return ref(comp('cc.EditBox', n, { editingDidBegan: [], textChanged: [], editingDidEnded: [], editingReturn: [], _textLabel: line('TEXT_LABEL', '', 0xffffff), _placeholderLabel: line('PLACEHOLDER_LABEL', hint, 0x9c8fbe), _returnType: 0, _string: '', _tabIndex: tab, _backgroundImage: null, _inputFlag: flag, _inputMode: 6, _maxLength: max }));
    };
    const seatRow = (i) => { const row = ui('Seat' + (i + 1), room, { at: [i % 2 ? 180 : -180, 207 - (i >> 1) * 64, 0] }, [316, 38]); return [words(row, 'Name', [-124, 11, 0], '', 20, { anchor: [0, 0.5], align: 0 }), words(row, 'State', [-124, -13, 0], '', 15, { anchor: [0, 0.5], align: 0 })]; }; // 兩欄三列
    const stepper = (parent, name, y, size, far) => [words(parent, name, [0, y, 0], '', size, {}), button(parent, name + 'Less', -far, y, 60, 48, '‹', 34, false), button(parent, name + 'More', far, y, 60, 48, '›', 34, false)]; // 左右兩個箭頭換選項
    words(home, 'Title', [0, 262, 0], '煞不住啦！', 84, { outline: 7 }); words(home, 'Sub', [0, 196, 0], 'NO BRAKES!　2～6 人一起玩', 24, { color: 0xffb334, outline: 4 });
    words(home, 'NameHead', [-236, 122, 0], '暱稱', 21, { anchor: [0, 0.5], align: 0, color: 0xfff5cd });
    const nameBox = field(home, 'NameBox', 42, 122, 356, 36, '取個名字', 12, 5, 1), codeBox = field(home, 'CodeBox', -96, -34, 248, 36, '朋友的房號', 200, 4, 2);
    const create = button(home, 'Create', 0, 50, 472, 58, '建立房間', 26), trip = button(home, 'Trip', 122, 50, 228, 58, '', 22), join = button(home, 'Join', 152, -34, 168, 52, '加入', 24), solo = button(home, 'Solo', 0, -116, 472, 50, '單機練習', 22, false), back = button(home, 'Back', 0, -182, 472, 50, '回到房間', 22);
    const homeNote = words(home, 'Note', [0, -246, 0], '', 19, { color: 0xffd9a0 });
    const keys = words(home, 'Keys', [0, -326, 0], '', 17, { color: 0xfff5cd, outline: 3 });
    const fill = button(home, 'Fill', 536, 318, 168, 46, '全螢幕', 20, false), outside = button(home, 'Outside', -536, 318, 168, 46, '回水豚大廳', 20, false);
    words(room, 'CodeHead', [-314, 274, 0], '房號', 20, { anchor: [0, 0.5], align: 0, color: 0xfff5cd });
    const roomCode = words(room, 'Code', [-66, 274, 0], '', 60, { color: 0xffd36b, outline: 5 }), copy = button(room, 'Copy', 214, 274, 216, 48, '複製邀請連結', 20, false), rows = [0, 1, 2, 3, 4, 5].map(seatRow);
    const [area, areaLess, areaMore] = stepper(room, 'Area', 14, 20, 320), [from, fromLess, fromMore] = stepper(room, 'From', -42, 20, 320), [cruise, cruiseLess, cruiseMore] = stepper(room, 'Cruise', -98, 20, 320);
    const ready = button(room, 'Ready', -118, -168, 388, 60, '準備', 27), leave = button(room, 'Leave', 208, -168, 224, 60, '離開房間', 20, false), roomNote = words(room, 'Note', [0, -244, 0], '', 17, { color: 0xffd9a0 });
    const title = words(dialog, 'Title', [0, 138, 0], '', 42, { color: 0xffd36b }), text = words(dialog, 'Text', [0, 44, 0], '', 21, {}), main = button(dialog, 'Main', 0, -78, 320, 58, '', 25), side = button(dialog, 'Side', 0, -152, 220, 46, '', 20, false);
    const menu = button(play, 'Menu', 548, 200, 136, 50, '選單', 21, false), agree = button(play, 'Agree', 0, 110, 200, 54, '同意重來', 23);
    words(menuPage, 'Title', [0, 224, 0], '選單', 38, { color: 0xffd36b });
    const menuNote = words(menuPage, 'Note', [0, 180, 0], '', 19, { color: 0xfff5cd }), again = button(menuPage, 'Again', -164, 126, 312, 54, '', 21, false), wide = button(menuPage, 'Wide', 164, 126, 312, 54, '全螢幕', 21, false), resume = button(menuPage, 'Resume', 0, 54, 640, 58, '繼續玩', 25), quit = button(menuPage, 'Quit', -164, -20, 312, 50, '', 21, false), bind = button(menuPage, 'Bind', 164, -20, 312, 50, '', 20, false);
    const names = JSON.parse(readFileSync(A('scripts/net/Practice.ts'), 'utf8').match(/export const DRILLS = (\[[^\]]+\])/)[1].replace(/'/g, '"'));
    const drills = names.map((t, i) => button(menuPage, 'Drill' + (i + 1), (i % 4 - 1.5) * 164, -98 - (i >> 2) * 62, 148, 50, t, 21, false));
    words(plan, 'Title', [0, 254, 0], '單機練習', 38, { color: 0xffd36b });
    const [men, menLess, menMore] = stepper(plan, 'Men', 190, 22, 280), [zone, zoneLess, zoneMore] = stepper(plan, 'Zone', 132, 21, 280), [stop, stopLess, stopMore] = stepper(plan, 'Stop', 74, 22, 280), [glide, glideLess, glideMore] = stepper(plan, 'Glide', 16, 22, 280);
    const second = button(plan, 'Second', 0, -50, 620, 50, '', 21, false), begin = button(plan, 'Begin', 0, -126, 620, 62, '開始', 27), cancel = button(plan, 'Cancel', 0, -208, 260, 48, '返回', 21, false);
    comp(TYPE.Lobby, lobby, {
        match: ref(match), hud: ref(hud), paint: ref(paint), pages: [home, room, dialog, play, menuPage, plan].map(ref), nameBox, codeBox, create, trip, join, solo, back, homeNote: ref(homeNote), keys: ref(keys), expand: fill, outside,
        roomCode: ref(roomCode), copy, seatNames: rows.map((r) => ref(r[0])), seatStates: rows.map((r) => ref(r[1])), area: ref(area), areaLess, areaMore, from: ref(from), fromLess, fromMore, cruise: ref(cruise), cruiseLess, cruiseMore, ready, leave, roomNote: ref(roomNote),
        men: ref(men), menLess, menMore, zone: ref(zone), zoneLess, zoneMore, stop: ref(stop), stopLess, stopMore, glide: ref(glide), glideLess, glideMore, second, begin, cancel, title: ref(title), text: ref(text), main, side, menu, agree, menuNote: ref(menuNote), drills, again, wide, resume, quit, bind,
    });
} else {
const dial = ui('Dial', content, { at: [500, -250, 0] }, [10, 10]); widget(dial, 36, { _right: 126, _bottom: 86 });
const speed = label('Speed', [0, 14, 0], '0', 54, { parent: dial }), mode = label('Mode', [0, -30, 0], 'km/h', 17, { parent: dial });
const warning = label('Warning', [0, -250, 0], '', 27, { flags: 20, _bottom: 74 });
const status = label('Status', [-600, 330, 0], '光影', 17, { anchor: [0, 1], align: 0, flags: 9, _left: 34, _top: 26 });
const statsL = label('Stats', [600, 330, 0], 'FPS', 17, { anchor: [1, 1], align: 2, flags: 33, _right: 34, _top: 26 });
label('Help', [0, -340, 0], 'WASD 駕駛　Shift 煞車　滑鼠／Q E 轉鏡頭　C 回正　R 回存點　｜　1 2 3 光影　4 5 6 離地高度　V 鎖機位　H 隱藏', 16, { color: 0xfff5cd, outline: 2, flags: 12, anchor: [0, 0.5], align: 0, _left: 34, _bottom: 14 });
comp(TYPE.LabHud, canvas, { lab: ref(lab), content: ref(content), panels: ref(graphics), speed: ref(speed), mode: ref(mode), dialAt: ref(dial), warning: ref(warning), status: ref(status), stats: ref(statsL) });
}

// ---------- 環境 ----------
const cube = asset(uuidOf('tex/CavePanorama') + '@b47c0', 'cc.TextureCube');
s[1]._globals = ref(add({ __type__: 'cc.SceneGlobals', ambient: null, shadows: null, _skybox: null, fog: null, octree: null, skin: null, lightProbeInfo: null, postSettings: null, bakedWithStationaryMainLight: false, bakedWithHighpLightmap: false }));
const g = s[s[1]._globals.__id__], put = (k, o) => { g[k] = ref(add(o)); };
put('ambient', { __type__: 'cc.AmbientInfo', _skyColorHDR: vec(4, [0.42, 0.46, 0.57, 0]), _skyColor: vec(4, [0.42, 0.46, 0.57, 0]), _skyIllumHDR: 50000, _skyIllum: 50000, _groundAlbedoHDR: vec(4, [0.38, 0.30, 0.30, 0]), _groundAlbedo: vec(4, [0.38, 0.30, 0.30, 0]), _skyColorLDR: vec(4, [0.42, 0.46, 0.57, 0]), _skyIllumLDR: 0.5, _groundAlbedoLDR: vec(4, [0.38, 0.30, 0.30, 0]) });
put('shadows', { __type__: 'cc.ShadowsInfo', _enabled: true, _type: 1, _normal: v3(0, 1, 0), _distance: 0, _planeBias: 1, _shadowColor: col(0, 76), _maxReceived: 4, _size: vec(2, [2048, 2048]) });
put('_skybox', { __type__: 'cc.SkyboxInfo', _envLightingType: 1, _envmapHDR: cube, _envmap: cube, _envmapLDR: cube, _diffuseMapHDR: null, _diffuseMapLDR: null, _enabled: true, _useHDR: true, _editableMaterial: null, _reflectionHDR: null, _reflectionLDR: null, _rotationAngle: 0 });
put('fog', { __type__: 'cc.FogInfo', _type: 0, _fogColor: col(0x52aebf), _enabled: true, _fogDensity: 0.3, _fogStart: 36, _fogEnd: 200, _fogAtten: 5, _fogTop: 1.5, _fogRange: 1.2, _accurate: true });
put('octree', { __type__: 'cc.OctreeInfo', _enabled: false, _minPos: v3(-1024, -1024, -1024), _maxPos: v3(1024, 1024, 1024), _depth: 8 });
put('skin', { __type__: 'cc.SkinInfo', _enabled: false, _blurRadius: 0.01, _sssIntensity: 3 });
put('lightProbeInfo', { __type__: 'cc.LightProbeInfo', _giScale: 1, _giSamples: 1024, _bounces: 2, _reduceRinging: 0, _showProbe: true, _showWireframe: true, _showConvex: false, _data: null, _lightProbeSphereVolume: 1 });
put('postSettings', { __type__: 'cc.PostSettingsInfo', _toneMappingType: 1 });

writeFileSync(A(SCENE), JSON.stringify(s, null, 2));
console.log(`nodes ${s.filter((o) => o.__type__ === 'cc.Node').length}, renderers ${s.filter((o) => o.__type__ === 'cc.MeshRenderer').length}, objects ${s.length}`);
