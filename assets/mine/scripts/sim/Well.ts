import { clamp, Mode, Role } from './Cart';
import { Fx } from './Events';
import type { Shaft } from './Layout';
import type { Match } from './Match';
import { wipe } from './State';
import { TUNE } from './Tuning';

/** 在井裡做什麼：不在井裡、被橋上的隊友吊著、往護網掉、被護網彈回去 */
export enum Dive { NONE, ROPED, FALL, SPRING }

/** 第 i 位在井裡的狀態。欄位只放數字與布林，才能存成快照；不在井裡的時候全部是 0。 */
export class Dip {
    mode = Dive.NONE;
    /** 這個狀態幾秒了 */
    t = 0;
    /** 離路中間往右、離井口邊緣往前幾公尺；左右擺得多快 */
    x = 0;
    out = 0;
    drift = 0;
    /** 在井口邊緣下面幾公尺、往下多快 */
    deep = 0;
    sink = 0;
}

/** 閘門：拉桿被誰拉下來（從 1 算起，0 是還沒有；早就開過的是 -1）、那一刻的時間。 */
class Latch {
    by = 0;
    since = 0;
}

/** 吊著的車離井壁多遠；車心離兩側井壁至少多遠；掛在哪裡最多跟著橋上的人往旁邊移多少 */
const CLEAR = 1.25, ELBOW = 1.1, SHIFT = 1.2;
/** 車尾的鉤點離車中心多遠；連著的人至少吊多久才會被拉上來 */
const TAIL = 1.05, SETTLE = 0.8;
/** 被網子彈到井口上面多高才往回飛；回到井口前面時，車子離井口多遠 */
const POP = 2.4, LANDING = 6.4;

/**
 * 橋下開閘：鐵門的拉桿藏在井裡。用連接繩連著的隊友，一個人從緩坡滑下井口，繩子就扣成拉不斷、放不開的生命繩，吊在橋下。
 * 繩子一樣長，所以橋上的人靠近井口他就下降、遠離就上升；踩煞車才停得住，不踩會被一點一點拖向井口。
 * 井裡的人左右擺，盪到拉桿旁邊按一次空白鍵，門就一直開著；橋上的人再把他拉回來，全隊開過門才算通過。
 * 沒有連著橋上的人就掉進護網，彈回井口前面重來，一個人過不去。
 */
export class WellGame {
    readonly latch = new Latch();
    readonly dips: Dip[];
    /** 井口邊緣的高度；拉桿的位置（世界座標） */
    readonly brink: number;
    readonly lever: { x: number; y: number; z: number };

    constructor(readonly shaft: Shaft, private readonly match: Match) {
        const { course } = match, { lip, half, side } = shaft;
        this.dips = match.carts.map(() => new Dip());
        this.brink = course.top(lip - 0.05, 0)!;
        this.lever = this.at(lip + CLEAR, side * half, TUNE.wellDepth);
    }

    /** 路上的 (s, d)，在井口邊緣下面 deep 公尺。 */
    private at(s: number, d: number, deep: number) {
        const { x, z } = this.match.course.path.place(s, d, 0);
        return { x, y: this.brink - deep, z };
    }

    get open() {
        return this.latch.by !== 0;
    }

    /** 從里程 at 重新出發：井裡都清空。門開過就一直開著，除非 anew 是重玩這一站。 */
    reset(at: number, anew: boolean) {
        const { shaft, latch, match } = this, gang = match.gangs[shaft.group];
        this.dips.forEach(wipe);
        if (anew) {
            wipe(latch);
            wipe(gang);
        }
        if (at <= shaft.gate && !this.open) return;
        latch.by ||= -1;
        gang.halt = match.route.groups[shaft.group];
        gang.stop = 1;
    }

    /** 里程 s 在井口的場地裡：不會合車。 */
    near(s: number) {
        const { from, gate } = this.shaft;
        return s >= from && s < gate;
    }

    // ---------- 誰吊著誰 ----------

    /** 第 j 位離井口正中間的邊緣多遠（算到車尾的鉤點），以及往外的方向。 */
    private away(j: number) {
        const { x, z } = this.match.course.path.place(this.shaft.lip, 0, 0), c = this.match.carts[j], dx = c.x - x, dz = c.z - z, d = Math.hypot(dx, dz) || 1;
        return { x: dx / d, z: dz / d, far: Math.max(0, d - TAIL) };
    }

    /** 用連接繩連著第 i 位、自己還在橋上的人。 */
    holders(i: number) {
        const { grapple, carts, crew } = this.match;
        return grapple.mates(i).filter((j) => carts[j].role === Role.DRIVE && crew.men[j].plunge === 0 && carts[j].y > this.brink - 0.3);
    }

