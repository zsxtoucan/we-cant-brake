import { _decorator, Component, Material, math, MeshRenderer, Node, Quat, Vec3 } from 'cc';
import { CartController, groundBelow } from './CartController';
import { BalanceBall, SINGLE, DOUBLE, STANCE } from './BalanceBall';
import { Cart, Mode, Role } from './sim/Cart';
import { haste, rush, TUNE } from './sim/Tuning';
const { ccclass, property } = _decorator;
/** 站在球上：身體前後傾跟上的快慢，越大越快；合體、分開換位置的落差每過這麼多秒剩下 1/e */
const NOD = 12, GLIDE = 0.06;

const WHEEL_X = 0.88, WHEEL_Z = 0.74, WHEEL_RADIUS = 0.38, STAND = 0.25, WAIST = 0.45, DEG = 180 / Math.PI;
/** 翻滾軸心離地多高；轉彎時車身往外側歪幾度（每 m/s² 的側向加速度、最多）；快側翻時內側輪抬到幾度 */
const PIVOT = 0.8, ROLL = 0.34, ROLL_MOST = 4.2, LIFT = 21;
/** 高速轉向時車頭往轉的那邊多甩幾度，看起來在漂移；側向加速度超過 SKID_FROM m/s² 才開始 */
const SKID = 15, SKID_FROM = 3.5;
/** 身體底部離地高度：坐在車裡或車尾、沒有車而被繩子吊著 */
export const SEAT_Y = 0.8, HANG_Y = 0.45;

/** 手往哪裡伸（x 是往外側）、拉成幾倍長、跟上的快慢 */
interface Reach { x: number; y: number; z: number; long: number; rate: number }
/** 搭在車緣、抱住自己的帽子、扶著下面的頭、整個人抱緊、嚇到舉手、舉起來要敲、敲下去 */
const RIM: Reach = { x: 0.92, y: 0.15, z: -0.37, long: 1, rate: 10 }, HAT: Reach = { x: 0.16, y: 1, z: 0.06, long: 1.7, rate: 12 }, REST: Reach = { x: 0.62, y: -0.5, z: -0.55, long: 1.05, rate: 10 };
const HUG: Reach = { x: 0.42, y: -0.82, z: -0.4, long: 1.35, rate: 14 }, PANIC: Reach = { x: 0.62, y: 0.8, z: 0, long: 1.2, rate: 9 }, RAISE: Reach = { x: 0.4, y: 0.92, z: 0.1, long: 1.5, rate: 45 }, SLAP: Reach = { x: 0.2, y: -0.97, z: 0.12, long: 2, rate: 80 };
/** 敲下去之後手停多久 */
const BLOW = 0.13;
/** 小腫包、大腫包、誇張腫包的大小；大腫包以上會把帽子頂歪幾度 */
const LUMPS = [0.68, 1.15, 1.75], CROOKED = 24;
/** 腫到第幾階就是大腫包；帽燈的光暈最大多少 m；繞著頭轉的星星多大、離頭多遠 m */
const BIG = 4, HALO = 1.7, STAR = 0.17, ORBIT = 0.74;

/** 有阻尼的彈簧；阻尼小就會多晃幾下。 */
class Spring {
    x = 0;
    v = 0;
    constructor(private stiffness: number, private damping: number) {}
    step(target: number, dt: number) {
        for (let left = dt; left > 0; left -= 1 / 120) {
            const h = Math.min(left, 1 / 120);
            this.v += ((target - this.x) * this.stiffness - this.v * this.damping) * h;
            this.x += this.v * h;
        }
        return this.x;
    }
}

/**
 * 礦車與乘客的外觀（VisualRoot）。只讀車輛狀態，不影響規則。
 * 車身依四個輪子下方的地面對齊，所以坡面與接縫上輪胎不會懸空。
 */
@ccclass('CartVisual')
export class CartVisual extends Component {
    @property({ type: CartController, tooltip: '留空代表停著不動的車' })
    cart: CartController | null = null;
    @property({ type: Node, tooltip: '翻滾軸心' })
    tumble: Node = null!;
    @property({ type: [Node], tooltip: '左前、右前、左後、右後' })
    wheels: Node[] = [];
    @property(Node)
    seat: Node = null!;
    @property(Node)
    head: Node = null!;
    @property(Node)
    hat: Node = null!;
    @property(Node)
    eyes: Node = null!;
    @property({ type: Node, tooltip: '圍巾尾巴，沒有就留空' })
    scarf: Node | null = null;
    @property({ type: Node, tooltip: '整台車的模型，下車後隱藏；沒有救援玩法的場景留空' })
    shell: Node | null = null;
    @property({ type: [Node], tooltip: '左腳、右腳，下車後才顯示' })
    feet: Node[] = [];
    @property({ type: Node, tooltip: '停著不動的車要盯著誰；玩家的車看自己的鏡頭方向，這格用不到' })
    lookAt: Node = null!;
    @property(MeshRenderer)
    brakeLamp: MeshRenderer = null!;
    @property(Material)
    lampOff: Material = null!;
    @property(Material)
    lampOn: Material = null!;
    @property({ type: [Node], tooltip: '左手、右手（往 +Y 伸）；沒有就是手和身體做在一起' })
    arms: Node[] = [];
    @property({ type: Node, tooltip: '頭上的手印，擺在右後方；敲左邊時由程式換邊' })
    slap: Node | null = null;
    @property({ type: Node, tooltip: '頭上的腫包，擺在右後方' })
    lump: Node | null = null;
    @property({ type: [Material], tooltip: '淡紅印、深紅印' })
    inks: Material[] = [];
    @property({ type: Node, tooltip: '帽燈的光暈，等復活時越來越亮' })
    halo: Node | null = null;
    @property({ type: [Node], tooltip: '被敲到第五下時繞著頭轉的星星' })
    stars: Node[] = [];
    @property({ tooltip: '頭頂可以坐人的地方離座位多高 m' })
    crown = 1.6;

