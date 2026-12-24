import { _decorator, Component, Label, Node } from 'cc';
import { SlimePair } from './SlimePair';
const { ccclass, property } = _decorator;

const HINT = '撞在一起或按 E 就會黏住，兩人一起碰箱子就能搬到黃色區域';
const WIN = '過關！按 R 再玩一次';

// 判定箱子有沒有整個進到終點，並切換提示文字。重新開局由 SlimePair 的 R 鍵處理。
@ccclass('Round')
export class Round extends Component {
    @property(SlimePair) pair: SlimePair | null = null;
    @property(Node) box: Node | null = null;
    @property(Node) goal: Node | null = null;
    @property(Label) message: Label | null = null;

    update() {
        if (!this.pair || !this.box || !this.goal) return;
        if (!this.pair.finished && this.boxInGoal(this.box, this.goal)) {
            this.pair.finished = true;
            console.log('過關');
        }
        if (!this.message) return;
        this.message.string = this.pair.finished ? WIN : HINT;
        this.message.fontSize = this.pair.finished ? 60 : 28;
    }

    private boxInGoal(box: Node, goal: Node) {
        const p = box.worldPosition, size = box.worldScale;
        const g = goal.worldPosition, area = goal.worldScale;
        return Math.abs(p.x - g.x) + size.x / 2 <= area.x / 2
            && Math.abs(p.z - g.z) + size.z / 2 <= area.z / 2;
    }
}
