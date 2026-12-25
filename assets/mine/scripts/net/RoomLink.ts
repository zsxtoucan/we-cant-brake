import type { Cruise } from '../sim/Match';
import { MAPS } from '../sim/Route';
import { Predictor } from './Predictor';
import { ASLEEP, ClockInfo, CODE, HERE, JoinOptions, PROTOCOL, RoomInfo, SeatNote, TAKEN, Wire } from './Protocol';

// Colyseus 用戶端只列出用得到的部分。遊戲裡是外掛腳本 colyseus.js，測試時是 npm 套件。
interface SdkRoom {
    roomId: string;
    reconnection: { enabled: boolean };
    onMessage(type: string | number, work: (message: any) => void): unknown;
    onLeave(work: (code: number) => void): unknown;
    send(type: string, message?: unknown): void;
    sendBytes(type: number, data: Uint8Array): void;
    leave(consented?: boolean): Promise<number>;
}
interface SdkClient {
    create(name: string, options: object): Promise<SdkRoom>;
    joinById(id: string, options: object): Promise<SdkRoom>;
    /** 不等了：還沒接通的連線要真的關掉，不然會擋住下一條，晚點接通時還會去佔座位 */
    quit?(): void;
}
export interface RoomSdk { Client: new (endpoint: string) => SdkClient }

/** 回到原本座位要用的資料。憑證可以重複使用，網路不穩時重試幾次都不會弄丟座位。 */
export interface SeatKey { code: string; pass: string }
export interface SeatStore {
    /** 別人猜不到的隨機字串，當作座位憑證 */
    secret(): string;
    /** 存起來，重新整理網頁之後才回得來；null 是不再需要 */
    keepSeat(key: SeatKey | null): void;
}

const ROOM = 'mine';
/** 一條連線最多等幾毫秒，超過就換一條再試 */
const PATIENCE = 8000;
/** 幾秒沒有伺服器的消息就當作線路斷了；線路悄悄斷掉時，瀏覽器自己要等很久才會發現 */
const SILENT = 5;
/** 斷線後每次重試隔幾毫秒，越隔越久；試了 RETRY_HARD 還接不上就再放慢，免得一直敲著連不上的伺服器 */
const RETRY_FIRST = 100, RETRY_LAST = 2000, RETRY_SLOW = 15_000, RETRY_HARD = 60_000;

/** 連不上或被中斷的原因；畫面依這個顯示文字。 */
export type Trouble = '' | 'server' | 'missing' | 'full' | 'version' | 'closed' | 'taken' | 'asleep';

/** 房號：不分大小寫，貼上時多出來的空白或符號都不算。 */
export function readCode(text: string) {
    return text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE);
}

function explain({ code, message = '' }: { code?: number; message?: string }): Trouble {
    return message === 'VERSION' ? 'version' : /full/i.test(message) ? 'full' : code === 522 || message === 'missing' ? 'missing' : 'server';
}

/** 和房間伺服器的連線：建房、加入、斷線自動重連。收到的車輛資料直接交給 Predictor。 */
export class RoomLink {
    info: RoomInfo | null = null;
    /** 這台電腦坐第幾位 */
    me = -1;
    predictor: Predictor | null = null;
    /** 連線斷了，正在自動重連 */
    retrying = false;
    trouble: Trouble = '';
    /** 房間資料或連線狀態變了 */
    onChange: () => void = () => {};

    private room: SdkRoom | null = null;
    private seat: SeatKey | null = null;
    private name = '';
    private busy = false;
    /** 幾秒沒有伺服器的消息 */
    private quiet = 0;
    /** 上次告訴伺服器有人在操作的時間 */
    private told = -Infinity;
    /** 上次加入時等不到回應的房號與憑證。伺服器可能已經讓我們坐下，再按一次要坐回同一個位子 */
    private tried: SeatKey | null = null;
    /** 網路恢復或切回畫面時叫它：正在重連的話不等這一輪的間隔，馬上再試 */
    hurry: () => void = () => {};

    constructor(private readonly sdk: RoomSdk, private readonly server: string, private readonly store: SeatStore) {}

    get joining() {
        return this.busy;
    }

    create(name: string) {
        return this.enter(name, { code: '', pass: this.store.secret() });
    }

    join(text: string, name: string) {
        const code = readCode(text);
        return this.enter(name, { code, pass: this.tried?.code === code ? this.tried.pass : this.store.secret() });
    }

    /** 回到上次的座位；座位已經讓出去時，坐還空著的位子。 */
    back(seat: SeatKey, name: string) {
        return this.enter(name, seat, true);
    }

    private async enter(name: string, { code, pass }: SeatKey, again = false) {
        if (this.busy || this.seat) return false;
        this.busy = true;
        this.trouble = '';
        this.tried = null;
        this.onChange();
        try {
            const room = await this.open(name, code, pass);
            this.name = name;
            this.seat = { code: room.roomId, pass };
            this.store.keepSeat(this.seat);
            this.listen(room);
        } catch (e) {
            const why = explain(e as object);
            this.close(why, again);
            if (why === 'server') this.tried = { code, pass };
        }
        this.busy = false;
        this.onChange();
        return !!this.room;
    }

