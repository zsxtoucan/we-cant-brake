import { clamp, Role } from './Cart';
import { Fx } from './Events';
import type { Match } from './Match';
import { TUNE } from './Tuning';

/** 第 i 位鉤住前車的車鉤。欄位只放數字與布林，才能存成快照；沒有鉤的時候全部是 0。 */
export class Rope {
    on = false;
    /** 鉤住誰 */
    to = 0;
    /** 繃得多緊 0～1；到 1 就斷 */
    strain = 0;
    /** 鉤了幾秒；解開或斷掉之後，還有幾秒不能再鉤 */
    age = 0;
    rest = 0;
    /** 剛把後車甩出去，還有幾秒不能再甩 */
    wait = 0;
}

/** 為什麼現在不能甩：可以甩、後面沒有車、後車剛復活還在保護期、剛甩過 */
export enum Refuse { NONE, TAIL, SAFE, REST }

/**
 * 車鉤：後車鉤住前車，兩台用一條短彈性繩連著，每台車最多一個前鉤、一個後鉤，可以一台接一台連成一整列。
 * 前車加速會把後車帶起來，後車煞車能把快滑出去的前車拉住；拉太長會繃斷，把兩台都彈開。
 * 單按空白鍵平順解開；按著左右再按，就把緊跟在後面的那台甩出去，他後面的車還跟著他。
 * 進工作區、合車、飛出去、重生時自動解開；前車掉下去就直接變成拉人。
 */
export class Hooks {
    readonly ropes: Rope[];

    constructor(private readonly match: Match) {
        this.ropes = match.carts.map(() => new Rope());
    }

    /** 第 i 位鉤著的前車；沒有是 -1。 */
    front(i: number) {
        const r = this.ropes[i];
        return r.on ? r.to : -1;
    }

    /** 從後面鉤著第 i 位的人；沒有是 -1。 */
    rear(i: number) {
        return this.ropes.findIndex((r) => r.on && r.to === i);
    }

    linked(i: number) {
        return this.ropes[i].on || this.rear(i) >= 0;
    }

    /** 第 i 位所在那一列的車頭、車尾；沒有接著別人就是自己。 */
    head(i: number) {
        for (let n = 0; n < this.ropes.length && this.ropes[i].on; n++) i = this.ropes[i].to;
        return i;
    }

    tail(i: number) {
        for (let n = 0, k = this.rear(i); n < this.ropes.length && k >= 0; n++, k = this.rear(i)) i = k;
        return i;
    }

    /** 第 i 位後面一共接了幾台。 */
    private load(i: number) {
        let n = 0;
        for (let k = this.rear(i); n < this.ropes.length && k >= 0; k = this.rear(k)) n++;
        return n;
    }

    /** 兩台車在同一列裡。 */
    joined(i: number, j: number) {
        return this.linked(i) && this.linked(j) && this.head(i) === this.head(j);
    }

    private driving(i: number) {
        const { carts, work, tie } = this.match, c = carts[i];
        return c.here && c.role === Role.DRIVE && !this.match.pair(i) && !work.calm(c) && !tie.on(i);
    }

    private able(i: number) {
        const c = this.match.carts[i];
        return this.driving(i) && c.flip <= 0 && c.bounced <= 0 && this.ropes[i].rest <= 0;
    }

    /** 現在鉤得到前面的誰；沒有是 -1。自己已經鉤著前車、對方後面已經有人，或本來就在同一列都不行。more 是預備動作做完那一刻放寬幾公尺。 */
    aim(i: number, more = 0) {
        const { match } = this, { carts, spots, roster } = match, c = carts[i], at = spots[i];
        let best = TUNE.hookRange + more, found = -1;
        if (!this.able(i) || this.ropes[i].on) return -1;
        for (const j of roster) {
            const q = carts[j], dx = q.x - c.x, dz = q.z - c.z, ahead = dx * at.fx + dz * at.fz;
            if (j === i || ahead < 2.4 - more || ahead > best || Math.abs(dx * at.rx + dz * at.rz) > TUNE.hookSide + more || !this.able(j) || this.rear(j) >= 0 || this.joined(i, j) || !match.sees(i, j)) continue;
            best = ahead;
            found = j;
        }
        return found;
    }

    private tie(i: number, j: number) {
        const { wait } = this.ropes[i];
        Object.assign(this.ropes[i], new Rope(), { on: true, to: j, wait });
    }

    attach(i: number, j: number) {
        this.tie(i, j);
        this.match.fx(Fx.HOOK, i, j);
    }

    /** 剛回到自己的車的第 i 位直接接在第 j 位後面。這裡不能鉤就不接，回傳接上了沒有。 */
    couple(i: number, j: number) {
        if (!this.driving(i) || !this.driving(j) || this.ropes[i].on || this.rear(j) >= 0 || this.joined(i, j)) return false;
        this.tie(i, j);
        return true;
    }

