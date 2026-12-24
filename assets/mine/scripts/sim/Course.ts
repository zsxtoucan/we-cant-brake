import { TUNE } from './Tuning';

/** 一張地圖的碰撞與存點；由 tools/net/export-map.mjs 從場景導出，畫面上看到的牆就是規則裡的牆。 */
export interface MapData {
    name: string;
    /** 內容的雜湊；連線時核對，不同就不能一起玩 */
    version: string;
    /** 存點，依前進順序；最後一個是終點 */
    checkpoints: number[][];
    /** 每塊方塊：中心 x y z、半尺寸 x y z、旋轉四元數 x y z w */
    boxes: number[][];
}

/** 會被場景推開、受重力影響的東西。 */
export interface Mover { x: number; y: number; z: number; vx: number; vy: number; vz: number }

/** 依 Z 切成幾公尺一格，每次只看附近的方塊；REACH 是一台車會碰到的最遠距離 */
const CELL = 4, REACH = 1.7;
/** 碰撞每步再切兩半（120 Hz），高速落地與撞牆才穩 */
const SUBSTEPS = 2;
/** 礦車的碰撞殼：球心離地高度與半徑。底部是圓的，低速衝進斷口時才不會平掛在對面甲板邊緣 */
const HULL = [[0.5, 0.5], [1.5, 1.1]];

class Box {
    readonly x: number; readonly y: number; readonly z: number;
    readonly hx: number; readonly hy: number; readonly hz: number;
    /** 三個軸的方向（世界座標） */
    readonly ax: number; readonly ay: number; readonly az: number;
    readonly bx: number; readonly by: number; readonly bz: number;
    readonly cx: number; readonly cy: number; readonly cz: number;
    /** 在世界 Z 方向上的半長 */
    readonly deep: number;

    constructor([x, y, z, hx, hy, hz, i, j, k, w]: number[]) {
        this.x = x; this.y = y; this.z = z;
        this.hx = hx; this.hy = hy; this.hz = hz;
        this.ax = 1 - 2 * (j * j + k * k); this.ay = 2 * (i * j + k * w); this.az = 2 * (i * k - j * w);
        this.bx = 2 * (i * j - k * w); this.by = 1 - 2 * (i * i + k * k); this.bz = 2 * (j * k + i * w);
        this.cx = 2 * (i * k + j * w); this.cy = 2 * (j * k - i * w); this.cz = 1 - 2 * (i * i + j * j);
        this.deep = Math.abs(this.az) * hx + Math.abs(this.bz) * hy + Math.abs(this.cz) * hz;
    }

    /** 射線打到這塊方塊的距離；沒打到回傳 -1，從裡面出發回傳 0。 */
    cast(x: number, y: number, z: number, dx: number, dy: number, dz: number, far: number) {
        const px = x - this.x, py = y - this.y, pz = z - this.z;
        let near = 0;
        for (let i = 0; i < 3; i++) {
            const ux = i === 0 ? this.ax : i === 1 ? this.bx : this.cx, uy = i === 0 ? this.ay : i === 1 ? this.by : this.cy, uz = i === 0 ? this.az : i === 1 ? this.bz : this.cz, h = i === 0 ? this.hx : i === 1 ? this.hy : this.hz;
            const e = px * ux + py * uy + pz * uz, f = dx * ux + dy * uy + dz * uz;
            if (Math.abs(f) < 1e-9) {
                if (Math.abs(e) > h) return -1;
                continue;
            }
            const s = f > 0 ? 1 : -1, enter = (-s * h - e) / f, leave = (s * h - e) / f;
            if (enter > near) near = enter;
            if (leave < far) far = leave;
            if (near > far) return -1;
        }
        return near;
    }
}

/** 場景碰撞：往下量地面、射線、把車從牆與地面裡推出來。不依賴任何引擎，伺服器與每台電腦跑同一份。 */
export class Course {
    readonly checkpoints: { x: number; y: number; z: number }[];
    private readonly cells: Box[][] = [];
    private readonly front: number;

