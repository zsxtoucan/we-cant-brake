import { _decorator, Component, Enum, ERigidBodyType, EventKeyboard, geometry, input, Input, KeyCode, Node, PhysicsSystem, RigidBody, Vec3 } from 'cc';
import { offFocusLost, onFocusLost } from './FocusLost';
import { platform } from './Platform';
import { Cart, Drive, IDLE, Mode } from './sim/Cart';
import { TUNE } from './sim/Tuning';
const { ccclass, property } = _decorator;

/** 甲板、支架、岩壁等場景碰撞體的額外群組。地面與鏡頭射線只打這一層，不會打到車子自己。 */
export const SOLID = 1 << 2;

const ray = new geometry.Ray();
type Ground = (x: number, y: number, z: number, distance: number, near: number) => number | null;
let ground: Ground | null = null;
/** 換掉量地面的方法：長路線的地面由共用規則計算，場景裡沒有碰撞體。null 是恢復用場景的碰撞體。 */
export function setGround(way: Ground | null) {
    ground = way;
}

/** 往下量地面，命中回傳高度，否則 null。near 是大概的里程，長路線才需要。 */
export function groundBelow(x: number, y: number, z: number, distance: number, near = 0): number | null {
    if (ground) return ground(x, y, z, distance, near);
    geometry.Ray.set(ray, x, y, z, 0, -1, 0);
    const physics = PhysicsSystem.instance;
    return physics.raycastClosest(ray, SOLID, distance, false) ? physics.raycastClosestResult.hitPoint.y : null;
}

/** 誰的按鍵：自己一台電腦時方向鍵與兩邊 Shift 都能用；兩人共用時 P1 用 WASD＋左 Shift、P2 用方向鍵＋右 Shift；NONE 是別台電腦在開。hold 是按著操作機關；超載鍵 P1 可以自己換（platform.turboKey），P2 固定用 /。 */
export enum Seat { SOLO, P1, P2, NONE }
Enum(Seat);
const BINDS = {
    [Seat.SOLO]: { right: [KeyCode.KEY_D, KeyCode.ARROW_RIGHT], left: [KeyCode.KEY_A, KeyCode.ARROW_LEFT], up: [KeyCode.KEY_W, KeyCode.ARROW_UP], down: [KeyCode.KEY_S, KeyCode.ARROW_DOWN], brake: [KeyCode.SHIFT_LEFT, KeyCode.SHIFT_RIGHT], hold: [KeyCode.SPACE] },
    [Seat.P1]: { right: [KeyCode.KEY_D], left: [KeyCode.KEY_A], up: [KeyCode.KEY_W], down: [KeyCode.KEY_S], brake: [KeyCode.SHIFT_LEFT], hold: [KeyCode.SPACE] },
    [Seat.P2]: { right: [KeyCode.ARROW_RIGHT], left: [KeyCode.ARROW_LEFT], up: [KeyCode.ARROW_UP], down: [KeyCode.ARROW_DOWN], brake: [KeyCode.SHIFT_RIGHT], hold: [KeyCode.ENTER, KeyCode.NUM_ENTER] },
    [Seat.NONE]: { right: [], left: [], up: [], down: [], brake: [], hold: [] },
};

export interface BrakeRecord { from: number; to: number; distance: number; time: number; flipped: boolean }

/**
 * 場景裡的一台礦車：讀按鍵，並保存外觀要看的狀態。駕駛規則在 sim/Cart。
 * 有裁判（DuoMatch）時由它換掉 state 並擺放位置；光影測試場沒有裁判，自己用剛體推進。
 */
@ccclass('CartController')
export class CartController extends Component {
    @property({ type: Node, tooltip: '看的方向；徒步與光影測試場的方向也以這個鏡頭為準，開車時 W 是車頭方向' })
    view: Node = null!;
    @property({ type: Seat, tooltip: '使用哪一組按鍵' })
    seat = Seat.SOLO;
    @property({ type: [Vec3], tooltip: '光影測試場的存點，依前進順序；最後一個是終點，在那裡按 R 會回到起點' })
    checkpoints: Vec3[] = [];

    state = new Cart();
    managed = false;
    lastBrake: BrakeRecord | null = null;

    private body: RigidBody | null = null;
    private readonly keys = new Set<KeyCode>();
    private readonly velocity = new Vec3();
    private hover = 0;
    private brakeLog: BrakeRecord | null = null;
    /** 放開過煞車才會開始下一筆紀錄，翻車後還按著不放不會蓋掉剛才那筆 */
    private brakeReady = true;

    onLoad() {
        this.body = this.getComponent(RigidBody);
    }

