import { Cruise, SEATS } from '../../assets/mine/scripts/sim/Match';
import { MAPS, ROUTES, startsOf } from '../../assets/mine/scripts/sim/Route';
import { ASLEEP, CODE, HERE, IDLE_MINUTES, JoinOptions, packPing, Phase, PROTOCOL, RoomInfo, SeatInfo, SeatNote, TAKEN, tally, unpackPing, Wire } from '../../assets/mine/scripts/net/Protocol';
import { Authority } from './Authority';

/** 至少幾個人才能開始；中途走到剩下不到這麼多人，就回到準備畫面 */
export const LEAST = 2;
/** 房號不用容易看錯的 I、L、O、0、1 */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** 多久更新一次大家看到的延遲 ms */
const PINGS = 2000;
const NAME = 12;

/** 一位玩家的連線。實際是哪一種由執行的地方決定：自己開的伺服器是 Colyseus，水豚大廳是一般的 WebSocket。 */
export interface Line {
    send(type: string, message: unknown): void;
    sendBytes(type: number, data: Uint8Array): void;
    /** 由伺服器切斷 */
    leave(code: number): void;
}

interface Seat extends SeatInfo {
    /** 取回座位用的憑證，只有本人知道 */
    pass: string;
    turn: number;
    line: Line;
}

export function newCode() {
    return Array.from(crypto.getRandomValues(new Uint8Array(CODE)), (b) => LETTERS[b % LETTERS.length]).join('');
}

/** 規則或地圖不同的電腦算出來的結果會不一樣，不能同房。 */
export function fits(options: unknown): options is JoinOptions {
    const { protocol, map, pass, turn } = (options ?? {}) as Partial<Record<keyof JoinOptions, unknown>>;
    return protocol === PROTOCOL && map === MAPS && typeof pass === 'string' && pass.length >= 16 && pass.length <= 64 && typeof turn === 'number';
}

/** 暱稱：去掉看不見的字元，最多 12 個字。可以和別人一樣，伺服器只認座位。 */
function clean(name: unknown) {
    const text = typeof name === 'string' ? name.slice(0, 100).normalize('NFKC').replace(/[\p{C}\p{Z}]+/gu, ' ').trim() : '';
    return [...text].slice(0, NAME).join('').trim() || '礦工';
}

/** 一間房：座位、準備、斷線保留與房主決定。車輛與碰撞都交給 Authority，連線交給外面；不碰任何網路套件。 */
export class RoomCore {
    /** 開始與繼續前的倒數、隊友等斷線的人、沒有人操作就關房的時間 ms；測試時會調短 */
    static readonly times = { countdown: 3000, hold: 30_000, idle: IDLE_MINUTES * 60_000 + HERE };

    readonly authority = new Authority({
        bytes: (type, data, to, except) => this.each((s, i) => { if (to === undefined ? i !== except : i === to) s.line.sendBytes(type, data); }),
        clock: (info, to) => this.each((s, i) => { if (to === undefined || i === to) s.line.send('clock', info); }),
    });
    private readonly seats: (Seat | null)[] = Array(SEATS).fill(null);
    private phase = Phase.LOBBY;
    private host = 0;
    /** 哪一條路線、從第幾個存點出發、要不要自動滑行，房主選的 */
    private route = 0;
    private start = 0;
    private cruise = Cruise.TRIAL;
    /** 線上的人等斷線的人（剛建好時是等房主）到什麼時候；0 是不用等 */
    private hold = performance.now() + RoomCore.times.hold;
    private asking = false;
    /** 最後一次有人操作的時間 */
    private active = performance.now();
    /** 那之後還沒有因為重連多留過一分鐘 */
    private spare = true;
    private result: RoomInfo['result'] = null;
    private gone = '';
    /** 最後讓出座位的人 */
    private lost = '';
    private nextTell = 0;

    /** close 在房間沒有人、該關掉時呼叫一次。 */
    constructor(readonly code: string, private readonly close: () => void) {}

    // ---------- 進出 ----------

