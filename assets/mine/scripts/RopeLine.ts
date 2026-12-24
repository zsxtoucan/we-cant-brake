import { _decorator, Component, Node, Quat, Vec3 } from 'cc';
const { ccclass, property } = _decorator;

/** 一條繩子：幾節 1 m 長（朝 +X）的模型首尾相接，可以下垂、受力時抖動。只有外觀。 */
@ccclass('RopeLine')
export class RopeLine extends Component {
    @property({ type: [Node], tooltip: '繩節，數量越多越圓滑' })
    links: Node[] = [];
    @property({ type: Node, tooltip: '起點的掛鉤，沒有就留空' })
    hook: Node | null = null;

    private readonly from = new Vec3();
    private readonly to = new Vec3();
    private readonly turn = new Quat();

    onLoad() {
        this.node.active = false;
    }

    hide() {
        this.node.active = false;
    }

    /** sag 是中段下垂幾公尺，shake 是左右抖動幾公尺。 */
    stretch(a: Readonly<Vec3>, b: Readonly<Vec3>, sag: number, shake = 0) {
        this.node.active = true;
        const n = this.links.length, at = (t: number, out: Vec3) => {
            Vec3.lerp(out, a, b, t);
            const bow = 4 * t * (1 - t);
            out.y -= sag * bow;
            out.x += Math.sin(t * 19 + performance.now() * 0.05) * shake * bow;
            return out;
        };
        this.links.forEach((link, i) => {
            const p = at(i / n, this.from), d = at((i + 1) / n, this.to).subtract(p), length = d.length();
            link.setWorldPosition(p);
            Quat.rotationTo(this.turn, Vec3.RIGHT, d.multiplyScalar(1 / Math.max(length, 1e-4)));
            link.setWorldRotation(this.turn);
            link.setScale(length, 1, 1);
        });
        this.hook?.setWorldPosition(a.x, a.y, a.z);
    }
}