    /** 四個輪子最低點離正下方地面的距離；沒有地面時是 Infinity。光影測試場驗收用。 */
    readonly wheelGap = [0, 0, 0, 0];
    /** 車頭朝向（弧度，0 = -Z，順時針為正）；搭別人車時跟著對方 */
    heading = 0;
    /** 往前加速多少、往右加速多少 m/s²；被撞得轉圈時車身多轉了幾度 */
    along = 0;
    side = 0;
    spin = 0;
    /** 以下由 TowerVisual 寫入：疊在第幾層（-1 是沒有）、上面還有沒有人、晃得多厲害 0～1；被敲到第幾階、還沒消掉的比例；帽燈亮到幾成 */
    layer = -1;
    topmost = false;
    sway = 0;
    hurt = 0;
    healing = 0;
    glow = 0;
    /** 離鏡頭太遠、會被霧蓋住時，光暈跟著收掉 0～1 */
    clear = 1;
    /** 車殼正自己從後面追上來，還沒回到人身上，現在在幾公尺的里程；準備跳進去，先蹲下；頭上坐著人，被壓扁幾成 */
    away = false;
    rolled = 0;
    crouch = false;
    weight = 0;

    private readonly seatPitch = new Spring(130, 13);
    private readonly seatRoll = new Spring(130, 13);
    private readonly seatDrop = new Spring(320, 15);
    private readonly headPitch = new Spring(95, 9);
    private readonly headRoll = new Spring(95, 9);
    private readonly hatPitch = new Spring(170, 4.6);
    private readonly hatRoll = new Spring(170, 4.6);
    private readonly hatLift = new Spring(210, 7);
    private readonly lastVelocity = new Vec3();
    private readonly at = new Vec3();
    private readonly rotation = new Quat();
    private readonly heights: (number | null)[] = [null, null, null, null];
    private readonly homes: Vec3[] = [];
    private readonly footHomes: Vec3[] = [];
    private stride = 0;
    private hatHome = new Vec3();
    private hatTilt = new Vec3();
    private seatHome = new Vec3();
    private headYaw = 0;
    private pitch = 0;
    private bank = 0;
    private rise = 0;
    /** 往左歪幾度；最後一次轉彎時往哪一側翻 */
    private tilt = 0;
    /** 車頭往右甩幾度；正在和隊友擦來擦去，抖得多厲害 0～1 */
    private skid = 0;
    private rub = 0;
    outward = 1;
    private rolling = false;
    private wheelTurn = 0;
    private clock = 0;
    private seenRespawn = 0;
    private lit = false;
    /** 拉著隊友、被往旁邊拖：車身歪過去幾度 */
    private drag = 0;
    /** 避震器：跳進車裡、輪子落地時壓一下 */
    private readonly squash = new Spring(380, 15);
    /** 兩隻手現在的姿勢；敲下去的手還要停多久 */
    private readonly hands = [{ ...RIM }, { ...RIM }];
    private blow = 0;
    /** 手印在哪一邊、腫包在哪一邊、各有多大；帽子歪了幾度；眼冒金星還有幾秒 */
    private ink: Material | null = null;
    private slapSide = 1;
    private lumpSide = 1;
    private red = 0;
    private readonly swell = new Spring(300, 15);
    private crook = 0;
    dizzy = 0;
    private readonly slapHome = new Vec3();
    private readonly lumpHome = new Vec3();
    private readonly aim = new Vec3();
    /** 帽子掉下去多久了；-1 是還戴著 */
    private lost = -1;
    /** 剛回到路上：帽燈閃一下 */
    private flash = 0;
    /** 現在被壓扁幾成 */
    flat = 0;

    ball: BalanceBall | null = null;
    partner: CartVisual | null = null;
    sideOnBall = 0;
    ballYaw = 0;
    spread = 0;
    private radius = SINGLE;
    private sharedTime = 0;
    private leaping = false;

    mountBall(slot: number, paint: Material) {
        this.ball = new BalanceBall(this.cart!.node, slot, paint);
        // 繩鉤仍由 HookShot 管理，其他舊車體零件全部收起。
        for (const part of this.shell!.children) part.active = false;
    }

    onDestroy() {
        this.ball?.destroy();
    }

