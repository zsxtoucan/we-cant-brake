import { Drive, IDLE } from '../../assets/mine/scripts/sim/Cart';
import { Match } from '../../assets/mine/scripts/sim/Match';
import { ROUTES } from '../../assets/mine/scripts/sim/Route';
import { DT, TUNE } from '../../assets/mine/scripts/sim/Tuning';
import { addPresses, ClockInfo, holdDrive, Lead, leadAt, packState, RELEASE, STEP, TimedEvent, unpackInputs, urgent, Wire } from '../../assets/mine/scripts/net/Protocol';

/** 每幾步發一次完整狀態；有事發生的那一步也會立刻發 */
const EVERY = 3;
/** 操作最多可以提早幾步送到；超過就不收，避免有人把操作灌到未來 */
const AHEAD = 60;
/** 記住每位玩家最近幾步的操作 */
const MEMORY = 128;
/** 伺服器自己卡住超過幾步，就把時間往後移，不快轉 */
const STALL = 30;

/** 領先量的範圍、每次多留的餘裕、量測間隔，單位 ms。領先多不會讓隊友的消息變慢，所以下限抓寬一點，一般網路都不必調整 */
const LEAD_MIN = 50, LEAD_MAX = 200, SPARE = 6, TUNE_EVERY = 500;
/** 網路變好時，連續幾次量測都有這麼多空間才調低領先量 */
const LOWER_GAP = 15, LOWER_AFTER = 6;
/** 前搖要撐到消息送到對方電腦：兩段路程之外，再加上等下一幀的時間 ms。變短也要連續幾次都用不到才減 */
const FRAME = 8, SHORTEN_AFTER = 20;

/** 伺服器往外送的管道；to 是第幾位，不填就是所有人，except 是不用送的那位。 */
export interface Port {
    bytes(type: Wire, data: Uint8Array, to?: number, except?: number): void;
    clock(info: ClockInfo, to?: number): void;
}

/** 一位玩家送來的操作。 */
class Inbox {
    /** 收到第幾步，以及那一步的操作 */
    got = 0;
    last: Drive = { ...IDLE };
    /** 目前按著的方向與煞車，以及那是第幾步的 */
    private held: Drive = { ...IDLE };
    private heldAt = 0;
    private late: Drive = { ...IDLE };
    private readonly slots: { tick: number; drive: Drive }[] = [];
    /** 最近的操作各晚了幾毫秒送到（以那台電腦顯示該步的時刻起算） */
    readonly delays: number[] = [];

    clear(tick: number) {
        this.got = this.heldAt = tick;
        this.held = this.last = { ...IDLE, yaw: this.held.yaw };
        this.late = { ...IDLE };
        this.slots.length = 0;
    }

    put(tick: number, drive: Drive, done: number) {
        if (tick <= this.got || tick > done + AHEAD) return false; // 舊的、重播的、灌到未來的都不收
        this.got = tick;
        this.last = drive;
        if (tick > done) this.slots[tick % MEMORY] = { tick, drive };
        else { // 晚到：方向從下一步起沿用，按下的動作併進下一步
            this.held = drive;
            this.heldAt = tick;
            if (done - tick < RELEASE) addPresses(this.late, drive);
        }
        return true;
    }

    /** 取第 tick 步要用的操作。 */
    take(tick: number): Drive {
        const slot = this.slots[tick % MEMORY], known = slot?.tick === tick, drive = known ? { ...slot.drive } : holdDrive(this.held, tick - this.heldAt);
        if (known) { this.held = slot.drive; this.heldAt = tick; }
        addPresses(drive, this.late);
        this.late = { ...IDLE };
        return drive;
    }

    /** 從最慢的往下數，佔 part 那一筆慢了幾毫秒；資料還不夠時是 0。 */
    private slow(part: number) {
        return this.delays.length < 20 ? 0 : [...this.delays].sort((a, b) => b - a)[Math.floor(this.delays.length * part)];
    }

