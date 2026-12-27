import { _decorator, Component, gfx, math, MeshRenderer, Node, utils, Vec3 } from 'cc';
import { groundBelow } from './CartController';
const { ccclass, property } = _decorator;

const COLS = 7, ROWS = 8, WIDTH = 3.2, LENGTH = 3.6, LIFT = 0.018;

/**
 * 動態車下的柔和接觸陰影。把 3.2 x 3.6 m 的格子貼到地面上，每個格點各自往下量：
 * 沒有地面、或掉到下一層的格點透明，所以陰影不會畫在斷口或深淵的空中。離地越高越淡、越散。
 */
@ccclass('ContactShadow')
export class ContactShadow extends Component {
    @property({ type: Node, tooltip: '車子的 VisualRoot' })
    target: Node = null!;
    @property({ tooltip: '貼地時的濃度' })
    strength = 0.85;
    @property({ tooltip: '離地超過這個高度就完全看不見 m' })
    fadeHeight = 1.6;

    /** 影子大小：1 是整台車，徒步時縮小 */
    size = 1;
    /** 踩球場景只取貼圖中央的半影，利用頂點透明度畫出圓形接地點。 */
    round = false;
    /** 大概的里程，長路線量地面時要用 */
    near = 0;

    /** 目前有地面的格點數與濃度，驗收用 */
    covered = 0;
    opacity = 0;

    private readonly positions = new Float32Array(COLS * ROWS * 3);
    private readonly colors = new Float32Array(COLS * ROWS * 4);
    private readonly uvs = new Float32Array(COLS * ROWS * 2);
    private readonly indices = new Uint16Array((COLS - 1) * (ROWS - 1) * 6);
    private readonly heights: (number | null)[] = [];
    private readonly right = new Vec3();
    private view: MeshRenderer = null!;

    onLoad() {
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) this.uvs.set([c / (COLS - 1), r / (ROWS - 1)], (r * COLS + c) * 2);
        let n = 0;
        for (let r = 0; r + 1 < ROWS; r++) for (let c = 0; c + 1 < COLS; c++) {
            const i = r * COLS + c;
            this.indices.set([i, i + COLS, i + 1, i + 1, i + COLS, i + COLS + 1], n);
            n += 6;
        }
        this.view = this.getComponent(MeshRenderer)!;
        this.view.mesh = utils.MeshUtils.createDynamicMesh(0, this.geometry(), undefined, { maxSubMeshes: 1, maxSubMeshVertices: COLS * ROWS, maxSubMeshIndices: this.indices.length });
    }

    private geometry() {
        const bound = 4000; // 位置每幀更新，包圍盒給大一點避免被裁掉；長路線從起點到終點有兩公里多
        return { positions: this.positions, colors: this.colors, uvs: this.uvs, indices16: this.indices, primitiveMode: gfx.PrimitiveMode.TRIANGLE_LIST, minPos: { x: -bound, y: -bound, z: -bound }, maxPos: { x: bound, y: bound, z: bound } };
    }

    /** 由 MineStage 在車身外觀更新之後呼叫。 */
    present() {
        const o = this.target.worldPosition, right = Vec3.transformQuat(this.right, Vec3.RIGHT, this.target.worldRotation);
        const l = Math.hypot(right.x, right.z) || 1, rx = right.x / l, rz = right.z / l;
        const below = groundBelow(o.x, o.y + 0.5, o.z, 6, this.near), height = Math.max(0, o.y - (below ?? o.y)), spread = (1 + height * 0.3) * this.size;
        let top = -Infinity;
        for (let i = 0; i < COLS * ROWS; i++) {
            const u = (i % COLS) / (COLS - 1) - 0.5, v = Math.floor(i / COLS) / (ROWS - 1) - 0.5;
            const x = u * WIDTH * spread, z = v * (this.round ? WIDTH : LENGTH) * spread;
            this.uvs[i * 2] = 0.5 + (this.round ? 0 : u);
            this.uvs[i * 2 + 1] = 0.5 + (this.round ? 0 : v);
            const px = o.x + rx * x - rz * z, pz = o.z + rz * x + rx * z, y = groundBelow(px, o.y + 0.5, pz, 6, this.near);
            this.heights[i] = y;
            if (y !== null && y > top) top = y;
            this.positions[i * 3] = px;
            this.positions[i * 3 + 2] = pz;
        }
        const base = below ?? top;
        this.covered = 0;
        this.opacity = this.strength * Math.pow(math.clamp01(1 - (o.y - base) / this.fadeHeight), 1.5);
        for (let i = 0; i < COLS * ROWS; i++) {
            const y = this.heights[i], ok = y !== null && Math.abs(y - base) < 0.45; // 不同層的橋面不算
            if (ok) this.covered++;
            this.positions[i * 3 + 1] = (ok ? y! : base) + LIFT;
            const d = ((i % COLS) / (COLS - 1) - 0.5) ** 2 + (Math.floor(i / COLS) / (ROWS - 1) - 0.5) ** 2;
            const falloff = this.round ? Math.max(0, 1 - 4 * d) ** 3 : 1;
            this.colors.set([1, 1, 1, ok ? this.opacity * falloff : 0], i * 4);
        }
        this.view.enabled = this.covered > 0 && this.opacity > 0.01;
        if (this.view.enabled) this.view.mesh!.updateSubMesh(0, this.geometry());
    }
}
