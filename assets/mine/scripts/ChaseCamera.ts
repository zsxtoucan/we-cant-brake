import { _decorator, Camera, Collider, Component, EventKeyboard, EventMouse, game, geometry, input, Input, KeyCode, math, MeshRenderer, PhysicsSystem, sys, Vec3 } from 'cc';
import { CartController, Seat, SOLID } from './CartController';
import { offFocusLost, onFocusLost } from './FocusLost';
import { home } from './Home';
import { platform } from './Platform';
import { Role, wrap } from './sim/Cart';
import { Course, Prop } from './sim/Course';
import { Spot } from './sim/Path';
import { haste, rush } from './sim/Tuning';
const { ccclass, property } = _decorator;

/** 長路線：碰撞與路線中心，以及某個里程兩側最外面的邊緣（離中心線幾公尺）。 */
export interface Trail { course: Course; outer(s: number): [number, number] }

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
/** 鏡頭看的是前面幾公尺的路：停著時、時速每 1 m/s 再加多少。先轉進彎裡，才看得到彎道後面 */
const PEEK = 3, PEEK_SPEED = 0.55;
/** 開車時鏡頭跟在車頭後面：多快跟上、每秒最多幾度；前面的路彎多少度就先轉過去幾成、最多幾度；被撞飛、翻車時跟得多慢，畫面才不會亂甩 */
const CHASE = 4.5, CHASE_MOST = 170, PEEK_SHARE = 0.6, PEEK_MOST = 25, CHASE_WILD = 0.8;
/** 使用者在系統設定裡關掉了動態效果：鏡頭不抖 */
const CALM = sys.isBrowser && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** 不會擋住鏡頭的東西：看不見的牆，以及比視線低的反彈水晶 */
const UNSEEN = 1 << Prop.WALL | 1 << Prop.SPRING;
/** 開得越快鏡頭壓得越低、晃得越厲害：極速時低幾公尺；快到自己的動力上限時再低幾公尺、最多晃幾公尺 */
const SINK = 0.3, SINK_OVER = 0.3, SHAKE = 0.09;
/** 突然加速時車子往前衝、鏡頭來不及跟，急煞時整台車撲過來：和鏡頭速度差 1 m/s 時差幾公尺、最多差幾公尺、鏡頭多快跟上 */
const LAG = 0.4, LAG_MOST = 1.6, LAG_RATE = 1.8;
/** 吊在橋下的時候，鏡頭至少比橋面低幾公尺 */
const BELOW = 1.5;
const DEG = 180 / Math.PI;

/** 那一點看得到東西嗎。不讓車子飛出去的牆比欄杆高很多，上半截是看不見的。 */
function visible(collider: Collider, y: number) {
    const bounds = collider.getComponent(MeshRenderer)?.model?.worldBounds;
    return !!bounds && y < bounds.center.y + bounds.halfExtents.y + 0.1;
}

