import { Drive, IDLE } from '../sim/Cart';
import { GameEvent, idOf } from '../sim/Events';
import { Match } from '../sim/Match';
import { ROUTES } from '../sim/Route';
import { addPresses, ClockInfo, holdDrive, leadAt, packInputs, packPing, snapDrive, Snapshot, STEP, unpackInputs, urgent, unpackPing, unpackState, Wire } from './Protocol';
import { ServerClock } from './ServerClock';
import type { Session, Shown } from './Session';
import { View } from './View';

/** 記住每位玩家最近幾步的操作 */
const MEMORY = 256;
/** 太久沒有伺服器的消息時，最多往前猜幾步；再久就停住畫面 */
const GUESS = 90;
/** 同一件事在預測與判定之間最多差幾步，超過就當成兩件事 */
const SAME = 20;
/** 對時間隔 ms；剛連上時密一點 */
const PING = 500, PING_FAST = 60;
/** 操作有小變化、完全沒變、整個人停著不動時，各攢幾步送一次；都要比 RELEASE 少得多 */
const BATCH_TURN = 3, BATCH_SAME = 4, BATCH_IDLE = 10;

interface Known { tick: number; drive: Drive }
interface Seen { tick: number; id: string; sure: boolean }
interface Heard { tick: number; event: GameEvent; play: boolean; sure: boolean }

/**
 * 連線時每台電腦的畫面：手上永遠是「伺服器最近的判定」加上「之後已知的操作」推算到現在。
 * 每台電腦推算的是同一刻，不是把隊友的車播慢半拍，所以誰撞到誰、什麼時候撞，大家看到的一樣。
 * 隊友的操作還沒送到時先沿用上一個；送到後從判定的那一步重算，位置差一點就慢慢滑過去。
 */
export class Predictor implements Session {
    readonly match: Match;
    readonly view: View;
    /** 畫面推算到第幾步 */
    tick = 0;
    /** 驗收用：校正次數與大小、先播了但伺服器沒承認的事 */
    readonly stats = { fixes: 0, worst: 0, ghosts: 0, late: 0 };

    private info: ClockInfo | null = null;
    private base: Snapshot | null = null;
    private readonly known: Known[][];
    private readonly newest: Known[];
    /** 還沒送出的操作，從第 unsentFrom 步起 */
    private unsent: Drive[] = [];
    private unsentFrom = 0;
    private sent: Drive = { ...IDLE };
    /** 畫面時間，單位是步 */
    private shownAt = 0;
    private dirty = false;
    private fresh = true;
    /** 伺服器還沒收到的「按下」，重算時併進下一步 */
    private waiting: Drive[] = [];
    private readonly seen: Seen[] = [];
    private readonly shown: Heard[] = [];
    private nextPing = 0;
    private pings = 0;
    private heard = 0;

    /** send 把位元組送到伺服器；me 是這台電腦坐第幾位；route 是哪一條路線（ROUTES 的編號）。換路線時沿用已經對好的時間。 */
    constructor(private readonly me: number, private readonly send: (type: Wire, data: Uint8Array) => void, readonly route = 0, readonly clock = new ServerClock()) {
        this.match = new Match(ROUTES[route]);
        this.view = new View(this.match);
        this.known = this.match.carts.map(() => []);
        this.newest = this.match.carts.map(() => ({ tick: 0, drive: { ...IDLE } }));
    }

    // ---------- 收訊 ----------

    /** 重新開始、暫停、繼續，或領先量改變。 */
    setClock(info: ClockInfo) {
        const old = this.info;
        this.info = info;
        if (old?.epoch === info.epoch && old.running === info.running) return;
        this.known.forEach((k) => { k.length = 0; });
        this.unsent = [];
        this.newest.forEach((n) => { n.tick = info.tick; n.drive = { ...IDLE, yaw: n.drive.yaw }; });
        this.base = null; // 緊接著會送來這一刻的快照
        if (!old || info.tick === 0) this.fresh = true;
    }

