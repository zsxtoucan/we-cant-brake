import { _decorator, Camera, Collider, Component, EventKeyboard, EventMouse, game, geometry, input, Input, KeyCode, math, MeshRenderer, PhysicsSystem, sys, Vec3 } from 'cc';
import { CartController, Seat, SOLID } from './CartController';
import { offFocusLost, onFocusLost } from './FocusLost';
import { platform } from './Platform';
const { ccclass, property } = _decorator;

const noMenu = (e: Event) => e.preventDefault();
/** 俯角的範圍（度） */
const TILT_MIN = 4, TILT_MAX = 58;
/** 手指滑過整個畫面高度時轉幾度：左右、上下 */
const SWIPE_TURN = 200, SWIPE_TILT = 110;
/** 偏離道路方向幾度以上，才需要回正 */
const ASKEW = 25;
/** 鏡頭被擋住、整個拉到角色身邊時抬高幾公尺 */
const LIFT = 2;
/** 鏡頭離場邊的牆至少幾公尺；比柱子和路牌更靠內側，它們才不會擋在正前方 */
const CLEAR = 1.2;

/** 那一點看得到東西嗎。不讓車子飛出去的牆比欄杆高很多，上半截是看不見的。 */
function visible(collider: Collider, y: number) {
    const bounds = collider.getComponent(MeshRenderer)?.model?.worldBounds;
    return !!bounds && y < bounds.center.y + bounds.halfExtents.y + 0.1;
}

/**
 * 獨立第三人稱鏡頭：滑鼠或 Q／E 轉向，不跟著車頭轉，翻車時地平線也不動。
 * 點一下畫面會鎖定滑鼠（Esc 放開）；不鎖定時可用滑鼠中鍵拖曳。觸控由 TouchPad 呼叫 swipe。
 */
@ccclass('ChaseCamera')
export class ChaseCamera extends Component {
    @property(CartController)
    cart: CartController = null!;
    @property({ tooltip: '跟拍距離 m' })
    distance = 7.2;
    @property({ tooltip: '預設俯角（度）' })
    pitch = 17;
    @property({ tooltip: '停車時的垂直 FOV' })
    fov = 62;
    @property({ tooltip: '滿速時增加的 FOV' })
    speedFov = 10;
    @property({ tooltip: '注視點在車前方幾公尺' })
    lead = 2.2;
    @property({ tooltip: '注視點高度 m' })
    lookHeight = 1.7;
    @property({ tooltip: '滑鼠靈敏度（度／像素）' })
    sensitivity = 0.16;

    @property({ tooltip: '斷口的 Z 座標；接近時鏡頭抬高、看遠一點，才看得到斷口與另一條路' })
    pitZ = -35.5;
    @property({ tooltip: '接近斷口時抬高幾公尺' })
    pitRise = 1.9;

    /** 合車或分割畫面時由外部加的退後距離與視野 */
    extraDistance = 0;
    extraFov = 0;
    /** 救援時由外部抬高幾公尺，才看得到掛在崖邊下面的人 */
    extraRise = 0;
    /** 鎖定機位，做光影對照用 */
    frozen = false;
    /** 開著選單：點畫面是在按選單，不接管滑鼠 */
    hold = false;
    yaw = 0;
    private tilt = 0;
    private boost = 0;
    private reach = 0;
    private rise = 0;
    /** 鏡頭離角色的距離是原本的幾成，被東西擋住時會變小 */
    private room = 1;
    private recenter = false;
    private dragging = false;
    private refused = false;
    private readonly keys = new Set<KeyCode>();
    private readonly focus = new Vec3();
    private readonly eye = new Vec3();
    private readonly aim = new Vec3();
    private readonly over = new Vec3();
    private readonly ray = new geometry.Ray();
    private camera: Camera = null!;
    private seenRespawn = -1;

    onLoad() {
        this.camera = this.getComponent(Camera)!;
        this.tilt = this.pitch;
        this.reach = this.distance;
    }

    onEnable() {
        input.on(Input.EventType.KEY_DOWN, this.down, this);
        input.on(Input.EventType.KEY_UP, this.up, this);
        input.on(Input.EventType.MOUSE_DOWN, this.press, this);
        input.on(Input.EventType.MOUSE_UP, this.release, this);
        input.on(Input.EventType.MOUSE_MOVE, this.move, this);
        onFocusLost(this.letGo, this);
        if (sys.isBrowser) game.canvas!.addEventListener('contextmenu', noMenu); // 右鍵要拿來撥人
    }

