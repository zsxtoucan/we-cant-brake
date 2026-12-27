import { clamp } from './Cart';
import { Bend, Path, Point, Spot } from './Path';
import { TUNE } from './Tuning';

// 路上的位置都用「里程 s、離中心線往右 d、離路面高 h」表示，轉彎和上下坡由 Path 換算成世界座標。

/** 路邊的護欄：沒有、軟護欄（很高，飛起來也接得住，會把車彈回來）、矮木欄（被撞飛會越過去）。 */
export enum Rail { NONE, SOFT, LOW }

/** 路面的外觀：一般路面、窄橋、跳台、機關放下來的橋、渡台、浮在水上或冰上的台子、接力機關的通道、台階。規則不看它。 */
export enum Look { DECK, BRIDGE, RAMP, LEAF, RAFT, FLOE, PASS, STEP }

/** 障礙的外觀：木箱、路障、岩柱、看不見的牆、彈射水晶、車道分隔欄、撞得開的閘門、要合力撞垮的牆、會升起來的門、要跳過去的矮欄。 */
export enum Prop { CRATE, BARRIER, PILLAR, WALL, SPRING, DIVIDER, FLAP, BRICK, SHUTTER, HURDLE }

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
    /** 有多滑：0 是一般路面，1 是冰 */
    ice: number;
    /** 整塊左右漂：半幅幾公尺、來回一次幾秒、錯開多少（0～1）；reach 是 0 就不動 */
    reach: number; time: number; phase: number;
    /** 第幾組線路通電時才在（踩踏板伸出來的橋）；-1 是一直都在 */
    power: number;
    /** 屬於第幾段會崩落的路；-1 是不會崩 */
    fall: number;
    /** 第幾座天秤橋：車子停哪一邊就往哪一邊歪；-1 是不會歪 */
    lean: number;
    look: Look;
}

