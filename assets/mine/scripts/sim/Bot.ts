import { clamp, Drive, IDLE, Role } from './Cart';
import { Fx, GameEvent } from './Events';
import { Match } from './Match';
import { TUNE } from './Tuning';

/** 斷口前後的 Z、安全橋中心的 X、可行駛範圍；對應測試道的配置 */
const GAP_NEAR = -33.4, GAP_FAR = -37.8, BRIDGE_X = 6.9, LIMIT_X = 7.6, END_Z = -49;

/**
 * 陪練車：一個人也能測雙人互動。平常開在玩家前面一點、左右飄，過斷口走安全橋；
 * 合車後跟著玩家的方向出力，玩家只往外側拉（不踩前進）時它就往反方向拉；被撥開後會找機會撥回來。
 * 玩家掛在崖邊就去拉、徒步就開過去接、搭上來就載去下一個存點圈；自己沒車時會追上來搭車。
 * 它和真人一樣只能送出操作，不能直接改車的位置或速度。
 */
export class Bot {
    /** 練習用：停在原地等玩家來撞、來撥 */
    private hold = false;
    /** 還手的剩餘秒數 */
    private revenge = 0;
    private awake = false;
    private clock = 0;

    constructor(private readonly me: number, private readonly you: number) {}

    reset(hold = false) {
        this.hold = hold;
        this.awake = false;
        this.revenge = 0;
    }

    /** 剛才發生的事：被撞、被撥就不再等著；被撥會想撥回去。 */
    hear(e: GameEvent) {
        if (e.type === Fx.RESET) this.reset();
        else if (e.type === Fx.HIT || e.type === Fx.CRASH || e.type === Fx.SWIPE || e.type === Fx.JOIN) this.hold = false;
        if (e.type === Fx.HIT && e.b === this.me) this.revenge = 6;
    }

    think(match: Match, dt: number): Drive {
        const me = match.carts[this.me], you = match.carts[this.you], out: Drive = { ...IDLE };
        this.clock += dt;
        this.revenge = Math.max(0, this.revenge - dt);
        if (Math.hypot(you.wishX, you.wishZ) > 0.22) this.awake = true;
        const toward = Math.atan2(you.x - me.x, me.z - you.z);
        if (me.role === Role.RIDE) { // 只在低速幫忙推；高速再推一把會害駕駛點放煞車時翻車。看著前進方向，才不會推歪
            out.yaw = you.speed > 1 ? Math.atan2(you.vx, -you.vz) : you.heading;
            out.y = you.stickY > 0 && !you.wantBrake && you.speed < 7.5 ? 1 : 0;
            return out;
        }
        out.yaw = toward;
        if (me.role === Role.HANG || me.role === Role.FLY) return out;
        const wish = this.steer(match, out);
        out.x = wish.x * Math.cos(toward) + wish.z * Math.sin(toward);
        out.y = wish.x * Math.sin(toward) - wish.z * Math.cos(toward);
        const act = out.act && match.crew.option(this.me);
        out.act = !!act && act.kind !== 'jump' && act.kind !== 'scoop';
        // 想還手而且玩家就在旁邊
        if (!match.bond.on && me.cooldown <= 0 && me.role === Role.DRIVE && you.role === Role.DRIVE && this.revenge > 0 && this.revenge < 5 && me.kick <= 0 && me.grounded && you.grounded && Math.hypot(you.x - me.x, you.y - me.y, you.z - me.z) < 4.2) {
            out.punch = you.x > me.x ? 1 : -1;
            this.revenge = 0;
        }
        return out;
    }