    /** 帶著原來的憑證就是原來的座位（舊連線還在也換成新的），否則坐空位。 */
    private place(pass: string) {
        const mine = this.seats.findIndex((s) => s?.pass === pass);
        return mine >= 0 ? mine : this.seats.findIndex((s) => !s);
    }

    /** 不能進來的原因：滿了，或這條連線比現在用的還舊。可以進來是空字串。 */
    refuse({ pass, turn }: JoinOptions): '' | 'full' | 'old' {
        const i = this.place(pass), old = this.seats[i];
        return i < 0 ? 'full' : old?.online && turn <= old.turn ? 'old' : '';
    }

    /** 坐下。要先用 refuse 確認可以進來。 */
    join(line: Line, { name, pass, turn }: JoinOptions) {
        const i = this.place(pass), old = this.seats[i], now = performance.now();
        if (!old) {
            if (!this.seats.some(Boolean)) this.host = i;
            this.gone = '';
        }
        this.seats[i] = { line, pass, turn, name: clean(name), ready: !!old?.ready, online: true, away: false, ping: old?.ping ?? 0 };
        // 新來的人算有人操作；同一個人回來可能只是網頁自己重連，不重算時間，但至少留一分鐘讓他動一下。只留一次，線路一直斷了又接的空房間才關得掉
        const late = now - Math.max(0, RoomCore.times.idle - HERE);
        if (!old && pass !== this.lost) this.touched(now);
        else if (this.spare && this.active < late) {
            this.active = late;
            this.spare = false;
        }
        if (old?.online) old.line.leave(TAKEN);
        line.send('seat', { seat: i, route: this.route } satisfies SeatNote);
        if (!this.together) this.hold ||= now + RoomCore.times.hold;
        if (this.phase === Phase.LOBBY) { if (!old) this.gather(); }
        else if (!old && this.playing) this.authority.enter(i); // 中途加入，先搭隊友的車
        if (!this.carryOn(now)) this.authority.welcome(i);
        this.tell();
    }

    /** 坐著的人都在線上。 */
    private get together() {
        return this.seats.every((s) => !s || s.online);
    }

    private get playing() {
        return this.phase === Phase.PLAYING || this.phase === Phase.PAUSED;
    }

    /** 有人坐的是哪幾位。 */
    private get taken() {
        return this.seats.map((_, i) => i).filter((i) => this.seats[i]);
    }

    /** 準備畫面：來了幾個人就排幾台車。 */
    private gather() {
        this.authority.gather(this.taken, this.start, this.route);
    }

    /** 大家都在線上了就不用再等；遊戲停著的話倒數後繼續，並回傳 true。 */
    private carryOn(now: number) {
        if (!this.together) return false;
        this.hold = 0;
        this.asking = false;
        if (this.phase !== Phase.PAUSED) return false;
        this.phase = Phase.PLAYING;
        this.authority.resume(now, RoomCore.times.countdown);
        return true;
    }

    /**
     * 連線沒了。consented 是自己按離開；不是的話座位留著，遊戲先停在原地。
     * 沒有人在線上時不倒數，留到太久沒有人操作才關：平板切去通訊軟體傳連結時網頁會被凍住，這時房間不能不見。
     */
    leave(line: Line, consented: boolean) {
        const i = this.seatOf(line), seat = this.seats[i];
        if (!seat) return; // 沒坐到位子，或座位已經由新連線接手
        if (consented) this.vacate([i]);
        else {
            seat.online = seat.ready = seat.away = false;
            this.hold = this.seats.some((s) => s?.online) ? performance.now() + RoomCore.times.hold : 0;
            this.asking = false;
            if (this.phase === Phase.PLAYING) {
                this.phase = Phase.PAUSED;
                this.authority.pause();
            }
        }
        this.tell();
    }

