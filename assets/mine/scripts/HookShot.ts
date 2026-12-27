import { _decorator, Component, Material, math, MeshRenderer, Node, Quat, Vec3 } from 'cc';
import { RopeLine } from './RopeLine';
import { Pull } from './sim/Grapple';
const { ccclass, property } = _decorator;

/** 發射管口、車尾鉤環的中心在車上的哪裡 */
const MUZZLE = [0, 0.19, -0.26], SOCKET = [0.32, 0.32, 0.29];
/** 鉤子收回來要幾秒；飛出去時往上拋多高；爪子從綁繩子的地方往前伸多長 */
const BACK = 0.24, ARC = 0.45, CLAW = 0.3;
/** 鉤得到人的時候，鉤子往前探多少 m、變大多少，一秒幾下；可以鉤的鉤環變大多少 */
const POKE = 0.16, SWELL = 0.6, BEAT = 1.7, FLASH = 0.75;

/**
 * 一台車上的連接繩：車頭左右各一個鉤子、車尾左右各一個鉤環。按哪一邊的鍵，就是那一邊的鉤子飛出去；放開或斷掉就捲回來。
 * 繩子的顏色與抖動是繃得多緊。只有外觀：鉤到誰、什麼時候鬆開都在 sim/Grapple，DuoMatch 每一幀照規則寫進來。
 */
@ccclass('HookShot')
export class HookShot extends Component {
    @property({ type: [Node], tooltip: '左、右發射座' })
    mounts: Node[] = [];
    @property({ type: [Node], tooltip: '左、右鉤子（原點是綁繩子的小環，爪子朝 -Z）' })
    hooks: Node[] = [];
    @property({ type: [Node], tooltip: '車尾左、右的鉤環' })
    rings: Node[] = [];
    @property(RopeLine)
    rope: RopeLine = null!;
    @property({ type: [Material], tooltip: '繩子垂著、拉直、繃緊、快斷的顏色' })
    colors: Material[] = [];

    /** 正用哪一邊的鉤子：-1 左、1 右、0 沒有丟出去 */
    dir = 0;
    /** 鉤著誰的車（VisualRoot）、哪一個鉤環（1 左、2 右）；不是鉤人就看 spot */
    target: Node | null = null;
    slot = 0;
    readonly spot = new Vec3();
    /** 繩子中途跨過哪裡（井口的滾筒）；沒有就直直過去 */
    readonly brink = new Vec3();
    over = false;
    /** 飛到幾成，1 是到了；繃到哪一段；還差幾公尺才拉直 */
    reach = 0;
    level = Pull.SLACK;
    loose = 0;
    /** 現在鉤得到東西的是哪一側：-1 左、1 右、2 兩側、0 沒有 */
    hint = 0;
    /** 車尾哪幾個鉤環正被自己瞄準（位元：1 左、2 右） */
    lit = 0;

    /** 上一次用哪一邊、鉤子離發射管多遠、收回來還剩幾成 */
    private last = 0;
    private readonly offset = new Vec3();
    private out = 0;
    private poke = 0;
    private clock = 0;
    private readonly glow = [0, 0];
    private readonly homes: Vec3[] = [];
    private readonly from = new Vec3();
    private readonly to = new Vec3();
    private readonly turn = new Quat();
    private readonly skins: { view: MeshRenderer; plain: Material }[][] = [];

    start() {
        this.mounts.forEach((m, i) => {
            const side = i ? 1 : -1;
            m.setPosition(side * 0.51, 0.99, -0.04);
            this.hooks[i].setPosition(side * 0.51, 1.18, -0.30);
            this.rings[i].setPosition(side * 0.32, 1.12, 0.34);
        });
        this.homes.push(...this.hooks.map((h) => h.position.clone()));
        this.skins.push(...this.rings.map((r) => r.getComponentsInChildren(MeshRenderer).map((view) => ({ view, plain: view.sharedMaterials[view.sharedMaterials.length - 1]! }))));
    }

    /** 合車時內側的鉤子會卡到隊友，先收起來。side：-1 左、1 右、0 全部顯示。 */
    private inside = 0;
    tuck(side: number) { this.inside = side; }

