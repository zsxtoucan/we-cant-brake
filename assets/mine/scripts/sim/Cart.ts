import { TUNE } from './Tuning';

/** 開著自己的車、下車徒步、搭在隊友車上、掛在崖邊、被繩子拉著飛。 */
export enum Role { DRIVE, FOOT, RIDE, HANG, FLY }

/** 這一刻的行車狀態，介面用 MODE_TEXT 顯示。 */
export enum Mode { IDLE, GAS, COAST, BRAKE, AIR, FLIP, BUMPED, THROWN, RUN, STAND, RIDE, HELP, FLY, HOVER, WORK }
export const MODE_TEXT = ['待發', '加速', '滑行', '煞車', '騰空', '翻車！', '撞飛！', '飛出去！', '跑步', '徒步', '搭便車', '求救', '飛起來了', '定格', '就位'];

/** 一位玩家在一步裡的操作。連線時傳的就是這個，不傳位置，伺服器才能自己判定。 */
export interface Drive {
    /** 方向鍵：x 右正左負、y 前正後負 */
    x: number;
    y: number;
    /** 鏡頭朝向（弧度，0 = -Z，順時針為正） */
    yaw: number;
    brake: boolean;
    /** 這一步按下撥人：-1 左、1 右、0 沒有 */
    punch: number;
    /** 這一步按下情境互動（救人、搭車、跳車） */
    act: boolean;
    /** 這一步按下重來 */
    retry: boolean;
    /** 空白鍵按著不放，操作機關用 */
    hold: boolean;
}

/** 什麼都沒按。 */
export const IDLE: Readonly<Drive> = { x: 0, y: 0, yaw: 0, brake: false, punch: 0, act: false, retry: false, hold: false };

export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

/**
 * 一位玩家的車與駕駛規則。算式與數值移植自 Sticky-Mine-Wide.html 的 roll()：
 * 放開會滑行、側向慢慢抓地、超過時速 41 急煞會翻車。欄位只放數字與布林，整台車才能存成快照。
 */
export class Cart {
    /** 這個座位有沒有人在玩。沒有人的座位所有數字都是 0，規則整個跳過 */
    here = false;
    /** 沿路開了幾公尺 */
    at = 0;
    x = 0; y = 0; z = 0;
    vx = 0; vy = 0; vz = 0;
    speed = 0;
    grounded = false;
    braking = false;
    mode = Mode.IDLE;
    role = Role.DRIVE;
    /** 自己的車還在不在；掛在崖邊時車也還在 */
    hasCart = true;
    /** 掛著、搭車、被拉著飛時位置由裁判直接擺，不受重力與碰撞影響 */
    frozen = false;

    /** 車頭朝向（弧度，0 = -Z，順時針為正）；aimed 時轉向 aim（合車、掛在崖邊、飛行），平常跟著速度轉 */
    heading = 0;
    aimed = false;
    aim = 0;

    /** 這一步的操作：鏡頭朝向、未換算的方向鍵、換算後想往哪開（長度 0～1）、煞車 */
    look = 0;
    stickX = 0; stickY = 0;
    wishX = 0; wishZ = 0;
    wantBrake = false;
    /** 空白鍵按著 */
    grip = false;

    /** 翻滾剩餘秒數；翻車次數與最近一次的起煞速度，裁判據此判斷輕重 */
    flip = 0;
    flips = 0;
    flipFrom = 0;
    private hold = 0;
    private danger = false;
    private brakeFrom = 0;
    /** 紅區煞太久，車尾已經翹起來：還有幾秒翻過去。這時放開煞車也來不及了 */
    tip = 0;
    /** 正拉著掛在崖邊的隊友：繩子穩住車身，踩煞車不會翻 */
    braced = false;

    /** 被撞、被撥之後失去控制的剩餘秒數 */
    kick = 0;
    /** 被撞飛的演出：剩餘秒數、總長、方向、力道 0～1，外觀據此旋轉、側傾 */
    bounced = 0;
    bounceTime = 0;
    bounceX = 0; bounceZ = 0;
    bouncePower = 0;

