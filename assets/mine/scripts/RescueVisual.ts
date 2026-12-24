import { _decorator, Component, Vec3 } from 'cc';
import type { DuoMatch } from './DuoMatch';
import { RopeLine } from './RopeLine';
import { Role } from './sim/Cart';
import { KINDS, SEAT_AT } from './sim/Rescue';
import { TUNE } from './sim/Tuning';
import { WreckDebris } from './WreckDebris';
const { ccclass, property } = _decorator;

/** 救援與搭便車的外觀：把乘客擺到駕駛車尾、畫安全繩與拉人的繩子。判定在 sim/Rescue。 */
@ccclass('RescueVisual')
export class RescueVisual extends Component {
    @property({ type: [RopeLine], tooltip: '每位玩家一條：崖邊到掛著的人' })
    safety: RopeLine[] = [];
    @property({ type: RopeLine, tooltip: '救援者拉人的繩子' })
    tow: RopeLine = null!;
    @property({ type: [WreckDebris], tooltip: '每位玩家一組解體碎片' })
    debris: WreckDebris[] = [];

    private readonly a = new Vec3();
    private readonly b = new Vec3();

    /** 在車身更新之後、鏡頭之前呼叫。 */
    present(match: DuoMatch) {
        const { carts, stage } = match, { men, tow } = match.rules.crew;
        carts.forEach(({ state, node }, i) => {
            const m = men[i], me = stage.visuals[i], shadow = stage.shadows[i];
            shadow.size = state.hasCart ? 1 : 0.5;
            shadow.node.active = state.role === Role.DRIVE || state.role === Role.FOOT;
            if (state.role === Role.RIDE) {
                const host = stage.visuals[m.host];
                node.setWorldPosition(carts[m.host].node.worldPosition);
                me.heading = host.heading;
                me.node.setWorldPosition(Vec3.transformMat4(this.a, SEAT_AT, host.tumble.children[0].worldMatrix)); // 跟著駕駛的車身翻滾
                me.node.setWorldRotation(host.tumble.worldRotation);
                me.sit();
            }
            if (m.hang > 0) {
                const hook = this.a.set(m.edgeX - m.outX * 0.45, m.edgeY + 0.16, m.edgeZ - m.outZ * 0.45), low = m.hang < 1.4 && !(tow.on && tow.target === i);
                this.safety[i].stretch(hook, this.grip(match, i), 0.02, low ? 0.09 : 0.02);
            } else this.safety[i].hide();
        });
        const by = tow.on ? tow.by : carts.findIndex(({ state }) => state.reach > 0 && KINDS[state.reachFor] === 'rescue'), target = tow.on ? tow.target : men.findIndex((m, j) => j !== by && m.hang > 0);
        if (by < 0 || target < 0) { this.tow.hide(); return; }
        const hands = this.a.set(stage.visuals[by].tumble.worldPosition), end = this.grip(match, target);
        hands.y += 0.55;
        if (!tow.on) Vec3.lerp(end, hands, end, 1 - carts[by].state.reach / match.rules.pace.wind); // 繩子正丟過去
        this.tow.stretch(hands, end, 0.05, 0.05);
    }

    /** 繩子綁在車頭的車鉤；沒有車就綁在身上。 */
    private grip(match: DuoMatch, i: number) {
        const at = match.carts[i].state.hasCart ? this.b.set(0, 0.5, -1.1) : this.b.set(0, 1, -0.3);
        return Vec3.transformMat4(at, at, match.stage.visuals[i].node.worldMatrix);
    }
}