    /** 這位玩家需要的領先量；少數特別慢的封包不算，否則一次塞車會讓大家的畫面都跑得太前面。 */
    get need() {
        const ms = this.slow(0.03);
        return ms && ms + SPARE;
    }

    /** 操作平常多久送到，抓得比中位數寬一點。 */
    get usual() {
        return this.slow(0.3);
    }
}

/** 房間裡唯一的判定者：收每位玩家的操作，每秒推進 60 步，再把結果發給大家。不碰網路套件，測試時可以直接驅動。 */
export class Authority {
    match = new Match(ROUTES[0]);
    /** 哪一條路線，ROUTES 的編號 */
    private route = 0;
    tick = 0;
    private epoch = 0;
    private running = false;
    /** 第 0 步的時刻；第 n 步在 zero + n × STEP 執行 */
    private zero = 0;
    private lead: Lead = { from: LEAD_MIN, to: LEAD_MIN, at: 0 };
    private calm = 0;
    private quick = 0;
    private nextTune = 0;
    private readonly inboxes = this.match.carts.map(() => new Inbox());
    private buffer = new Float32Array(this.match.size);
    private events: TimedEvent[] = [];

    constructor(private readonly port: Port) {}

    /** 換一條路線；接著一定要 begin 或 gather，大家才會知道。 */
    private use(route: number) {
        if (route === this.route) return;
        const { pace } = this.match;
        this.route = route;
        this.match = new Match(ROUTES[route]);
        Object.assign(this.match.pace, pace);
        this.buffer = new Float32Array(this.match.size);
    }

    /** 開始新的一輪：seats 是哪幾位要玩，從第 stop 個存點出發，delay 毫秒後起跑。 */
    begin(now: number, delay: number, seats: readonly number[], stop = 0, route = 0) {
        this.use(route);
        this.match.begin(seats, stop);
        this.tick = 0;
        this.resume(now, delay);
    }

    /** 準備畫面：照在場的人把車排好，還不開始。 */
    gather(seats: readonly number[], stop = 0, route = 0) {
        this.use(route);
        this.match.begin(seats, stop);
        this.tick = 0;
        this.epoch++;
        this.running = false;
        this.sync();
    }

    /** 中途加入。 */
    enter(i: number) {
        this.change(() => this.match.enter(i));
    }

    /** 中途離開。 */
    leave(i: number) {
        this.inboxes[i].clear(this.tick);
        this.inboxes[i].delays.length = 0;
        this.change(() => this.match.leave(i));
    }

    /** 兩步之間改變人數，馬上讓大家知道。 */
    private change(work: () => void) {
        const { events } = this.match;
        events.length = 0;
        work();
        for (const event of events) this.events.push({ tick: this.tick, event: { ...event } });
        events.length = 0;
        this.publish();
    }

    /** 從停住的地方繼續，delay 毫秒後起跑。 */
    resume(now: number, delay: number) {
        this.epoch++;
        this.running = true;
        this.zero = now + delay - this.tick * STEP;
        this.sync();
    }

    pause() {
        if (!this.running) return;
        this.epoch++;
        this.running = false;
        this.sync();
    }

    get active() {
        return this.running;
    }

    private sync() {
        for (const box of this.inboxes) box.clear(this.tick);
        this.events = [];
        this.port.clock(this.info);
        this.publish();
    }

    /** 給剛連上的人目前的時間與狀態。 */
    welcome(to: number) {
        this.inboxes[to].clear(this.tick);
        this.inboxes[to].delays.length = 0;
        this.port.clock(this.info, to);
        this.publish(to);
    }

    private get info(): ClockInfo {
        return { route: this.route, epoch: this.epoch, running: this.running, zero: this.zero, tick: this.tick, lead: this.lead };
    }