    get standing() {
        if (!this.ball || !this.cart?.state.hasCart) return SEAT_Y;
        const x = this.sideOnBall * (STANCE + this.spread);
        return this.radius + Math.sqrt(this.radius ** 2 - x ** 2) + STAND;
    }

    start() {
        this.hatHome.set(this.hat.position);
        this.hatTilt.set(this.hat.eulerAngles);
        this.seatHome.set(this.seat.position);
        if (!this.cart) this.heading = -this.node.eulerAngles.y / DEG;
        this.wheels.forEach((w) => this.homes.push(w.position.clone()));
        this.feet.forEach((f) => this.footHomes.push(f.position.clone()));
        if (this.slap) this.slapHome.set(this.slap.position);
        if (this.lump) this.lumpHome.set(this.lump.position);
    }

    /** 站在球上往前傾幾度：煞車、放開、跳起來都慢慢換過去；頭上的人離得高，一格換完會被甩出半公尺 */
    private nod = 0;
    /** 上一格和誰踩同一顆球（undefined 是上一格沒在開）、腳站在離自己的車哪裡，以及換位置時還沒消掉的落差 */
    private mate: CartVisual | null | undefined;
    private readonly stood = new Vec3();
    private readonly slide = new Vec3();

    /** 由 MineStage 在物理步進之後、繪製之前呼叫。 */
    present(dt: number) {
        dt = math.clamp(dt, 0.001, 0.05);
        this.clock += dt;
        const cart = this.cart?.state;
        if (cart) {
            if (!this.cart!.managed) cart.steer(dt); // 沒有裁判的場景，車頭由這裡轉
            if (this.seenRespawn !== cart.respawns) {
                this.seenRespawn = cart.respawns;
                this.pitch = this.bank = this.rise = this.tilt = this.nod = 0;
                this.mate = undefined;
                this.lastVelocity.set(Vec3.ZERO);
                this.lost = -1;
                this.settle();
            }
            if (this.shell) {
                this.shell.active = cart.hasCart || this.away;
                for (const f of this.feet) f.active = !!this.ball || !cart.hasCart;
            }
            if (cart.role !== Role.RIDE) this.heading = cart.heading; // 疊在別人頭上時的位置與朝向由 TowerVisual 擺
            if (this.ball) {
                if (!cart.hasCart || this.sideOnBall > 0) this.ball.node.active = false;
                if (cart.hasCart) this.rollBall(cart, dt);
            }
            if (cart.role === Role.DRIVE && this.ball) this.balance(cart, dt);
            else if (cart.role === Role.DRIVE) { this.align(cart, dt); this.spinWheels(cart, dt); }
            else if (cart.role === Role.FOOT) this.run(cart, dt);
            else if (cart.role !== Role.RIDE) this.dangle(cart, dt);
            if (cart.role !== Role.DRIVE) this.mate = undefined;
            this.setLamp(cart.role === Role.DRIVE && (cart.braking || cart.flip > 0));
        }
        const press = this.squash.step(0, dt);
        this.tumble.children[0].setScale(1 + press * 0.4, 1 - press, 1 + press * 0.4);
        this.rider(dt);
        this.sore(dt);
        this.gesture(dt);
        if (!this.cart?.managed) this.measure();
    }

    /** 輪子落地、人跳進車裡：避震器壓下去再彈起來，帽燈閃一下。 */
    settle() {
        this.squash.v += 4.2;
        this.seatDrop.v -= 1.6;
        this.flash = 1;
    }

    /** 有人落在頭上、自己落在別人頭上：身體壓一下，帽子跳起來。hard 是落下的速度。 */
    thud(hard: number) {
        this.seatDrop.v -= hard * 0.5;
        this.hatLift.v += hard * 0.35;
        this.hatPitch.v += hard * 20;
    }

    /** 被坐在頭上的人敲了一下；dir 是左手或右手，stage 是現在腫到第幾階。 */
    knocked(dir: number, stage: number) {
        if (this.red < 0.2) this.slapSide = dir;
        if (this.swell.x < 0.1) this.lumpSide = dir;
        this.headRoll.v += dir * 150;
        this.headPitch.v -= 90;
        this.seatDrop.v -= 1.4;
        this.hatLift.v += 1.5;
        this.hatRoll.v -= dir * 130;
        if (stage >= LUMPS.length + 2) this.dizzy = 1.5;
    }

    /** 和隊友擦到：車身抖、人往另一邊晃。dir 是隊友在哪一側（-1 左、1 右）；擦著的時候每一幀都會呼叫。 */
    graze(dir: number) {
        if (this.rub < 0.35) { this.seatRoll.v += dir * 95; this.headRoll.v += dir * 120; this.hatRoll.v -= dir * 150; this.hatLift.v += 0.5; }
        this.rub = 1;
    }

    /** 繃緊的繩子正往世界的哪個方向扯，長度是車身歪幾度；DuoMatch 每一幀寫入 */
    tugX = 0;
    /** 吊在橋下的井裡：盪到多斜（弧度，往右是正的）、車頭往上翹多少 */
    swung = 0;
    nose = 0;
    tugZ = 0;

