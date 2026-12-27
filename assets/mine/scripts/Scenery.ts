import { _decorator, Camera, Color, Component, DirectionalLight, director, gfx, MeshRenderer, SphereLight, utils, Vec4 } from 'cc';
import type { Vec } from './Carpenter';
import type { Area, Route } from './sim/Layout';
import { Air, airAt } from './Themes';
const { ccclass, property } = _decorator;

/** 天空方塊的包圍盒；給大一點，鏡頭開到哪裡都不會被裁掉 */
const BOUND = 1e5;
/** 四周調暗之後，燈籠和水晶旁的補光加強幾倍，才照得出一圈一圈的亮光 */
const LAMP = 1.5;
const color = (v: Vec, out: Color) => out.set(v[0] * 255, v[1] * 255, v[2] * 255, 255);

/**
 * 每一區的天空、霧與光。只改數字，不換著色器：開過交界時慢慢變色，不會頓一下。
 * 顏色在 Themes；這裡跟著第一個畫面的里程走。
 */
@ccclass('Scenery')
export class Scenery extends Component {
    @property({ type: MeshRenderer, tooltip: '畫天空的方塊；網格由這裡建立' })
    sky: MeshRenderer = null!;
    @property({ type: DirectionalLight, tooltip: '主光' })
    sun: DirectionalLight = null!;
    @property({ type: [SphereLight], tooltip: '補光燈' })
    lamps: SphereLight[] = [];
    @property({ type: [Camera], tooltip: '每個鏡頭；空的地方填上霧的顏色' })
    cameras: Camera[] = [];

    /** 每一區從哪裡開始 */
    private areas: Area[] = [];
    /** 現在是哪一種天氣；和上一幀相同就不用重設 */
    private air: Air | null = null;
    private readonly tint = new Color();

    onLoad() {
        for (const lamp of this.lamps) lamp.luminance *= LAMP;
        const p = [-1, 1].reduce<number[]>((o, x) => { for (const y of [-1, 1]) for (const z of [-1, 1]) o.push(x, y, z); return o; }, []), quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
        this.sky.mesh = utils.MeshUtils.createMesh({
            positions: p, normals: p, uvs: p.slice(0, 16), indices: quads.reduce<number[]>((o, [a, b, c, d]) => o.concat(a, b, c, a, c, d), []), primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST,
            minPos: { x: -BOUND, y: -BOUND, z: -BOUND }, maxPos: { x: BOUND, y: BOUND, z: BOUND }, // 天空只看鏡頭的方向，和位置無關
        });
    }

    /** 換了路線：照新的礦區換天氣。 */
    open({ areas }: Route) {
        this.areas = areas;
    }

    /** s 是畫面看著的里程。 */
    present(s: number) {
        const air = airAt(this.areas, s);
        if (air === this.air) return;
        this.air = air;
        const { ambient, fog } = director.getScene()!.globals, { tint } = this, sky = this.sky.sharedMaterial!, light = (v: Vec) => new Vec4(v[0], v[1], v[2], 0) as unknown as Color;
        ambient.skyLightingColor = light(air.above);
        ambient.groundLightingColor = light(air.below);
        fog.fogColor = color(air.fog, tint);
        fog.fogStart = air.clear;
        fog.fogEnd = air.thick;
        for (const c of this.cameras) c.clearColor = color(air.fog, tint);
        this.sun.color = color(air.sun, tint);
        this.sun.illuminance = air.lux;
        for (const lamp of this.lamps) lamp.color = color(air.lamp, tint);
        sky.setProperty('top', color(air.top, tint));
        sky.setProperty('middle', color(air.fog, tint));
        sky.setProperty('bottom', color(air.bottom, tint));
        sky.setProperty('glow', color(air.glow, tint));
        sky.setProperty('far', new Vec4(...air.far));
        this.shine(sky);
    }

    /** 天空的光朝著主光來的方向；主光跟著路轉，所以每一幀都要更新。 */
    private shine(sky = this.sky.sharedMaterial!) {
        const f = this.sun.node.forward;
        sky.setProperty('way', new Vec4(-f.x, -f.y * 0.55, -f.z, this.air!.shine));
    }

    lateUpdate() {
        if (this.air) this.shine();
    }
}
