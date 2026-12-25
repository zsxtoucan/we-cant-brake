import { Role } from './Cart';
import { CART_RADIUS } from './Course';
import { Fx } from './Events';
import type { GongGate } from './Layout';
import type { Match } from './Match';
import { wipe } from './State';

/** 只有隊友的撞擊能啟動光帶。記在快照裡，即使飛行途中重連，仍能正確敲鑼。 */
class Shot {
    by = 0; // 座位加一
    until = 0;
    from = 0;
    before = false;
}

class Lights {
    left = 0; // 敲響的時刻，供畫面播搖擺動畫
    right = 0;
    get mask() { return (this.left ? 1 : 0) | (this.right ? 2 : 0); }
}

export class GongGame {
    readonly lights = new Lights();
    readonly shots: Shot[];

    constructor(readonly gate: GongGate, private readonly match: Match) {
        this.shots = match.carts.map(() => new Shot());
    }

    reset(at: number) {
        const { gate, match, lights } = this, gang = match.gangs[gate.group];
        this.shots.forEach(wipe);
        wipe(lights);
        wipe(gang);
        if (at > gate.s) {
            lights.left = lights.right = -1;
            gang.halt = match.route.groups[gate.group];
            gang.stop = 1;
        }
    }

    forget(i: number) {
        this.shots.forEach((shot, k) => { if (i === k || shot.by === i + 1) wipe(shot); });
    }

    /** 留出助跑距離，讓隊友能從光帶前面把人打進去。 */
    near(s: number) {
        const { gate } = this;
        return this.lights.mask !== 3 && s >= gate.s - gate.long - 14 && s < gate.s;
    }

    launch(by: number, i: number) {
        const { spots, carts, team } = this.match;
        if (!this.near(spots[i].s) || carts[i].role !== Role.DRIVE || by === i) return;
        const shot = this.shots[i];
        shot.by = by + 1;
        shot.from = spots[i].d;
        shot.before = spots[i].s + CART_RADIUS < this.gate.s - this.gate.long;
        shot.until = team.time + 1.1;
    }

    /** 同一拳最多敲一次。推到另一側，或從前方把車撞進光帶，都算。 */
    step() {
        const { gate, lights, match } = this, { carts, spots, roster, team, gangs } = match;
        if (lights.mask === 3) return;
        for (const i of roster) {
            const shot = this.shots[i], c = carts[i], at = spots[i];
            if (!shot.by) continue;
            if (c.role !== Role.DRIVE || team.time > shot.until || !this.near(at.s)) { wipe(shot); continue; }
            // 和護欄碰撞共用同一個車殼，輪子壓線就亮，不必等車心越線。
            if (at.s + CART_RADIUS < gate.s - gate.long || Math.abs(at.d) + CART_RADIUS < gate.side) continue;
            const dir = Math.sign(at.d), key = dir < 0 ? 'left' : 'right';
            if (lights[key] || (!shot.before && dir * (at.d - shot.from) < 0.3)) continue;
            lights[key] = team.time;
            match.fx(Fx.GONG, shot.by - 1, i, dir, lights.mask, c.x, c.y + 1.6, c.z, 0.85);
            wipe(shot);
            if (lights.mask === 3) {
                gangs[gate.group].halt = match.route.groups[gate.group];
                this.shots.forEach(wipe);
                return;
            }
            // 第一鑼把車彈回場中，能立刻換邊再玩，不必倒車找人。
            if (!match.pair(i)) {
                c.vx = -dir * at.rx * 8 - at.fx * 2;
                c.vz = -dir * at.rz * 8 - at.fz * 2;
                c.vy = 4;
                c.knock(0.26, 0.42, 0.6, false);
                match.protect(i, 0.55);
            }
        }
    }
}