    /** 全隊都掉下去時，最後一個人的帽子慢半拍才掉；false 是好好戴著。 */
    dropHat(on: boolean) {
        this.lost = on ? Math.max(0, this.lost) : -1;
    }

    /** 車殼自己在路上跑：擺到世界座標 at、朝向 yaw、上坡幾度，這一幀往前跑了 far 公尺。at 是 null 就回到人身上。 */
    roam(at: Readonly<Vec3> | null, yaw = 0, climb = 0, far = 0) {
        const { shell } = this;
        if (!shell || !at && !this.away) return;
        this.away = !!at;
        if (!at) { shell.setPosition(0, 0, 0); shell.setRotation(Quat.IDENTITY); return; }
        shell.active = true;
        shell.setWorldPosition(at);
        shell.setWorldRotation(Quat.fromEuler(this.rotation, climb, -yaw * DEG, 0));
        if (this.ball) {
            this.ball.place(at.x, at.y, at.z, SINGLE, Math.sin(yaw) * far, -Math.cos(yaw) * far);
            return;
        }
        this.wheelTurn -= far / WHEEL_RADIUS;
        for (const w of this.wheels) w.setRotationFromEuler(this.wheelTurn * DEG, 0, 0);
        this.setLamp(false);
    }

    /** 合體仍用左右兩處探地，畫面只在兩點中央畫一顆球。任一人還在橋上就能撐住。 */
    private rollBall(cart: Cart, dt: number) {
        const p = this.cart!.node.worldPosition, peer = this.partner?.cart;
        if (!peer) {
            this.sharedTime = 0;
            this.radius = SINGLE;
            this.ball!.place(p.x, p.y, p.z, SINGLE, cart.vx * dt, cart.vz * dt);
            return;
        }
        // 合起來先膨脹、彈一下，腳下的高度用同一條曲線。
        this.sharedTime += dt;
        const t = Math.min(1, this.sharedTime / 0.28);
        this.radius = DOUBLE - 0.47 * (1 - t) ** 2 * Math.cos(Math.PI * 1.65 * t);
        this.heading = this.ballYaw;
        const q = peer.node.worldPosition, x = (p.x + q.x) / 2, z = (p.z + q.z) / 2;
        const y = cart.grounded !== peer.state.grounded ? Math.max(p.y, q.y) : (p.y + q.y) / 2;
        this.node.setWorldPosition(x, y, z);
        if (this.sideOnBall < 0) this.ball!.place(x, y, z, this.radius, (cart.vx + peer.state.vx) * dt / 2, (cart.vz + peer.state.vz) * dt / 2, this.partner!.ball!.slot);
    }

    /** 球滾、人跑。雙人各站在球頂的一側，兩腳按球面高度交替踩踏。 */
    private balance(cart: Cart, dt: number) {
        const r = this.radius, offset = this.sideOnBall * (STANCE + this.spread);
        const jumping = cart.jumpWait > 0 && !cart.grounded;
        if (this.leaping && cart.grounded && cart.jumpWait > 0) this.settle();
        this.leaping = jumping;
        if (!this.partner) this.node.setPosition(0, 0, 0);
        this.pitch = this.bank = this.rise = 0;
        this.node.setRotationFromEuler(0, -this.heading * DEG, 0);
        const pace = Math.min(1, cart.speed / 6);
        this.stride += dt * Math.min(22, cart.speed * 2.3);
        const step = Math.sin(this.stride), wave = Math.sin(this.clock * 3 + this.sideOnBall);
        const s = Math.sin(this.heading), c = Math.cos(this.heading);
        const tug = -this.tugX * c - this.tugZ * s, risk = math.clamp01(cart.risk / TUNE.flipRisk);
        if (!cart.flip && Math.abs(cart.lean) > 1) this.outward = Math.sign(cart.lean);
        const turn = math.clamp(-cart.lean * 0.57, -11, 11) + this.outward * 17 * risk + tug;
        this.tilt += (turn - this.tilt) * (1 - Math.exp(-10 * dt));
        this.rub = Math.max(0, this.rub - dt * 5);
        const flip = cart.flip > 0 ? 1 - cart.flip / TUNE.flipTime : 0;
        const hit = cart.bounced > 0 ? 1 - cart.bounced / cart.bounceTime : 0, swing = Math.sin(Math.PI * hit);
        this.spin = cart.bouncePower >= 0.7 ? -360 * (1 - (1 - hit) ** 2) : 0;
        const roll = this.tilt + this.outward * 360 * flip - (cart.bounceX * c + cart.bounceZ * s) * 30 * swing + 2 * wave + 4 * step * pace + 4 * this.rub * Math.sin(this.clock * 52);
        const lift = Math.abs(step) * 0.055 * pace + 1.65 * Math.sin(Math.PI * flip) + 0.42 * swing;
        this.tumble.setPosition(offset, this.standing + lift, 0);
        this.nod += ((jumping ? math.clamp(cart.vy * 2, -15, 15) : cart.braking ? 14 : -6 * pace) - this.nod) * (1 - Math.exp(-NOD * dt));
        this.tumble.setRotationFromEuler(this.nod, this.spin, roll);
        this.shift(c * offset, s * offset, dt);
        this.feet.forEach((foot, i) => {
            const h = this.footHomes[i], a = this.stride + i * Math.PI, z = h.z + Math.sin(a) * 0.21 * pace;
            const curve = Math.sqrt(Math.max(0, r * r - (offset + h.x) ** 2 - z * z)) - Math.sqrt(r * r - offset ** 2);
            foot.setPosition(h.x, h.y + curve + (jumping ? 0.11 : Math.max(0, Math.cos(a)) * 0.19 * pace), z);
        });
    }