    /** 開一條連線。太久沒回應就放棄，之後才接通的也關掉。 */
    private open(name: string, code: string, pass: string) {
        const client = new this.sdk.Client(this.server), options: JoinOptions = { name, pass, turn: Date.now(), protocol: PROTOCOL, map: MAPS };
        return new Promise<SdkRoom>((done, fail) => {
            let late = false;
            const timer = setTimeout(() => { late = true; client.quit?.(); fail({}); }, PATIENCE);
            (code ? client.joinById(code, options) : client.create(ROOM, options)).then(
                (room) => { clearTimeout(timer); if (late) room.leave(false).catch(() => undefined); else done(room); },
                (error) => { clearTimeout(timer); fail(error); },
            );
        });
    }

    private listen(room: SdkRoom) {
        this.room = room;
        this.quiet = 0;
        this.told = -Infinity;
        room.reconnection.enabled = false; // 框架自帶的重連每次都換新憑證，回覆剛好掉了就再也回不去；改由 retry 處理
        const on = (type: string | number, work: (message: any) => void) => room.onMessage(type, (message) => {
            if (this.room !== room) return;
            this.quiet = 0;
            work(message);
        });
        const send = (type: Wire, data: Uint8Array) => { this.room?.sendBytes(type, data); };
        on('seat', ({ seat, route }: SeatNote) => {
            if (this.me === seat) { this.predictor!.rejoin(); return; }
            this.me = seat;
            this.predictor = new Predictor(seat, send, route);
            this.onChange();
        });
        on('room', (info: RoomInfo) => { this.info = info; this.onChange(); });
        on('clock', (info: ClockInfo) => {
            const { predictor } = this;
            if (predictor && predictor.route !== info.route) { // 房主換了路線
                this.predictor = new Predictor(this.me, send, info.route, predictor.clock);
                this.onChange();
            }
            this.predictor?.setClock(info);
        });
        for (const type of [Wire.INPUT, Wire.PING, Wire.STATE]) on(type, (data: Uint8Array) => this.predictor?.receive(type, data, performance.now()));
        room.onLeave((code) => {
            if (this.room !== room) return;
            if (code === TAKEN) this.close('taken');
            else if (code === ASLEEP) this.close('asleep');
            else this.retry();
        });
    }

    /** 斷線後一直重試到接上；只有房間關了、位子滿了或自己按離開才停。 */
    private async retry() {
        const { seat, name } = this;
        let began = performance.now(), pause = RETRY_FIRST, wake = () => {};
        this.hurry = () => { began = performance.now(); pause = RETRY_FIRST; wake(); };
        this.room = null;
        this.retrying = true;
        this.onChange();
        while (this.seat === seat) {
            try {
                const room = await this.open(name, seat!.code, seat!.pass);
                if (this.seat !== seat) { room.leave().catch(() => undefined); return; }
                this.retrying = false;
                this.listen(room);
                this.onChange();
                return;
            } catch (e) {
                const why = explain(e as object);
                if (why !== 'server' && this.seat === seat) { this.close(why, true); return; }
            }
            await new Promise<void>((done) => { wake = done; setTimeout(done, pause); });
            pause = Math.min(performance.now() - began < RETRY_HARD ? RETRY_LAST : RETRY_SLOW, pause * 2);
        }
    }

    /** 每一幀呼叫一次，dt 是秒。太久沒有伺服器的消息就換一條線。 */
    tend(dt: number) {
        const { room } = this;
        if (!room) return;
        this.quiet += Math.min(dt, 1); // 切到別的分頁時畫面會停住，那段時間不算
        if (this.quiet < SILENT) return;
        this.retry();
        room.leave(false).catch(() => undefined);
    }

    /** 網頁要關掉或換頁：先放掉連線，隊友才會馬上看到斷線。瀏覽器可能把整頁凍起來留著，按上一頁回來時會自己重連。 */
    cut() {
        this.room?.leave(false).catch(() => undefined);
    }

    /** again 是想回到原來的房間：找不到代表房間關了，不是房號打錯。 */
    private close(why: Trouble, again = false) {
        if (why === 'asleep' || again && (why === 'missing' || why === 'full')) this.store.keepSeat(null);
        this.room = this.info = this.predictor = this.seat = null;
        this.me = -1;
        this.retrying = false;
        this.trouble = again && why === 'missing' ? 'closed' : why;
        this.onChange();
    }

    /** 主動離開，座位立刻空出來。 */
    leave() {
        const { room } = this;
        if (!this.seat) return;
        this.store.keepSeat(null);
        this.close('');
        room?.leave().catch(() => undefined);
    }

    ready(on: boolean) {
        this.room?.send('ready', { on });
    }

    /** 房主選哪一條路線（ROUTES 的編號）、從第幾個存點出發。 */
    start(stop: number, route = 0) {
        this.room?.send('start', { route, stop });
    }

    /** 房主選要不要自動滑行。 */
    cruise(cruise: Cruise) {
        this.room?.send('cruise', { cruise });
    }

    /** 隊友斷線太久時：繼續等，或讓他離開。 */
    verdict(wait: boolean) {
        this.room?.send('verdict', { wait });
    }

    /** 玩家動了滑鼠、鍵盤或螢幕。太久沒有人操作伺服器會關房，所以偶爾要說一聲。 */
    here() {
        const now = performance.now();
        if (!this.room || now - this.told < HERE) return;
        this.told = now;
        this.room.send('here');
    }

    /** 切到別的分頁或視窗：畫面會停住，先讓隊友知道。 */
    away(on: boolean) {
        if (on) this.predictor?.release();
        else this.hurry();
        this.room?.send('away', { on });
    }
}
