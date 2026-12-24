import { Cart, Role, wrap } from '../sim/Cart';
import type { Match } from '../sim/Match';
import { DT } from '../sim/Tuning';

interface Pose { x: number; y: number; z: number; heading: number; vx: number; vy: number; vz: number; respawns: number }

/** 校正造成的落差每過這麼多秒剩下 1/e；落差超過 SNAP 公尺就直接跳過去，不拖著滑 */
const EASE = 0.09, SNAP = 5;
/** 一步移動超過這麼多公尺是瞬間移動（回存點、換車），中間不補畫面 */
const LEAP = 4;

/** 把規則一步一步的結果換成連續的畫面：兩步之間補間；伺服器校正造成的落差慢慢消掉，不會跳動。 */
export class View {
    /** 畫面用的車：狀態取自最新一步，位置、朝向、速度經過補間 */
    readonly carts: Cart[];
    /** 目前每台車的畫面離規則位置多遠 m */
    readonly drift: number[];
    /** 畫面比規則的最新一步晚幾秒 */
    late = 0;
    private prev: Pose[];
    private cur: Pose[];
    private readonly gap: { x: number; y: number; z: number; heading: number }[];

    constructor(private readonly match: Match) {
        this.carts = match.carts.map(() => new Cart());
        this.drift = match.carts.map(() => 0);
        this.gap = match.carts.map(() => ({ x: 0, y: 0, z: 0, heading: 0 }));
        this.prev = this.cur = this.read();
    }

    private read(): Pose[] {
        const { carts, crew } = this.match;
        return carts.map(({ x, y, z, heading, vx, vy, vz, respawns, role }, i) => ({ x, y, z, heading, vx, vy, vz, respawns, ...(role === Role.RIDE ? crew.place(crew.men[i].host, crew.men[i].seat) : {}) })); // 搭車的人在車尾，跳車時才不會先閃到車中心
    }

    /** 規則推進一步之後呼叫。 */
    advance() {
        this.prev = this.cur;
        this.cur = this.read();
    }

    /** 換一場、重新連線：直接顯示現在的狀態。 */
    reset() {
        this.prev = this.cur = this.read();
        for (const g of this.gap) g.x = g.y = g.z = g.heading = 0;
    }

    /** 規則倒回較早的一步之後呼叫。回傳倒回之前的畫面，重算到同一步之後交給 absorb。 */
    rewind() {
        const was = this.cur;
        this.prev = this.cur = this.read();
        return was;
    }

    /** 同一步重算後位置不同：把差距留在畫面上慢慢消掉。回傳差最多的那台差幾公尺。 */
    absorb(was: Pose[]) {
        let worst = 0;
        this.cur.forEach((now, i) => {
            const old = was[i], g = this.gap[i], dx = old.x - now.x, dy = old.y - now.y, dz = old.z - now.z;
            if (old.respawns !== now.respawns || Math.hypot(g.x + dx, g.y + dy, g.z + dz) > SNAP) { g.x = g.y = g.z = g.heading = 0; return; }
            worst = Math.max(worst, Math.hypot(dx, dy, dz));
            g.x += dx;
            g.y += dy;
            g.z += dz;
            g.heading = wrap(g.heading + wrap(old.heading - now.heading));
        });
        return worst;
    }

    /** t 是上一步到這一步之間的比例 0～1。 */
    draw(t: number, dt: number) {
        const keep = Math.exp(-dt / EASE);
        this.late = (1 - t) * DT;
        this.carts.forEach((c, i) => {
            const b = this.cur[i], a = Math.hypot(b.x - this.prev[i].x, b.y - this.prev[i].y, b.z - this.prev[i].z) > LEAP ? b : this.prev[i], g = this.gap[i], mix = (p: number, q: number) => p + (q - p) * t;
            Object.assign(c, this.match.carts[i]);
            g.x *= keep;
            g.y *= keep;
            g.z *= keep;
            g.heading *= keep;
            this.drift[i] = Math.hypot(g.x, g.y, g.z);
            c.x = mix(a.x, b.x) + g.x;
            c.y = mix(a.y, b.y) + g.y;
            c.z = mix(a.z, b.z) + g.z;
            c.heading = a.heading + wrap(b.heading - a.heading) * t + g.heading;
            c.vx = mix(a.vx, b.vx);
            c.vy = mix(a.vy, b.vy);
            c.vz = mix(a.vz, b.vz);
            c.speed = Math.hypot(c.vx, c.vz);
        });
    }
}