    /** 合體、分開的那一格：人從原本站的地方滑到新的位置，不會瞬間換過去；頭上疊著的人也跟著滑。x、z 是站在球的哪一側。 */
    private shift(x: number, z: number, dt: number) {
        const { slide, stood, node } = this, p = this.cart!.node.worldPosition, n = node.worldPosition;
        x += n.x - p.x;
        z += n.z - p.z;
        const y = n.y - p.y;
        if (this.mate === undefined) slide.set(0, 0, 0);
        else if (this.mate !== this.partner) slide.set(stood.x - x, stood.y - y, stood.z - z);
        this.mate = this.partner;
        slide.multiplyScalar(Math.exp(-dt / GLIDE));
        stood.set(x + slide.x, y + slide.y, z + slide.z);
        if (slide.lengthSqr() > 1e-6) node.setWorldPosition(n.x + slide.x, n.y + slide.y, n.z + slide.z);
    }

    /** 量四輪下方地面，算出車身的高度、俯仰與側傾。 */
    private align(cart: Cart, dt: number) {
        const p = this.cart!.node.worldPosition, s = Math.sin(this.heading), c = Math.cos(this.heading), h = this.heights;
        let valid = 0;
        for (let i = 0; i < 4; i++) {
            const x = i % 2 ? WHEEL_X : -WHEEL_X, z = i < 2 ? -WHEEL_Z : WHEEL_Z;
            const y = groundBelow(p.x + x * c - z * s, p.y + 0.8, p.z + x * s + z * c, 1.6, cart.at);
            h[i] = y !== null && Math.abs(y - p.y) < 0.4 ? y : null;
            if (h[i] !== null) valid++;
        }
        let pitch = Math.atan2(cart.vy, Math.max(6, cart.speed)) * 0.55, bank = 0, rise = 0, rate = 5;
        if (cart.grounded && valid >= 3) {
            const y = h.map((v, i) => v ?? h[i ^ 1] ?? h[i ^ 2]!);
            pitch = Math.atan2((y[0] + y[1] - y[2] - y[3]) / 2, WHEEL_Z * 2);
            bank = Math.atan2((y[1] + y[3] - y[0] - y[2]) / 2, WHEEL_X * 2);
            rise = (y[0] + y[1] + y[2] + y[3]) / 4 - p.y;
            rate = 26;
        }
        const k = 1 - Math.exp(-rate * dt);
        this.pitch += (pitch - this.pitch) * k;
        this.bank += (bank - this.bank) * k;
        this.rise += (rise - this.rise) * k;
        this.node.setPosition(0, this.rise, 0);
        Quat.fromEuler(this.rotation, this.pitch * DEG, -this.heading * DEG, this.bank * DEG);
        this.node.setRotation(this.rotation);

        // 轉彎時車身往外側歪；快側翻時以外側輪為軸把內側輪抬起來，真的翻了就從那個角度繼續滾一圈
        const { flip, lean: turn, risk, tip } = cart, u = flip > 0 ? 1 - flip / TUNE.flipTime : 0;
        if (flip <= 0 && Math.abs(turn) > 1) this.outward = Math.sign(turn);
        if (flip <= 0 && this.rolling) this.tilt = 0; // 滾完一圈，四個輪子著地
        this.rolling = flip > 0;
        const edge = tip > 0 ? 1 : math.clamp01(risk / TUNE.flipRisk), aim = Math.sign(turn) * Math.min(ROLL_MOST, Math.abs(turn) * ROLL) * (1 - edge) + this.outward * LIFT * edge;
        this.tilt += ((flip > 0 ? this.outward * LIFT : aim) - this.tilt) * (1 - Math.exp(-(edge > 0 ? 18 : 9) * dt));
        const a = Math.abs(this.tilt) / DEG, out = Math.sign(this.tilt) * (1 - u), shake = Math.max(cart.surge > 0 ? 1.5 : cart.turbo ? 0.4 + cart.heat * 0.7 : 0, this.rub * 1.3, cart.grounded && flip <= 0 ? haste(cart.speed) ** 6 * 0.3 + rush(cart.speed) * 0.5 : 0); // 開到極速整台車就開始抖
        this.rub = Math.max(0, this.rub - dt * 5);
        const drift = flip > 0 || !cart.grounded || cart.bounced > 0 ? 0 : Math.sign(turn) * SKID * math.clamp01((Math.abs(turn) - SKID_FROM) / (TUNE.cornering - SKID_FROM)) * math.clamp01((cart.speed - TUNE.nimble) / (TUNE.heavy - TUNE.nimble));
        this.skid += (drift - this.skid) * (1 - Math.exp(-11 * dt));
        const x = -out * (WHEEL_X * (1 - Math.cos(a)) + PIVOT * Math.sin(a)), up = (WHEEL_X * Math.sin(a) - PIVOT * (1 - Math.cos(a))) * (1 - u) + Math.abs(Math.sin(this.clock * 61)) * 0.022 * shake;
        // 被撞飛：先往飛出去的方向側傾；撞得夠重就原地轉一圈，輕一點只甩一下車尾
        let spin = 0, lean = 0, nose = 0;
        if (cart.bounced > 0) {
            const t = 1 - cart.bounced / cart.bounceTime, side = cart.bounceX * c + cart.bounceZ * s, front = cart.bounceX * s - cart.bounceZ * c, wave = Math.sin(Math.PI * t);
            lean = -side * 30 * wave;
            nose = front * 16 * wave;
            spin = cart.bouncePower >= 0.7 ? -360 * (1 - (1 - t) ** 2) : -side * 32 * wave;
        }
        this.spin = spin;
        this.drag += ((cart.braced ? math.clamp(cart.vx * c + cart.vz * s, -3, 3) * -4 : -this.tugX * c - this.tugZ * s) - this.drag) * (1 - Math.exp(-14 * dt));
        lean += this.drag;
        this.tumble.setPosition(x, PIVOT + up + 1.78 * Math.sin(Math.PI * u) + Math.abs(lean) * 0.008, 0);
        this.tumble.setRotationFromEuler(nose, spin - this.skid, lean + this.tilt + this.outward * (360 - LIFT) * u + Math.sin(this.clock * 47) * 0.8 * shake);
    }