    receive(type: Wire, data: Uint8Array, now: number) {
        this.heard = now;
        if (type === Wire.PING) {
            const p = unpackPing(data);
            if (p && !this.clock.add(p.sent, p.extra, now)) this.nextPing = 0;
        } else if (type === Wire.STATE) {
            const s = unpackState(data, this.match.size);
            if (!s || !this.info) return;
            this.base = s;
            this.dirty = true;
            for (const { tick, event } of s.events) this.confirm(tick, event);
        } else if (type === Wire.INPUT) {
            const from = data[0], p = unpackInputs(data, 1);
            if (!p || from >= this.known.length || from === this.me || p.epoch !== ((this.info?.epoch ?? -1) & 255)) return;
            p.list.forEach((drive, i) => this.learn(from, p.first + i, drive));
            this.dirty = true;
        }
    }

    private learn(i: number, tick: number, drive: Drive) {
        this.known[i][tick % MEMORY] = { tick, drive };
        if (tick > this.newest[i].tick) this.newest[i] = { tick, drive };
    }

    /** 幾毫秒沒有伺服器的消息。 */
    silence(now: number) {
        return this.heard ? now - this.heard : 0;
    }

    /** 斷線後接回原本的座位：這台電腦可能睡過一陣子，時間重新對。 */
    rejoin() {
        this.clock.forget();
        this.nextPing = this.pings = 0;
    }

    /** 還有幾秒開始；0 是已經開始，或還沒對好時間。 */
    countdown(now: number) {
        if (!this.info?.running || !this.clock.ready) return 0;
        const server = this.clock.at(now);
        return Math.max(0, (this.info.zero + this.info.tick * STEP - server - leadAt(this.info.lead, server)) / 1000);
    }

    get running() {
        return !!this.info?.running;
    }

    // ---------- 每一幀 ----------

    frame(now: number, dt: number, hand: (i: number) => Drive) {
        if (now >= this.nextPing) {
            this.send(Wire.PING, packPing(now, this.clock.rtt));
            this.nextPing = now + (this.pings++ < 8 ? PING_FAST : PING);
        }
        this.clock.settle(dt * 1000);
        const { info, base } = this;
        if (!info || !base || !this.clock.ready) { this.view.draw(1, dt); return; }

        const at = Math.min(this.now(info, now, dt), base.tick + GUESS), target = Math.floor(at);
        if (this.fresh) {
            this.fresh = this.dirty = false;
            this.restore(base);
            this.view.reset();
            this.seen.length = 0;
        } else if (this.dirty || target < this.tick) {
            this.dirty = false;
            const until = Math.min(this.tick, Math.max(target, base.tick));
            this.restore(base);
            const was = this.view.rewind();
            while (this.tick < until) this.step();
            const moved = this.view.absorb(was);
            if (moved > 0.02) this.stats.fixes++;
            this.stats.worst = Math.max(this.stats.worst, moved);
        }
        if (this.tick < target) {
            const mine = snapDrive(hand(this.me)), first = this.tick + 1, list: Drive[] = [];
            while (this.tick < target) {
                const drive = list.length ? { ...mine, punch: 0, act: false, retry: false } : mine;
                list.push(drive);
                this.learn(this.me, this.tick + 1, drive);
                this.step();
            }
            this.post(first, list);
        }
        this.forget();
        this.view.draw(info.running ? Math.min(1, at - target) : 1, dt);
    }