    /** 第 j 位站的地方，會把吊著的人放到多深。 */
    reach(j: number) {
        return TUNE.wellRope - this.away(j).far;
    }

    /** 第 i 位吊在差不多的深度，左右擺就搆得到拉桿。 */
    level(i: number) {
        const { mode, deep } = this.dips[i];
        return mode === Dive.ROPED && Math.abs(deep - TUNE.wellDepth) <= TUNE.wellBand;
    }

    /** 第 i 位伸手就碰得到拉桿，而且還沒有人拉過。late 是預備動作做完那一刻，放寬一點才不會按了沒反應。 */
    handy(i: number, late = false) {
        const { mode, x, deep } = this.dips[i], more = late ? 0.6 : 0, { half, side } = this.shaft;
        return mode === Dive.ROPED && !this.open && side * x > half - ELBOW - TUNE.wellReach - more && Math.abs(deep - TUNE.wellDepth) <= TUNE.wellBand + more;
    }

    // ---------- 下井、開門 ----------

    /** 第 i 位從井口掉下去了就接手：有隊友連著就吊住，沒有就掉進護網。 */
    take(i: number) {
        const { match, shaft } = this, { carts, spots, hooks, crew } = match, c = carts[i], at = spots[i], { lip, end, half } = shaft;
        if (at.s < lip - 0.8 || at.s > end + 0.8 || Math.abs(at.d) > half + 1 || c.y > this.brink - 0.35) return false;
        const d = this.dips[i], by = this.holders(i)[0] ?? -1, side = c.vx * at.rx + c.vz * at.rz, sink = -c.vy;
        hooks.drop(i, by >= 0);
        crew.free(i);
        c.freeze(true);
        c.role = Role.DIP;
        c.grounded = false;
        c.swing = c.reach = 0;
        c.mode = Mode.DIP;
        Object.assign(d, { mode: by < 0 ? Dive.FALL : Dive.ROPED, t: 0, x: at.d, out: at.s - lip, drift: side * 0.5, deep: this.brink - c.y, sink });
        if (by < 0) match.team.falls++;
        else {
            this.clasp(); // 這一步就扣好，下一步繩子才不會被收掉
            match.fx(Fx.CLASPED, i, by, 0, 0, c.x, c.y + 1, c.z, 0.2);
        }
        return true;
    }

    /** 拉下拉桿：門從此一直開著。 */
    pull(i: number) {
        const { match, latch, shaft, lever } = this;
        latch.by = i + 1;
        latch.since = match.team.time;
        match.gangs[shaft.group].halt = match.route.groups[shaft.group];
        match.fx(Fx.LEVER, i, this.holders(i)[0] ?? -1, 0, 0, lever.x, lever.y, lever.z, 0.5);
    }

    /** 第 i 位被第 j 位拉回橋面。 */
    private land(i: number, j: number) {
        const { match, shaft } = this, { x, y, z } = match.carts[i], d = clamp(this.dips[i].x, -2, 2);
        wipe(this.dips[i]);
        match.crew.back(i, shaft.lip - LANDING, d, 0.5, 1.4);
        match.crew.men[j].saved++;
        match.fx(Fx.SAVED, j, i, 0, 0, x, y + 1, z, 0.2);
    }

    // ---------- 每一步 ----------

    step(dt: number) {
        const { match, dips } = this, { carts, roster } = match, load = new Map<number, number>();
        for (const i of roster) {
            const d = dips[i];
            if (!d.mode) continue;
            if (carts[i].role !== Role.DIP) { wipe(d); continue; }
            d.t += dt;
            if (d.mode === Dive.ROPED) this.hang(i, load, dt); else this.drop(i, dt);
            if (d.mode) this.pose(i);
        }
        load.forEach((weight, j) => this.drag(j, weight, dt));
        this.clasp();
    }

    /** 和井裡的人連在同一串繩子上的，全部扣成放不開也拉不斷的生命繩；人都上來了就一起解開。 */
    private clasp() {
        const { match, dips } = this, { grapple, roster } = match, tied = roster.filter((i) => dips[i].mode === Dive.ROPED);
        for (let k = 0; k < tied.length; k++) for (const j of grapple.mates(tied[k])) if (tied.indexOf(j) < 0) tied.push(j);
        for (const i of roster) if (grapple.front(i) >= 0 && (this.near(match.spots[i].s) || grapple.lines[i].lock)) grapple.lock(i, tied.indexOf(i) >= 0);
    }

