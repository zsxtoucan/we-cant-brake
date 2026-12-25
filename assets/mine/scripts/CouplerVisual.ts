import { _decorator, Component, Node, Quat, Vec3 } from 'cc';
const { ccclass, property } = _decorator;

const RIM = 0.93, HEIGHT = 1.2, DEPTH = [-0.5, 0.5], NOSE = 0.13, HALF_TURN = Quat.fromEuler(new Quat(), 0, 180, 0);
/** 按了鬆鉤之後夾具張開幾度；分開後彈簧幾秒縮回各自的車上 */
const YAWN = 42, SHRINK = 0.26;

/** 合車時夾在兩台車上緣之間的車鉤與彈簧；反向拉扯時彈簧會跟著變長，有人按鬆鉤就張開，分開後縮回兩邊。 */
@ccclass('CouplerVisual')
export class CouplerVisual extends Component {
    @property({ type: [Node], tooltip: '夾具：左車前、左車後、右車前、右車後' })
    clamps: Node[] = [];
    @property({ type: [Node], tooltip: '彈簧：前、後（往 +X 長 1 m）' })
    springs: Node[] = [];

    /** 有人按了鬆鉤，正要分開 */
    open = false;
    private left: Node | null = null;
    private right: Node | null = null;
    private age = 0;
    /** 夾具張開幾成；已經分開、正在縮回去，還要幾秒；分開那一刻彈簧多長 */
    private yawn = 0;
    private leaving = 0;
    private reach = 1;
    private readonly turned = new Quat();
    private readonly a = new Vec3();
    private readonly b = new Vec3();
    private readonly turn = new Quat();

    /** 傳入兩台車的 Parts 節點；null 代表分開。 */
    link(left: Node | null, right: Node | null) {
        if (!left && this.left?.activeInHierarchy && this.right?.activeInHierarchy) { this.leaving = SHRINK; return; }
        this.left = left;
        this.right = right;
        this.age = this.yawn = this.leaving = 0;
        this.node.active = !!left;
    }

    present(dt: number) {
        if (!this.left || !this.right) return;
        this.age += dt;
        if (this.leaving > 0 && (this.leaving -= dt) <= 0) { this.left = this.right = null; this.link(null, null); return; }
        const gone = this.leaving > 0 ? 1 - this.leaving / SHRINK : 0;
        this.yawn += ((this.open || gone > 0 ? 1 : 0) - this.yawn) * (1 - Math.exp(-30 * dt));
        const t = Math.min(1, this.age / 0.22), pop = (t < 0.7 ? t / 0.7 * 1.25 : 1.25 - (t - 0.7) / 0.3 * 0.25) * (1 + this.yawn * 0.3) * (1 - gone ** 3);
        DEPTH.forEach((z, i) => {
            const l = this.clamps[i], r = this.clamps[i + 2], spring = this.springs[i];
            this.seat(l, this.left!, RIM, z, pop, false);
            this.seat(r, this.right!, -RIM, z, pop, true);
            Vec3.transformMat4(this.a, Vec3.set(this.a, NOSE, 0, 0), l.worldMatrix);
            Vec3.transformMat4(this.b, Vec3.set(this.b, NOSE, 0, 0), r.worldMatrix);
            const back = gone > 0 && i === 1; // 分開之後，前面那條縮回左車、後面那條縮回右車
            spring.setWorldPosition(back ? this.b : this.a);
            let length = Vec3.subtract(this.b, this.b, this.a).length();
            if (gone > 0) length = this.reach * (1 - gone); else this.reach = length;
            if (back) this.b.multiplyScalar(-1);
            this.b.normalize();
            Quat.rotationTo(this.turn, Vec3.RIGHT, this.b);
            spring.setWorldRotation(this.turn);
            spring.setScale(Math.max(length, 1e-3), pop, pop);
        });
    }

    private seat(clamp: Node, parts: Node, x: number, z: number, pop: number, flip: boolean) {
        clamp.setWorldPosition(Vec3.transformMat4(this.a, Vec3.set(this.a, x, HEIGHT, z), parts.worldMatrix));
        Quat.multiply(this.turn, parts.worldRotation, Quat.fromEuler(this.turned, 0, 0, YAWN * this.yawn));
        clamp.setWorldRotation(flip ? Quat.multiply(this.turn, Quat.multiply(this.turn, parts.worldRotation, HALF_TURN), this.turned) : this.turn);
        clamp.setScale(pop, pop, pop);
    }
}
