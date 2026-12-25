import { _decorator, Component, Material, MeshRenderer, Node, Quat, Vec3 } from 'cc';
const { ccclass, property } = _decorator;

/** 兩端離地約半公尺；再鬆就是躺在地上，不會垂到路面下 m */
const LYING = 0.42;

/** 一條繩子：幾節 1 m 長（朝 +X）的模型首尾相接，可以下垂、受力時抖動，也能跨過橋邊再垂下去。只有外觀。 */
@ccclass('RopeLine')
export class RopeLine extends Component {
    @property({ type: [Node], tooltip: '繩節，數量越多越圓滑' })
    links: Node[] = [];
    @property({ type: Node, tooltip: '起點的掛鉤，沒有就留空' })
    hook: Node | null = null;

    private readonly from = new Vec3();
    private readonly to = new Vec3();
    private readonly turn = new Quat();
    private readonly views: MeshRenderer[] = [];
    private plain: Material | null = null;
    private dyed: Material | null = null;
    private wide = 1;

    onLoad() {
        for (const link of this.links) this.views.push(...link.getComponentsInChildren(MeshRenderer));
        this.plain = this.views[0]?.sharedMaterial ?? null;
        this.node.active = false;
    }

    /** 換顏色，並畫成幾倍粗；null 是原本的繩子。 */
    dye(m: Material | null, wide = 1) {
        this.wide = wide;
        if (m === this.dyed) return;
        this.dyed = m;
        for (const v of this.views) v.setSharedMaterial(m ?? this.plain, 0);
    }

    hide() {
        this.node.active = false;
    }

    /** sag 是中段下垂幾公尺，shake 是抖動幾公尺；over 是中途跨過的橋邊，前半條到橋邊、後半條垂下去。 */
    stretch(a: Readonly<Vec3>, b: Readonly<Vec3>, sag: number, shake = 0, over: Readonly<Vec3> | null = null) {
        this.node.active = true;
        const n = this.links.length, at = (t: number, out: Vec3) => {
            const u = over ? t * 2 % 1 : t, bow = 4 * u * (1 - u), wave = Math.sin(t * 19 + performance.now() * 0.05) * shake * bow;
            if (!over) Vec3.lerp(out, a, b, t);
            else if (t < 0.5) Vec3.lerp(out, a, over, u);
            else Vec3.lerp(out, over, b, t < 1 ? u : 1);
            if (!over || t < 0.5) out.y -= Math.min(LYING, sag * bow);
            out.x += wave;
            out.z += wave * 0.6;
            return out;
        };
        this.links.forEach((link, i) => {
            const p = at(i / n, this.from), d = at((i + 1) / n, this.to).subtract(p), length = d.length();
            link.setWorldPosition(p);
            Quat.rotationTo(this.turn, Vec3.RIGHT, d.multiplyScalar(1 / Math.max(length, 1e-4)));
            link.setWorldRotation(this.turn);
            link.setScale(length, this.wide, this.wide);
        });
        this.hook?.setWorldPosition(a.x, a.y, a.z);
    }
}
