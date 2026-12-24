import { _decorator, Component, Vec3 } from 'cc';
import type { DuoMatch } from './DuoMatch';
import { RopeLine } from './RopeLine';
import { Role } from './sim/Cart';
import { KINDS, SEATS_AT } from './sim/Rescue';
import { WreckDebris } from './WreckDebris';
const { ccclass, property } = _decorator;

/** 安全繩把人吊回隊友車上時，繩子往上畫幾公尺；飛超過幾秒才是被繩子吊著，比較短的只是跳上車 */
const ABOVE = 9, HOIST = 0.8;

/** 救援與搭便車的外觀：把乘客擺到駕駛的車上、畫安全繩與拉人的繩子。判定在 sim/Rescue。 */
@ccclass('RescueVisual')
export class RescueVisual extends Component {
    @property({ type: [RopeLine], tooltip: '每位玩家一條：崖邊到掛著的人' })
    safety: RopeLine[] = [];
    @property({ type: [RopeLine], tooltip: '救援者拉人的繩子；最多一半的人在拉另一半' })
    tows: RopeLine[] = [];
    @property({ type: [WreckDebris], tooltip: '每位玩家一組解體碎片' })
    debris: WreckDebris[] = [];

    private readonly a = new Vec3();
    private readonly b = new Vec3();

    /** 在車身更新之後、鏡頭之前呼叫。 */
    present(match: DuoMatch) {
        const { carts, stage, rules } = match, { crew } = rules;
        carts.forEach(({ state, node }, i) => {
            const m = crew.men[i], me = stage.visuals[i], shadow = stage.shadows[i];
            shadow.size = state.hasCart ? 1 : 0.5;
            shadow.near = state.at;
            shadow.node.active = node.active && (state.role === Role.DRIVE || state.role === Role.FOOT);
            if (!node.active) { this.safety[i].hide(); return; }
            if (state.role === Role.RIDE && m.host >= 0) {
                const host = stage.visuals[m.host];
                node.setWorldPosition(carts[m.host].node.worldPosition);
                me.heading = host.heading;
                me.node.setWorldPosition(Vec3.transformMat4(this.a, this.a.set(...SEATS_AT[m.seat]), host.tumble.children[0].worldMatrix)); // 跟著駕駛的車身翻滾
                me.node.setWorldRotation(host.tumble.worldRotation);
                me.sit();
            }
            if (m.hang > 0) {
                const hook = this.a.set(m.edgeX - m.outX * 0.45, m.edgeY + 0.16, m.edgeZ - m.outZ * 0.45), low = m.hang < 1.4 && m.puller < 0;
                this.safety[i].stretch(hook, this.grip(match, i), 0.02, low ? 0.09 : 0.02);
            } else if (state.role === Role.FLY && m.span > HOIST) {
                const { x, y, z } = node.worldPosition;
                this.safety[i].stretch(this.a.set(x, y + ABOVE, z), this.grip(match, i), 0);
            } else this.safety[i].hide();
        });
        let k = 0;
        for (const by of rules.roster) {
            const { state, node } = carts[by], held = crew.pulling(by), aim = held < 0 && state.reach > 0 && KINDS[state.reachFor] === 'rescue' ? crew.option(by, true) : null, target = aim?.kind === 'rescue' ? aim.target : held;
            if (target < 0 || k >= this.tows.length || !node.active || !carts[target].node.active) continue;
            const hands = this.a.set(stage.visuals[by].tumble.worldPosition), end = this.grip(match, target);
            hands.y += 0.55;
            if (held < 0) Vec3.lerp(end, hands, end, 1 - state.reach / rules.pace.wind); // 繩子正丟過去
            this.tows[k++].stretch(hands, end, 0.05, 0.05);
        }
        for (; k < this.tows.length; k++) this.tows[k].hide();
    }

    /** 繩子綁在車頭的車鉤；沒有車就綁在身上。 */
    private grip(match: DuoMatch, i: number) {
        const at = match.carts[i].state.hasCart ? this.b.set(0, 0.5, -1.1) : this.b.set(0, 1, -0.3);
        return Vec3.transformMat4(at, at, match.stage.visuals[i].node.worldMatrix);
    }
}