    /** 徒步：小短腿一步一跳；剛被甩出去時在空中翻一圈。 */
    private run(cart: Cart, dt: number) {
        const go = Math.min(1, cart.speed / TUNE.footSpeed), t = cart.bounced > 0 ? 1 - cart.bounced / cart.bounceTime : 0;
        this.stride += cart.speed * dt * 2.1;
        const step = Math.sin(this.stride), lift = cart.grounded ? Math.abs(step) * 0.17 * go : 0.05, air = cart.bounced > 0 ? 1 : 0;
        this.pitch = this.bank = this.rise = 0;
        this.node.setPosition(0, 0, 0);
        this.node.setRotationFromEuler(0, -this.heading * DEG, 0);
        this.roll(-360 * (1 - (1 - t) ** 2) * air - 9 * go * (1 - air), step * 7 * go, STAND + lift);
        this.feet.forEach((f, i) => {
            const h = this.footHomes[i], a = this.stride + i * Math.PI;
            f.setPosition(h.x, h.y + Math.max(0, Math.cos(a)) * 0.13 * go, h.z + Math.sin(a) * 0.19 * go);
        });
    }

    /** 掛在崖邊：車頭翹向繩子、左右晃；被拉起來時甩平。 */
    private dangle(cart: Cart, dt: number) {
        const hang = cart.role === Role.HANG, dip = cart.role === Role.DIP, k = 1 - Math.exp(-(hang ? 9 : 5) * dt);
        this.pitch += ((hang ? (cart.hasCart ? 0.62 : 0.2) : dip ? this.nose : 0) - this.pitch) * k;
        this.bank += ((hang ? Math.sin(this.clock * 5.2) * 0.17 : dip ? this.swung : 0) - this.bank) * k;
        this.rise = 0;
        this.node.setPosition(0, 0, 0);
        Quat.fromEuler(this.rotation, this.pitch * DEG, -this.heading * DEG, this.bank * DEG);
        this.node.setRotation(this.rotation);
        this.roll(0, 0, cart.hasCart ? this.standing : HANG_Y);
        this.kickFeet(1);
    }

    /** 騎在別人頭上：兩腳跨在帽子兩邊晃；over 是整個人往旁邊滾了幾度（駕駛翻車時跟著翻）。 */
    sit(over = 0) {
        const a = over / DEG;
        this.pitch = this.bank = this.rise = this.spin = 0;
        this.tumble.setPosition(WAIST * Math.sin(a), SEAT_Y + WAIST * (1 - Math.cos(a)), 0);
        this.tumble.setRotationFromEuler(0, 0, over);
        this.kickFeet(0.25 + this.sway * 0.9, 0.2);
    }

    /** 飛在空中往前翻幾度。 */
    somersault(deg: number) {
        this.roll(deg, 0, HANG_Y);
    }

    /** 飛在空中轉身幾度。 */
    twist(deg: number) {
        this.node.rotate(Quat.fromEuler(this.rotation, 0, deg, 0));
    }