    onEnable() {
        input.on(Input.EventType.KEY_DOWN, this.down, this);
        input.on(Input.EventType.KEY_UP, this.up, this);
        onFocusLost(this.letGo, this);
    }

    onDisable() {
        input.off(Input.EventType.KEY_DOWN, this.down, this);
        input.off(Input.EventType.KEY_UP, this.up, this);
        offFocusLost(this.letGo, this);
        this.letGo();
    }

    private letGo() {
        this.keys.clear();
    }

    private down(e: EventKeyboard) {
        this.keys.add(e.keyCode);
        if (e.keyCode !== KeyCode.KEY_R || this.managed) return;
        if (this.state.checkpoint === this.checkpoints.length - 1) this.state.checkpoint = 0;
        this.respawn();
    }

    private up(e: EventKeyboard) {
        this.keys.delete(e.keyCode);
    }

    private key(codes: KeyCode[]) {
        return codes.some((c) => this.keys.has(c)) ? 1 : 0;
    }

    /** 現在按著的駕駛鍵；yaw 是鏡頭朝向。 */
    read(): Drive {
        const bind = BINDS[this.seat], f = this.view.forward, turbo = this.seat === Seat.NONE || !this.managed ? [] : [this.seat === Seat.P2 ? KeyCode.SLASH : platform.turboKey]; // 光影測試場的 E 是轉鏡頭
        return { ...IDLE, x: this.key(bind.right) - this.key(bind.left), y: this.key(bind.up) - this.key(bind.down), yaw: Math.atan2(f.x, -f.z), wheel: this.managed, brake: !!this.key(bind.brake), hold: !!this.key(bind.hold), turbo: !!this.key(turbo) };
    }

    // ---------- 沒有裁判時：用剛體推進（光影測試場） ----------

    respawn(at = this.checkpoints[this.state.checkpoint]) {
        this.setHover(0);
        this.node.setWorldPosition(at);
        this.state.respawn(at.x, at.y, at.z);
        this.commit();
        this.brakeLog = null;
    }

    /** 把車定在地面上方指定高度；0 則放回地面並恢復物理。 */
    setHover(height: number) {
        if (!height && !this.hover) return;
        const p = this.node.worldPosition, ground = groundBelow(p.x, p.y + 0.5, p.z, 6), { state } = this;
        if (ground === null) return;
        this.hover = height;
        state.flip = state.vx = state.vy = state.vz = 0;
        this.commit();
        this.body!.type = height ? ERigidBodyType.KINEMATIC : ERigidBodyType.DYNAMIC;
        this.node.setWorldPosition(p.x, ground + height, p.z);
    }

    private commit() {
        const { state } = this;
        this.body!.setLinearVelocity(this.velocity.set(state.vx, state.vy, state.vz));
    }

    update(dt: number) {
        if (this.managed) return;
        const { state, velocity: v } = this, p = this.node.worldPosition;
        state.take(this.read());
        if (this.hover) {
            if (!state.stickX && !state.stickY) { state.mode = Mode.HOVER; state.speed = 0; state.grounded = false; return; }
            this.hover = 0; // 一踩油門就放開，直接落下
            this.body!.type = ERigidBodyType.DYNAMIC;
        }
        this.body!.getLinearVelocity(v);
        Object.assign(state, { x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z });
        state.sense(groundBelow(p.x, p.y + 0.5, p.z, 2.5));
        const step = Math.min(dt, 0.05), { flips } = state;
        this.logBrake(step);
        state.drive(step);
        if (this.brakeLog && state.flips !== flips) this.brakeLog.flipped = true;
        this.commit();
        const next = this.checkpoints[state.checkpoint + 1];
        if (next && state.grounded && p.z <= next.z) state.checkpoint++;
        if (p.y < TUNE.killHeight) this.respawn();
    }

    /** 記錄每次煞車的起始速度、距離與是否翻車。 */
    private logBrake(dt: number) {
        const { speed, flip, grounded, wantBrake } = this.state;
        if (!wantBrake) this.brakeReady = true;
        if (!this.brakeLog) {
            if (wantBrake && this.brakeReady && grounded && speed > 1 && flip === 0) {
                this.brakeLog = { from: speed, to: 0, distance: 0, time: 0, flipped: false };
                this.brakeReady = false;
            }
            return;
        }
        const log = this.brakeLog;
        log.distance += speed * dt;
        log.time += dt;
        const over = log.flipped ? flip === 0 : !wantBrake || speed < 0.05;
        if (!over) return;
        log.to = speed;
        this.lastBrake = log;
        this.brakeLog = null;
    }
}
