import { Cart, clamp, Drive, Role, wrap } from './Cart';
import { Course } from './Course';
import { Fx, GameEvent, RESET_ASKED, RESET_FELL, RESET_PAIR } from './Events';
import { Rescue } from './Rescue';
import { load, save, sizeOf } from './State';
import { DT, TUNE } from './Tuning';

/** 兩車中心近於這個距離就算碰到 m（碰撞殼半徑 1.1 的兩倍） */
const TOUCH = 2.2;
/** 合車後兩車中心的距離；大於碰撞殼直徑，兩台車不會互相推擠。拉扯到快彈開時每台再往外多拉 STRETCH */
const SPACING = 2.36, STRETCH = 0.62;
const LANES = [-2.4, 2.4];
/** 有人按重來之後，其他人幾秒內也按才算全隊同意 */
const RETRY_TIME = 8;

/**
 * 車鉤：兩台車並排扣成雙人車。兩台仍各自受重力與碰撞，用同一組合力推動，
 * 再用位置修正拉回並排，所以過坡、擦護欄、單邊懸空都自然成立。
 */
export class Bond {
    on = false;
    /** 左邊那台是第幾位；右邊是另一位 */
    left = 0;
    yaw = 0;
    /** 輕輕靠上時，還有幾秒才扣住；這段時間兩台車先慢慢吸在一起 */
    latch = 0;
    /** 已經反向拉扯的秒數 */
    tug = 0;
    age = 0;
    /** 整台雙人車的車速；兩台車各自的速度還含有拉回並排的修正量 */
    speed = 0;

    /** 車鉤扣住了，不是還在吸過去 */
    get locked() {
        return this.on && this.latch <= 0;
    }
}

/** 由伺服器依房間的延遲決定，跟著快照傳給每台電腦；重來時保留。 */
export class Pace {
    /** 現在的前搖秒數 */
    wind = TUNE.windup;
}

/** 全隊共用的計時與統計，過關畫面用。 */
export class Team {
    time = 0;
    crashes = 0;
    saves = 0;
    falls = 0;
    resets = 0;
    /** 大家都沒有車之後過了幾秒 */
    doom = 0;
}

/**
 * 雙人互動的唯一裁判：每一步依固定順序推進每台車，判定撥人、追撞、合車、拉扯分離與存點；墜落救援與搭便車在 Rescue。
 * 不碰引擎、瀏覽器與網路：伺服器用它判定，每台電腦用同一份先算出畫面，再依伺服器的快照校正。
 */
export class Match {
    readonly carts = [new Cart(), new Cart()];
    readonly bond = new Bond();
    readonly team = new Team();
    readonly pace = new Pace();
    readonly crew = new Rescue(this);
    /** 這一步發生的事，下一步開始時清掉 */
    readonly events: GameEvent[] = [];
    private readonly parts = [...this.carts, ...this.crew.men, this.bond, this.crew.tow, this.team, this.pace];
    readonly size = sizeOf(this.parts);

    constructor(readonly course: Course) {
        this.begin();
    }

    save(out: Float32Array | Float64Array) {
        return save(this.parts, out);
    }

    load(from: ArrayLike<number>) {
        load(this.parts, from);
    }

    fx(type: Fx, a = -1, b = -1, p = 0, q = 0, x = 0, y = 0, z = 0, power = -1) {
        this.events.push({ type, a, b, p, q, x, y, z, power });
    }

    // ---------- 存點 ----------

    get last() {
        return this.course.checkpoints.length - 1;
    }

    /** 全隊都通過的存點才算共同存點。 */
    get shared() {
        return Math.min(...this.carts.map((c) => c.checkpoint));
    }

    /** 從頭開始一輪。 */
    begin() {
        for (const c of this.carts) c.checkpoint = c.punches = 0;
        Object.assign(this.team, new Team());
        this.regroup(RESET_ASKED);
        this.team.resets = 0;
    }

    /** 重試：回共同存點；已經在終點就從頭來。 */
    restart() {
        if (this.shared === this.last) this.begin();
        else this.regroup(RESET_ASKED);
    }