    /**
     * 送出操作。重要的改變立刻送；只是轉鏡頭就三步送一次，沒變化再攢久一點，因為沒收到的那幾步大家都會沿用上一個操作，算出來一樣。
     * 訊息少，隊友要重算的次數也少；水豚大廳的免費額度也是照訊息數算的。
     */
    private post(first: number, list: Drive[], now = false) {
        const { sent } = this, last = list[list.length - 1];
        if (!this.unsent.length) this.unsentFrom = first;
        this.unsent.push(...list);
        const same = last.x === sent.x && last.y === sent.y && last.yaw === sent.yaw, wait = !same ? BATCH_TURN : last.x || last.y || last.brake || last.hold ? BATCH_SAME : BATCH_IDLE;
        if (!now && this.unsent.length < wait && !list.some((d) => urgent(sent, d))) return;
        const late = Math.max(0, this.unsent.length - 60); // 卡頓很久之後，太舊的操作伺服器也用不到
        this.send(Wire.INPUT, packInputs(this.info!.epoch, this.unsentFrom + late, late ? this.unsent.slice(late) : this.unsent));
        this.unsent = [];
        this.sent = last;
    }

    /** 現在要顯示第幾步（含小數）。跟著伺服器時間走，瀏覽器每幀快慢不一的抖動先濾掉。 */
    private now(info: ClockInfo, now: number, dt: number) {
        const server = this.clock.at(now), goal = info.running ? Math.max(info.tick, (server + leadAt(info.lead, server) - info.zero) / STEP) : info.tick;
        const next = this.shownAt + dt * 1000 / STEP, off = goal - next;
        this.shownAt = !info.running || goal === info.tick || Math.abs(off) > 4 ? goal : next + off * 0.12;
        return this.shownAt;
    }

    private restore(base: Snapshot) {
        this.match.load(base.state);
        this.tick = base.tick;
        this.waiting = base.got.map((got, i) => {
            const p = { ...IDLE };
            for (let t = got + 1; t <= base.tick; t++) { const k = this.known[i][t % MEMORY]; if (k?.tick === t) addPresses(p, k.drive); }
            return p;
        });
    }

    private step() {
        const tick = ++this.tick, inputs = this.known.map((list, i) => {
            const k = list[tick % MEMORY], last = this.newest[i], drive = k?.tick === tick ? { ...k.drive } : holdDrive(last.drive, tick - last.tick);
            if (this.waiting[i]) addPresses(drive, this.waiting[i]);
            return drive;
        });
        this.waiting.length = 0;
        this.match.step(inputs);
        this.view.advance();
        for (const e of this.match.events) this.guess(tick, e);
    }

    // ---------- 事件 ----------

    private find(tick: number, e: GameEvent) {
        const id = idOf(e);
        return this.seen.find((s) => s.id === id && Math.abs(s.tick - tick) <= SAME);
    }

    /** 推算出來的事：第一次出現就先播特效。 */
    private guess(tick: number, event: GameEvent) {
        if (this.find(tick, event) || tick <= this.base!.tick) return;
        this.seen.push({ tick, id: idOf(event), sure: false });
        this.shown.push({ tick, event: { ...event }, play: true, sure: false });
    }

    /** 伺服器判定的事：播過就只補文字，沒播過就一起播。 */
    private confirm(tick: number, event: GameEvent) {
        const old = this.find(tick, event);
        if (old?.sure) return;
        if (old) old.sure = true;
        else { this.seen.push({ tick, id: idOf(event), sure: true }); this.stats.late++; }
        this.shown.push({ tick, event, play: !old, sure: true });
    }

    private forget() {
        const old = this.base!.tick - SAME * 3;
        while (this.seen.length && this.seen[0].tick < old) if (!this.seen.shift()!.sure) this.stats.ghosts++;
    }

    take(): Shown[] {
        return this.shown.splice(0).map(({ tick, event, play, sure }) => ({ event, play, sure, age: Math.max(0, this.shownAt - tick) * STEP / 1000 }));
    }

    /** 畫面即將停住（切到別的分頁）：先告訴大家放開了按鍵，不必等逾時。 */
    release() {
        const { info } = this;
        if (!info?.running || !this.base) return;
        const drive = { ...IDLE, yaw: this.newest[this.me].drive.yaw };
        this.learn(this.me, this.tick + 1, drive);
        this.post(this.tick + 1, [drive], true);
    }
}
