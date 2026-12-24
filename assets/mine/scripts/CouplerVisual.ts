import { _decorator, Component, Node, Quat, Vec3 } from 'cc';
const { ccclass, property } = _decorator;

const RIM = 0.93, HEIGHT = 1.2, DEPTH = [-0.5, 0.5], NOSE = 0.13, HALF_TURN = Quat.fromEuler(new Quat(), 0, 180, 0);

/** 合車時夾在兩台車上緣之間的車鉤與彈簧；反向拉扯時彈簧會跟著變長。 */
@ccclass('CouplerVisual')
export class CouplerVisual extends Component {
    @property({ type: [Node], tooltip: '夾具：左車前、左車後、右車前、右車後' })
    clamps: Node[] = [];
    @property({ type: [Node], tooltip: '彈簧：前、後（往 +X 長 1 m）' })
    springs: Node[] = [];

    private left: Node | null = null;
    private right: Node | null = null;
    private age = 0;
    private readonly a = new Vec3();
    private readonly b = new Vec3();
    private readonly turn = new Quat();

    /** 傳入兩台車的 Parts 節點；null 代表分開。 */
    link(left: Node | null, right: Node | null) {
        this.left = left;
        this.right = right;
        this.age = 0;
        this.node.active = !!left;
    }

    present(dt: number) {
        if (!this.left || !this.right) return;
        this.age += dt;
        const t = Math.min(1, this.age / 0.22), pop = t < 0.7 ? t / 0.7 * 1.25 : 1.25 - (t - 0.7) / 0.3 * 0.25;
        DEPTH.forEach((z, i) => {
            const l = this.clamps[i], r = this.clamps[i + 2], spring = this.springs[i];
            this.seat(l, this.left!, RIM, z, pop, false);
            this.seat(r, this.right!, -RIM, z, pop, true);
            Vec3.transformMat4(this.a, Vec3.set(this.a, NOSE, 0, 0), l.worldMatrix);
            Vec3.transformMat4(this.b, Vec3.set(this.b, NOSE, 0, 0), r.worldMatrix);
            spring.setWorldPosition(this.a);
            const length = Vec3.subtract(this.b, this.b, this.a).length();
            Quat.rotationTo(this.turn, Vec3.RIGHT, this.b.multiplyScalar(1 / Math.max(length, 1e-4)));
            spring.setWorldRotation(this.turn);
            spring.setScale(length, pop, pop);
        });
    }

    private seat(clamp: Node, parts: Node, x: number, z: number, pop: number, flip: boolean) {
        clamp.setWorldPosition(Vec3.transformMat4(this.a, Vec3.set(this.a, x, HEIGHT, z), parts.worldMatrix));
        clamp.setWorldRotation(flip ? Quat.multiply(this.turn, parts.worldRotation, HALF_TURN) : parts.worldRotation);
        clamp.setScale(pop, pop, pop);
    }
}