    /** 座位空出來：自己離開，或斷線太久被請出去。還有兩個人就繼續玩，不然回到準備畫面；沒有人了就關房。 */
    private vacate(list: number[]) {
        this.gone = list.map((i) => this.seats[i]!.name).join('、');
        for (const i of list) {
            this.lost = this.seats[i]!.pass;
            this.seats[i] = null;
        }
        const { taken } = this;
        if (!taken.length) {
            this.close();
            return;
        }
        if (!this.seats[this.host]) this.host = taken.find((i) => this.seats[i]!.online) ?? taken[0];
        this.each((s) => { s.ready = false; });
        if (this.phase !== Phase.LOBBY && taken.length >= LEAST) {
            for (const i of list) this.authority.leave(i);
            if (this.carryOn(performance.now())) return;
        } else {
            const { shared } = this.authority.match;
            if (this.playing) this.start = startsOf(ROUTES[this.route]).filter((k) => k <= shared).pop()!; // 朋友回來可以從走到的地方接著玩
            this.phase = Phase.LOBBY;
            this.result = null;
            this.gather();
        }
        this.asking = false;
        if (this.together || !this.seats.some((s) => s?.online)) this.hold = 0;
    }

    // ---------- 收訊 ----------

    private seatOf(line: Line) {
        return this.seats.findIndex((s) => s?.line === line);
    }

    /** 位元組訊息：操作與對時。座位已經由新連線接手時，舊連線剩下的訊息不算。 */
    bytes(line: Line, type: number, data: Uint8Array) {
        const i = this.seatOf(line), seat = this.seats[i], now = performance.now();
        if (!seat) return;
        if (type === Wire.INPUT) {
            this.authority.input(i, data, now);
            this.authority.advance(now); // 有訊息時順便推進，不必等計時器；Windows 的計時器最慢約 16 毫秒才醒一次
        } else if (type === Wire.PING) {
            const ping = unpackPing(data);
            if (!ping) return;
            line.sendBytes(Wire.PING, packPing(ping.sent, now));
            if (Number.isFinite(ping.extra)) seat.ping = Math.round(Math.max(0, Math.min(9999, ping.extra)));
        }
    }

    /** 一般訊息：準備、要不要繼續等、切到別的分頁、還有人在操作。 */
    message(line: Line, type: string, message: unknown) {
        const i = this.seatOf(line), seat = this.seats[i], m = message as { on?: unknown; wait?: unknown; stop?: unknown; route?: unknown; cruise?: unknown } | null | undefined;
        if (!seat) return;
        if (type === 'ready') this.ready(i, m?.on === true);
        else if (type === 'verdict') this.verdict(i, m?.wait === true);
        else if (type === 'start') this.choose(i, m?.route, m?.stop);
        else if (type === 'cruise') this.steer(i, m?.cruise);
        else if (type === 'away') {
            seat.away = m?.on === true;
            this.tell();
        } else if (type !== 'here') return;
        this.touched(performance.now());
    }

    /** 有人在操作：關房的時間重新算。 */
    private touched(now: number) {
        this.active = now;
        this.spare = true;
    }

    // ---------- 準備、開始、結束 ----------

    /** 大家按準備，最後由房主按開始：朋友還沒到齊之前，先到的人不會自己開始。 */
    private ready(i: number, on: boolean) {
        if (this.phase !== Phase.LOBBY && this.phase !== Phase.FINISHED) return;
        const { taken } = this;
        if (i !== this.host) this.seats[i]!.ready = on;
        else if (!on || taken.length < LEAST || !taken.every((k) => k === i || this.seats[k]!.online && this.seats[k]!.ready)) return;
        else {
            this.each((s) => { s.ready = false; });
            this.phase = Phase.PLAYING;
            this.result = null;
            this.gone = '';
            this.authority.match.pace.cruise = this.cruise;
            this.authority.begin(performance.now(), RoomCore.times.countdown, taken, this.start, this.route);
        }
        this.tell();
    }