    /** 拳套冷卻；剛互動完的免疫秒數，期間不會再次撞擊或合車 */
    cooldown = 0;
    immune = 0;
    /** 揮出去的拳：還有幾秒打到、方向、目標、揮拳時的朝向 */
    swing = 0;
    swingDir = 0;
    swingAt = -1;
    swingYaw = 0;
    /** 情境互動的預備動作：還有幾秒做到、要做哪一種（Rescue 的 KINDS）、跳車往哪個方向 */
    reach = 0;
    reachFor = 0;
    reachYaw = 0;
    /** 搭車時蹬腿助推：還有幾秒推到 */
    heave = 0;

    /** 想重來：剩餘的同意秒數 */
    retry = 0;
    checkpoint = 0;
    /** 每次回存點加一，鏡頭與外觀據此重設 */
    respawns = 0;
    /** 撥中隊友幾次、自己飛出去幾次，過關畫面用 */
    punches = 0;
    thrown = 0;

    /** 讀這一步的操作，換算成以鏡頭朝向為準的施力方向。 */
    take(d: Drive) {
        const s = Math.sin(d.yaw), c = Math.cos(d.yaw), k = 1 / Math.max(1, Math.hypot(d.x, d.y));
        this.look = d.yaw;
        this.stickX = d.x;
        this.stickY = d.y;
        this.wantBrake = d.brake;
        this.grip = d.hold;
        this.wishX = (s * d.y + c * d.x) * k;
        this.wishZ = (s * d.x - c * d.y) * k;
    }

    /** 往下量到的地面高度（沒有就 null），更新離地與車速。 */
    sense(ground: number | null) {
        this.grounded = ground !== null && this.y - ground < 0.12;
        this.measure();
    }

    measure() {
        this.speed = Math.hypot(this.vx, this.vz);
    }

    respawn(x: number, y: number, z: number, yaw = 0) {
        this.freeze(false);
        this.role = Role.DRIVE;
        this.hasCart = true;
        this.x = x; this.y = y; this.z = z;
        this.still();
        this.heading = yaw;
        this.aimed = false;
        this.swing = this.reach = 0;
        this.respawns++;
    }

    freeze(on: boolean) {
        if (this.frozen === on) return;
        this.frozen = on;
        this.still();
    }

    still() {
        this.vx = this.vy = this.vz = 0;
        this.speed = this.flip = this.hold = this.tip = this.kick = this.bounced = 0;
        this.danger = false;
    }

    /** 車頭要轉去的方向；null 代表跟著速度轉。 */
    face(yaw: number | null) {
        this.aimed = yaw !== null;
        this.aim = yaw ?? 0;
    }

    /** 依操作算出這一步的新速度。down 是往前進方向每公尺下降多少，boost 是落後時的追趕加成（1 是沒有），wind 是翻車前車尾翹起來的秒數。 */
    drive(dt: number, down = 0, boost = 1, wind = 0) {
        this.kick = Math.max(0, this.kick - dt);
        this.bounced = Math.max(0, this.bounced - dt);
        if (this.role === Role.FOOT) { this.walk(dt); return; }
        this.braking = this.wantBrake;
        this.roll(dt, down, boost, wind);
        this.measure();
    }

    /** 徒步：反應快、速度慢，空中幾乎不能轉向。 */
    private walk(dt: number) {
        this.braking = false;
        if (this.kick <= 0) {
            const dx = this.wishX * TUNE.footSpeed - this.vx, dz = this.wishZ * TUNE.footSpeed - this.vz, d = Math.hypot(dx, dz), step = (this.grounded ? 34 : 7) * dt, k = d > step ? step / d : 1;
            this.vx += dx * k;
            this.vz += dz * k;
        }
        this.measure();
        this.mode = this.bounced > 0 ? Mode.THROWN : !this.grounded ? Mode.AIR : Math.hypot(this.wishX, this.wishZ) > 0.05 ? Mode.RUN : Mode.STAND;
    }