    onDisable() {
        input.off(Input.EventType.KEY_DOWN, this.down, this);
        input.off(Input.EventType.KEY_UP, this.up, this);
        input.off(Input.EventType.MOUSE_DOWN, this.press, this);
        input.off(Input.EventType.MOUSE_UP, this.release, this);
        input.off(Input.EventType.MOUSE_MOVE, this.move, this);
        offFocusLost(this.letGo, this);
        this.letGo();
        if (sys.isBrowser) game.canvas!.removeEventListener('contextmenu', noMenu);
        this.freeMouse();
    }

    private letGo() {
        this.keys.clear();
        this.dragging = false;
    }

    /** P2 沒有滑鼠：J／L 左右、I／K 上下、O 回正，與網頁原型相同。 */
    private get second() {
        return this.cart.seat === Seat.P2;
    }

    /** 別台電腦開的車：這裡的滑鼠與按鍵都不會轉到它的鏡頭。 */
    private get remote() {
        return this.cart.seat === Seat.NONE;
    }

    /** 改成跟著另一台車。 */
    follow(cart: CartController) {
        this.cart = cart;
        this.seenRespawn = -1;
    }

    /** 滑鼠已經在控制鏡頭（或這個平台鎖不了），左右鍵可以拿來撥人；否則第一下點擊只用來鎖定滑鼠。 */
    get mouseReady() {
        return this.locked || this.refused || !sys.isBrowser;
    }

    /** 滑鼠還沒交給鏡頭，要提醒玩家點一下畫面。 */
    get mouseFree() {
        return !platform.touch && !this.mouseReady;
    }

    /** 鏡頭轉到旁邊去了，看不到前面的路。 */
    get askew() {
        return Math.abs(this.offset) > ASKEW;
    }

    /** 偏離道路方向幾度，-180～180。 */
    private get offset() {
        return ((this.yaw + 180) % 360 + 360) % 360 - 180;
    }

    /** 手指在畫面上滑動：往右滑看右邊、往上滑看上面。距離以畫面高度為 1。 */
    swipe(x: number, y: number) {
        this.recenter = false;
        this.yaw += x * SWIPE_TURN;
        this.tilt = math.clamp(this.tilt - y * SWIPE_TILT, TILT_MIN, TILT_MAX);
    }

    /** 平滑回到道路前進方向。 */
    center() {
        this.recenter = true;
    }

    private get locked() {
        return sys.isBrowser && document.pointerLockElement === game.canvas;
    }

    /** 接管滑鼠。瀏覽器只接受剛點過畫面的請求；clicked 時還被拒絕，就改用中鍵或 Q／E，左右鍵直接撥人。 */
    grabMouse(clicked = false) {
        if (!sys.isBrowser || this.locked || platform.touch) return;
        if (!game.canvas!.requestPointerLock) { this.refused = true; return; } // iPad 接滑鼠時沒有這個功能
        const asked = game.canvas!.requestPointerLock() as unknown as Promise<void> | undefined;
        asked?.then?.(() => { this.refused = false; }, () => { this.refused = clicked; });
    }

    /** 把滑鼠還給玩家點選單。 */
    freeMouse() {
        if (this.locked) document.exitPointerLock();
    }

    private down(e: EventKeyboard) {
        this.keys.add(e.keyCode);
        if (e.keyCode === (this.second ? KeyCode.KEY_O : KeyCode.KEY_C) && !this.remote && !this.hold) this.center();
    }

    private up(e: EventKeyboard) {
        this.keys.delete(e.keyCode);
    }

    private press(e: EventMouse) {
        if (this.second || this.remote || this.hold) return;
        if (e.getButton() === EventMouse.BUTTON_MIDDLE) this.dragging = true;
        else this.grabMouse(true);
    }

    private release() {
        this.dragging = false;
    }

    private move(e: EventMouse) {
        if (this.second || this.remote || !this.locked && !this.dragging) return;
        this.recenter = false;
        this.yaw += e.getDeltaX() * this.sensitivity;
        this.tilt = math.clamp(this.tilt - e.getDeltaY() * this.sensitivity * 0.8, TILT_MIN, TILT_MAX);
    }