    /** 全隊回共同存點，每人一台新車。 */
    regroup(reason: number) {
        const home = this.course.checkpoints[this.shared];
        this.unlink();
        this.carts.forEach((c, i) => { // 隊友剛好停在那條線上就換另一條
            const mate = this.carts[1 - i], taken = (x: number) => Math.hypot(mate.x - x, mate.z - home.z) < 3.4;
            c.respawn(taken(LANES[i]) ? LANES[1 - i] : LANES[i], home.y, home.z);
            c.cooldown = c.retry = 0;
            c.immune = 0.6;
        });
        this.crew.reset();
        this.team.resets++;
        this.fx(Fx.RESET, -1, -1, reason);
    }

    /** 單機練習：把兩台車擺到指定的地方。 */
    place(first: number[], second: number[], checkpoint = 0) {
        this.unlink();
        [first, second].forEach(([x, y, z], i) => {
            const c = this.carts[i];
            c.checkpoint = checkpoint;
            c.respawn(x, y, z);
            c.cooldown = c.immune = 0;
        });
        this.crew.reset();
    }

    /** 剛落地、剛領車時短暫不參與碰撞與合車。 */
    protect(i: number, seconds: number) {
        this.carts[i].immune = Math.max(this.carts[i].immune, seconds);
    }

    // ---------- 每一步 ----------

    step(inputs: readonly Drive[], dt = DT) {
        const { carts, bond, crew, course } = this, free = (c: Cart) => c.role === Role.DRIVE || c.role === Role.FOOT;
        this.events.length = 0;
        this.team.time += dt;
        carts.forEach((c, i) => {
            c.take(inputs[i]);
            c.retry = inputs[i].retry ? RETRY_TIME : Math.max(0, c.retry - dt);
        });
        if (carts.every((c) => c.retry > 0)) this.restart();
        carts.forEach((c, i) => {
            if (c.swing > 0 && (c.swing -= dt) < 1e-6) this.strike(i);
            if (c.reach > 0 && (c.reach -= dt) < 1e-6) crew.grasp(i);
        });
        inputs.forEach((d, i) => {
            if (d.punch) this.punch(i, d.punch < 0 ? -1 : 1);
            if (d.act) crew.act(i);
        });
        carts.forEach((c, i) => {
            c.cooldown = Math.max(0, c.cooldown - dt);
            c.immune = Math.max(0, c.immune - dt);
            if (free(c)) c.sense(course.ground(c.x, c.y + 0.5, c.z, 2.5));
        });
        if (bond.on) {
            if (this.tow(dt)) this.snap();
        } else {
            crew.assist(dt);
            for (const c of carts) if (free(c)) c.drive(dt);
            this.contact(dt);
        }
        crew.step(dt);
        for (const c of carts) {
            if (c.role === Role.HANG || c.role === Role.FLY) continue;
            if (c.role !== Role.RIDE) c.measure();
            if (bond.on) c.speed = bond.speed;
            const next = course.checkpoints[c.checkpoint + 1];
            if (next && c.grounded && c.z <= next.z) c.checkpoint++;
        }
        // 單人掉落由 Rescue 掛到崖邊；雙人車整台掉下去，或萬一沒掛住，就全隊重來
        if (carts.some((c) => c.y < TUNE.killHeight)) this.regroup(bond.on ? RESET_PAIR : RESET_FELL);
        for (const c of carts) {
            if (c.role !== Role.RIDE) c.steer(dt);
            if (free(c)) course.move(c, dt);
        }
        crew.settleRiders();
    }

    // ---------- 撥人 ----------

    private hittable(q: Cart) {
        return q.flip <= 0 && q.bounced <= 0 && (q.role === Role.DRIVE || q.role === Role.FOOT);
    }