    /** 被撞或被撥：時間內不能控制，翻車與煞車判定取消。 */
    knock(kick: number, bounced: number, power: number) {
        this.kick = kick;
        this.thrown++;
        this.bounced = this.bounceTime = bounced;
        this.bouncePower = power;
        this.flip = this.hold = this.tip = 0;
        this.danger = false;
        const speed = Math.hypot(this.vx, this.vz) || 1;
        this.bounceX = this.vx / speed;
        this.bounceZ = this.vz / speed;
    }

    private slow(loss: number, dt: number) {
        const k = Math.max(0, 1 - loss * dt / Math.max(this.speed, 1e-5));
        this.vx *= k;
        this.vz *= k;
    }

    private roll(dt: number, down: number, boost: number, wind: number) {
        const { speed } = this, thrust = Math.hypot(this.wishX, this.wishZ);
        if (this.flip > 0) {
            this.flip = Math.max(0, this.flip - dt);
            this.slow(TUNE.flipDeceleration, dt);
            this.mode = Mode.FLIP;
            return;
        }
        if (this.braking && this.grounded && this.kick <= 0) {
            if (this.hold === 0) { this.danger = speed > TUNE.flipSpeed; this.brakeFrom = speed; }
            if (this.braced) this.danger = false;
            this.hold += dt;
            if (this.danger && this.hold > TUNE.flipHold) {
                this.danger = false;
                this.flipFrom = this.brakeFrom;
                this.tip = Math.max(wind, 1e-6);
            }
        } else {
            this.hold = 0;
            this.danger = false;
        }
        if (this.tip > 0 && (this.tip -= dt) < 1e-6) {
            this.flip = TUNE.flipTime;
            this.flips++;
            this.hold = this.tip = 0;
            return;
        }
        this.mode = this.bounced > 0 ? Mode.BUMPED : !this.grounded ? Mode.AIR : this.braking ? Mode.BRAKE : thrust > 0.05 ? Mode.GAS : speed > 0.1 ? Mode.COAST : Mode.IDLE;
        if (this.kick > 0) return;
        const grip = this.grounded ? 1 : TUNE.airControl, top = (TUNE.maxSpeed + Math.max(0, down) * TUNE.slopeSpeed) * boost;
        const coast = down <= 0 ? TUNE.coastDeceleration : Math.max(0.4, TUNE.coastDeceleration - down * TUNE.slopeRoll) + Math.max(0, speed - TUNE.maxSpeed) * TUNE.airDrag; // 下坡放開也會越滑越快
        if (this.braking || thrust < 0.05) {
            this.slow((this.braking ? TUNE.brakeDeceleration : coast) * grip, dt);
            return;
        }
        const nx = this.wishX / thrust, nz = this.wishZ / thrust, along = this.vx * nx + this.vz * nz;
        const push = grip * dt * (along < 0 ? TUNE.reverseAcceleration : TUNE.acceleration) * thrust * boost;
        const slip = 1 - Math.exp(-grip * dt * TUNE.sideGrip);
        this.vx += nx * push - (this.vx - along * nx) * slip;
        this.vz += nz * push - (this.vz - along * nz) * slip;
        // 自己踩油門不能超過上限；外力造成的超速只會慢慢掉回來
        const now = Math.hypot(this.vx, this.vz), limit = Math.max(top, speed - TUNE.coastDeceleration * dt);
        if (now > limit) { this.vx *= limit / now; this.vz *= limit / now; }
    }

    /** 車頭慢慢轉向：平常跟著速度，倒車時不轉過去；合車、掛著時轉向指定的方向。 */
    steer(dt: number) {
        if (this.aimed) {
            this.heading += wrap(this.aim - this.heading) * (1 - Math.exp(-14 * dt));
            return;
        }
        if (this.speed < 0.38 || this.flip > 0) return;
        let turn = wrap(Math.atan2(this.vx, -this.vz) - this.heading);
        if (Math.abs(turn) > 1.9 && this.role === Role.DRIVE) turn -= Math.sign(turn) * Math.PI;
        this.heading += turn * (1 - Math.exp(-(this.bounced > 0 ? 4 : 12) * dt));
    }
}
