import { Material, Mesh, MeshRenderer, Node, Quat, Vec3 } from 'cc';
import { Brush, CREAM, mix, rgb, Vec } from './Carpenter';
import { toMesh } from './MeshKit';

export const SINGLE = 0.96, DOUBLE = 1.62, STANCE = 0.69;
const PALETTE = [0xff6a21, 0x387cf5, 0x48c152, 0x9b55ed, 0xff5899, 0xe6dbbf];
const GOLD = rgb(0xffbd21), INK = rgb(0x372556), PI = Math.PI;

/** 用同一個帶頂點色的網格畫出外皮、收邊和兩端的星章。相鄰的色塊各自保留邊界頂點。 */
function skin(slot: number, partner = -1) {
    const g = new Brush(), main = rgb(PALETTE[slot]), dark = mix(INK, main, 0.25);
    const point = (t: number, a: number, r: number, color: Vec) => {
        const x = Math.sin(t) * Math.sin(a), y = Math.cos(t), z = Math.sin(t) * Math.cos(a);
        return g.vert([r * x, r * y, r * z], [x, y, z], a / (2 * PI), t / PI, color);
    };
    const band = (t0: number, t1: number, a0: number, a1: number, rows: number, cols: number, color: Vec, seam = false) => {
        for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
            const r = seam && (j === 0 || j === cols) ? 0.993 : 1;
            const v = point(t0 + (t1 - t0) * i / rows, a0 + (a1 - a0) * j / cols, r, color);
            if (i && j) g.quad(v - cols - 2, v - 1, v, v - cols - 1);
        }
    };
    const cap = 0.52, stripe = slot === 5 ? rgb(0x298eaf) : mix(main, GOLD, 0.48);
    const panels = partner < 0 ? [main, CREAM, main, stripe] : [main, rgb(PALETTE[partner])];
    for (let k = 0; k < 8; k++) {
        const a = k * PI / 4, trim = partner < 0 ? 0 : 0.054;
        if (trim) band(cap, PI - cap, a, a + trim, 24, 2, CREAM, true);
        band(cap, PI - cap, a + trim, a + PI / 4, 24, 8, panels[k % panels.length], true);
    }
    for (const sign of [1, -1]) {
        const pole = sign > 0 ? 0 : PI;
        const ring = (lo: number, hi: number, color: Vec) => band(pole + sign * lo, pole + sign * hi, 0, sign * PI * 2, Math.ceil(12 * (hi - lo)), 64, color);
        ring(0, 0.41, dark);
        ring(0.41, 0.47, GOLD);
        ring(0.47, cap, dark);
        // 星形的長邊細分，讓它沿著球面，不會被球殼遮住。
        const star = (i: number, u: number) => point(pole + sign * u * (i % 2 ? 0.17 : 0.355), sign * (PI + i * PI / 5), 1.009, GOLD);
        for (let k = 0; k < 10; k++) for (let j = 0; j < 4; j++) {
            g.quad(star(k, j / 4), star(k, (j + 1) / 4), star(k + 1, (j + 1) / 4), star(k + 1, j / 4));
        }
    }
    return toMesh(g);
}

/** 滾動軸只跟世界速度有關，轉鏡頭、轉身和場景原點平移都不會讓腳下的球自轉。 */
export class BalanceBall {
    readonly node = new Node('BalanceBall');
    private readonly view: MeshRenderer;
    private readonly skins = new Map<number, Mesh>();
    private showing = -1;
    private readonly axis = new Vec3();
    private readonly spin = new Quat();
    private readonly delta = new Quat();

    constructor(parent: Node, readonly slot: number, paint: Material) {
        this.node.layer = parent.layer;
        const view = this.view = this.node.addComponent(MeshRenderer);
        view.mesh = skin(slot);
        this.skins.set(-1, view.mesh);
        view.setSharedMaterial(paint, 0);
        view.shadowCastingMode = MeshRenderer.ShadowCastingMode.ON;
        view.receiveShadow = MeshRenderer.ShadowReceivingMode.ON;
        this.node.setParent(parent);
        Quat.fromEuler(this.spin, 73, 10, -12);
    }

    place(x: number, y: number, z: number, r: number, dx: number, dz: number, partner = -1) {
        if (this.showing !== partner) {
            if (!this.skins.has(partner)) this.skins.set(partner, skin(this.slot, partner));
            this.view.mesh = this.skins.get(partner)!;
            this.showing = partner;
        }
        const far = Math.hypot(dx, dz);
        if (far > 0.00001) {
            Quat.fromAxisAngle(this.delta, this.axis.set(dz / far, 0, -dx / far), far / r);
            Quat.multiply(this.spin, this.delta, this.spin);
            Quat.normalize(this.spin, this.spin);
        }
        this.node.active = true;
        this.node.setWorldPosition(x, y + r, z);
        this.node.setWorldRotation(this.spin);
        this.node.setScale(r, r, r);
    }

    destroy() {
        for (const mesh of this.skins.values()) mesh.destroy();
    }
}