    /** 收到一位玩家的操作：檢查、存起來，並立刻轉給其他人，他們才能提早推算。 */
    input(from: number, data: Uint8Array, now: number) {
        const p = unpackInputs(data), box = this.inboxes[from];
        if (!p || !this.running || p.epoch !== (this.epoch & 255) || p.list.length > AHEAD) return;
        let used = false, mark = 0;
        p.list.forEach((drive, i) => {
            const { last } = box, tick = p.first + i;
            if (!box.put(tick, drive, this.tick)) return;
            used = true;
            if (!mark && urgent(last, drive)) mark = tick;
        });
        if (!used) return;
        const relay = new Uint8Array(data.length + 1);
        relay[0] = from;
        relay.set(data, 1);
        this.port.bytes(Wire.INPUT, relay, undefined, from);
        // 一則訊息可能帶好幾步：以第一個重要的改變為準，沒有改變的那幾步晚到也沒有影響
        box.delays.push(now - (this.zero + (mark || box.got) * STEP) + leadAt(this.lead, now));
        if (box.delays.length > 180) box.delays.shift();
    }

    /** 推進到現在該算到的那一步。 */
    advance(now: number) {
        if (!this.running) return;
        let due = Math.floor((now - this.zero) / STEP);
        if (due - this.tick > STALL) {
            this.zero += (due - this.tick - 1) * STEP;
            due = this.tick + 1;
            this.port.clock(this.info);
        }
        while (this.tick < due) this.step();
        if (now >= this.nextTune) this.tune(now);
    }

    private step() {
        const tick = ++this.tick;
        this.match.step(this.inboxes.map((box) => box.take(tick)));
        for (const event of this.match.events) this.events.push({ tick, event: { ...event } });
        if (tick % EVERY === 0 || this.match.events.length) this.publish();
    }

    /** 發出完整狀態。伺服器自己也改用傳出去的精度，之後各台電腦從這裡重算的結果才會完全一樣。 */
    private publish(to?: number) {
        this.match.save(this.buffer);
        this.match.load(this.buffer);
        this.port.bytes(Wire.STATE, packState({ tick: this.tick, got: this.inboxes.map((b) => b.got), events: to === undefined ? this.events : [], state: this.buffer }), to);
        if (to === undefined) this.events = [];
    }

    /** 依最慢的那位調整所有人共用的領先量：變慢時馬上加，變快時等一陣子才減。 */
    private tune(now: number) {
        this.nextTune = now + TUNE_EVERY;
        this.temper();
        const need = Math.min(LEAD_MAX, Math.max(LEAD_MIN, ...this.inboxes.map((b) => b.need))), { to } = this.lead;
        this.calm = need < to - LOWER_GAP ? this.calm + 1 : 0;
        if (need <= to + 2 && this.calm < LOWER_AFTER || !this.inboxes.some((b) => b.need)) return;
        this.calm = 0;
        this.lead = { from: leadAt(this.lead, now), to: Math.min(LEAD_MAX, need + 3), at: now + 150 }; // 晚一點才開始變，兩邊都來得及收到
        this.port.clock(this.info);
    }

    /** 依最慢的兩位決定前搖：一位按下之後，消息要走完兩段路才會到另一位的畫面，其他人只會更快。變慢時馬上加長，變快時等一陣子才縮短。 */
    private temper() {
        const { pace } = this.match, way = this.inboxes.map((b) => b.usual).sort((a, b) => b - a), want = Math.min(TUNE.windupMax, Math.max(TUNE.windup, Math.ceil((way[0] + way[1] + FRAME) / STEP) * DT)), more = want - pace.wind;
        this.quick = more < -DT / 2 ? this.quick + 1 : 0;
        if (more > DT / 2 || this.quick >= SHORTEN_AFTER) { pace.wind = want; this.quick = 0; }
    }

    /** 目前的領先量，測試與紀錄用。 */
    leadNow(now: number) {
        return leadAt(this.lead, now);
    }
}