    /** 房主選哪一條路線、從哪一段開始；只能選有名字的存點，不能選終點。 */
    private choose(i: number, route: unknown, stop: unknown) {
        if (i !== this.host || this.phase !== Phase.LOBBY || !ROUTES.some((r, k) => k === route && startsOf(r).some((n) => n === stop))) return;
        this.route = route as number;
        this.start = stop as number;
        this.gather();
        this.tell();
    }

    /** 房主選要不要自動滑行；開始之後就不能改，大家才在比同一種開法。 */
    private steer(i: number, cruise: unknown) {
        if (i !== this.host || this.phase !== Phase.LOBBY || cruise !== Cruise.OFF && cruise !== Cruise.TRIAL && cruise !== Cruise.ALL) return;
        this.cruise = cruise;
        this.tell();
    }

    /** 要不要等斷線的人，由房主決定；房主自己斷線時，換還在線上的人決定。還有兩個人在，就不必等保留時間過完，可以先玩，他回來再加入。 */
    private verdict(i: number, wait: boolean) {
        if (i !== this.judge || this.phase !== Phase.PAUSED) return;
        if (wait) {
            if (!this.asking) return;
            this.asking = false;
            this.hold = performance.now() + RoomCore.times.hold;
            this.tell();
        } else if (this.asking || this.taken.filter((k) => this.seats[k]!.online).length >= LEAST) this.dismiss();
    }

    private get judge() {
        return this.seats[this.host]?.online ? this.host : this.seats.findIndex((s) => s?.online);
    }

    /** 不再等斷線的人。 */
    private dismiss() {
        this.vacate(this.taken.filter((i) => !this.seats[i]!.online));
        this.tell();
    }

    /** 每幾毫秒呼叫一次：推進比賽，檢查過關與保留時間。 */
    loop() {
        const now = performance.now(), { match } = this.authority;
        if (now - this.active > RoomCore.times.idle) { this.expire(); return; }
        this.authority.advance(now);
        if (this.phase === Phase.PLAYING && match.roster.length && match.shared === match.last) {
            this.phase = Phase.FINISHED;
            this.start = 0;
            this.result = tally(match, this.seats.map((s) => s?.name ?? ''));
            this.tell();
        } else if (this.phase === Phase.FINISHED && match.shared !== match.last) { // 在終點一起按重來；過關後才進來的人也一起
            this.phase = Phase.PLAYING;
            this.result = null;
            for (const i of this.taken) if (!match.carts[i].here) this.authority.enter(i);
            this.tell();
        }
        if (this.hold && now > this.hold && !this.asking) {
            if (this.phase === Phase.PAUSED && this.judge >= 0) {
                this.asking = true;
                this.tell();
            } else {
                this.hold = 0;
                if (this.seats.some(Boolean)) this.dismiss();
                else this.close(); // 建了房卻沒進來
            }
        }
        if (now > this.nextTell) this.tell();
    }

    /** 太久沒有人操作：請大家離開並關房。 */
    private expire() {
        this.each((s) => s.line.leave(ASLEEP));
        this.seats.fill(null); // 之後才收到的斷線通知就不算了
        this.close();
    }

    // ---------- 通知 ----------

    /** 還在等人的房間給房間列表看的資料；開始玩了或沒有空位是 null。 */
    get listing() {
        const host = this.seats[this.host], players = this.seats.filter(Boolean).length;
        return this.phase === Phase.LOBBY && host?.online && players < SEATS ? { name: `${host.name}的礦車隊`, players, capacity: SEATS } : null;
    }

    private each(work: (seat: Seat, i: number) => void) {
        this.seats.forEach((s, i) => { if (s?.online) work(s, i); });
    }

    private tell() {
        this.nextTell = performance.now() + PINGS;
        const seats = this.seats.map((s) => s && { name: s.name, ready: s.ready, online: s.online, away: s.away, ping: s.ping });
        const info: RoomInfo = { code: this.code, phase: this.phase, host: this.host, judge: this.judge, seats, route: this.route, start: this.start, cruise: this.cruise, hold: this.hold, asking: this.asking, result: this.result, gone: this.gone };
        this.each((s) => s.line.send('room', info));
    }
}