/** 路上的障礙：里程、往右、底部離路面多高，以及半寬、高度、半長、轉幾度。gate 是接力機關的門，通道開著時就不在。leash 是第幾段短繩的門，扣上繩子的人才過得去（-1 是不是）。power 是第幾組線路通電時就打開、fall 是第幾段崩落的路開始時就打開（-1 是不會）。spring 是碰到時彈開的速度 m/s。 */
export interface Block { s: number; d: number; h: number; wide: number; tall: number; long: number; turn: number; after: number; until: number; gate: boolean; leash: number; power: number; fall: number; spring: number; look: Prop }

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
export const CART_RADIUS = 1.1;
const HULL = [[0.5, 0.5], [1.5, CART_RADIUS]];
/** 路面厚度、護欄厚度、護欄高度（依 Rail）、軟護欄把車彈回來的比例 */
export const THICK = 0.5, FENCE = 0.3, FENCE_TALL = [0, 7, 1.15];
const BOUNCE = 0.45;
/** 跳起來搆台階：腳離台階頂不到 REACH_UP 公尺就翻得上去；每一小步最多抬高 LIFT 公尺 */
const REACH_UP = 0.62, LIFT = 0.07;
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
    /** 接力機關的通道現在開著 */
    open = false;
    /** 現在移動的這台車過得了哪幾段短繩的門（位元）。平常全部算開著；由 Match 在推每一台車之前填入 */
    pass = -1;
    /** 現在移動的這台正跳在半空中，搆得到台階的邊就翻上去。由 Match 在推每一台車之前填入 */
    climb = false;
    /** 往台階翻的方向：沿著路往前是 1、往後是 -1，往右是 1、往左是 -1，沒有在翻是 0；以及這一小步抬過了沒有 */
    private toward = 0;
    private aside = 0;
    private lifted = false;
    /** 每組線路有沒有通電、每段崩落的路開始了沒有、已經崩到哪個里程、每座天秤橋往右歪多少（弧度） */
    readonly live: boolean[] = [];
    readonly begun: boolean[] = [];
    readonly fronts: number[] = [];
    readonly leans: number[] = [];
    /** 上一次往下量到的是哪一塊路面；踩在障礙上或沒有踩到是 null */
    under: Slab | null = null;
    /** 上一次 move 撞上的彈射水晶；沒有是 null */
    sprung: Block | null = null;
    /** 上一次 move 正面撞上硬東西有多快 m/s、撞到哪個障礙（護欄與路面是 null），以及要被彈往哪個方向 */
    impact = 0;
    struck: Block | null = null;
    awayX = 0; awayZ = 0;
    /** 剛才撞上的是台階、斷口對岸的路面側面，不是護欄或障礙 */
    ledge = false;
    /** 量地圖時把會動的東西都當作停在正中間：不漂、不晃、路沒有崩、要通電的橋不在 */
    private still = false;
    private readonly cells: Cell[] = [];
    private readonly spot = new Spot();
    /** push 找到的最深接觸 */
    private deep = 0;
    private nx = 0; private ny = 0; private nz = 0;
    private soft = false;
    /** 正在算的、最深的那個接觸是不是路面本身 */
    private deck = false;
    private lip = false;
    private hit: Block | null = null;
    private slabUnder: Slab | null = null;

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

    /** 暫時讓會動的東西都停在正中間，做完 work 再還原。電腦駕駛先看好整條路時用。 */
    calmly(work: () => void) {
        this.still = true;
        work();
        this.still = false;
    }

    /** 這塊路面現在在不在。會崩落的路只剩後半段時也算在。 */
    there({ after, until, power, fall, s1 }: Slab) {
        return after < this.done && (until < 0 || until >= this.done) && (power < 0 || this.live[power] && !this.still) && (fall < 0 || this.still || this.fronts[fall] < s1);
    }

    /** 這個障礙現在在不在。 */
    blocks({ after, until, gate, leash, power, fall }: Block) {
        return after < this.done && (until < 0 || until >= this.done) && !(gate && this.open && until === this.done) && !(leash >= 0 && this.pass >> leash & 1) && (this.still || !(power >= 0 && this.live[power]) && !(fall >= 0 && this.begun[fall]));
    }

    /** 這塊路面現在從哪個里程開始；前面的已經崩掉了。 */
    from(b: Slab) {
        return b.fall < 0 || this.still ? b.s0 : Math.max(b.s0, this.fronts[b.fall]);
    }

    /** 這塊橋面現在往右傾斜多少（弧度，右邊低為正）。 */
    tilt(b: Slab) {
        return this.still ? 0 : b.lean >= 0 ? this.leans[b.lean] : b.sway && b.sway * Math.sin(this.clock * Math.PI * 2 / SWAY_TIME);
    }

    /** 這塊路面現在往右漂了幾公尺；late 是幾秒以前的樣子。 */
    shift(b: Slab, late = 0) {
        return this.still ? 0 : b.reach && b.reach * Math.sin(((this.clock - late) / b.time + b.phase) * Math.PI * 2);
    }

    /** 里程 s 附近會漂的台子；沒有是 undefined。 */
    raft(s: number) {
        return this.near(s).slabs.find((b) => b.reach > 0 && s >= b.s0 && s <= b.s1 && this.there(b));
    }

    /** 這塊路面現在往右漂的速度 m/s。 */
    glide(b: Slab) {
        return b.reach && b.reach * Math.cos((this.clock / b.time + b.phase) * Math.PI * 2) * Math.PI * 2 / b.time;
    }

    /** 某個里程、左右位置的路面高度（世界座標）；沒有路面是 null。 */
    top(s: number, d: number) {
        const spot = this.path.at(s, this.spot);
        return this.surface(spot, d, Infinity);
    }

    private surface({ s, y }: Spot, d: number, below: number) {
        let best: number | null = null;
        this.slabUnder = null;
        for (const b of this.near(s).slabs) {
            if (s < b.s0 || s > b.s1 || !this.there(b) || b.fall >= 0 && s < this.from(b)) continue;
            const t = (s - b.s0) / (b.s1 - b.s0), x = d - this.shift(b);
            if (x < b.l0 + (b.l1 - b.l0) * t || x > b.r0 + (b.r1 - b.r0) * t) continue;
            const top = y + b.h0 + (b.h1 - b.h0) * t - x * this.tilt(b);
            if (top <= below && (best === null || top > best)) { best = top; this.slabUnder = b; }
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
        this.under = this.slabUnder;
        if (best !== null && best < y - distance) best = this.under = null;
        for (const b of this.near(spot.s).boxes) {
            const t = this.blocks(b.block) ? b.cast(x, y, z, 0, -1, 0, distance) : -1;
            if (t >= 0 && (best === null || y - t > best)) { best = y - t; this.under = null; }
        }
        return best;
    }

    /** 射線最近碰到的障礙有多遠，沒打到回傳 -1。方向要是單位長度；只看障礙，不看路面與護欄。skip 是要略過哪幾種（位元，1 << Prop）。 */
    cast(x: number, y: number, z: number, dx: number, dy: number, dz: number, distance: number, near: number, skip = 0) {
        const from = this.path.find(x, z, near, this.spot).s, to = this.path.find(x + dx * distance, z + dz * distance, near, this.spot).s;
        let best = distance, found = -1;
        for (let k = Math.max(0, Math.floor(Math.min(from, to) / CELL)); k <= Math.floor(Math.max(from, to) / CELL); k++) for (const b of (this.cells[k] ?? NOTHING).boxes) {
            const t = this.blocks(b.block) && !(skip >> b.block.look & 1) ? b.cast(x, y, z, dx, dy, dz, best) : -1;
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
        this.sprung = this.struck = null;
        this.impact = 0;
        this.ledge = false;
        for (let i = 0; i < SUBSTEPS; i++) {
            m.vy -= TUNE.gravity * h;
            m.x += m.vx * h;
            m.y += m.vy * h;
            m.z += m.vz * h;
            this.lifted = false;
            for (let k = 0; k < 6 && this.push(m); k++);
        }
        this.track(m);
    }

    /** 處理陷得最深的一個接觸；先處理最深的，滑過兩塊路面的接縫才不會被邊緣絆到。沒有接觸就回傳 false。 */
    private push(m: Mover) {
        const spot = this.track(m), near = this.near(spot.s);
        this.deep = 1e-7;
        this.nx = this.ny = this.nz = 0;
        this.soft = this.lip = false;
        this.hit = null;
        this.toward = this.climb ? Math.sign(m.vx * spot.fx + m.vz * spot.fz) : 0;
        this.aside = this.climb ? Math.sign(m.vx * spot.rx + m.vz * spot.rz) : 0;
        for (const b of near.slabs) if (this.there(b)) this.slab(b, spot, m.y);
        for (const b of near.boxes) if (this.blocks(b.block)) this.box(b, m);
        const { deep, nx, ny, nz } = this;
        if (nx === 0 && ny === 0 && nz === 0) return false;
        m.x += nx * deep;
        m.y += ny * deep;
        m.z += nz * deep;
        const into = m.vx * nx + m.vy * ny + m.vz * nz, hit = this.hit as Block | null;
        if (hit?.spring && into < 0 && Math.hypot(nx, nz) > 0.5) { // 彈射水晶：不管多快撞上來，都用固定的力道彈出去
            const k = 1 / Math.hypot(nx, nz), far = hit.spring - (m.vx * nx + m.vz * nz) * k;
            m.vx += nx * k * far;
            m.vz += nz * k * far;
            m.vy = Math.max(m.vy, 3.5);
            this.sprung = hit;
        } else if (into < 0) {
            const k = into * (this.soft && into < -1.5 ? 1 + BOUNCE : 1);
            m.vx -= k * nx;
            m.vy -= k * ny;
            m.vz -= k * nz;
            const speed = Math.hypot(m.vx, m.vz);
            if (Math.abs(ny) < 0.5) { // 擦到側面會磨掉速度
                const left = Math.max(0, 1 + into * TUNE.scrape / Math.max(speed, 1e-6));
                m.vx *= left;
                m.vz *= left;
                if (!this.soft && -into > this.impact) { this.impact = -into; this.struck = hit; this.awayX = nx; this.awayZ = nz; this.ledge = this.lip; }
            }
        }
        return true;
    }

    /** 路面與它兩側的護欄。在路上的座標裡，它們都是方塊。 */
    private slab(b: Slab, spot: Spot, y: number) {
        const span = b.s1 - b.s0, u = clamp(spot.s, this.from(b), b.s1), t = (u - b.s0) / span, ds = spot.s - u, x = this.shift(b), l = b.l0 + (b.l1 - b.l0) * t + x, r = b.r0 + (b.r1 - b.r0) * t + x;
        const grade = spot.grade + (b.h1 - b.h0) / span, q = 1 / Math.sqrt(1 + grade * grade), tilt = this.tilt(b), base = spot.y - spot.grade * ds + b.h0 + (b.h1 - b.h0) * t - (clamp(spot.d, l, r) - x) * tilt;
        const slopeL = (b.l1 - b.l0) / span, slopeR = (b.r1 - b.r0) / span, guard = b.guard >= 0 && this.raised >> b.guard & 1 ? Rail.LOW : Rail.NONE, left = b.left || guard, right = b.right || guard;
        const e = spot.d < l ? spot.d - l : spot.d > r ? spot.d - r : 0, reach = y > base - REACH_UP && (ds ? ds * this.toward < 0 : e * this.aside < 0 && !(e < 0 ? left : right)); // 正面，或沒有護欄的側面
        for (const [height, radius] of HULL) {
            const dy = y + height - base, a = ds && (ds + grade * dy) * q, v = (dy - grade * ds) * q;
            if (Math.abs(a) > radius || v > radius + 7 || v < -THICK - radius) continue;
            const w = v > 0 ? v : v < -THICK ? v + THICK : 0;
            if (reach) { // 搆到台階的邊：不擋，往上抬
                if (!this.lifted && Math.abs(a) <= radius && Math.abs(e) <= radius && Math.abs(w) <= radius && this.deep < LIFT) { this.deep = LIFT; this.nx = this.nz = 0; this.ny = 1; this.soft = this.lip = false; this.hit = null; this.lifted = true; }
                continue;
            }
            this.deck = true;
            if (Math.abs(e) <= radius && Math.abs(w) <= radius) this.touch(spot, radius, a, e, w, e < 0 ? slopeL : slopeR, grade * q, q, tilt, false, v);
            this.deck = false;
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
        this.lip = this.deck;
        this.hit = null;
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
            this.soft = this.lip = false;
            this.hit = b.block;
        }
    }
}