    /** 想往哪開（世界座標，長度 0～1）；煞車與情境互動直接寫進 out。 */
    private steer(match: Match, out: Drive) {
        const me = match.carts[this.me], you = match.carts[this.you], stop = { x: 0, z: 0 };
        const unit = (x: number, z: number) => { const l = Math.max(1, Math.hypot(x, z)); return { x: x / l, z: z / l }; };
        if (match.bond.on) {
            this.hold = false;
            const o = match.outward(this.you), s = you.wishX * o.x + you.wishZ * o.z > 0.9 ? -1 : 1;
            return { x: you.wishX * s, z: you.wishZ * s };
        }
        const foot = me.role === Role.FOOT, saving = you.role === Role.HANG, carrying = you.role === Role.RIDE, fetching = you.role === Role.FOOT, errand = foot || saving || carrying || fetching;
        if (this.hold && (Math.hypot(you.x - me.x, you.y - me.y, you.z - me.z) > 12 || carrying || saving)) this.hold = false;
        if (!this.awake && !errand || this.hold || me.kick > 0) return stop;

        const angry = this.revenge > 0; // 想還手時會靠到拳套搆得到的距離
        let tx = clamp(angry ? you.x : you.x * 0.6 + Math.sin(this.clock * 0.55) * 3, -LIMIT_X, LIMIT_X), tz = clamp(you.z - (angry ? 3.4 : 4.8), END_Z, 4.5);
        const mid = (GAP_NEAR + GAP_FAR) / 2, across = me.z < mid;
        if (saving) { // 在自己這一側的崖邊停好再拉
            tx = clamp(you.x, -8.4, 8.4);
            tz = across ? GAP_FAR - 2.2 : GAP_NEAR + 2.2;
            out.act = me.speed < 4;
        } else if (carrying) { // 載去下一個存點圈領車
            const rings = match.course.checkpoints.slice(1), ring = rings.find((c) => c.z < me.z - 1 || Math.hypot(c.x - me.x, c.z - me.z) < 6) ?? rings[rings.length - 1];
            tx = ring.x;
            tz = ring.z;
        } else if (foot || fetching) {
            const d = Math.max(0.1, Math.hypot(me.x - you.x, me.z - you.z)), gap = foot ? 0.8 : 2.4;
            tx = you.x + (me.x - you.x) / d * gap;
            tz = you.z + (me.z - you.z) / d * gap;
            tz = you.z < mid ? Math.min(tz, GAP_FAR - 1.2) : Math.max(tz, GAP_NEAR + 1.2); // 玩家站在崖邊時，停到他那一側的橋面上，不要停在橋中間
            out.act = foot;
        } else if (you.z > GAP_NEAR && !across) tz = Math.max(tz, GAP_NEAR + 2.6); // 玩家還沒過斷口就在前面等
        const crossing = across !== tz < mid || me.z < GAP_NEAR + 0.8 && me.z > GAP_FAR - 0.8;
        if (crossing) {
            tx = BRIDGE_X;
            const off = Math.abs(me.x - BRIDGE_X), safe = across ? GAP_FAR - 1.6 : GAP_NEAR + 1.6;
            if (off > 1.5 && (across ? me.z < GAP_FAR - 0.6 : me.z > GAP_NEAR + 0.6)) tz = across ? Math.min(tz, safe) : Math.max(tz, safe); // 對準橋面才前進
        }
        if (foot) return unit((tx - me.x) * 1.5, (tz - me.z) * 1.5);
        const vx = (tx - me.x) * 1.7;
        let vz = (tz - me.z) * 1.7 + (saving || carrying ? 0 : you.vz * 0.85), rush = false;
        // 還沒對準橋面時，朝斷口的速度不得超過「停得住」的速度
        const toGap = across ? 1 : -1, room = across ? GAP_FAR - 1 - me.z : me.z - GAP_NEAR - 1;
        if (Math.abs(me.x - BRIDGE_X) > 1.5 && room > -1) {
            const limit = Math.sqrt(10 * Math.max(0, room));
            vz = toGap * Math.min(toGap * vz, limit);
            rush = toGap * me.vz > limit + 1;
        }
        const want = Math.hypot(vx, vz), cap = Math.min(1, 11 / Math.max(want, 0.01));
        if (want < 0.5 && me.speed < 0.8 && !rush) return stop;
        if (saving && Math.hypot(tx - me.x, tz - me.z) < 1.2 && Math.hypot(you.x - me.x, you.z - me.z) < 6.4) { out.brake = me.speed < TUNE.flipSpeed - 0.4; return stop; }
        out.brake = (rush || me.speed > want + 4) && me.speed < TUNE.flipSpeed - 0.4;
        return unit((vx * cap - me.vx) * 0.4, (vz * cap - me.vz) * 0.4);
    }
}