    /** 由 MineStage 在車身外觀更新之後呼叫。 */
    present(dt: number) {
        if (this.frozen) return;
        dt = math.clamp(dt, 0.001, 0.05);
        const cart = this.cart.state, p = this.cart.node.worldPosition, k = 1 - Math.exp(-16 * dt);
        if (this.seenRespawn !== cart.respawns) {
            this.seenRespawn = cart.respawns;
            this.yaw = 0;
            this.tilt = this.pitch;
            this.focus.set(p);
        }
        const held = (k: KeyCode) => (this.keys.has(k) && !this.remote && !this.hold ? 1 : 0);
        this.yaw += (this.second ? held(KeyCode.KEY_L) - held(KeyCode.KEY_J) : held(KeyCode.KEY_E) - held(KeyCode.KEY_Q)) * 123 * dt;
        if (this.second) this.tilt = math.clamp(this.tilt + (held(KeyCode.KEY_K) - held(KeyCode.KEY_I)) * 60 * dt, TILT_MIN, TILT_MAX);
        if (this.recenter) { // 平滑回到道路前進方向（-Z）
            this.yaw = this.offset;
            const back = 1 - Math.exp(-7 * dt);
            this.yaw -= this.yaw * back;
            this.tilt += (this.pitch - this.tilt) * back;
            if (Math.abs(this.yaw) < 0.2) { this.yaw = 0; this.recenter = false; }
        }
        // 水平緊跟；高度只跟一半的速度，騰空時才看得出離地
        this.focus.x += (p.x - this.focus.x) * k;
        this.focus.z += (p.z - this.focus.z) * k;
        this.focus.y += (p.y - this.focus.y) * (1 - Math.exp(-(cart.grounded ? 9 : 3) * dt));
        this.boost += (math.clamp((cart.speed - 6) / 6.9, 0, 1) - this.boost) * (1 - Math.exp(-5 * dt));
        this.camera.fov = this.fov + this.boost * this.speedFov + this.extraFov;
        this.reach += (this.distance + this.extraDistance - this.reach) * (1 - Math.exp(-4 * dt));

        this.rise += (this.extraRise - this.rise) * (1 - Math.exp(-4 * dt));

        const yaw = this.yaw * Math.PI / 180, tilt = this.tilt * Math.PI / 180, fx = Math.sin(yaw), fz = -Math.cos(yaw), f = this.focus;
        const near = math.clamp01(1 - Math.abs(f.z - this.pitZ - 6) / 15), pit = near * near * (3 - 2 * near), lead = this.lead + pit * 2.6;
        this.aim.set(f.x + fx * lead, f.y + this.lookHeight - pit * 0.5 - this.rise * 0.45, f.z + fz * lead);
        this.eye.set(f.x - fx * this.reach * Math.cos(tilt), f.y + 1.35 + this.reach * Math.sin(tilt) + pit * this.pitRise + this.rise, f.z - fz * this.reach * Math.cos(tilt));
        this.avoidWalls(dt);
        this.node.setWorldPosition(this.eye);
        this.node.lookAt(this.aim);
    }

    /** 從頭頂往鏡頭看過去，路上碰到的東西。從頭頂高度起算，貼在車尾的木箱才不會把鏡頭逼到臉上。 */
    private between(from: Vec3) {
        const d = Vec3.subtract(this.ray.d, this.eye, from), length = d.length(), physics = PhysicsSystem.instance;
        d.multiplyScalar(1 / length);
        return physics.raycast(this.ray, SOLID, length + 0.3, false) ? physics.raycastResults : [];
    }

    /**
     * 不讓鏡頭跑到場外或被東西擋住。碰到欄杆上方看不見的牆就沿著牆滑，外面緊貼著水晶和岩石；
     * 被柱子或木箱擋住就拉近，擋住的瞬間馬上拉，之後慢慢退回去。離角色越近就抬得越高、越往角色看，
     * 整個畫面才不會都是帽子，自己的車也不會掉到畫面外。
     */
    private avoidWalls(dt: number) {
        const f = this.focus, { eye, aim, over } = this, from = this.ray.o.set(f.x, f.y + 2, f.z), full = Vec3.distance(from, eye);
        for (const { collider, hitPoint, hitNormal } of this.between(from)) {
            const out = visible(collider, hitPoint.y) ? 0 : CLEAR - Vec3.dot(Vec3.subtract(over, eye, hitPoint), hitNormal);
            if (out > 0) Vec3.scaleAndAdd(eye, eye, hitNormal, out);
        }
        const length = Vec3.distance(from, eye);
        let room = 1;
        for (const { collider, hitPoint, distance } of this.between(from)) if (visible(collider, hitPoint.y)) room = Math.min(room, Math.max(1.5, distance - 0.3) / length);
        this.room = room < this.room ? room : this.room + (room - this.room) * (1 - Math.exp(-6 * dt));
        Vec3.scaleAndAdd(eye, from, this.ray.d, length * this.room);
        const close = 1 - length * this.room / full;
        eye.y += LIFT * close;
        Vec3.lerp(aim, aim, f, close * 0.45);
    }
}
