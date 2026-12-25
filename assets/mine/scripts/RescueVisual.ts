import { _decorator, Component, Material, Vec3 } from 'cc';
import type { DuoMatch } from './DuoMatch';
import { home } from './Home';
import { RopeLine } from './RopeLine';
import { Role } from './sim/Cart';
import { KINDS, Man, OWN, SEAT } from './sim/Rescue';
import { TUNE } from './sim/Tuning';
import { TowerVisual } from './TowerVisual';
import { WreckDebris } from './WreckDebris';
const { ccclass, property } = _decorator;

/** 安全繩把人吊回隊友車上時，繩子往上畫幾公尺；飛超過幾秒、或弧線這麼高，才是被繩子吊著，其他的是自己彈上去、跳過去 */
const ABOVE = 9, HOIST = 0.8, HIGH = 8;
/** 全隊落難幾秒後，最後一頂帽子才掉下去 */
const HAT = 0.55;
/** 共用安全繩剛扯到人的時候多抖幾秒；照現在的速度幾秒內會被拖出橋外就變紅，變紅之後至少維持幾秒，顏色才不會閃 */
const TWANG = 0.5, SOON = 1.1, HOLD = 0.3;

/** 是不是由安全繩吊著飛。 */
const hoisted = (m: Man) => m.flight !== OWN && (m.flight === SEAT ? m.arc >= HIGH || m.arc === 0 : m.span > HOIST);

/** 救援的外觀：安全繩、拉人的繩子與兩車之間的拖繩；疊在頭上的人與追上來的空車交給 TowerVisual。判定在 sim/Rescue。 */
@ccclass('RescueVisual')
export class RescueVisual extends Component {
    @property({ type: [RopeLine], tooltip: '每位玩家一條：崖邊到掛著的人' })
    safety: RopeLine[] = [];
    @property({ type: [RopeLine], tooltip: '救援者拉人的繩子；最多一半的人在拉另一半' })
    tows: RopeLine[] = [];
    @property({ type: [RopeLine], tooltip: '連著兩台車的繩子：全隊共用的安全繩、後車鉤住前車的拖繩' })
    links: RopeLine[] = [];
    @property({ type: [WreckDebris], tooltip: '每位玩家一組解體碎片' })
    debris: WreckDebris[] = [];
    @property({ type: Material, tooltip: '共用安全繩繃緊時的顏色' })
    taut: Material | null = null;
    @property({ type: Material, tooltip: '拉著的人快被拖下去時的顏色' })
    danger: Material | null = null;
    /** 每個人是不是快被共用安全繩拖下去了 */
    readonly slipping: boolean[] = [];

    private readonly a = new Vec3();
    private readonly b = new Vec3();
    private readonly edge = new Vec3();
    /** 每一段共用安全繩：剛被扯了多大力、還要抖幾秒、紅色還要維持幾秒 */
    private readonly strands = Array.from({ length: 6 }, () => ({ jolt: 0, twang: 0, red: 0 }));
    private readonly tower = new TowerVisual();
    private clock = 0;

    /** 在車身更新之後、鏡頭之前呼叫。 */
    present(match: DuoMatch, dt: number) {
        const { carts, stage, rules } = match, { crew } = rules;
        this.tower.present(match, dt);
        const { doom } = rules.team, last = doom > HAT ? rules.roster.reduce((a, b) => (crew.men[b].cartless < crew.men[a].cartless ? b : a)) : -1; // 全隊都掉下去：最後出事的那一位，帽子慢半拍才掉
        stage.visuals.forEach((v, i) => v.dropHat(i === last));
        carts.forEach(({ state, node }, i) => {
            const m = crew.men[i], me = stage.visuals[i], shadow = stage.shadows[i];
            shadow.size = state.hasCart || me.away ? 1 : 0.5;
            shadow.near = me.away ? me.rolled : state.at;
            shadow.target = me.away ? me.shell! : me.node; // 空車自己在路上跑的時候，影子跟著車
            shadow.node.active = node.active && (state.role === Role.DRIVE || state.role === Role.FOOT || me.away);
            if (!node.active) { this.safety[i].hide(); return; }
            if (m.hang > 0 && !(rules.work.tied && rules.tie.holders(i).length)) { // 有人在共用安全繩上拉著，繩子就從隊友那邊畫過來
                const hook = this.a.set(m.edgeX - m.outX * 0.45 - home.x, m.edgeY + 0.16, m.edgeZ - m.outZ * 0.45 - home.z), low = m.hang < 1.4 && m.puller < 0;
                this.safety[i].stretch(hook, this.grip(match, i), 0.02, low ? 0.09 : 0.02);
            } else if (state.role === Role.FLY && hoisted(m)) {
                const { x, y, z } = node.worldPosition;
                this.safety[i].stretch(this.a.set(x, y + ABOVE, z), this.grip(match, i), 0);
            } else this.safety[i].hide();
        });
        let k = 0;
        for (const by of rules.roster) {
            const { state, node } = carts[by], held = rules.work.tied ? -1 : crew.pulling(by), aim = held < 0 && state.reach > 0 && KINDS[state.reachFor] === 'rescue' ? crew.option(by, true) : null, target = aim?.kind === 'rescue' ? aim.target : held;
            if (target < 0 || k >= this.tows.length || !node.active || !carts[target].node.active) continue;
            const hands = this.a.set(stage.visuals[by].tumble.worldPosition), end = this.grip(match, target);
            hands.y += 0.55;
            if (held < 0) Vec3.lerp(end, hands, end, 1 - state.reach / rules.pace.wind); // 繩子正丟過去
            this.tows[k++].stretch(hands, end, 0.05, 0.05);
        }
        for (; k < this.tows.length; k++) this.tows[k].hide();
        this.tie(match);
    }

