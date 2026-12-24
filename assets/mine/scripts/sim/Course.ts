import { clamp } from './Cart';
import { Bend, Path, Point, Spot } from './Path';
import { TUNE } from './Tuning';

// 路上的位置都用「里程 s、離中心線往右 d、離路面高 h」表示，轉彎和上下坡由 Path 換算成世界座標。

/** 路邊的護欄：沒有、軟護欄（很高，飛起來也接得住，會把車彈回來）、矮木欄（被撞飛會越過去）。 */
export enum Rail { NONE, SOFT, LOW }

/** 路面的外觀：一般木板道、窄橋、跳台、機關放下來的橋、渡台。規則不看它。 */
export enum Look { DECK, BRIDGE, RAMP, LEAF, RAFT }

/** 障礙的外觀：木箱、路障、岩柱、看不見的牆。規則不看它。 */
export enum Prop { CRATE, BARRIER, PILLAR, WALL }

/** 一塊路面：從 s0 到 s1，左右邊緣與高低都是直線漸變。 */
export interface Slab {
    s0: number; s1: number;
    /** 開頭與結尾的左邊緣、右邊緣，離中心線幾公尺（左負右正） */
    l0: number; l1: number; r0: number; r1: number;
    /** 開頭與結尾比路線的基準高多少 */
    h0: number; h1: number;
    left: Rail; right: Rail;
    /** 完成第幾道機關之後才出現、之後就消失；-1 是不受機關影響 */
    after: number; until: number;
    /** 踩了第幾塊踏板，兩邊才會升起護欄；-1 是沒有 */
    guard: number;
    /** 橋面左右搖晃的幅度（弧度） */
    sway: number;
    look: Look;
}

/** 路上的障礙：里程、往右、底部離路面多高，以及半寬、高度、半長、轉幾度。 */
export interface Block { s: number; d: number; h: number; wide: number; tall: number; long: number; turn: number; after: number; until: number; look: Prop }

/** 一張地圖的碰撞。畫面也照這一份搭，看到的牆就是規則裡的牆。 */
export interface RoadData {
    bends: Bend[];
    slabs: Slab[];
    blocks: Block[];
}

/** 會被場景推開、受重力影響的東西。at 是大概的里程，每一步都會更新。 */
export interface Mover { x: number; y: number; z: number; vx: number; vy: number; vz: number; at: number }

/** 沿路切成幾公尺一格，每次只看附近的東西；REACH 是一台車會碰到的最遠距離 */
const CELL = 8, REACH = 1.7;
/** 碰撞每步再切兩半（120 Hz），高速落地與撞牆才穩 */
const SUBSTEPS = 2;
/** 礦車的碰撞殼：球心離地高度與半徑。底部是圓的，低速衝進斷口時才不會平掛在對面橋板邊緣 */
const HULL = [[0.5, 0.5], [1.5, 1.1]];
/** 路面厚度、護欄厚度、護欄高度（依 Rail）、軟護欄把車彈回來的比例 */
export const THICK = 0.5, FENCE = 0.3, FENCE_TALL = [0, 7, 1.15];
const BOUNCE = 0.45;
/** 搖晃的橋：來回一次幾秒 */
export const SWAY_TIME = 4.2;

/** 豎直的方塊，只能水平旋轉。 */
class Box {
    readonly x: number; readonly y: number; readonly z: number;
    readonly hx: number; readonly hy: number; readonly hz: number;
    private readonly cos: number; private readonly sin: number;

    constructor(at: Point, yaw: number, readonly block: Block) {
        this.x = at.x; this.y = at.y + block.tall / 2; this.z = at.z;
        this.hx = block.wide; this.hy = block.tall / 2; this.hz = block.long;
        this.cos = Math.cos(yaw); this.sin = Math.sin(yaw);
    }

