import { TUNE } from './Tuning';

/** 開著自己的車、下車徒步、搭在隊友車上、掛在崖邊、被繩子拉著飛、在橋下的井裡。 */
export enum Role { DRIVE, FOOT, RIDE, HANG, FLY, DIP }

/** 這一刻的行車狀態，介面用 MODE_TEXT 顯示。 */
export enum Mode { IDLE, GAS, COAST, BRAKE, AIR, FLIP, BUMPED, THROWN, RUN, STAND, RIDE, HELP, FLY, HOVER, WORK, DIP }
export const MODE_TEXT = ['待發', '加速', '滑行', '煞車', '騰空', '翻倒！', '撞飛！', '飛出去！', '跑步', '徒步', '坐頭上', '求救', '飛起來了', '定格', '就位', '吊著'];

/** 一位玩家在一步裡的操作。連線時傳的就是這個，不傳位置，伺服器才能自己判定。 */
export interface Drive {
    /** 方向鍵：x 右正左負、y 前正後負 */
    x: number;
    y: number;
    /** 鏡頭朝向（弧度，0 = -Z，順時針為正） */
    yaw: number;
    /** 開車時前後以車頭為準、左右是方向盤，鏡頭只是看；沒有的話前後左右都以鏡頭為準（電腦隊友）。徒步時一律看鏡頭 */
    wheel: boolean;
    brake: boolean;
    /** 這一步按下左右鍵：-1 左、1 右、0 沒有。開車時是丟連接繩，坐在頭上時是敲頭 */
    punch: number;
    /** 丟繩子的那個鍵還按著；放開就鬆手 */
    pull: boolean;
    /** 這一步按下情境互動（救人、搭車、跳車） */
    act: boolean;
    /** 這一步按下重來 */
    retry: boolean;
    /** 空白鍵按著不放，操作機關用 */
    hold: boolean;
    /** 按著超載 */
    turbo: boolean;
}

/** 這一步腳下的路與外在條件，由裁判填：往前進方向每公尺下降多少、落後時的追趕加成（1 是沒有）、翻車前的預告至少幾秒、多滑（0～1）、側向抓地剩幾成（頭上載著人）、在不會翻車的地方、要不要自動滑行、是不是被前車拖著、道路的方向。 */
export interface Footing { down: number; boost: number; wind: number; ice: number; hold: number; safe: boolean; /** 會自己往前滾；踩住煞車能完全停下來 */ cruise: boolean; halt: boolean; towed: boolean; fx: number; fz: number }
const FLAT: Footing = { down: 0, boost: 1, wind: 0, ice: 0, hold: 1, safe: false, cruise: false, halt: false, towed: false, fx: 0, fz: -1 };

/** 什麼都沒按。 */
export const IDLE: Readonly<Drive> = { x: 0, y: 0, yaw: 0, wheel: false, brake: false, punch: 0, pull: false, act: false, retry: false, hold: false, turbo: false };

export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

