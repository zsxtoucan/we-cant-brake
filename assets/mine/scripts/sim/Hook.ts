import { clamp, Role } from './Cart';
import { Fx } from './Events';
import type { Match } from './Match';
import { TUNE } from './Tuning';

/** 第 i 位從後面鉤住前車的拖繩。欄位只放數字與布林，才能存成快照；沒有鉤的時候全部是 0。 */
export class Rope {
    on = false;
    /** 鉤住誰 */
    to = 0;
    /** 繃得多緊 0～1；到 1 就斷 */
    strain = 0;
    /** 鉤了幾秒；解開或斷掉之後，還有幾秒不能再鉤 */
    age = 0;
    rest = 0;
}

/**
 * 主動拖曳鉤：後車鉤住前車，兩台用一條短彈性繩連著。前車加速會把後車帶起來，後車煞車能把快滑出去的前車拉住；
 * 拉太長會繃斷，把兩台都彈開。每台車同時只接一條；進工作區、合車、飛出去、重生時自動解開，前車掉下去就直接變成拉人。
 */
export class Hooks {
    readonly ropes: Rope[];

    constructor(private readonly match: Match) {
        this.ropes = match.carts.map(() => new Rope());
    }

    /** 第 i 位接著的那條繩子是誰從後面鉤的；沒有是 -1。 */
    of(i: number) {
        return this.ropes[i].on ? i : this.ropes.findIndex((r) => r.on && r.to === i);
    }

    /** 用繩子和第 i 位連著的人；沒有是 -1。 */
    partner(i: number) {
        const k = this.of(i);
        return k < 0 ? -1 : k === i ? this.ropes[i].to : k;
    }

    private driving(i: number) {
        const { carts, work } = this.match, c = carts[i];
        return c.here && c.role === Role.DRIVE && !this.match.pair(i) && !work.calm(c) && !work.tied;
    }

    private able(i: number) {
        const c = this.match.carts[i];
        return this.driving(i) && c.flip <= 0 && c.bounced <= 0 && this.ropes[i].rest <= 0 && this.of(i) < 0;
    }

    /** 現在鉤得到前面的誰；沒有是 -1。more 是預備動作做完那一刻放寬幾公尺。 */
    aim(i: number, more = 0) {
        const { match } = this, { carts, spots, roster } = match, c = carts[i], at = spots[i];
        let best = TUNE.hookRange + more, found = -1;
        if (!this.able(i)) return -1;
        for (const j of roster) {
            const q = carts[j], dx = q.x - c.x, dz = q.z - c.z, ahead = dx * at.fx + dz * at.fz;
            if (j === i || ahead < 2.4 - more || ahead > best || Math.abs(dx * at.rx + dz * at.rz) > TUNE.hookSide + more || !this.able(j) || !match.sees(i, j)) continue;
            best = ahead;
            found = j;
        }
        return found;
    }

    attach(i: number, j: number) {
        Object.assign(this.ropes[i], new Rope());
        this.ropes[i].on = true;
        this.ropes[i].to = j;
        this.match.fx(Fx.HOOK, i, j);
    }

    /** 收起第 i 位接著的繩子，不管他在前還是在後。 */
    cut(i: number) {
        const k = this.of(i);
        if (k < 0) return;
        const { to } = this.ropes[k];
        Object.assign(this.ropes[k], new Rope());
        this.ropes[k].rest = this.ropes[to].rest = TUNE.hookRest;
    }

    /** 自己按鍵解開：後車在繩子繃緊時放手，會被張力往前甩出去。 */
    release(i: number) {
        const { match } = this, k = this.of(i), c = match.carts[i];
        if (k < 0) return;
        const { to, strain } = this.ropes[k], a = match.carts[to], fling = k === i ? strain * TUNE.hookFling : 0, d = Math.hypot(a.x - c.x, a.z - c.z) || 1;
        c.vx += (a.x - c.x) / d * fling;
        c.vz += (a.z - c.z) / d * fling;
        c.measure();
        this.cut(k);
        match.fx(Fx.UNHOOK, i, k === i ? to : k, fling);
    }

    step(dt: number) {
        const { match, ropes } = this, { carts, roster } = match;
        for (const i of roster) {
            const r = ropes[i];
            r.rest = Math.max(0, r.rest - dt);
            if (!r.on) continue;
            if (!this.driving(i) || !this.driving(r.to)) { this.cut(i); continue; }
            const a = carts[r.to], b = carts[i], dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, d = Math.hypot(dx, dy, dz) || 1, x = dx / d, z = dz / d, over = d - TUNE.hookLength;
            if (over > 0) {
                const apart = (a.vx - b.vx) * x + (a.vz - b.vz) * z, pull = Math.min(TUNE.hookMost, over * TUNE.hookPull + Math.max(0, apart) * 1.5) * dt;
                a.vx -= x * pull; a.vz -= z * pull;
                b.vx += x * pull; b.vz += z * pull;
                a.measure();
                b.measure();
            }
            r.strain += (clamp(over / TUNE.hookStretch, 0, 1.3) - r.strain) * (1 - Math.exp(-9 * dt)); // 要繃一小段時間才會斷，消息才來得及傳到對方那邊
            r.age += dt;
            if (r.strain >= 1) this.snap(i);
            else if (r.age > TUNE.hookTime) {
                match.fx(Fx.UNHOOK, i, r.to, 0);
                this.cut(i);
            }
        }
    }

    /** 繃斷：前車往前、後車往後彈開。 */
    private snap(i: number) {
        const { match } = this, j = this.ropes[i].to, a = match.carts[j], b = match.carts[i], d = Math.hypot(a.x - b.x, a.z - b.z) || 1;
        for (const [c, dir] of [[a, 1], [b, -1]] as const) {
            c.vx += (a.x - b.x) / d * 3 * dir;
            c.vz += (a.z - b.z) / d * 3 * dir;
            c.vy = 2.2;
            c.knock(0.12, 0.3, 0.3, false);
            c.measure();
        }
        this.cut(i);
        match.fx(Fx.SNAPPED, i, j, 0, 0, (a.x + b.x) / 2, (a.y + b.y) / 2 + 1, (a.z + b.z) / 2, 0.3);
    }
}
