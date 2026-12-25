import { clamp, wrap } from './Cart';

/** 路線的一小節：直線或圓弧。turn 是總共轉幾度（往右為正），rise 是總共升高幾公尺。 */
export interface Bend { len: number; turn: number; rise: number }

export interface Point { x: number; y: number; z: number }

/** 路線上的一點：里程、離中心線往右幾公尺，以及那裡的路面高度、坡度與方向。 */
export class Spot {
    s = 0;
    d = 0;
    y = 0;
    /** 往前一公尺升高幾公尺 */
    grade = 0;
    /** 道路方向（弧度，0 = -Z，往右為正），以及它的前方與右方 */
    yaw = 0;
    fx = 0; fz = -1;
    rx = 1; rz = 0;
}

/** 坡度在兩小節交界前後各幾公尺內慢慢改變，車子才不會彈起來 */
const EASE = 7;
const TABLE = 8;

interface Leg {
    s: number; len: number;
    x: number; z: number; yaw: number;
    /** 每公尺轉多少弧度，0 是直線；圓心 */
    curve: number; cx: number; cz: number;
    y: number; grade: number;
    /** 頭、尾的坡度漸變：前後各幾公尺、坡度差多少 */
    ease: number; step: number; ease2: number; step2: number;
}

/** 路線的中心線：一節節直線與圓弧頭尾相接，方向與坡度都連續。世界座標和「里程、左右、高低」在這裡互換。 */
export class Path {
    readonly length: number;
    private readonly legs: Leg[] = [];
    private readonly table: number[] = [];

    constructor(bends: readonly Bend[]) {
        let s = 0, x = 0, z = 0, y = 0, yaw = 0;
        for (const { len, turn, rise } of bends) {
            const curve = turn * Math.PI / 180 / len, leg: Leg = { s, len, x, z, yaw, curve, cx: 0, cz: 0, y, grade: rise / len, ease: 0, step: 0, ease2: 0, step2: 0 }, last = this.legs[this.legs.length - 1];
            if (curve) {
                leg.cx = x + Math.cos(yaw) / curve;
                leg.cz = z + Math.sin(yaw) / curve;
            }
            if (last) {
                leg.ease = last.ease2 = Math.min(EASE, len / 2, last.len / 2);
                leg.step = last.step2 = leg.grade - last.grade;
            }
            this.legs.push(leg);
            const end = yaw + curve * len;
            if (curve) {
                x = leg.cx - Math.cos(end) / curve;
                z = leg.cz - Math.sin(end) / curve;
            } else {
                x += Math.sin(yaw) * len;
                z -= Math.cos(yaw) * len;
            }
            yaw = end;
            s += len;
            y += rise;
        }
        this.length = s;
        for (let i = 0, k = 0; k * TABLE <= s; k++) {
            while (i < this.legs.length - 1 && this.legs[i + 1].s <= k * TABLE) i++;
            this.table.push(i);
        }
    }

    private seek(s: number) {
        const { legs } = this;
        let i = this.table[clamp(Math.floor(s / TABLE), 0, this.table.length - 1)];
        while (i < legs.length - 1 && legs[i + 1].s <= s) i++;
        return i;
    }

    /** 填入方向、高度與坡度。t 是在這一節裡走了幾公尺。 */
    private fill(leg: Leg, t: number, d: number, out: Spot) {
        out.s = leg.s + t;
        out.d = d;
        out.yaw = leg.yaw + leg.curve * t;
        out.fx = Math.sin(out.yaw);
        out.fz = -Math.cos(out.yaw);
        out.rx = -out.fz;
        out.rz = out.fx;
        out.y = leg.y + leg.grade * t;
        out.grade = leg.grade;
        const back = leg.ease - t, front = t - (leg.len - leg.ease2);
        if (back > 0 && leg.ease) { // 第一節之前、最後一節之後沒有可以銜接的坡，直直延伸
            out.y += leg.step * back * back / (4 * leg.ease);
            out.grade -= leg.step * back / (2 * leg.ease);
        } else if (front > 0 && leg.ease2) {
            out.y += leg.step2 * front * front / (4 * leg.ease2);
            out.grade += leg.step2 * front / (2 * leg.ease2);
        }
        return out;
    }

    /** 中心線上里程 s 的地方；超出頭尾就沿著直線延伸。 */
    at(s: number, out = new Spot()) {
        const leg = this.legs[this.seek(s)];
        return this.fill(leg, s - leg.s, 0, out);
    }

    /** (x, z) 在哪個里程、偏左還是偏右。路線可能從自己上面經過，所以要給大概的里程 near，從那附近找起。 */
    find(x: number, z: number, near: number, out: Spot) {
        const { legs } = this;
        let i = this.seek(near), t = 0, d = 0;
        for (let n = 0, from = 0; n < 6; n++) {
            const leg = legs[i];
            if (leg.curve) {
                const vx = x - leg.cx, vz = z - leg.cz, side = leg.curve > 0 ? -1 : 1, far = Math.hypot(vx, vz);
                t = wrap(Math.atan2(side * vz, side * vx) - leg.yaw) / leg.curve;
                d = 1 / leg.curve + side * far;
            } else {
                const vx = x - leg.x, vz = z - leg.z, sin = Math.sin(leg.yaw), cos = Math.cos(leg.yaw);
                t = vx * sin - vz * cos;
                d = vx * cos + vz * sin;
            }
            const go = t < 0 && i > 0 ? -1 : t > leg.len && i < legs.length - 1 ? 1 : 0;
            if (!go || go === -from) break; // 剛好在交界上時，兩節都說是對方的，就留在這一節
            i += from = go;
        }
        return this.fill(legs[i], t, d, out);
    }

    /** 里程 s、往右 d、離路面 h 的地方在世界中的位置。 */
    place(s: number, d: number, h: number): Point {
        const leg = this.legs[this.seek(s)], at = this.fill(leg, s - leg.s, d, scratch), t = at.s - leg.s;
        const x = leg.curve ? leg.cx - at.rx / leg.curve : leg.x + at.fx * t, z = leg.curve ? leg.cz - at.rz / leg.curve : leg.z + at.fz * t;
        return { x: x + at.rx * d, y: at.y + h, z: z + at.rz * d };
    }
}

const scratch = new Spot();
