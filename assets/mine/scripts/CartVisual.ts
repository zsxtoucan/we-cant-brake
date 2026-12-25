import { _decorator, Component, Material, math, MeshRenderer, Node, Quat, Vec3 } from 'cc';
import { CartController, groundBelow } from './CartController';
import { Cart, Mode, Role } from './sim/Cart';
import { TUNE } from './sim/Tuning';
const { ccclass, property } = _decorator;

const WHEEL_X = 0.88, WHEEL_Z = 0.74, WHEEL_RADIUS = 0.38, STAND = 0.25, WAIST = 0.45, DEG = 180 / Math.PI;
/** 翻滾軸心離地多高；轉彎時車身往外側歪幾度（每 m/s² 的側向加速度、最多）；快側翻時內側輪抬到幾度 */
const PIVOT = 0.8, ROLL = 0.22, ROLL_MOST = 2.6, LIFT = 21;
/** 身體底部離地高度：坐在車裡或車尾、沒有車而被繩子吊著 */
export const SEAT_Y = 0.8, HANG_Y = 0.45;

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

    /** 四個輪子最低點離正下方地面的距離；沒有地面時是 Infinity。光影測試場驗收用。 */
    readonly wheelGap = [0, 0, 0, 0];
    /** 車頭朝向（弧度，0 = -Z，順時針為正）；搭別人車時跟著對方 */
    heading = 0;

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
    private outward = 1;
    private rolling = false;
    private wheelTurn = 0;
    private clock = 0;
    private seenRespawn = 0;
    private lit = false;
    /** 拉著隊友、被往旁邊拖：車身歪過去幾度 */
    private drag = 0;

    start() {
        this.hatHome.set(this.hat.position);
        this.hatTilt.set(this.hat.eulerAngles);
        this.seatHome.set(this.seat.position);
        if (!this.cart) this.heading = -this.node.eulerAngles.y / DEG;
        this.wheels.forEach((w) => this.homes.push(w.position.clone()));
        this.feet.forEach((f) => this.footHomes.push(f.position.clone()));
    }

    /** 由 MineStage 在物理步進之後、繪製之前呼叫。 */
    present(dt: number) {
        dt = math.clamp(dt, 0.001, 0.05);
        this.clock += dt;
        const cart = this.cart?.state;
        if (cart) {
            if (!this.cart!.managed) cart.steer(dt); // 沒有裁判的場景，車頭由這裡轉
            if (this.seenRespawn !== cart.respawns) { this.seenRespawn = cart.respawns; this.pitch = this.bank = this.rise = this.tilt = 0; this.lastVelocity.set(Vec3.ZERO); }
            if (this.shell) {
                this.shell.active = cart.hasCart;
                for (const f of this.feet) f.active = !cart.hasCart;
            }
            if (cart.role !== Role.RIDE) this.heading = cart.heading; // 搭車時的位置與朝向由 RescueVisual 擺
            if (cart.role === Role.DRIVE) { this.align(cart, dt); this.spinWheels(cart, dt); }
            else if (cart.role === Role.FOOT) this.run(cart, dt);
            else if (cart.role !== Role.RIDE) this.dangle(cart, dt);
            this.setLamp(cart.role === Role.DRIVE && (cart.braking || cart.flip > 0));
        }
        this.rider(dt);
        if (!this.cart?.managed) this.measure();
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
        const a = Math.abs(this.tilt) / DEG, out = Math.sign(this.tilt) * (1 - u), shake = cart.surge > 0 ? 1.5 : cart.turbo ? 0.4 + cart.heat * 0.7 : 0;
        const x = -out * (WHEEL_X * (1 - Math.cos(a)) + PIVOT * Math.sin(a)), up = (WHEEL_X * Math.sin(a) - PIVOT * (1 - Math.cos(a))) * (1 - u) + Math.abs(Math.sin(this.clock * 61)) * 0.022 * shake;
        // 被撞飛：先往飛出去的方向側傾；撞得夠重就原地轉一圈，被撥開只甩一下車尾
        let spin = 0, lean = 0, nose = 0;
        if (cart.bounced > 0) {
            const t = 1 - cart.bounced / cart.bounceTime, side = cart.bounceX * c + cart.bounceZ * s, front = cart.bounceX * s - cart.bounceZ * c, wave = Math.sin(Math.PI * t);
            lean = -side * 30 * wave;
            nose = front * 16 * wave;
            spin = cart.bouncePower >= 0.7 ? -360 * (1 - (1 - t) ** 2) : -side * 32 * wave;
        }
        this.drag += ((cart.braced ? math.clamp(cart.vx * c + cart.vz * s, -3, 3) * -4 : 0) - this.drag) * (1 - Math.exp(-14 * dt));
        lean += this.drag;
        this.tumble.setPosition(x, PIVOT + up + 1.78 * Math.sin(Math.PI * u) + Math.abs(lean) * 0.008, 0);
        this.tumble.setRotationFromEuler(nose, spin, lean + this.tilt + this.outward * (360 - LIFT) * u + Math.sin(this.clock * 47) * 0.8 * shake);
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
        const hang = cart.role === Role.HANG, k = 1 - Math.exp(-(hang ? 9 : 5) * dt);
        this.pitch += ((hang ? (cart.hasCart ? 0.62 : 0.2) : 0) - this.pitch) * k;
        this.bank += ((hang ? Math.sin(this.clock * 5.2) * 0.17 : 0) - this.bank) * k;
        this.rise = 0;
        this.node.setPosition(0, 0, 0);
        Quat.fromEuler(this.rotation, this.pitch * DEG, -this.heading * DEG, this.bank * DEG);
        this.node.setRotation(this.rotation);
        this.roll(0, 0, cart.hasCart ? SEAT_Y : HANG_Y);
        this.kickFeet(1);
    }

    /** 坐在別人車上：身體在座位高度，兩腳在車尾晃。 */
    sit() {
        this.pitch = this.bank = this.rise = 0;
        this.roll(0, 0, SEAT_Y);
        this.kickFeet(0.35 + Math.min(0.5, (this.cart?.state.speed ?? 0) * 0.04));
    }

    private kickFeet(k: number) {
        this.feet.forEach((f, i) => {
            const h = this.footHomes[i], a = this.clock * 13 + i * Math.PI;
            f.setPosition(h.x, h.y + Math.cos(a) * 0.05 * k, h.z + Math.sin(a) * 0.2 * k);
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
            along = math.clamp(ax * s - az * c, -22, 22);
            side = math.clamp(ax * c + az * s, -22, 22);
            if (Math.abs(jolt) > 0.8) { this.seatDrop.v -= jolt * 0.35; this.hatLift.v += Math.abs(jolt) * 0.42; this.hatRoll.v += jolt * 38; this.hatPitch.v -= jolt * 26; }
            panic = cart.flip > 0 || cart.bounced > 0 || cart.role === Role.HANG || cart.role === Role.FLY || !cart.grounded && cart.mode !== Mode.HOVER;
            ready = cart.reach > 0 || cart.heave > 0 ? 1 : 0; // 準備跳車、上車、拉人、助推：先蹲低往前傾
        }
        const breathe = Math.sin(this.clock * 2.6) * 0.006;
        const seatY = math.clamp(this.seatDrop.step(ready * -0.2, dt), -0.12, 0.12);
        this.seat.setPosition(this.seatHome.x, this.seatHome.y + breathe + seatY, this.seatHome.z);
        this.seat.setRotationFromEuler(this.seatPitch.step(along * 0.75 - ready * 26, dt), 0, this.seatRoll.step(side * 0.8, dt));

        const look = this.lookYaw();
        this.headYaw += (look - this.headYaw) * (1 - Math.exp(-9 * dt));
        this.head.setRotationFromEuler(this.headPitch.step(along * 0.55, dt), this.headYaw, this.headRoll.step(side * 0.6, dt) + Math.sin(this.clock * 1.7) * 1.2);
        const lift = Math.max(0, this.hatLift.step(0, dt)) + (panic ? 0.05 : 0);
        this.hat.setPosition(this.hatHome.x, this.hatHome.y + lift, this.hatHome.z);
        this.hat.setRotationFromEuler(this.hatTilt.x + this.hatPitch.step(along * 0.45, dt), this.hatTilt.y, this.hatTilt.z + this.hatRoll.step(side * 0.6, dt));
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