    /** 換成方塊自己的左右、前後。 */
    u(x: number, z: number) { return (x - this.x) * this.cos + (z - this.z) * this.sin; }
    w(x: number, z: number) { return (z - this.z) * this.cos - (x - this.x) * this.sin; }
    outX(u: number, w: number) { return u * this.cos - w * this.sin; }
    outZ(u: number, w: number) { return u * this.sin + w * this.cos; }

    /** 射線打到這塊方塊的距離；沒打到回傳 -1，從裡面出發回傳 0。 */
    cast(x: number, y: number, z: number, dx: number, dy: number, dz: number, far: number) {
        let near = 0;
        for (let i = 0; i < 3; i++) {
            const e = i === 0 ? this.u(x, z) : i === 1 ? y - this.y : this.w(x, z), h = i === 0 ? this.hx : i === 1 ? this.hy : this.hz;
            const f = i === 0 ? dx * this.cos + dz * this.sin : i === 1 ? dy : dz * this.cos - dx * this.sin;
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

interface Cell { slabs: Slab[]; boxes: Box[] }
const NOTHING: Cell = { slabs: [], boxes: [] };

/** 場景碰撞：往下量地面、射線、把車從牆與地面裡推出來。不依賴任何引擎，伺服器與每台電腦跑同一份。 */
export class Course {
    readonly path: Path;
    /** 已經完成幾道機關、升起了哪些橋的護欄（位元）、搖晃的進度（秒）。由 Match 在每一步開始時填入 */
    done = 0;
    raised = 0;
    clock = 0;
    private readonly cells: Cell[] = [];
    private readonly spot = new Spot();
    /** push 找到的最深接觸 */
    private deep = 0;
    private nx = 0; private ny = 0; private nz = 0;
    private soft = false;

    constructor(readonly road: RoadData) {
        this.path = new Path(road.bends);
        const cell = (s: number) => Math.max(0, Math.floor(s / CELL)), into = (from: number, to: number, put: (c: Cell) => void) => { for (let k = cell(from - REACH); k <= cell(to + REACH); k++) put(this.cells[k] ??= { slabs: [], boxes: [] }); };
        for (const b of road.slabs) into(b.s0, b.s1, (c) => c.slabs.push(b));
        for (const b of road.blocks) {
            const box = new Box(this.path.place(b.s, b.d, b.h), this.path.at(b.s).yaw + b.turn * Math.PI / 180, b), far = Math.hypot(b.wide, b.long) * 1.3;
            into(b.s - far, b.s + far, (c) => c.boxes.push(box));
        }
    }

    private near(s: number) {
        return this.cells[Math.max(0, Math.floor(s / CELL))] ?? NOTHING;
    }

    /** 路面或障礙現在在不在。 */
    there({ after, until }: { after: number; until: number }) {
        return after < this.done && (until < 0 || until >= this.done);
    }

    /** 這塊橋面現在往右傾斜多少（弧度，右邊低為正）。 */
    tilt(b: Slab) {
        return b.sway && b.sway * Math.sin(this.clock * Math.PI * 2 / SWAY_TIME);
    }

    /** 某個里程、左右位置的路面高度（世界座標）；沒有路面是 null。 */
    top(s: number, d: number) {
        const spot = this.path.at(s, this.spot);
        return this.surface(spot, d, Infinity);
    }

    private surface({ s, y }: Spot, d: number, below: number) {
        let best: number | null = null;
        for (const b of this.near(s).slabs) {
            if (s < b.s0 || s > b.s1 || !this.there(b)) continue;
            const t = (s - b.s0) / (b.s1 - b.s0);
            if (d < b.l0 + (b.l1 - b.l0) * t || d > b.r0 + (b.r1 - b.r0) * t) continue;
            const top = y + b.h0 + (b.h1 - b.h0) * t - d * this.tilt(b);
            if (top <= below && (best === null || top > best)) best = top;
        }
        return best;
    }

    /** 里程 s 前後幾公尺內最低的路面；車子掉到這個高度以下，才算真的掉出去。附近沒有路面就用路線的基準高度。 */
    floor(s: number) {
        let low = Infinity;
        for (const at of [s - 7, s, s + 7]) for (const b of this.near(at).slabs) {
            if (!this.there(b) || b.s1 < s - 7 || b.s0 > s + 7) continue;
            const u = clamp(s, b.s0, b.s1), t = (u - b.s0) / (b.s1 - b.s0);
            low = Math.min(low, this.path.at(u, this.spot).y + b.h0 + (b.h1 - b.h0) * t);
        }
        return low === Infinity ? this.path.at(s, this.spot).y : low;
    }

    /** 往下量地面，near 是大概的里程。命中回傳高度，否則 null。 */
    ground(x: number, y: number, z: number, distance: number, near: number) {
        const spot = this.path.find(x, z, near, this.spot);
        let best = this.surface(spot, spot.d, y);
        if (best !== null && best < y - distance) best = null;
        for (const b of this.near(spot.s).boxes) {
            const t = this.there(b.block) ? b.cast(x, y, z, 0, -1, 0, distance) : -1;
            if (t >= 0 && (best === null || y - t > best)) best = y - t;
        }
        return best;
    }

    /** 射線最近碰到的障礙有多遠，沒打到回傳 -1。方向要是單位長度；只看障礙，不看路面與護欄。seen 是略過看不見的牆。 */
    cast(x: number, y: number, z: number, dx: number, dy: number, dz: number, distance: number, near: number, seen = false) {
        const from = this.path.find(x, z, near, this.spot).s, to = this.path.find(x + dx * distance, z + dz * distance, near, this.spot).s;
        let best = distance, found = -1;
        for (let k = Math.max(0, Math.floor(Math.min(from, to) / CELL)); k <= Math.floor(Math.max(from, to) / CELL); k++) for (const b of (this.cells[k] ?? NOTHING).boxes) {
            const t = this.there(b.block) && !(seen && b.block.look === Prop.WALL) ? b.cast(x, y, z, dx, dy, dz, best) : -1;
            if (t >= 0) best = found = t;
        }
        return found;
    }

    /** 更新里程，並回傳那裡的道路方向與坡度。out 不給的話，下一次呼叫就會被蓋掉。 */
    track(m: Mover, out = this.spot) {
        this.path.find(m.x, m.z, m.at, out);
        m.at = out.s;
        return out;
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
        this.track(m);
    }

    /** 處理陷得最深的一個接觸；先處理最深的，滑過兩塊路面的接縫才不會被邊緣絆到。沒有接觸就回傳 false。 */
    private push(m: Mover) {
        const spot = this.track(m), near = this.near(spot.s);
        this.deep = 1e-7;
        this.nx = this.ny = this.nz = 0;
        this.soft = false;
        for (const b of near.slabs) if (this.there(b)) this.slab(b, spot, m.y);
        for (const b of near.boxes) if (this.there(b.block)) this.box(b, m);
        const { deep, nx, ny, nz } = this;
        if (nx === 0 && ny === 0 && nz === 0) return false;
        m.x += nx * deep;
        m.y += ny * deep;
        m.z += nz * deep;
        const into = m.vx * nx + m.vy * ny + m.vz * nz;
        if (into < 0) {
            const k = into * (this.soft && into < -1.5 ? 1 + BOUNCE : 1);
            m.vx -= k * nx;
            m.vy -= k * ny;
            m.vz -= k * nz;
        }
        return true;
    }

    /** 路面與它兩側的護欄。在路上的座標裡，它們都是方塊。 */
    private slab(b: Slab, spot: Spot, y: number) {
        const span = b.s1 - b.s0, u = clamp(spot.s, b.s0, b.s1), t = (u - b.s0) / span, ds = spot.s - u, l = b.l0 + (b.l1 - b.l0) * t, r = b.r0 + (b.r1 - b.r0) * t;
        const grade = spot.grade + (b.h1 - b.h0) / span, q = 1 / Math.sqrt(1 + grade * grade), tilt = this.tilt(b), base = spot.y - spot.grade * ds + b.h0 + (b.h1 - b.h0) * t - clamp(spot.d, l, r) * tilt;
        const slopeL = (b.l1 - b.l0) / span, slopeR = (b.r1 - b.r0) / span, guard = b.guard >= 0 && this.raised >> b.guard & 1 ? Rail.LOW : Rail.NONE, left = b.left || guard, right = b.right || guard;
        for (const [height, radius] of HULL) {
            const dy = y + height - base, a = ds && (ds + grade * dy) * q, v = (dy - grade * ds) * q;
            if (Math.abs(a) > radius || v > radius + 7 || v < -THICK - radius) continue;
            const e = spot.d < l ? spot.d - l : spot.d > r ? spot.d - r : 0, w = v > 0 ? v : v < -THICK ? v + THICK : 0;
            if (Math.abs(e) <= radius && Math.abs(w) <= radius) this.touch(spot, radius, a, e, w, e < 0 ? slopeL : slopeR, grade * q, q, tilt, false, v);
            if (left) this.fence(spot, radius, a, spot.d - (l + FENCE / 2), v, slopeL, grade * q, q, left);
            if (right) this.fence(spot, radius, a, spot.d - (r - FENCE / 2), v, slopeR, grade * q, q, right);
        }
    }

    private fence(spot: Spot, radius: number, a: number, off: number, v: number, slope: number, tilt: number, q: number, rail: Rail) {
        const e = Math.sign(off) * Math.max(0, Math.abs(off) - FENCE / 2), tall = FENCE_TALL[rail], w = v > tall ? v - tall : v < 0 ? v : 0;
        if (Math.abs(e) > radius || Math.abs(w) > radius) return;
        this.touch(spot, radius, a, e || Math.sign(off) * 1e-6, w, slope, tilt, q, 0, rail === Rail.SOFT, 1);
    }

    /** 球心離方塊 a（沿路）、e（左右）、w（垂直路面）：換成世界的法線，比目前記下的深就換掉。inside 是球心已經在路面裡時，從上面出來還要多少。 */
    private touch(spot: Spot, radius: number, a: number, e: number, w: number, slope: number, sin: number, cos: number, tilt: number, soft: boolean, v: number) {
        const k = 1 / Math.sqrt(1 + slope * slope), side = e * k, d = Math.hypot(a, side, w), depth = d > 1e-9 ? radius - d : radius - v;
        if (depth <= this.deep) return;
        // 斜的邊緣：法線也帶一點前後方向，收窄的路才會把車往裡面導
        const along = d > 1e-9 ? (a - side * slope * k) / d : 0, across = d > 1e-9 ? side * k / d : 0, up = d > 1e-9 ? w / d : 1, right = across + up * tilt, l = 1 / Math.hypot(along, right, up);
        this.deep = depth;
        this.nx = (spot.fx * (along * cos - up * sin) + spot.rx * right) * l;
        this.ny = (along * sin + up * cos - across * tilt) * l;
        this.nz = (spot.fz * (along * cos - up * sin) + spot.rz * right) * l;
        this.soft = soft;
    }

    private box(b: Box, m: Mover) {
        const u = b.u(m.x, m.z), w = b.w(m.x, m.z);
        for (const [height, radius] of HULL) {
            const v = m.y + height - b.y, fu = Math.abs(u) - b.hx, fv = Math.abs(v) - b.hy, fw = Math.abs(w) - b.hz;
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
            if (depth <= this.deep) continue;
            if (u < 0) du = -du;
            if (v < 0) dv = -dv;
            if (w < 0) dw = -dw;
            this.deep = depth;
            this.nx = b.outX(du, dw);
            this.ny = dv;
            this.nz = b.outZ(du, dw);
            this.soft = false;
        }
    }
}