    /** 現在揮拳會打中誰；沒有就 -1。介面也用它顯示提示。 */
    aim(i: number) {
        const p = this.carts[i], fx = Math.sin(p.look), fz = -Math.cos(p.look);
        return this.carts.findIndex((q, j) => {
            if (j === i || !this.hittable(q)) return false;
            const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz), forward = dx * fx + dz * fz, side = dz * fx - dx * fz;
            if (forward <= 0.65 || d > TUNE.punchRange || Math.abs(side) >= TUNE.punchWidth || Math.abs(q.y - p.y) >= 1.9) return false;
            const dy = q.y - p.y, l = Math.hypot(d, dy);
            return this.course.cast(p.x, p.y + 1, p.z, dx / l, dy / l, dz / l, l) < 0; // 中間有牆或支架就打不到
        });
    }

    /** dir：-1 往左前撥、1 往右前撥（以揮拳者的視角）。 */
    private punch(i: number, dir: number) {
        const c = this.carts[i];
        if (c.role !== Role.DRIVE || c.flip > 0 || c.bounced > 0) return;
        if (this.bond.on) { this.fx(Fx.COUPLED, i); return; }
        if (c.cooldown > 0) return;
        c.cooldown = TUNE.punchCooldown;
        c.swingAt = this.aim(i);
        c.swingDir = dir;
        c.swingYaw = c.look;
        c.swing = c.swingAt < 0 ? 0 : this.pace.wind;
        this.fx(Fx.SWING, i, c.swingAt, dir, c.look);
        if (c.swingAt < 0) this.fx(Fx.MISS, i);
    }

    /** 拳套伸到底：目標還搆得到才算打中。 */
    private strike(i: number) {
        const c = this.carts[i], dir = c.swingDir, fx = Math.sin(c.swingYaw), fz = -Math.cos(c.swingYaw), q = this.carts[c.swingAt];
        c.swing = 0;
        if (this.bond.on || !this.hittable(q) || Math.hypot(q.x - c.x, q.z - c.z) > TUNE.punchRange + 1) { this.fx(Fx.MISS, i); return; }
        const force = TUNE.punchForce + Math.min(2.5, c.speed * 0.2), carry = clamp((q.vx * fx + q.vz * fz) * 0.55 + 5.8, 4, 11);
        q.vx = fx * carry - dir * fz * force;
        q.vy = 4.5;
        q.vz = fz * carry + dir * fx * force;
        q.knock(0.31, 0.47, 0.5);
        q.immune = 0.57;
        this.protect(i, 0.43);
        c.punches++;
        this.fx(Fx.HIT, i, c.swingAt, dir, force, q.x - fx * 0.7 + dir * fz * 0.7, q.y + 1.3, q.z - fz * 0.7 - dir * fx * 0.7, 0.35);
    }

    // ---------- 碰撞、合車、分離 ----------

    private contact(dt: number) {
        const [a, b] = this.carts, dx = b.x - a.x, dz = b.z - a.z, h = Math.max(0.01, Math.hypot(dx, dz)), nx = dx / h, nz = dz / h;
        if (Math.abs(b.y - a.y) > 1.8) return;
        if (a.role !== Role.DRIVE || b.role !== Role.DRIVE) {
            if (a.role === Role.FOOT && b.role === Role.DRIVE) this.bowl(0, 1, nx, nz, h);
            else if (b.role === Role.FOOT && a.role === Role.DRIVE) this.bowl(1, 0, -nx, -nz, h);
            return;
        }
        const u = a.vx * nx + a.vz * nz, v = b.vx * nx + b.vz * nz, closing = u - v;
        if (h > TOUCH + Math.max(0, closing) * dt) return;
        if (a.immune > 0 || b.immune > 0) { // 剛互動完：補到剛好能分開的速度就停，不會越推越快
            const push = Math.max(0, closing + Math.min(5, Math.max(0, TOUCH - h) * 8)) / 2;
            a.vx -= nx * push; a.vz -= nz * push;
            b.vx += nx * push; b.vz += nz * push;
            return;
        }
        const headOn = u > 2.2 && v < -2.2;
        if (closing > TUNE.crashSpeed && !headOn) this.crash(nx, nz, closing, u > -v ? 0 : 1);
        else this.join(closing, headOn);
    }

    /** 車子碰到徒步的隊友：車慢就推開，車快就撞飛；人自己跑去撞停著的車、或跟車同方向跑都不算。nx、nz 從人指向車。 */
    private bowl(i: number, j: number, nx: number, nz: number, h: number) {
        const man = this.carts[i], cart = this.carts[j], toward = man.vx * nx + man.vz * nz, own = -(cart.vx * nx + cart.vz * nz);
        if (h > 1.75 || man.immune > 0) return;
        if (Math.min(own, own + toward) < TUNE.crashSpeed) {
            const push = Math.max(0, toward) + (1.75 - h) * 9;
            man.vx -= nx * push;
            man.vz -= nz * push;
            return;
        }
        man.vx = cart.vx * 0.85 - nx * 2;
        man.vy = 6.5;
        man.vz = cart.vz * 0.85 - nz * 2;
        man.knock(0.35, 0.6, 0.6);
        man.immune = 0.9;
        this.fx(Fx.BOWL, i, j, 0, 0, man.x, man.y + 0.8, man.z, 0.4);
    }

    /** 高速追撞或側撞：前車飛出去，後車急減速。 */
    private crash(nx: number, nz: number, closing: number, from: number) {
        const [a, b] = this.carts, source = this.carts[from], target = this.carts[1 - from], power = clamp(closing / 12.9, 0.35, 1), k = TUNE.crashImpulse * closing;
        const behind = Math.abs(nx * Math.sin(target.heading) - nz * Math.cos(target.heading)) > 0.7;
        a.vx -= nx * k; a.vz -= nz * k;
        b.vx += nx * k; b.vz += nz * k;
        target.vy = 3.9 + power * 4.5;
        source.vy = 1.8;
        target.knock(0.23 + power * 0.28, 0.39 + power * 0.44, power);
        source.kick = 0.15;
        a.immune = b.immune = 0.75;
        this.team.crashes++;
        this.fx(behind ? Fx.CRASH : Fx.SWIPE, from, 1 - from, closing, Math.hypot(target.vx, target.vz), (a.x + b.x) / 2, (a.y + b.y) / 2 + 1.2, (a.z + b.z) / 2, power);
    }

    /** 雙人車大致面向道路：斜著開會轉一點，純橫移或倒車時車頭不亂轉。 */
    private face(vx: number, vz: number) {
        const road = TUNE.roadYaw;
        return Math.hypot(vx, vz) > 1 ? wrap(road + 0.5 * Math.sin(2 * (Math.atan2(vx, -vz) - road))) : road;
    }

    /** 低速接觸或迎頭互撞：兩台車變成雙人車。輕輕靠上只差幾公分，兩台電腦可能算得不同，所以先吸住，過了前搖才扣上。 */
    private join(closing: number, headOn: boolean) {
        const { carts, bond } = this, [a, b] = carts, vx = (a.vx + b.vx) / 2, vz = (a.vz + b.vz) / 2;
        Object.assign(bond, new Bond());
        bond.on = true;
        bond.yaw = this.face(vx, vz);
        bond.left = (b.x - a.x) * Math.cos(bond.yaw) + (b.z - a.z) * Math.sin(bond.yaw) >= 0 ? 0 : 1;
        for (const c of carts) {
            c.vx = vx;
            c.vz = vz;
            c.bounced = c.flip = c.swing = 0;
        }
        if (headOn) this.lock(closing, true);
        else bond.latch = this.pace.wind;
    }

    /** 車鉤扣上：一起小跳一下。 */
    private lock(closing: number, headOn: boolean) {
        const [a, b] = this.carts;
        for (const c of this.carts) {
            c.vy = 3;
            c.kick = 0.2;
        }
        this.bond.latch = 0;
        this.fx(Fx.JOIN, 0, 1, headOn ? 1 : 0, closing, (a.x + b.x) / 2, (a.y + b.y) / 2 + 1.4, (a.z + b.z) / 2, headOn ? 0.8 : 0.1);
    }

    /** 從第 i 位指向外側（遠離隊友）的單位方向。 */
    outward(i: number) {
        const { yaw, left } = this.bond, s = i === left ? -1 : 1;
        return { x: Math.cos(yaw) * s, z: Math.sin(yaw) * s };
    }

    /** 推進雙人車一步；反向拉滿時間回傳 true，由呼叫的人負責彈開。快拉滿的最後一段（前搖）鬆手也來不及了，兩台電腦才會同時看到彈開。 */
    private tow(dt: number) {
        const { bond, pace } = this, a = this.carts[bond.left], b = this.carts[1 - bond.left], limit = TUNE.tugTime;
        bond.age += dt;
        if (bond.latch > 0 && (bond.latch -= dt) < 1e-6) this.lock(0, false);
        let rx = Math.cos(bond.yaw), rz = Math.sin(bond.yaw);
        const oppose = a.wishX * b.wishX + a.wishZ * b.wishZ < -0.6, inward = a.wishX * rx + a.wishZ * rz > 0.5 && b.wishX * rx + b.wishZ * rz < -0.5;
        bond.tug = oppose && !inward || bond.tug >= limit - pace.wind ? bond.tug + dt : Math.max(0, bond.tug - dt * 3);
        if (bond.tug >= limit) return true;

        // 合力：同向滿油門才有完整加速，只有一人踩就慢一半；任何一人煞車整台都煞
        const { wishX, wishZ, wantBrake, grounded } = a, l = Math.max(1, Math.hypot(wishX + b.wishX, wishZ + b.wishZ) * 0.55);
        a.vx = (a.vx + b.vx) / 2;
        a.vz = (a.vz + b.vz) / 2;
        a.measure();
        a.grounded = grounded || b.grounded;
        a.wantBrake = wantBrake || b.wantBrake;
        a.wishX = (wishX + b.wishX) * 0.55 / l;
        a.wishZ = (wishZ + b.wishZ) * 0.55 / l;
        a.drive(dt);
        a.wishX = wishX;
        a.wishZ = wishZ;
        a.wantBrake = wantBrake;
        a.grounded = grounded;
        b.flip = a.flip;
        b.kick = a.kick;
        b.braking = a.braking;
        b.mode = a.mode;
        bond.speed = a.speed;
        const { vx, vz } = a;
        if (bond.speed > 1 && a.flip === 0) {
            const turn = wrap(this.face(vx, vz) - bond.yaw);
            bond.yaw = wrap(bond.yaw + clamp(turn * (1 - Math.exp(-5 * dt)), -2.6 * dt, 2.6 * dt));
            rx = Math.cos(bond.yaw);
            rz = Math.sin(bond.yaw);
        }
        a.face(bond.yaw);
        b.face(bond.yaw);

        const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2, pull = bond.tug / limit, half = SPACING / 2 + STRETCH * pull + Math.sin(bond.age * 70) * 0.03 * pull, grip = 1 - Math.min(1, bond.latch / pace.wind);
        const hold = (c: Cart, dx: number, dz: number) => {
            const far = Math.hypot(dx, dz) * 14, k = (far > 7 ? 7 / far * 14 : 14) * grip;
            c.vx = vx + dx * k;
            c.vz = vz + dz * k;
        };
        hold(a, cx - rx * half - a.x, cz - rz * half - a.z);
        hold(b, cx + rx * half - b.x, cz + rz * half - b.z);
        const carry = (low: Cart, high: Cart) => { // 一台懸空、比隊友低時，由車鉤吊住
            const dy = high.y - low.y;
            if (!low.grounded && dy > 0.2) low.vy = Math.max(low.vy, high.vy + dy * 8);
        };
        carry(a, b);
        carry(b, a);
        return false;
    }

    /** 反向拉滿時間：各自往自己拉的方向彈開。 */
    private snap() {
        const [a, b] = this.carts;
        this.carts.forEach((c, i) => {
            const out = this.outward(i), add = Math.max(0, 0.45 - (c.wishX * out.x + c.wishZ * out.z)) * 9; // 前後對拉也要往外分開
            c.vx = c.wishX * 9 + out.x * add;
            c.vy = 6;
            c.vz = c.wishZ * 9 + out.z * add;
            c.knock(0.46, 0.55, 0.5);
            c.immune = 0.92;
        });
        this.unlink();
        this.fx(Fx.SNAP, 0, 1, 0, 0, (a.x + b.x) / 2, (a.y + b.y) / 2 + 1.3, (a.z + b.z) / 2, 0.5);
    }

    private unlink() {
        if (!this.bond.on) return;
        this.bond.on = false;
        for (const c of this.carts) c.face(null);
    }
}