    /** 解開第 k 位和前車之間的那一節。 */
    private part(k: number) {
        const r = this.ropes[k];
        if (!r.on) return;
        this.ropes[r.to].rest = r.rest = TUNE.hookRest;
        r.on = false;
        r.to = r.strain = r.age = 0;
    }

    /** 第 i 位前後兩節都解開：掉下去、車解體、離開的時候。 */
    drop(i: number) {
        const k = this.rear(i);
        this.part(i);
        if (k >= 0) this.part(k);
    }

    /**
     * 按空白鍵會動到哪一節：沒有接著別人是 null。
     * 單按：有前車就離開前車（後面的車還跟著自己），沒有前車才放開後車。按著左右：把後車甩出去，自己還跟著前車。
     */
    choice(i: number, side: number): { kind: 'unhook' | 'fling'; target: number } | null {
        const front = this.front(i), rear = this.rear(i);
        if (front < 0 && rear < 0) return null;
        return side && rear >= 0 ? { kind: 'fling', target: rear } : { kind: 'unhook', target: front >= 0 ? front : rear };
    }

    /** 按著左右再按空白鍵時，現在為什麼不能甩。 */
    refuse(i: number) {
        const k = this.rear(i);
        return k < 0 ? Refuse.TAIL : this.match.crew.men[k].reborn > 0 ? Refuse.SAFE : this.ropes[i].wait > 0 ? Refuse.REST : Refuse.NONE;
    }

    /** 自己按鍵平順解開：離開前車時繩子還繃緊著，會被張力往前帶一把。 */
    release(i: number) {
        const { match } = this, c = match.carts[i], front = this.front(i), k = front >= 0 ? i : this.rear(i);
        if (k < 0) return;
        let fling = 0;
        if (front >= 0) {
            const a = match.carts[front], d = Math.hypot(a.x - c.x, a.z - c.z) || 1;
            fling = this.ropes[i].strain * TUNE.hookFling;
            c.vx += (a.x - c.x) / d * fling;
            c.vz += (a.z - c.z) / d * fling;
            c.measure();
        }
        this.part(k);
        match.fx(Fx.UNHOOK, i, front >= 0 ? front : k, fling);
    }

    /** 把緊跟在後面的那台往左後（-1）或右後（1）甩開。方向看自己的車頭；只斷這一節，他後面的車還跟著他。 */
    fling(i: number, side: number) {
        const { match } = this, k = this.rear(i), c = match.carts[i];
        if (k < 0 || this.refuse(i)) return;
        const q = match.carts[k], s = Math.sin(c.heading), o = Math.cos(c.heading);
        this.part(k);
        this.ropes[i].wait = TUNE.flingRest;
        q.vx += o * side * TUNE.flingSide - s * TUNE.flingBack;
        q.vz += s * side * TUNE.flingSide + o * TUNE.flingBack;
        q.vy = Math.max(q.vy, 3);
        q.knock(0.28, 0.45, 0.5);
        q.measure();
        match.protect(k, 0.45);
        match.fx(Fx.FLUNG, i, k, side, 0, q.x, q.y + 1, q.z, 0.3);
    }

    step(dt: number) {
        const { match, ropes } = this, { carts, roster } = match;
        for (const i of roster) {
            const r = ropes[i];
            r.rest = Math.max(0, r.rest - dt);
            r.wait = Math.max(0, r.wait - dt);
            if (!r.on) continue;
            if (!this.driving(i) || !this.driving(r.to)) { this.part(i); continue; }
            const a = carts[r.to], b = carts[i], dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, d = Math.hypot(dx, dy, dz) || 1, x = dx / d, z = dz / d, over = d - TUNE.hookLength;
            if (over > 0) {
                const apart = (a.vx - b.vx) * x + (a.vz - b.vz) * z, more = 1 + this.load(i) * TUNE.hookMore, pull = Math.min(TUNE.hookMost, over * TUNE.hookPull + Math.max(0, apart) * 1.5) * more * dt;
                a.vx -= x * pull; a.vz -= z * pull;
                b.vx += x * pull; b.vz += z * pull;
                a.measure();
                b.measure();
            }
            r.strain += (clamp(over / TUNE.hookStretch, 0, 1.3) - r.strain) * (1 - Math.exp(-9 * dt)); // 要繃一小段時間才會斷，消息才來得及傳到對方那邊
            r.age += dt;
            if (r.strain >= 1) this.snap(i);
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
        this.part(i);
        match.fx(Fx.SNAPPED, i, j, 0, 0, (a.x + b.x) / 2, (a.y + b.y) / 2 + 1, (a.z + b.z) / 2, 0.3);
    }
}
