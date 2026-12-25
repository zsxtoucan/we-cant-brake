import { _decorator, Component, director, EventKeyboard, Graphics, input, Input, KeyCode, Label, Node, UITransform } from 'cc';
import { CORAL, CREAM, paintBox, paintDial, paintSpeedLines, setText, WHITE } from './HudPaint';
import { LIGHT_MODES, LightingLab } from './LightingLab';
import { Mode, MODE_TEXT } from './sim/Cart';
import { TUNE } from './sim/Tuning';
const { ccclass, property } = _decorator;

/** 測試場介面：右下角弧形速度表、紅區警示、速度線，左右上角是光影模式與幀時間。H 可以全部隱藏。 */
@ccclass('LabHud')
export class LabHud extends Component {
    @property(LightingLab)
    lab: LightingLab = null!;
    @property(Node)
    content: Node = null!;
    @property(Graphics)
    panels: Graphics = null!;
    @property({ type: Node, tooltip: '速度表的圓心' })
    dialAt: Node = null!;
    @property({ type: Label, tooltip: '速度表中央的數字' })
    speed: Label = null!;
    @property({ type: Label, tooltip: '速度表下方的行車狀態' })
    mode: Label = null!;
    @property({ type: Label, tooltip: '紅區警示，平常是空的' })
    warning: Label = null!;
    @property(Label)
    status: Label = null!;
    @property(Label)
    stats: Label = null!;

    private wait = 0;

    onEnable() {
        input.on(Input.EventType.KEY_DOWN, this.down, this);
    }

    onDisable() {
        input.off(Input.EventType.KEY_DOWN, this.down, this);
    }

    private down(e: EventKeyboard) {
        if (e.keyCode === KeyCode.KEY_H) this.content.active = !this.content.active;
    }

    lateUpdate(dt: number) {
        if (!this.content.active) return;
        const { lab } = this, cart = lab.cart.state, tip = cart.risk > TUNE.flipWarn || cart.tip > 0;
        this.speed.string = `${Math.round(cart.speed * 3.6)}`;
        this.mode.string = `km/h\n${MODE_TEXT[cart.mode]}`;
        setText(this.warning, cart.flip > 0 ? '▲ 翻車！' : tip ? '▲ 要翻了！放開煞車' : '');
        const g = this.panels, t = this.content.getComponent(UITransform)!, ratio = cart.speed / TUNE.maxSpeed, red = TUNE.flipSpeed / TUNE.maxSpeed, at = this.dialAt.position;
        g.clear();
        paintSpeedLines(g, -t.width / 2, t.width / 2, t.height, (ratio - 0.8) / 0.2);
        paintDial(g, at.x, at.y, ratio, red);
        this.speed.color = ratio > red ? CREAM : WHITE;
        paintBox(g, this.status);
        paintBox(g, this.stats);
        paintBox(g, this.warning, CORAL);
        this.wait -= dt;
        if (this.wait > 0) return;
        this.wait = 0.25;
        this.status.string = `光影 ${lab.mode + 1}/3　${LIGHT_MODES[lab.mode]}\n離地 ${lab.height && cart.mode === Mode.HOVER ? lab.height + ' m' : '地面'}${lab.chase.frozen ? '　機位已鎖定' : ''}`;
        const device = director.root!.device, b = lab.cart.lastBrake;
        this.stats.string = `${Math.round(lab.fps)} FPS　CPU ${lab.cpu.toFixed(1)} ms　繪製 ${device.numDrawCalls}\n`
            + (b ? `上次煞車　${Math.round(b.from * 3.6)}→${Math.round(b.to * 3.6)} km/h　${b.distance.toFixed(1)} m　${b.flipped ? '翻車' : '沒翻'}` : '上次煞車　尚無紀錄');
    }
}