    /** 吊著：深度跟著橋上的人，左右像鐘擺一樣盪。上面沒有人拉著了就往下掉。 */
    private hang(i: number, load: Map<number, number>, dt: number) {
        const { match, shaft } = this, { carts, spots } = match, d = this.dips[i], c = carts[i], at = spots[i], list = this.holders(i), wall = shaft.half - ELBOW;
        if (!list.length) {
            d.mode = Dive.FALL;
            d.t = 0;
            match.team.falls++;
            match.fx(Fx.SNAPPED, i, -1, 0, 0, c.x, c.y + 1, c.z, 0.2);
            return;
        }
        const reach = list.map((j) => this.reach(j)), want = Math.min(...reach), taut = list.filter((_, k) => reach[k] < want + 0.5);
        if (want < TUNE.wellNet - 1.2) for (const j of taut) load.set(j, (load.get(j) ?? 0) + 1 / taut.length); // 躺在網子上就沒有重量
        const aim = clamp((clamp(want, 0, TUNE.wellNet - 1) - d.deep) * 5, -5, 6);
        d.sink += clamp(aim - d.sink, -30 * dt, 30 * dt);
        d.deep += d.sink * dt;
        const base = clamp(taut.reduce((n, j) => n + spots[j].d, 0) / taut.length, -SHIFT, SHIFT), push = clamp(c.wishX * at.rx + c.wishZ * at.rz, -1, 1);
        d.drift += (TUNE.wellPush * push - (d.x - base) * TUNE.gravity * 1.5 / (Math.max(0, d.deep) + 2.2) - d.drift * TUNE.wellDamp) * dt;
        d.x += d.drift * dt;
        if (Math.abs(d.x) > wall) {
            d.x = Math.sign(d.x) * wall;
            d.drift *= d.drift * d.x > 0 ? -0.35 : 1;
        }
        d.out += (CLEAR - d.out) * Math.min(1, 5 * dt);
        if (want < 0.5 && d.deep < 0.9 && d.t > SETTLE) this.land(i, taut[0]);
    }

    /** 掉進護網，再被彈回井口前面。 */
    private drop(i: number, dt: number) {
        const { match, shaft } = this, d = this.dips[i], c = match.carts[i], wall = shaft.half - ELBOW;
        d.sink += TUNE.gravity * dt;
        d.deep += d.sink * dt;
        d.x = clamp(d.x + d.drift * dt, -wall, wall);
        d.out += ((shaft.end - shaft.lip) / 2 - d.out) * Math.min(1, 5 * dt); // 往井中間靠，彈上去才不會撞到橋板
        if (d.mode === Dive.FALL && d.deep >= TUNE.wellNet) {
            d.mode = Dive.SPRING;
            d.t = 0;
            d.deep = TUNE.wellNet;
            d.sink = -Math.sqrt(2 * TUNE.gravity * (TUNE.wellNet + POP));
            match.fx(Fx.NET, i, -1, 0, 0, c.x, c.y, c.z, 0.2);
        } else if (d.mode === Dive.SPRING && d.deep < -POP * 0.9) {
            const lane = match.roster.indexOf(i) - (match.roster.length - 1) / 2;
            wipe(d);
            match.crew.back(i, shaft.lip - TUNE.wellBack, lane * 2.6, 0.7, 1.6);
        }
    }

    /** 車子擺到井裡的位置。 */
    private pose(i: number) {
        const { match, shaft } = this, d = this.dips[i], c = match.carts[i], { x, y, z } = this.at(shaft.lip + d.out, d.x, d.deep), at = match.spots[i];
        c.x = x;
        c.y = y;
        c.z = z;
        c.vx = at.rx * d.drift;
        c.vy = -d.sink;
        c.vz = at.rz * d.drift;
        c.speed = Math.hypot(d.drift, d.sink);
        c.at = shaft.lip + d.out;
        c.face(at.yaw);
    }

    /** 橋上的第 j 位吊著人：不踩煞車就慢慢被拖向井口；後面有人幫忙時拉得比較快。 */
    private drag(j: number, weight: number, dt: number) {
        const { match } = this, c = match.carts[j], { x, z, far } = this.away(j), out = c.vx * x + c.vz * z, k = Math.min(1, 14 * dt);
        const help = match.grapple.mates(j).filter((k) => match.carts[k].role === Role.DRIVE && this.away(k).far > far).length, top = TUNE.wellHoist * (1 + 0.5 * help) / Math.max(1, weight);
        let add = c.wantBrake && c.grounded ? 0 : -TUNE.wellLoad * Math.min(1.6, weight) * dt;
        if (out > top) add -= (out - top) * k;
        else if (out < -TUNE.wellLower) add += (-TUNE.wellLower - out) * k;
        c.vx += x * add;
        c.vz += z * add;
        c.measure();
    }
}