/**
 * 一位玩家的車與駕駛規則：放開會滑行、側向慢慢抓地、煞車踩久了輪子鎖死會拖滑，高速急轉又一直重煞才會側翻。
 * 欄位只放數字與布林，整台車才能存成快照。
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
    /** 這一步用方向盤開車、方向盤打多少（往右為正）；車頭每秒正在轉幾弧度 */
    wheel = false;
    helm = 0;
    spin = 0;
    /** 這一步是兩台合車一起開 */
    twin = false;
    /** 空白鍵按著；丟繩子的鍵按著 */
    grip = false;
    wantPull = false;

    /** 翻滾剩餘秒數；翻車次數與最近一次的起煞速度，裁判據此判斷輕重 */
    flip = 0;
    flips = 0;
    flipFrom = 0;
    /** 煞車踩著幾秒了；轉向造成的側向加速度，往右轉為正 m/s²；側翻的風險累積了幾秒 */
    hold = 0;
    lean = 0;
    risk = 0;
    /** 風險滿了：還有幾秒翻過去。這時放開煞車也來不及了 */
    tip = 0;
    /** 自動滑行還要停幾秒；開不動幾秒了 */
    rest = 0;
    private jam = 0;
    /** 正拉著掛在崖邊的隊友：繩子穩住車身，踩煞車不會翻 */
    braced = false;
    /** 頭上載著人，側向抓地少了幾成 0～1 */
    loose = 0;
    /** 吸到前車的尾流 0～1 */
    draft = 0;
    /** 超載：按著鍵、正在超載、熱度 0～1、滿熱後暴衝與沒有動力各剩幾秒 */
    wantTurbo = false;
    turbo = false;
    heat = 0;
    surge = 0;
    stall = 0;

    /** 被撞之後失去控制的剩餘秒數 */
    kick = 0;
    /** 單人球或雙人大球距離下一次可以跳的秒數，隨快照保存。 */
    jumpWait = 0;
    /** 被撞飛的演出：剩餘秒數、總長、方向、力道 0～1，外觀據此旋轉、側傾 */
    bounced = 0;
    bounceTime = 0;
    bounceX = 0; bounceZ = 0;
    bouncePower = 0;

    /** 左右鍵還要休息幾秒；剛互動完的免疫秒數，期間不會再次撞擊或合車 */
    cooldown = 0;
    immune = 0;
    /** 剛和第幾位平順分開（從 1 算起，0 是沒有）；還有幾秒不會又和他黏上 */
    ex = 0;
    shy = 0;
    /** 坐在別人頭上時舉起來的手：還有幾秒敲到、哪一隻手、敲誰 */
    swing = 0;
    swingDir = 0;
    swingAt = -1;
    /** 情境互動的預備動作：還有幾秒做到、要做哪一種（Rescue 的 KINDS）、對誰做、按下時按著哪一邊、跳車往哪個方向 */
    reach = 0;
    reachFor = 0;
    reachAt = 0;
    reachSide = 0;
    reachYaw = 0;
    /** 坐在別人頭上時蹬腿助推：還有幾秒推到 */
    heave = 0;

    /** 想重來：剩餘的同意秒數 */
    retry = 0;
    checkpoint = 0;
    /** 每次回存點加一，鏡頭與外觀據此重設 */
    respawns = 0;
    /** 鉤中隊友幾次、自己飛出去幾次，過關畫面用；這一次飛了幾公尺、最遠飛過幾公尺 */
    hooked = 0;
    thrown = 0;
    flight = 0;
    farthest = 0;

    /** 大球按站位分工。先過濾反向輸入再正規化，按錯方向也不會吃掉前進的力道。 */
    take(d: Drive, side = 0, sharedYaw = this.heading) {
        const seated = d.wheel && (this.role === Role.DRIVE || this.role === Role.RIDE), yaw = seated ? sharedYaw : d.yaw, s = Math.sin(yaw), c = Math.cos(yaw);
        const turn = side * d.x < 0 ? 0 : d.x;
        this.wheel = seated && this.role === Role.DRIVE && !this.aimed && !side;
        this.helm = this.wheel ? turn : 0;
        const x = this.wheel ? 0 : turn, k = 1 / Math.max(1, Math.hypot(x, d.y));
        this.look = d.yaw;
        this.stickX = turn;
        this.stickY = d.y;
        this.wantBrake = d.brake;
        this.grip = d.hold;
        this.wantPull = d.pull;
        this.wantTurbo = d.turbo;
        this.wishX = (s * d.y + c * x) * k;
        this.wishZ = (s * x - c * d.y) * k;
    }

    /** 往下量到的地面高度（沒有就 null），更新離地與車速。 */
    sense(ground: number | null) {
        this.grounded = ground !== null && this.y - ground < 0.12 && this.jumpWait <= TUNE.jumpCooldown - 0.06;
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
        this.swing = this.reach = this.ex = this.shy = 0;
        this.rest = TUNE.cruiseRest; // 先看清楚前面，再開始自己滾
        this.respawns++;
    }

    freeze(on: boolean) {
        if (this.frozen === on) return;
        this.frozen = on;
        this.still();
    }

    still() {
        this.vx = this.vy = this.vz = 0;
        this.jumpWait = 0;
        this.speed = this.flip = this.hold = this.lean = this.risk = this.tip = this.kick = this.bounced = this.draft = this.heat = this.surge = this.stall = this.jam = this.spin = 0;
        this.rest = 0;
        this.turbo = false;
    }

    /** 車頭要轉去的方向；null 代表跟著速度轉。 */
    face(yaw: number | null) {
        this.aimed = yaw !== null;
        this.aim = yaw ?? 0;
    }

    /** 依操作算出這一步的新速度。 */
    drive(dt: number, road = FLAT) {
        this.kick = Math.max(0, this.kick - dt);
        this.bounced = Math.max(0, this.bounced - dt);
        if (this.role === Role.FOOT) { this.walk(dt, road.ice); return; }
        const back = this.wishX * this.vx + this.wishZ * this.vz < -0.5 * this.speed * Math.hypot(this.wishX, this.wishZ) && this.speed > 1.5; // 往回拉和踩煞車一樣，停下來之後才會倒車
        this.braking = this.wantBrake || back && this.grounded || road.cruise && !road.halt && this.rest <= 0 && this.wishX * road.fx + this.wishZ * road.fz < -0.5;
        this.burn(dt);
        this.roll(dt, road);
        this.measure();
    }

    /** 超載的熱度：按著就升溫，滿了先暴衝、再熄火一下；放開就散熱。turbo 由裁判決定這一步能不能超載。 */
    private burn(dt: number) {
        this.turbo &&= this.surge <= 0 && this.stall <= 0 && this.flip <= 0 && this.kick <= 0 && !this.braking;
        if (this.surge > 0) {
            this.surge = Math.max(0, this.surge - dt);
            if (this.surge === 0) this.stall = TUNE.stallTime;
        } else if (this.stall > 0) {
            this.stall = Math.max(0, this.stall - dt);
            this.heat = 0.3 + 0.7 * this.stall / TUNE.stallTime;
        } else if (this.turbo) {
            this.heat = Math.min(1, this.heat + dt / TUNE.heatTime);
            if (this.heat === 1) { this.surge = TUNE.surgeTime; this.turbo = false; }
        } else this.heat = Math.max(0, this.heat - dt / TUNE.coolTime);
    }

    /** 徒步：反應快、速度慢，空中幾乎不能轉向。 */
    private walk(dt: number, ice: number) {
        this.braking = false;
        if (this.kick <= 0) {
            const dx = this.wishX * TUNE.footSpeed - this.vx, dz = this.wishZ * TUNE.footSpeed - this.vz, d = Math.hypot(dx, dz), step = (this.grounded ? 34 - 24 * ice : 7) * dt, k = d > step ? step / d : 1;
            this.vx += dx * k;
            this.vz += dz * k;
        }
        this.measure();
        this.mode = this.bounced > 0 ? Mode.THROWN : !this.grounded ? Mode.AIR : Math.hypot(this.wishX, this.wishZ) > 0.05 ? Mode.RUN : Mode.STAND;
    }

    /** 被撞：時間內不能控制，翻車與煞車判定取消。count 是要不要算成一次「自己飛出去」。 */
    knock(kick: number, bounced: number, power: number, count = true) {
        this.kick = kick;
        if (count) this.thrown++;
        this.bounced = this.bounceTime = bounced;
        this.bouncePower = power;
        this.flip = this.hold = this.lean = this.risk = this.tip = 0;
        const speed = Math.hypot(this.vx, this.vz) || 1;
        this.bounceX = this.vx / speed;
        this.bounceZ = this.vz / speed;
    }

    private slow(loss: number, dt: number) {
        const k = Math.max(0, 1 - loss * dt / Math.max(this.speed, 1e-5));
        this.vx *= k;
        this.vz *= k;
    }

    /** 高速、急轉、又一直重煞，三件事同時發生才會累積側翻的風險；少了任何一件就快速退回去。 */
    private teeter(dt: number, { wind, ice, safe }: Footing) {
        const heavy = this.braking && this.grounded && this.kick <= 0;
        this.hold = heavy ? this.hold + dt : 0;
        if (this.tip > 0) return;
        if (safe || this.braced || ice > 0.5) this.risk = 0; // 工作區、拉人、冰上輪子只會打滑，不會翻
        else if (this.hold > TUNE.tapTime && this.speed >= TUNE.flipSpeed && Math.abs(this.lean) >= TUNE.flipTurn && Math.abs(this.stickX) > 0.3) this.risk += dt; // 只看左右鍵：按著前進轉鏡頭不算急轉
        else this.risk = Math.max(0, this.risk - TUNE.flipEase * dt);
        if (this.risk < TUNE.flipRisk) return;
        this.flipFrom = this.speed;
        this.tip = Math.max(wind, 1e-6);
    }

    /** 方向盤：車頭先轉過去，車子再跟上，所以快速左右切換會甩。越快轉得越慢；倒車時車尾往打的那邊去，停著只打方向就原地掉頭。沒打方向時，車頭慢慢擺回路的方向。 */
    private turnWheel(dt: number, most: number, { fx, fz, safe }: Footing) {
        const { speed, heading, helm } = this, ahead = this.vx * Math.sin(heading) - this.vz * Math.cos(heading), way = ahead < -0.5 || ahead < 0.5 && this.stickY < 0 ? -1 : 1;
        const fast = Math.min(TUNE.wheelTurn * (this.stickY ? clamp(Math.abs(ahead) / TUNE.wheelEasy, TUNE.wheelStart, 1) : 1), most / Math.max(speed, 0.1)), slip = speed > 1 ? wrap(heading - Math.atan2(this.vx * way, -this.vz * way)) : 0;
        let aim = helm * way * fast;
        aim *= clamp(1 - Math.sign(aim) * slip / TUNE.wheelSlip, 0, 1);
        if (Math.abs(helm) < 0.05 && way > 0 && ahead > 3 && !safe) {
            const off = wrap(Math.atan2(fx, -fz) - heading) / TUNE.guideWide;
            aim = Math.abs(off) < 1 ? off * TUNE.guideWide * TUNE.guide * (1 - off * off) : 0;
        }
        if (!this.grounded) aim *= TUNE.airControl;
        this.spin += (aim - this.spin) * (1 - Math.exp(-TUNE.wheelQuick * dt));
        this.heading += this.spin * dt;
        this.wishX = Math.sin(this.heading) * this.stickY;
        this.wishZ = -Math.cos(this.heading) * this.stickY;
        return way > 0 ? this.heading : this.heading + Math.PI;
    }

    /** 煞車或熄火時轉向 to（弧度）：只改方向，不改快慢。 */
    private bend(rate: number, most: number, dt: number, to: number) {
        const { speed } = this;
        if (speed < 0.5) return 0;
        const turn = wrap(to - Math.atan2(this.vx, -this.vz));
        if (Math.abs(turn) > 2.2) return 0; // 往回拉不是要掉頭
        const a = clamp(turn * (1 - Math.exp(-rate * dt)), -most / speed, most / speed), sin = Math.sin(a), cos = Math.cos(a), { vx, vz } = this;
        this.vx = vx * cos - vz * sin;
        this.vz = vz * cos + vx * sin;
        return a * speed;
    }

    /** 自動滑行：沿著路的方向把速度帶回 least 以上。只慢慢推，不直接改成那個速度；橫向滑動照舊。 */
    private carry(least: number, dt: number, { fx, fz, down }: Footing) {
        const add = clamp(least - this.vx * fx - this.vz * fz, 0, (TUNE.cruisePush + Math.max(0, -down) * TUNE.gravity) * dt); // 上坡要多推一點，不然停在坡上就起不來
        this.vx += fx * add;
        this.vz += fz * add;
    }

    private roll(dt: number, road: Footing) {
        const { down, boost, ice, hold } = road, { speed } = this, thrust = Math.hypot(this.wishX, this.wishZ), less = (k: number) => 1 + (k - 1) * ice;
        if (this.flip > 0) {
            this.flip = Math.max(0, this.flip - dt);
            this.slow(TUNE.flipDeceleration, dt);
            this.mode = Mode.FLIP;
            this.rest = TUNE.cruiseRest;
            return;
        }
        this.teeter(dt, road);
        if (this.tip > 0 && (this.tip -= dt) < 1e-6) {
            this.flip = TUNE.flipTime;
            this.flips++;
            this.hold = this.lean = this.risk = this.tip = 0;
            return;
        }
        this.mode = this.bounced > 0 ? Mode.BUMPED : !this.grounded ? Mode.AIR : this.braking ? Mode.BRAKE : thrust > 0.05 ? Mode.GAS : speed > 0.1 ? Mode.COAST : Mode.IDLE;
        const dead = this.stall > 0;
        this.jam = road.cruise && this.rest <= 0 && !this.braking && speed < 1.2 ? this.jam + dt : 0; // 滾了卻沒動，是頂到東西：歇一下再試，不要一直頂
        if (this.kick > 0 || !this.grounded || dead || this.jam > TUNE.cruiseJam) this.rest = TUNE.cruiseRest;
        else this.rest = Math.max(0, this.rest - dt);
        if (this.kick > 0) { this.settle(0, dt); return; }
        const grip = this.grounded ? 1 : TUNE.airControl, extra = boost - 1 + this.draft * TUNE.draftBoost + (this.surge > 0 ? TUNE.surgeBoost : this.turbo ? TUNE.turboBoost : 0);
        const top = this.wheel && this.stickY < 0 ? TUNE.backSpeed : Math.min(TUNE.powerLimit, TUNE.maxSpeed * (1 + extra) + Math.max(0, down) * TUNE.slopeSpeed), rolling = road.cruise && this.rest <= 0;
        const force = TUNE.cornering * (this.wheel || this.twin ? TUNE.wheelForce : 1) * (this.turbo || this.surge > 0 ? TUNE.turboTurn : 1), most = grip * dt * force * less(TUNE.iceGrip);
        const to = this.wheel ? this.turnWheel(dt, force * TUNE.wheelLead, road) : thrust < 0.05 ? null : Math.atan2(this.wishX, -this.wishZ);
        const free = TUNE.coastDeceleration + (TUNE.overDeceleration - TUNE.coastDeceleration) * clamp((speed - top) / 1.5, 0, 1);
        let coast = down <= 0 ? free : Math.max(0.4, free - down * TUNE.slopeRoll) + Math.max(0, speed - TUNE.maxSpeed) * TUNE.airDrag; // 下坡放開也會越滑越快
        if (rolling) coast = Math.min(coast, TUNE.cruiseEase);
        if (road.towed) coast = Math.min(coast, TUNE.hookRoll);
        if (this.braking || thrust < 0.05 || dead) {
            const least = !rolling || this.braking && road.halt ? 0 : this.braking ? TUNE.cruiseLeast : TUNE.cruiseSpeed;
            const loss = this.braking ? (this.hold > TUNE.tapTime ? TUNE.slideBrake : TUNE.tapBrake) * less(TUNE.iceBrake) : coast * less(TUNE.iceCoast) * (dead ? 0.6 : 1); // 熄火：沒有動力，只能滑行
            this.slow(Math.min(loss * grip, Math.max(0, speed - least) / dt), dt);
            this.measure();
            this.settle(to === null ? 0 : this.bend((this.wheel ? TUNE.wheelGrip : TUNE.brakeTurn) * grip, most, dt, to) / dt, dt);
            if (rolling) this.carry(least, dt, road);
            return;
        }
        const nx = this.wishX / thrust, nz = this.wishZ / thrust, along = this.vx * nx + this.vz * nz;
        const gas = TUNE.lastGas + (1 - TUNE.lastGas) * (1 - clamp((along / top - TUNE.quick) / (1 - TUNE.quick), 0, 1)) ** 2; // 看的是往想去的方向有多快，所以高速時轉向還是一樣有力
        const ahead = this.grounded && !road.safe ? Math.max(0, nx * road.fx + nz * road.fz) : 0, dash = TUNE.dash * ahead ** 2 * clamp((1 - speed / top) / (1 - TUNE.quick), 0, 1); // 順著路往前踩才有，看的是實際車速，左右亂切不會一直觸發
        const push = grip * dt * (along < 0 ? TUNE.reverseAcceleration : TUNE.acceleration * gas + dash) * thrust * boost * less(TUNE.iceGas), slip = 1 - Math.exp(-grip * dt * (this.wheel || this.twin ? TUNE.wheelGrip : TUNE.sideGrip) * hold);
        let x = nx * push - (this.vx - along * nx) * slip, z = nz * push - (this.vz - along * nz) * slip, turn = 0;
        const keep = (this.wheel || this.twin) && this.bounced <= 0 && along > speed * 0.6; // 踩著油門打方向不掉速，只有煞車才會慢；被撞歪了才照樣磨掉
        if (speed > 0.5) { // 換成車子自己的前後與左右：側向力有上限，前後最多磨掉 scrub 這麼多，越快越有慣性
            const fx = this.vx / speed, fz = this.vz / speed, on = Math.max(x * fx + z * fz, keep ? 0 : -Math.min(most, this.scrub(along / speed) * dt));
            turn = clamp(z * fx - x * fz, -most, most);
            x = fx * on - fz * turn;
            z = fz * on + fx * turn;
        }
        this.vx += x;
        this.vz += z;
        this.settle(turn / dt, dt);
        // 自己踩油門不能超過上限；外力造成的超速只會慢慢掉回來
        const now = Math.hypot(this.vx, this.vz), limit = Math.max(top, speed - TUNE.overDeceleration * dt);
        if (now > limit) { this.vx *= limit / now; this.vz *= limit / now; }
    }

    /** 轉向時最多磨掉多少速度 m/s²。facing 是想去的方向和現在的方向差多少（餘弦）：斜斜往前 0.7、正側面 0、往回拉 -0.5。 */
    private scrub(facing: number) {
        const heavy = TUNE.steerLoss + (TUNE.slideBrake - TUNE.steerLoss) * clamp((0.7 - facing) / 1.2, 0, 1);
        return heavy + (TUNE.cornering - heavy) * (1 - clamp((this.speed - TUNE.nimble) / (TUNE.heavy - TUNE.nimble), 0, 1));
    }

    /** 記下這一步轉向用了多大的側向加速度，稍微平滑。被撞開、鏡頭轉動都不算。 */
    private settle(turn: number, dt: number) {
        this.lean += (turn - this.lean) * (1 - Math.exp(-dt / TUNE.turnSmooth));
        if (Math.abs(this.lean) < 1e-3) this.lean = 0;
    }

    /** 車頭慢慢轉向：平常跟著速度，倒車時不轉過去；合車、掛著時轉向指定的方向。用方向盤時車頭是自己打的，只有被撞開、滑行時才跟著速度。 */
    steer(dt: number) {
        if (this.aimed) {
            this.heading += wrap(this.aim - this.heading) * (1 - Math.exp(-14 * dt));
            return;
        }
        if (this.speed < 0.38 || this.flip > 0) return;
        let turn = wrap(Math.atan2(this.vx, -this.vz) - this.heading);
        if (Math.abs(turn) > 1.9 && this.role === Role.DRIVE) turn -= Math.sign(turn) * Math.PI;
        const free = !this.wheel ? 12 : Math.abs(this.helm) > 0.05 ? 0 : Math.abs(this.stickY) > 0.05 ? TUNE.wheelTrail : TUNE.wheelRoll;
        this.heading += turn * (1 - Math.exp(-(this.bounced > 0 ? 4 : free) * dt));
    }
}