    /** 繩子綁在車頭（rear 是車尾）的車鉤；沒有車就綁在身上。 */
    private grip(match: DuoMatch, i: number, rear = false, out = this.b) {
        const at = match.carts[i].state.hasCart ? out.set(0, 0.5, rear ? 1.05 : -1.1) : out.set(0, 1, rear ? 0.3 : -0.3);
        return Vec3.transformMat4(at, at, match.stage.visuals[i].node.worldMatrix);
    }

    /** 車鉤的位置；自己的空車先追上來時，鉤在空車上。 */
    private coupler(match: DuoMatch, i: number, rear: boolean, out: Vec3) {
        const { away, shell } = match.stage.visuals[i];
        return away ? Vec3.transformMat4(out, out.set(0, 0.5, rear ? 1.05 : -1.1), shell!.worldMatrix) : this.grip(match, i, rear, out);
    }

    /** 後車鉤住前車的拖繩：越鬆垂得越低，快繃斷時抖動。全隊串著的時候改畫共用安全繩。 */
    private tie(match: DuoMatch) {
        const { carts, rules } = match, { work, hooks, roster } = rules, now = performance.now() / 1000, dt = Math.min(0.1, now - this.clock);
        this.clock = now;
        for (const s of this.strands) { s.twang = Math.max(0, s.twang - dt); s.red = Math.max(0, s.red - dt); }
        if (work.tied) { this.chain(match); return; }
        const front = (i: number) => (hooks.ropes[i].on ? hooks.ropes[i].to : this.tower.clasped(match, i) ? rules.crew.men[i].base : -1);
        const pairs = roster.filter((i) => front(i) >= 0 && carts[i].node.active && carts[front(i)].node.active);
        this.links.forEach((rope, k) => {
            if (k >= pairs.length) { rope.hide(); return; }
            const i = pairs[k], strain = hooks.ropes[i].on ? hooks.ropes[i].strain : 0, a = this.coupler(match, front(i), true, this.a), b = this.coupler(match, i, false, this.b);
            rope.dye(null);
            rope.stretch(a, b, sag(TUNE.hookLength - Vec3.distance(a, b)), strain > 0.55 ? (strain - 0.55) * 0.16 : 0);
        });
    }

    /** 共用安全繩扯到人的那一下：b 被掉下去的 a 扯了 p m/s。 */
    twang(match: DuoMatch, a: number, b: number, p: number) {
        const { knots } = match.rules.tie, s = this.strands[Math.min(knots[a].order, knots[b].order) - 1];
        if (s) Object.assign(s, { jolt: p, twang: TWANG });
    }

    /** 共用安全繩：照扣上時的順序一段一段畫。鬆的躺在地上；繃緊拉直變黃；有人快被拖下去就變紅、抖得更兇。 */
    private chain(match: DuoMatch) {
        const { carts, rules } = match, { tie, crew, course } = rules, line = tie.line;
        carts.forEach((_, i) => { this.slipping[i] = false; });
        this.links.forEach((rope, k) => {
            const front = line[k], back = line[k + 1], strand = this.strands[k];
            if (back === undefined || !carts[front].node.active || !carts[back].node.active) { rope.hide(); return; }
            const p = carts[front].state, q = carts[back].state, a = this.grip(match, front, true, this.a), b = this.grip(match, back), up = p.role === Role.HANG;
            let level = 0, loose = TUNE.tieLength - Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z), over: Vec3 | null = null;
            if (up !== (q.role === Role.HANG)) { // 一個在路上、一個掛在外面：繩子跨過橋邊
                const hung = up ? front : back, i = up ? back : front, by = up ? q : p, m = crew.men[hung], slack = tie.slack(hung, i);
                over = this.edge.set(m.edgeX - m.outX * 0.2 - home.x, m.edgeY + 0.1, m.edgeZ - m.outZ * 0.2 - home.z);
                loose = slack ? TUNE.tieLength - Vec3.distance(a, over) - Vec3.distance(over, b) : 0;
                this.slipping[i] = !slack && by.speed > 0.4 && course.ground(by.x + by.vx * SOON, by.y + 0.5, by.z + by.vz * SOON, 2.5, by.at) === null;
                level = slack ? 0 : this.slipping[i] ? 2 : 1;
            } else if (!up) level = loose > 0 ? 0 : loose > -1.2 ? 1 : 2;
            if (level === 2) strand.red = HOLD;
            else if (strand.red > 0) level = 2;
            rope.dye(level === 2 ? this.danger : level ? this.taut : null, 1 + level * 0.3);
            rope.stretch(a, b, sag(loose), level * 0.035 + strand.jolt * 0.06 * (strand.twang / TWANG) ** 2, over);
        });
    }
}

/** 還有幾公尺沒拉直，中段就垂多低。 */
function sag(loose: number) {
    return Math.max(0.03, Math.min(1.1, loose * 0.3));
}
