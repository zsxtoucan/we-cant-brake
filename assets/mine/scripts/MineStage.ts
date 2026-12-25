import { _decorator, Collider, Component, director, Director, game, Node, PhysicsSystem, Vec3 } from 'cc';
import { SOLID } from './CartController';
import { CartVisual } from './CartVisual';
import { ChaseCamera } from './ChaseCamera';
import { ContactShadow } from './ContactShadow';
import { DustPuffs } from './DustPuffs';
const { ccclass, property } = _decorator;

/**
 * 礦道關卡共用的底：設定物理步進、把場景碰撞體標成 SOLID、量幀時間，
 * 並在物理之後、繪製之前依序更新車身、揚塵、鏡頭與接觸陰影。
 */
@ccclass('MineStage')
export class MineStage extends Component {
    @property({ type: Node, tooltip: '甲板、支架、岩壁；底下的碰撞體會加入 SOLID 群組' })
    world: Node = null!;
    @property({ type: [ChaseCamera], tooltip: '每位玩家各一個獨立鏡頭' })
    chases: ChaseCamera[] = [];
    @property([CartVisual])
    visuals: CartVisual[] = [];
    @property([ContactShadow])
    shadows: ContactShadow[] = [];
    @property([DustPuffs])
    dust: DustPuffs[] = [];
    @property({ tooltip: '重力 m/s²，與 demo 相同' })
    gravity = 20;

    /** 最近半秒的平均：fps 與 CPU 毫秒（邏輯＋送出繪製，不含 GPU） */
    fps = 0;
    cpu = 0;
    /** 其他要在車身更新之後、鏡頭之前跟著更新的外觀 */
    readonly extras: { present(dt: number): void }[] = [];
    /** 候車時只換鏡頭與車隊的擺位，規則仍由連線同步。 */
    lineup: { at: number; occupied(i: number): boolean; present(dt: number): void } | null = null;

    private readonly oldGravity = new Vec3();
    private oldStep = 0;
    private oldSubSteps = 0;
    private frameStart = 0;
    private windowStart = 0;
    private frames = 0;
    private busy = 0;

    onLoad() {
        const physics = PhysicsSystem.instance;
        this.oldGravity.set(physics.gravity);
        this.oldStep = physics.fixedTimeStep;
        this.oldSubSteps = physics.maxSubSteps;
        physics.gravity = new Vec3(0, -this.gravity, 0);
        physics.fixedTimeStep = 1 / 120; // demo 也是 120 Hz；高速落地較穩，畫面也不抖
        physics.maxSubSteps = 8;
    }

    start() {
        this.world.getComponentsInChildren(Collider).forEach((c) => c.addGroup(SOLID));
    }

    onEnable() {
        director.on(Director.EVENT_BEFORE_DRAW, this.present, this);
        director.on(Director.EVENT_BEGIN_FRAME, this.begin, this);
        director.on(Director.EVENT_END_FRAME, this.end, this);
    }

    onDisable() {
        director.off(Director.EVENT_BEFORE_DRAW, this.present, this);
        director.off(Director.EVENT_BEGIN_FRAME, this.begin, this);
        director.off(Director.EVENT_END_FRAME, this.end, this);
    }

    onDestroy() {
        const physics = PhysicsSystem.instance;
        physics.gravity = this.oldGravity;
        physics.fixedTimeStep = this.oldStep;
        physics.maxSubSteps = this.oldSubSteps;
    }

    private begin() {
        this.frameStart = performance.now();
        const span = this.frameStart - this.windowStart;
        if (span < 500) return;
        this.fps = this.frames * 1000 / span;
        this.cpu = this.frames ? this.busy / this.frames : 0;
        this.windowStart = this.frameStart;
        this.frames = this.busy = 0;
    }

    private end() {
        this.busy += performance.now() - this.frameStart;
        this.frames++;
        // 卡頓（切視窗、載入）超過一幀能補的物理步數時，丟掉欠的時間；不然回來後車子會快轉暴衝
        const physics = PhysicsSystem.instance;
        if (game.deltaTime > physics.fixedTimeStep * physics.maxSubSteps) physics.resetAccumulator();
    }

    private present() {
        const dt = game.deltaTime;
        for (const v of this.visuals) if (v.node.activeInHierarchy) v.present(dt);
        for (const e of this.extras) e.present(dt);
        for (const d of this.dust) d.present(dt);
        if (this.lineup) this.lineup.present(dt);
        else for (const c of this.chases) if (c.node.active) c.present(dt);
        for (const s of this.shadows) if (s.node.active) s.present();
    }
}
