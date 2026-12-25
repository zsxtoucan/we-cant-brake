import { clamp, Role } from './Cart';
import type { Match } from './Match';

/** 由下往上每一層最多歪幾度、一秒晃幾下；晃多久才停（0～1，越小越久） */
const BEND = [8, 14, 21, 28, 35], BEAT = [2.3, 2, 1.75, 1.5, 1.3], CALM = 0.34;
/** 每往上一層晚幾秒才跟著歪；多大的加速度算晃到底、最多算到多大 m/s²；自己壓重心多歪幾度；抱緊時只剩幾成 */
const LAG = 0.05, FULL = 10, MOST = 22, LEAN = 6, HUG = 0.5;

/** 疊在頭上的一個人現在怎麼晃。欄位只放數字，才能存成快照；沒有坐在別人頭上時全部是 0。 */
export class Sway {
    /** 駕駛的加減速與轉彎傳到這一層剩多少：往前、往右 m/s² */
    along = 0;
    side = 0;
    /** 往左歪幾度、往後仰幾度，以及每秒歪多快 */
    roll = 0;
    pitch = 0;
    rollRate = 0;
    pitchRate = 0;
}

/**
 * 人塔的晃動：駕駛的加減速與轉彎一層一層往上傳，越高的人歪得越多、越晚，直線穩穩開就慢慢收斂。
 * 只影響外觀，不影響輸贏；放在規則裡和其他狀態一起同步，每台電腦看到的才會歪得一樣。
 */
export class Tower {
    readonly sways: Sway[];
    /** 每台車這一步開始時的速度；只在一步之內用，不用存 */
    private readonly before: { x: number; z: number }[];

    constructor(private readonly match: Match) {
        this.sways = match.carts.map(() => new Sway());
        this.before = match.carts.map(() => ({ x: 0, z: 0 }));
    }

    /** 一步開始時呼叫。 */
    mark() {
        this.match.carts.forEach(({ vx, vz }, i) => { this.before[i].x = vx; this.before[i].z = vz; });
    }

    /** 一步結束時呼叫。 */
    step(dt: number) {
        const { sways, before } = this, { carts, crew, roster } = this.match, k = 1 - Math.exp(-dt / LAG);
        carts.forEach((c, i) => {
            const w = sways[i];
            if (!c.here || c.role !== Role.RIDE) w.along = w.side = w.roll = w.pitch = w.rollRate = w.pitchRate = 0;
        });
        for (const host of roster) {
            const h = carts[host], list = h.role === Role.RIDE ? [] : crew.riders(host).filter((j) => carts[j].role === Role.RIDE);
            if (!list.length) continue;
            const s = Math.sin(h.heading), c = Math.cos(h.heading), ax = (h.vx - before[host].x) / dt, az = (h.vz - before[host].z) / dt, steady = h.flip > 0 ? 0 : 1; // 翻車時各自在空中翻，不再跟著歪
            let along = clamp(ax * s - az * c, -MOST, MOST), side = clamp(ax * c + az * s, -MOST, MOST);
            list.forEach((j, n) => {
                const w = sways[j], { stickX, stickY, wantBrake } = carts[j], bend = BEND[n] / FULL * (wantBrake ? HUG : 1), beat = BEAT[n] * Math.PI * 2;
                along = w.along += (along - w.along) * k;
                side = w.side += (side - w.side) * k;
                w.rollRate += (((clamp(side, -FULL, FULL) * bend - stickX * LEAN) * steady - w.roll) * beat - w.rollRate * 2 * CALM) * beat * dt;
                w.roll += w.rollRate * dt;
                w.pitchRate += (((clamp(along, -FULL, FULL) * bend - stickY * LEAN) * steady - w.pitch) * beat - w.pitchRate * 2 * CALM) * beat * dt;
                w.pitch += w.pitchRate * dt;
            });
        }
    }
}