    /** 由 MineStage 在車身更新之後呼叫。 */
    present(dt: number) {
        this.clock += dt;
        this.hooks.forEach((hook, i) => {
            const side = i ? 1 : -1;
            hook.active = this.dir ? this.dir === side : this.out > 0 ? this.last === i : this.inside !== side && (this.hint === side || this.hint === 2);
            this.rings[i].active = !!(this.lit & (1 << i));
        });
        this.flash(dt);
        if (!this.node.activeInHierarchy) { this.out = 0; this.rope.hide(); return; }
        const i = this.dir ? (this.dir < 0 ? 0 : 1) : this.last, mount = this.mounts[i], home = Vec3.transformMat4(this.from, this.from.set(MUZZLE[0], MUZZLE[1], MUZZLE[2]), mount.worldMatrix);
        if (this.dir) {
            if (this.last !== i) this.rest(this.last);
            this.last = i;
            this.out = 1;
            const { target, to, reach } = this;
            if (target) Vec3.transformMat4(to, to.set(this.slot === 1 ? -SOCKET[0] : SOCKET[0], SOCKET[1], SOCKET[2]), target.worldMatrix);
            else to.set(this.spot);
            to.subtract(home);
            const far = to.length(), k = Math.max(0, far - CLAW) / (far || 1) * reach;
            Vec3.multiplyScalar(this.offset, to, k);
            this.offset.y += Math.sin(Math.PI * reach) * ARC;
        } else if (this.out > 0) this.out = Math.max(0, this.out - dt / BACK);
        if (this.out <= 0) {
            this.rest(i);
            this.rope.hide();
            this.beckon(dt);
            return;
        }
        const hook = this.hooks[i], back = this.dir ? 1 : this.out ** 1.6, tip = Vec3.scaleAndAdd(this.to, home, this.offset, back), length = this.offset.length() * back;
        hook.setWorldPosition(tip);
        const bent = this.over && this.dir && this.reach >= 1 ? this.brink : null;
        if (length > 0.2) hook.setWorldRotation(Quat.fromViewUp(this.turn, (bent ? Vec3.subtract(this.spot, bent, tip) : Vec3.multiplyScalar(this.spot, this.offset, -1)).normalize()));
        const big = 1 + 0.5 * Math.min(1, length / 2);
        hook.setScale(big, big, big);
        const { level } = this, tight = this.dir && this.reach >= 1;
        this.rope.dye(tight ? this.colors[level] : null, 1.15 + (tight ? level * 0.25 : 0));
        this.rope.stretch(home, tip, tight ? math.clamp(this.loose * 0.3, 0.03, 1.1) : this.dir ? 0.05 : 0.5, tight && level >= Pull.TIGHT ? (level - 1) * 0.055 : 0, bent);
    }

    /** 鉤子放回發射管。 */
    private rest(i: number) {
        this.hooks[i].setPosition(this.homes[i]);
        this.hooks[i].setRotation(Quat.IDENTITY);
        this.hooks[i].setScale(1, 1, 1);
    }

    /** 鉤得到人的時候，那一側的鉤子一探一探，提醒現在可以丟。 */
    private beckon(dt: number) {
        const { hint } = this;
        if (!hint && this.poke === 0) return;
        this.poke = math.clamp01(this.poke + (hint ? dt : -dt) * 8);
        const beat = (0.5 - 0.5 * Math.cos(this.clock * BEAT * Math.PI * 2)) * this.poke;
        this.hooks.forEach((hook, i) => {
            const k = !hint || hint === 2 || hint === (i ? 1 : -1) ? beat : 0, { x, y, z } = this.homes[i], size = 1 + SWELL * k;
            hook.setPosition(x, y, z - POKE * k);
            hook.setScale(size, size, size);
        });
    }

    /** 自己瞄準的那個鉤環變亮、一脹一縮。 */
    private flash(dt: number) {
        this.rings.forEach((ring, i) => {
            const on = this.lit >> i & 1, was = this.glow[i], k = this.glow[i] = math.clamp01(was + (on ? dt : -dt) * 9);
            if (!k && !was) return;
            const size = 1 + FLASH * k * (0.75 + 0.25 * Math.cos(this.clock * BEAT * Math.PI * 2));
            ring.setScale(size, size, size);
            if (k > 0 === was > 0) return;
            for (const { view, plain } of this.skins[i]) view.setSharedMaterial(k > 0 ? this.colors[0] : plain, view.sharedMaterials.length - 1);
        });
    }
}