    constructor(readonly map: MapData) {
        this.checkpoints = map.checkpoints.map(([x, y, z]) => ({ x, y, z }));
        const boxes = map.boxes.map((b) => new Box(b));
        this.front = Math.max(...boxes.map((b) => b.z + b.deep)) + REACH;
        for (const b of boxes) for (let k = this.cell(b.z + b.deep + REACH); k <= this.cell(b.z - b.deep - REACH); k++) (this.cells[k] ??= []).push(b);
        for (let k = 0; k < this.cells.length; k++) this.cells[k] ??= [];
    }

    private cell(z: number) {
        return Math.max(0, Math.floor((this.front - z) / CELL));
    }

    /** 射線最近命中的距離，沒打到回傳 -1。方向要是單位長度。 */
    cast(x: number, y: number, z: number, dx: number, dy: number, dz: number, distance: number) {
        const end = z + dz * distance, last = Math.min(this.cells.length - 1, this.cell(Math.min(z, end)));
        let best = distance, found = -1;
        for (let k = this.cell(Math.max(z, end)); k <= last; k++) for (const b of this.cells[k]) {
            const t = b.cast(x, y, z, dx, dy, dz, best);
            if (t >= 0) best = found = t;
        }
        return found;
    }

    /** 往下量地面。命中回傳高度，否則 null。 */
    ground(x: number, y: number, z: number, distance: number) {
        const t = this.cast(x, y, z, 0, -1, 0, distance);
        return t < 0 ? null : y - t;
    }

    /** 推進一步：重力、位移，再把車從場景裡推出來，並消掉撞進去的速度。 */
    move(m: Mover, dt: number) {
        const h = dt / SUBSTEPS;
        for (let i = 0; i < SUBSTEPS; i++) {
            m.vy -= TUNE.gravity * h;
            m.x += m.vx * h;
            m.y += m.vy * h;
            m.z += m.vz * h;
            for (let k = 0; k < 6 && this.push(m); k++);
        }
    }

    /** 處理陷得最深的一個接觸；先處理最深的，滑過兩塊甲板的接縫才不會被邊緣絆到。沒有接觸就回傳 false。 */
    private push(m: Mover) {
        const near = this.cells[this.cell(m.z)];
        let deep = 1e-7, nx = 0, ny = 0, nz = 0;
        if (near) for (const b of near) for (const [height, radius] of HULL) {
            const px = m.x - b.x, py = m.y + height - b.y, pz = m.z - b.z;
            const u = px * b.ax + py * b.ay + pz * b.az, v = px * b.bx + py * b.by + pz * b.bz, w = px * b.cx + py * b.cy + pz * b.cz;
            const fu = Math.abs(u) - b.hx, fv = Math.abs(v) - b.hy, fw = Math.abs(w) - b.hz;
            if (fu > radius || fv > radius || fw > radius) continue;
            let du = Math.max(0, fu), dv = Math.max(0, fv), dw = Math.max(0, fw), depth: number;
            const d = Math.hypot(du, dv, dw);
            if (d > 1e-9) {
                depth = radius - d;
                du /= d; dv /= d; dw /= d;
            } else { // 球心已經在方塊裡：從最近的一面出來
                const out = Math.max(fu, fv, fw);
                depth = radius - out;
                du = out === fu ? 1 : 0; dv = !du && out === fv ? 1 : 0; dw = du || dv ? 0 : 1;
            }
            if (depth <= deep) continue;
            if (u < 0) du = -du;
            if (v < 0) dv = -dv;
            if (w < 0) dw = -dw;
            deep = depth;
            nx = du * b.ax + dv * b.bx + dw * b.cx;
            ny = du * b.ay + dv * b.by + dw * b.cy;
            nz = du * b.az + dv * b.bz + dw * b.cz;
        }
        if (nx === 0 && ny === 0 && nz === 0) return false;
        m.x += nx * deep;
        m.y += ny * deep;
        m.z += nz * deep;
        const into = m.vx * nx + m.vy * ny + m.vz * nz;
        if (into < 0) {
            m.vx -= into * nx;
            m.vy -= into * ny;
            m.vz -= into * nz;
        }
        return true;
    }
}
