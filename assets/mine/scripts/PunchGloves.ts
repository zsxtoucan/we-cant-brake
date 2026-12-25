import { _decorator, Component, math, Node, Quat, Vec3 } from 'cc';
const { ccclass, property } = _decorator;

const OUT = 0.079, TOTAL = 0.44, BACK = 0.205;
/** 打得到人的時候，拳頭往前探多少 m、變大多少，一秒幾下 */
const POKE = 0.22, SWELL = 0.75, BEAT = 1.7;

/** 揮拳的去向，由 DuoMatch 決定；target 是打中的車（VisualRoot），沒打中就是 null；wind 是按下到打中的秒數。 */
export interface PunchPath { dir: number; fx: number; fz: number; origin: Node; target: Node | null; wind: number }

/** 車側兩個彈簧拳套的外觀：平常收在座上，揮拳時沿彈簧伸到目標再縮回。命中判定不在這裡。 */
@ccclass('PunchGloves')
export class PunchGloves extends Component {
    @property({ type: [Node], tooltip: '左、右拳頭（原點在護腕底，朝 -Z）' })
    fists: Node[] = [];
    @property({ type: [Node], tooltip: '左、右彈簧（往 -Z 長 1 m）' })
    springs: Node[] = [];
    @property({ type: [Node], tooltip: '左、右固定座' })
    mounts: Node[] = [];

    /** 現在打得到人：-1 左邊、1 右邊、2 兩邊都可以、0 打不到。由 DuoMatch 每一幀寫入 */
    hint = 0;

    private age = 1;
    private poke = 0;
    private clock = 0;
    private path: PunchPath | null = null;
    private readonly rest: Vec3[] = [];
    private readonly end = new Vec3();
    private readonly from = new Vec3();
    private readonly line = new Vec3();
    private readonly turn = new Quat();

    start() {
        this.fists.forEach((f) => this.rest.push(f.position.clone()));
    }

    /** age 是幾秒前揮出去的；連線時隊友的拳晚一點才知道，從中間接著播。 */
    punch(path: PunchPath, age = 0) {
        this.path = path;
        this.age = age;
    }

    /** 合車時內側的拳套會卡到隊友，先收起來。side：-1 左、1 右、0 全部顯示。 */
    tuck(side: number) {
        [-1, 1].forEach((s, i) => { this.fists[i].active = this.springs[i].active = this.mounts[i].active = s !== side; });
    }

    /** 由 MineStage 在車身更新之後呼叫。 */
    present(dt: number) {
        const path = this.path;
        if (!path) { this.beckon(dt); return; }
        this.age += dt;
        const start = path.target ? Math.max(0, path.wind - OUT) : 0, t = this.age - start; // 前搖比伸手長時先往後收，剛好在打中的那一刻伸到底
        const i = path.dir < 0 ? 0 : 1, fist = this.fists[i], spring = this.springs[i], home = this.rest[i];
        if (t >= TOTAL) {
            this.path = null;
            fist.setPosition(home);
            fist.setRotation(Quat.IDENTITY);
            fist.setScale(1, 1, 1);
            spring.setRotation(Quat.IDENTITY);
            spring.setScale(1, 1, spring.position.z - home.z);
            return;
        }
        const extend = t < 0 ? -0.06 * Math.sin(this.age / start * Math.PI) : Math.min(1, t / OUT, (TOTAL - t) / BACK), { dir, fx, fz } = path, rx = -fz, rz = fx;
        Vec3.transformMat4(this.end, home, fist.parent!.worldMatrix);
        const at = this.line;
        if (path.target) { // 拳頭貼在對方內側，看起來是把它推出去
            const q = path.target.worldPosition;
            at.set(q.x - dir * rx * 0.85 - fx * 0.55, q.y + 1.05, q.z - dir * rz * 0.85 - fz * 0.55);
        } else {
            const p = path.origin.worldPosition, sweep = math.clamp01(this.age / 0.26) * 2.7 * dir;
            at.set(p.x + fx * 3.1 + rx * sweep, p.y + 1.05 + Math.sin(math.clamp01(this.age / 0.26) * Math.PI) * 0.5, p.z + fz * 3.1 + rz * sweep);
        }
        Vec3.lerp(this.end, this.end, at, extend);
        Vec3.subtract(at, this.end, Vec3.copy(this.from, spring.worldPosition));
        const length = at.length();
        Quat.fromViewUp(this.turn, at.multiplyScalar(-1 / length));
        fist.setWorldPosition(this.end);
        fist.setWorldRotation(this.turn);
        const big = 1 + 0.75 * extend;
        fist.setScale(big, big, big);
        spring.setWorldRotation(this.turn);
        spring.setScale(1 + 0.35 * extend, 1 + 0.35 * extend, length);
    }

    /** 打得到人的時候，那一側的拳頭一探一探，提醒現在可以出手。 */
    private beckon(dt: number) {
        const { hint } = this;
        if (!hint && this.poke === 0) return;
        this.clock += dt;
        this.poke = math.clamp01(this.poke + (hint ? dt : -dt) * 8);
        const beat = (0.5 - 0.5 * Math.cos(this.clock * BEAT * Math.PI * 2)) * this.poke;
        if (this.poke === 0) this.clock = 0;
        this.fists.forEach((fist, i) => {
            const k = !hint || hint === 2 || hint === (i ? 1 : -1) ? beat : 0, home = this.rest[i], spring = this.springs[i], size = 1 + SWELL * k;
            fist.setPosition(home.x, home.y, home.z - POKE * k);
            fist.setScale(size, size, size);
            spring.setScale(1, 1, spring.position.z - home.z + POKE * k);
        });
    }
}
