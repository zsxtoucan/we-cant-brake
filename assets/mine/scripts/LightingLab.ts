import { _decorator, director, DirectionalLight, EventKeyboard, input, Input, KeyCode, Material, MeshRenderer, Node } from 'cc';
import { CartController } from './CartController';
import { ChaseCamera } from './ChaseCamera';
import { MineStage } from './MineStage';
const { ccclass, property } = _decorator;

export const LIGHT_MODES = ['僅主光', '主光＋陰影', '完整材質＋補光'];
const HEIGHTS = [0, 1, 2];

/**
 * 光影樣板的總控：1／2／3 切換光影設定、4／5／6 切換離地高度、V 鎖定機位。
 * 三種設定共用同一組相機曝光，才能直接比較。
 */
@ccclass('LightingLab')
export class LightingLab extends MineStage {
    @property(DirectionalLight)
    sun: DirectionalLight = null!;
    @property({ type: [Node], tooltip: '前兩種模式要換成素色材質的物件' })
    models: Node[] = [];
    @property({ type: [Node], tooltip: '只在完整模式出現的補光、光束' })
    fillOnly: Node[] = [];
    @property({ type: Material, tooltip: '素色材質' })
    clay: Material = null!;
    @property(CartController)
    cart: CartController = null!;
    @property(ChaseCamera)
    chase: ChaseCamera = null!;

    mode = 2;
    height = 0;

    private readonly originals = new Map<MeshRenderer, (Material | null)[]>();
    private skyIllum = 0;

    start() {
        super.start();
        this.chases = [this.chase];
        const lamps = new Set(this.visuals.map((v) => v.brakeLamp));
        for (const root of this.models) for (const r of root.getComponentsInChildren(MeshRenderer)) if (!lamps.has(r)) this.originals.set(r, r.sharedMaterials.slice());
        this.skyIllum = director.getScene()!.globals.ambient.skyIllum;
        this.cart.respawn();
    }

    onEnable() {
        input.on(Input.EventType.KEY_DOWN, this.down, this);
        super.onEnable();
    }

    onDisable() {
        input.off(Input.EventType.KEY_DOWN, this.down, this);
        super.onDisable();
    }

    private down(e: EventKeyboard) {
        const light = [KeyCode.DIGIT_1, KeyCode.DIGIT_2, KeyCode.DIGIT_3].indexOf(e.keyCode);
        if (light >= 0) this.setMode(light);
        const height = [KeyCode.DIGIT_4, KeyCode.DIGIT_5, KeyCode.DIGIT_6].indexOf(e.keyCode);
        if (height >= 0) this.setHeight(height);
        if (e.keyCode === KeyCode.KEY_V) this.chase.frozen = !this.chase.frozen;
    }

    setMode(mode: number) {
        this.mode = mode;
        const full = mode === 2, globals = director.getScene()!.globals;
        this.sun.shadowEnabled = mode > 0;
        globals.ambient.skyIllum = full ? this.skyIllum : 0;
        globals.fog.enabled = full;
        for (const n of this.fillOnly) n.active = full;
        for (const s of this.shadows) s.node.active = full;
        this.originals.forEach((list, r) => list.forEach((m, i) => r.setSharedMaterial(full ? m : this.clay, i)));
    }

    setHeight(index: number) {
        this.height = HEIGHTS[index];
        this.cart.setHover(this.height);
    }
}