/**
 * 獨立第三人稱鏡頭：開車時跟在車頭後面，徒步、掛著時面向道路，翻車時地平線也不動。滑鼠或 Q／F（光影測試場是 Q／E）轉過去看，不會影響車子往哪裡開。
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
    @property({ tooltip: '極速時增加的 FOV；超載、尾流、下坡更快時最多再加七成' })
    speedFov = 15;
    @property({ tooltip: '注視點在車前方幾公尺' })
    lead = 2.2;
    @property({ tooltip: '注視點高度 m' })
    lookHeight = 1.7;
    @property({ tooltip: '滑鼠靈敏度（度／像素）' })
    sensitivity = 0.16;

    @property({ tooltip: '光影測試場斷口的 Z 座標；接近時鏡頭抬高、看遠一點，才看得到斷口與另一條路' })
    pitZ = -35.5;
    @property({ tooltip: '接近斷口時抬高幾公尺' })
    pitRise = 1.9;

    /** 合車或分割畫面時由外部加的退後距離與視野 */
    extraDistance = 0;
    extraFov = 0;
    /** 救援時由外部抬高幾公尺，才看得到掛在崖邊下面的人 */
    extraRise = 0;
    /** 頭上疊著人時由外部把注視點抬高幾公尺，整疊人才不會跑出畫面上緣 */
    extraLook = 0;
    /** 吊在橋下時由外部指定橋面的高度，鏡頭跟到橋板底下；平常是 null */
    roof: number | null = null;
    /** 長路線由外部指定：前方斷口有多近 0～1 */
    pit = 0;
    /** 長路線：鏡頭跟著路轉彎、上下坡，也不跑出路的兩側。沒有指定時路固定朝 -Z，靠場景的碰撞體擋住鏡頭 */
    trail: Trail | null = null;
    /** 鎖定機位，做光影對照用 */
    frozen = false;
    /** 開著選單：點畫面是在按選單，不接管滑鼠 */
    hold = false;
    yaw = 0;
    private tilt = 0;
    private boost = 0;
    /** 鏡頭跟著的車速、晃動的時鐘與幅度 */
    private pace = 0;
    private clock = 0;
    private shake = 0;
    private reach = 0;
    private rise = 0;
    private gaze = 0;
    /** 鏡頭不去轉它時朝哪裡（度）、坡度、斷口有多近、為了留在路上往旁邊移了幾公尺；都慢慢跟上 */
    private base = 0;
    private slope = 0;
    private nearPit = 0;
    private shift = 0;
    /** 鏡頭離角色的距離是原本的幾成，被東西擋住時會變小 */
    private room = 1;
    private recenter = false;
    private dragging = false;
    private refused = false;
    private readonly keys = new Set<KeyCode>();
    /** 以下的位置都是規則的座標，只有最後擺鏡頭時才換成畫面的座標 */
    private readonly here = new Vec3();
    private readonly focus = new Vec3();
    private readonly eye = new Vec3();
    private readonly aim = new Vec3();
    private readonly over = new Vec3();
    private readonly ray = new geometry.Ray();
    private readonly spot = new Spot();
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
        if (sys.isBrowser) game.canvas!.addEventListener('contextmenu', noMenu); // 右鍵要拿來丟鉤子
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

    /** 滑鼠已經在控制鏡頭（或這個平台鎖不了），左右鍵可以拿來丟鉤子；否則第一下點擊只用來鎖定滑鼠。 */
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

    /** 玩家把鏡頭轉開了幾度，-180～180。 */
    private get offset() {
        return wrap((this.yaw - this.base) / DEG) * DEG;
    }

    /** 手指在畫面上滑動：往右滑看右邊、往上滑看上面。距離以畫面高度為 1。 */
    swipe(x: number, y: number) {
        this.recenter = false;
        this.yaw += x * SWIPE_TURN;
        this.tilt = math.clamp(this.tilt - y * SWIPE_TILT, TILT_MIN, TILT_MAX);
    }

    /** 平滑回到正前方。 */
    center() {
        this.recenter = true;
    }

    private get locked() {
        return sys.isBrowser && document.pointerLockElement === game.canvas;
    }

    /** 接管滑鼠。瀏覽器只接受剛點過畫面的請求；clicked 時還被拒絕，就改用中鍵或 Q／F，左右鍵直接丟鉤子。 */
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
        const cart = this.cart.state, at0 = this.cart.node.worldPosition, p = this.here.set(at0.x + home.x, at0.y, at0.z + home.z), k = 1 - Math.exp(-16 * dt), path = this.trail?.course.path, at = path?.at(cart.at + PEEK + cart.speed * PEEK_SPEED, this.spot), ahead = at ? at.yaw * DEG : 0, fresh = this.seenRespawn !== cart.respawns;
        const road = path ? path.at(cart.at, this.spot).yaw * DEG : 0, driving = this.cart.managed && (cart.role === Role.DRIVE || cart.role === Role.RIDE), wild = cart.bounced > 0 || cart.flip > 0;
        const front = driving ? cart.heading * DEG + math.clamp(wrap((ahead - road) / DEG) * DEG * PEEK_SHARE, -PEEK_MOST, PEEK_MOST) * Math.max(0, Math.cos(cart.heading - road / DEG)) : ahead;
        if (fresh) {
            this.seenRespawn = cart.respawns;
            this.yaw = this.base = front;
            this.tilt = this.pitch;
            this.focus.set(p);
            this.shift = 0;
            this.pace = cart.speed;
        }
        const turn = math.clamp(wrap((front - this.base) / DEG) * DEG * (1 - Math.exp(-(!driving ? 6 : wild ? CHASE_WILD : CHASE) * dt)), -CHASE_MOST * dt, CHASE_MOST * dt); // 車頭轉多少，鏡頭就跟著轉多少；玩家自己轉的角度不變
        this.base += turn;
        this.yaw += turn;
        this.slope += ((path ? path.at(cart.at, this.spot).grade : 0) - this.slope) * (fresh ? 1 : 1 - Math.exp(-6 * dt));
        const held = (k: KeyCode) => (this.keys.has(k) && !this.remote && !this.hold ? 1 : 0);
        this.yaw += (this.second ? held(KeyCode.KEY_L) - held(KeyCode.KEY_J) : held(this.cart.managed ? KeyCode.KEY_F : KeyCode.KEY_E) - held(KeyCode.KEY_Q)) * 123 * dt; // 遊戲裡 E 是超載，改用 Q／F
        if (this.second) this.tilt = math.clamp(this.tilt + (held(KeyCode.KEY_K) - held(KeyCode.KEY_I)) * 60 * dt, TILT_MIN, TILT_MAX);
        if (this.recenter) { // 平滑回到正前方
            const off = this.offset, back = 1 - Math.exp(-7 * dt);
            this.yaw = this.base + off * (1 - back);
            this.tilt += (this.pitch - this.tilt) * back;
            if (Math.abs(off) < 0.2) this.recenter = false;
        }
        // 水平緊跟；高度只跟一半的速度，騰空時才看得出離地
        this.focus.x += (p.x - this.focus.x) * k;
        this.focus.z += (p.z - this.focus.z) * k;
        this.focus.y += (p.y - this.focus.y) * (1 - Math.exp(-(cart.grounded ? 9 : 3) * dt));
        const fast = haste(cart.speed), over = rush(cart.speed);
        this.boost += (fast + over * 0.7 - this.boost) * (1 - Math.exp(-5 * dt));
        this.pace += (cart.speed - this.pace) * (1 - Math.exp(-LAG_RATE * dt));
        this.clock += dt;
        this.shake += ((cart.grounded && cart.flip <= 0 ? fast ** 4 * 0.3 + over * 0.7 : 0) - this.shake) * (1 - Math.exp(-6 * dt));
        this.camera.fov = this.fov + this.boost * this.speedFov + this.extraFov;
        this.reach += (this.distance + this.extraDistance + math.clamp((cart.speed - this.pace) * LAG, -LAG_MOST * 0.6, LAG_MOST) - this.reach) * (1 - Math.exp(-4 * dt));

        this.rise += (this.extraRise - this.rise) * (1 - Math.exp(-4 * dt));
        this.gaze += (this.extraLook - this.gaze) * (1 - Math.exp(-4 * dt));

        const yaw = this.yaw / DEG, tilt = this.tilt / DEG, fx = Math.sin(yaw), fz = -Math.cos(yaw), f = this.focus;
        this.nearPit += (this.pit - this.nearPit) * (1 - Math.exp(-5 * dt));
        const near = path ? this.nearPit : math.clamp01(1 - Math.abs(f.z - this.pitZ - 6) / 15), pit = near * near * (3 - 2 * near), lead = this.lead + pit * 2.6, back = this.reach * Math.cos(tilt), climb = this.slope * Math.cos((this.yaw - road) / DEG);
        this.aim.set(f.x + fx * lead, f.y + this.lookHeight - pit * 0.5 - this.rise * 0.45 + this.gaze + climb * lead, f.z + fz * lead);
        this.eye.set(f.x - fx * back, f.y + 1.35 + this.reach * Math.sin(tilt) + pit * this.pitRise + this.rise - climb * back - (Math.min(1, this.boost) * SINK + math.clamp01((this.boost - 1) / 0.7) * SINK_OVER) * (1 - pit), f.z - fz * back);
        const under = this.roof === null ? 0 : math.clamp01((this.roof - f.y - 0.5) / 1.3);
        if (under) this.eye.y += (Math.min(this.eye.y, this.roof! - BELOW) - this.eye.y) * under;
        else if (this.trail) this.stayInside(this.trail, cart.at, dt);
        else this.avoidWalls(dt);
        const t = this.clock, j = CALM ? 0 : this.shake * SHAKE, sway = (Math.sin(t * 41) + Math.sin(t * 67 + 1)) * 0.5 * j; // 車輪壓過鐵軌的抖動，只動鏡頭、不動看的地方
        this.node.setWorldPosition(this.eye.x - home.x - fz * sway, this.eye.y + (Math.sin(t * 53 + 2) + Math.sin(t * 89)) * 0.5 * j, this.eye.z - home.z + fx * sway);
        this.node.lookAt(this.aim.subtract3f(home.x, 0, home.z));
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
        const f = this.focus, { eye, over } = this, from = this.ray.o.set(f.x, f.y + 2, f.z), full = Vec3.distance(from, eye);
        for (const { collider, hitPoint, hitNormal } of this.between(from)) {
            const out = visible(collider, hitPoint.y) ? 0 : CLEAR - Vec3.dot(Vec3.subtract(over, eye, hitPoint), hitNormal);
            if (out > 0) Vec3.scaleAndAdd(eye, eye, hitNormal, out);
        }
        const length = Vec3.distance(from, eye);
        let room = 1;
        for (const { collider, hitPoint, distance } of this.between(from)) if (visible(collider, hitPoint.y)) room = Math.min(room, Math.max(1.5, distance - 0.3) / length);
        this.pull(dt, room, length, full);
    }

    /** 長路線版的 avoidWalls：路的兩側外面就是岩壁，鏡頭留在路面上方；被木箱或岩柱擋住就拉近。 */
    private stayInside({ course, outer }: Trail, near: number, dt: number) {
        const { path } = course, f = this.focus, { eye } = this, from = this.ray.o.set(f.x, f.y + 2, f.z), full = Vec3.distance(from, eye), mine = path.find(f.x, f.z, near, this.spot).d, at = path.find(eye.x, eye.z, near, this.spot), [l, r] = outer(at.s);
        this.shift += (math.clamp(at.d, Math.min(l + CLEAR, mine), Math.max(r - CLEAR, mine)) - at.d - this.shift) * (1 - Math.exp(-9 * dt)); // 自己已經在路外面（掛在崖邊）時，鏡頭可以跟到那裡
        eye.x += at.rx * this.shift;
        eye.z += at.rz * this.shift;
        const d = Vec3.subtract(this.ray.d, eye, from), length = d.length();
        d.multiplyScalar(1 / length);
        const hit = course.cast(from.x, from.y, from.z, d.x, d.y, d.z, length + 0.3, near, UNSEEN);
        this.pull(dt, hit < 0 ? 1 : Math.max(1.5, hit - 0.3) / length, length, full);
    }

    /** 把鏡頭拉到原本距離的 room 倍。ray 是從頭頂往鏡頭的方向，length 是現在的距離、full 是沒有東西擋住時的距離。 */
    private pull(dt: number, room: number, length: number, full: number) {
        const { eye, aim } = this;
        this.room = room < this.room ? room : this.room + (room - this.room) * (1 - Math.exp(-6 * dt));
        Vec3.scaleAndAdd(eye, this.ray.o, this.ray.d, length * this.room);
        const close = 1 - length * this.room / full;
        eye.y += LIFT * close;
        Vec3.lerp(aim, aim, this.focus, close * 0.45);
    }
}