    /** 踢腳；wide 是兩腳往外張開幾公尺，跨得越開垂得越低。 */
    private kickFeet(k: number, wide = 0) {
        this.feet.forEach((f, i) => {
            const h = this.footHomes[i], a = this.clock * 13 + i * Math.PI;
            f.setPosition(h.x + Math.sign(h.x) * wide, h.y - wide * 0.5 + Math.cos(a) * 0.05 * k, h.z + Math.sin(a) * 0.2 * k);
        });
    }

    /** 頭上的手印與腫包：越敲越大，時間到了慢慢消掉；腫得太大會把帽子頂歪。 */
    private sore(dt: number) {
        const { hurt, healing, slap, lump } = this, k = 1 - Math.exp(-16 * dt);
        this.red += ((hurt ? healing : 0) - this.red) * k;
        const size = this.swell.step(hurt > 2 ? LUMPS[Math.min(LUMPS.length, hurt - 2) - 1] * healing : 0, dt);
        this.crook += ((hurt >= BIG ? this.lumpSide * CROOKED * healing : 0) - this.crook) * (1 - Math.exp(-7 * dt));
        this.dizzy = Math.max(0, this.dizzy - dt);
        this.flash = Math.max(0, this.flash - dt * 2.2);
        if (slap && (slap.active = this.red > 0.03)) {
            this.stick(slap, this.slapHome, this.slapSide, this.red);
            const ink = this.inks[hurt > 1 ? 1 : 0];
            if (ink !== this.ink) slap.getComponent(MeshRenderer)!.setSharedMaterial(this.ink = ink, 0);
        }
        if (lump && (lump.active = size > 0.03)) this.stick(lump, this.lumpHome, this.lumpSide, size);
        if (this.halo) {
            const glow = Math.max(this.glow, this.flash * 0.7) * HALO * this.clear;
            this.halo.active = glow > 0.03;
            this.halo.setScale(glow, glow, glow);
        }
        this.stars.forEach((s, i) => {
            s.active = this.dizzy > 0;
            const a = this.clock * 5 + i * Math.PI * 2 / this.stars.length, k = STAR * Math.min(1, this.dizzy * 4);
            s.setPosition(Math.sin(a) * ORBIT, this.hatHome.y + 0.12, Math.cos(a) * ORBIT);
            s.setScale(k, k, k);
        });
    }

    /** 貼在頭皮上：side 是左邊或右邊，朝外的那一面順著頭的弧度。 */
    private stick(node: Node, home: Readonly<Vec3>, side: number, size: number) {
        node.setPosition(home.x * side, home.y, home.z);
        node.setRotation(Quat.rotationTo(this.rotation, Vec3.UP, this.aim.set(home.x * side, home.y - 0.3, home.z).normalize()));
        node.setScale(size, size, size);
    }

    /** 兩隻手：開車時搭在車緣；在別人頭上時抱帽子、亂揮、抱緊或敲頭。 */
    private gesture(dt: number) {
        const { arms, hands, clock } = this, cart = this.cart?.state;
        if (!arms.length) return;
        const role = cart?.role ?? Role.DRIVE, ride = role === Role.RIDE, wild = ride && this.topmost && this.sway > 0.2;
        this.blow = ride && cart!.swing > 0 ? BLOW : Math.max(0, this.blow - dt);
        let pose = RIM;
        if (ride) pose = cart!.wantBrake ? HUG : wild ? PANIC : this.layer > 0 || this.topmost ? HAT : REST;
        else if (role === Role.FLY || role === Role.HANG && !cart!.hasCart || role === Role.DIP && this.nose >= 0 || cart && (cart.flip > 0 || cart.bounced > 0 && cart.bouncePower >= 0.7)) pose = PANIC;
        else if (role === Role.FOOT) pose = REST;
        else if (this.leaping && role === Role.DRIVE) pose = PANIC;
        hands.forEach((h, i) => {
            const side = i ? 1 : -1, busy = this.blow > 0 && cart!.swingDir === side, to = !busy ? pose : cart!.swing > 0 ? RAISE : SLAP, k = 1 - Math.exp(-to.rate * dt), beat = to === PANIC ? (0.3 + this.sway * 0.5) : 0;
            h.x += (to.x + Math.sin(clock * 15 + i * 2.1) * beat * 0.6 - h.x) * k;
            const balance = this.ball && to === RIM ? side * (0.28 * Math.sin(clock * 5) - this.tilt * 0.035) : 0;
            h.y += (to.y + balance + Math.cos(clock * 17 + i * 1.7) * beat * 0.6 - h.y) * k;
            h.z += (to.z + Math.sin(clock * 13 + i * 2.6) * beat + (role === Role.FOOT ? Math.sin(this.stride + i * Math.PI) * 0.5 : 0) - h.z) * k;
            h.long += (to.long - h.long) * k;
            arms[i].setRotation(Quat.rotationTo(this.rotation, Vec3.UP, this.aim.set(h.x * side, h.y, h.z).normalize()));
            arms[i].setScale(1, h.long, 1);
        });
    }

    /** 以腰為軸轉動；base 是座位（身體底部）離地的高度。 */
    private roll(x: number, z: number, base: number) {
        const a = x / DEG;
        this.tumble.setPosition(0, base + WAIST * (1 - Math.cos(a)), -WAIST * Math.sin(a));
        this.tumble.setRotationFromEuler(x, 0, z);
    }

    private spinWheels(cart: Cart, dt: number) {
        this.wheelTurn -= (cart.vx * Math.sin(this.heading) - cart.vz * Math.cos(this.heading)) * dt / WHEEL_RADIUS * (cart.grounded || cart.flip > 0 ? 1 : 1.15);
        for (const w of this.wheels) w.setRotationFromEuler(this.wheelTurn * DEG, 0, 0);
    }

    private setLamp(on: boolean) {
        if (on === this.lit) return;
        this.lit = on;
        this.brakeLamp.setSharedMaterial(on ? this.lampOn : this.lampOff, 0);
    }

    /** 身體、頭、帽子各自有彈簧：加速後仰、煞車前傾、落地後帽子多晃兩下。 */
    private rider(dt: number) {
        let along = 0, side = 0, panic = false, ready = 0;
        const cart = this.cart?.state;
        if (cart) {
            const ax = (cart.vx - this.lastVelocity.x) / dt, az = (cart.vz - this.lastVelocity.z) / dt, jolt = cart.vy - this.lastVelocity.y;
            this.lastVelocity.set(cart.vx, cart.vy, cart.vz);
            const s = Math.sin(this.heading), c = Math.cos(this.heading);
            along = this.along = math.clamp(ax * s - az * c, -22, 22);
            side = this.side = math.clamp(ax * c + az * s, -22, 22);
            if (Math.abs(jolt) > 0.8) { this.seatDrop.v -= jolt * 0.35; this.hatLift.v += Math.abs(jolt) * 0.42; this.hatRoll.v += jolt * 38; this.hatPitch.v -= jolt * 26; }
            panic = cart.flip > 0 || cart.bounced > 0 || cart.role === Role.HANG || cart.role === Role.FLY || !cart.grounded && cart.mode !== Mode.HOVER;
            ready = cart.reach > 0 || cart.heave > 0 || this.crouch ? 1 : 0; // 準備跳車、上車、拉人、助推：先蹲低往前傾
        }
        const breathe = Math.sin(this.clock * 2.6) * 0.006, own = cart?.role === Role.RIDE ? 0.3 : 1; // 疊在頭上時整個人怎麼歪由 TowerVisual 決定，身體自己只多晃一點
        const seatY = math.clamp(this.seatDrop.step(ready * -0.2, dt), -0.12, 0.12);
        this.seat.setPosition(this.seatHome.x, this.seatHome.y + breathe + seatY, this.seatHome.z);
        this.flat += (this.weight - this.flat) * (1 - Math.exp(-14 * dt));
        this.seat.setScale(1 + this.flat * 0.45, 1 - this.flat, 1 + this.flat * 0.45);
        this.seat.setRotationFromEuler(this.seatPitch.step(along * 0.75 * own - ready * 26, dt), 0, this.seatRoll.step(side * 0.8 * own, dt));

        const look = this.lookYaw();
        this.headYaw += (look - this.headYaw) * (1 - Math.exp(-9 * dt));
        this.head.setRotationFromEuler(this.headPitch.step(along * 0.55, dt), this.headYaw, this.headRoll.step(side * 0.6, dt) + Math.sin(this.clock * 1.7) * 1.2);
        const lift = Math.max(0, this.hatLift.step(0, dt)) + (panic ? 0.05 : 0);
        const off = this.crook / CROOKED, fall = this.lost < 0 ? 0 : (this.lost += dt);
        this.hat.setPosition(this.hatHome.x - off * 0.1, this.hatHome.y + lift + Math.abs(off) * 0.05 - fall * fall * 9, this.hatHome.z + fall * 0.5);
        this.hat.setRotationFromEuler(this.hatTilt.x + this.hatPitch.step(along * 0.45, dt) + fall * 260, this.hatTilt.y, this.hatTilt.z + this.hatRoll.step(side * 0.6, dt) + this.crook + fall * 140);
        const blink = this.clock % 3.4 > 3.27;
        this.eyes.setScale(1, panic ? 1.35 : blink ? 0.12 : 1, panic ? 1.2 : 1);
        if (this.scarf) this.scarf.setRotationFromEuler(Math.sin(this.clock * 3.1) * 5, Math.sin(this.clock * 2.3) * 9, 0);
    }

    /** 頭要轉幾度（相對車身）。玩家看鏡頭方向，停著的車看著來車。 */
    private lookYaw() {
        let world: number;
        if (this.cart) world = this.cart.state.look;
        else {
            Vec3.subtract(this.at, this.lookAt.worldPosition, this.node.worldPosition);
            world = Math.atan2(this.at.x, -this.at.z);
        }
        let d = world - this.heading;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        return -math.clamp(d * DEG, -75, 75);
    }

    private measure() {
        this.wheels.forEach((w, i) => {
            const p = w.worldPosition, y = groundBelow(p.x, p.y + 0.2, p.z, 20);
            this.wheelGap[i] = y === null ? Infinity : p.y - WHEEL_RADIUS - y;
        });
    }
}
