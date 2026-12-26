import { Drive, IDLE } from '../sim/Cart';
import type { GameEvent } from '../sim/Events';
import type { Cruise, Match } from '../sim/Match';
import { RATE } from '../sim/Tuning';

/** 封包格式或規則改了就加一；版本不同的電腦不能進同一間房。 */
export const PROTOCOL = 10;
/** 一步幾毫秒 */
export const STEP = 1000 / RATE;
/** 這麼多步沒收到某位玩家的操作，就當他放開所有按鍵；伺服器與每台電腦用同一個數字 */
export const RELEASE = 15;
/** 房號有幾個字；水豚大廳的房間列表只收六個字的房號 */
export const CODE = 6;

/** 位元組訊息的種類。操作、快照、對時每秒好幾十筆，用固定格式傳；其他事件少，用一般物件傳。 */
export enum Wire { INPUT = 1, PING = 2, STATE = 3 }

// ---------- 房間 ----------

export enum Phase { LOBBY, PLAYING, PAUSED, FINISHED }

/** 進房與重新連線時送的資料。 */
export interface JoinOptions {
    name: string;
    /** 座位憑證：自己產生的隨機字串。伺服器看到同一張憑證，就讓這條連線接手原來的座位 */
    pass: string;
    /** 這條連線是什麼時候要求的（那台電腦的時間 ms）；舊的要求晚到時不能搶走新連線的座位 */
    turn: number;
    protocol: number;
    map: string;
}

/** 進房或重新連線成功後收到：你坐第幾位、現在是哪一條路線（ROUTES 的編號）。 */
export interface SeatNote { seat: number; route: number }

/** 伺服器的關閉代碼：同一個座位在別的地方接上了；太久沒有人操作，房間關了 */
export const TAKEN = 4100, ASLEEP = 4101;
/** 幾分鐘沒有人碰滑鼠、鍵盤或螢幕就關房。忘了關的網頁會一直佔著伺服器，水豚大廳的免費額度就是照開著的時間算的 */
export const IDLE_MINUTES = 10;
/** 玩家一直在操作時，隔幾毫秒跟伺服器說一次；伺服器多等這麼久才關房，才不會不到時間就關 */
export const HERE = 60_000;

/** ready 是準備好了；房主不用準備，由他按開始 */
export interface SeatInfo { name: string; ready: boolean; online: boolean; away: boolean; ping: number }

/** 過關時每個人的表現，照座位排；空位是 null。 */
export interface Score { name: string; hooked: number; saved: number; flips: number; thrown: number; rode: number; /** 最遠飛了幾公尺 */ far: number }
export interface Result {
    time: number;
    crashes: number;
    /** 最長的一串連環撞 */
    chain: number;
    saves: number;
    falls: number;
    resets: number;
    /** 平均每個人扣著安全繩幾秒、在合作機關裡幾秒 */
    roped: number;
    joint: number;
    /** 帶頭的人第一次停下來等後面、第一次有人拉住朋友，各在哪個里程；0 是沒有 */
    waited: number;
    helped: number;
    men: (Score | null)[];
}

export interface RoomInfo {
    code: string;
    phase: Phase;
    /** 房主是第幾位 */
    host: number;
    /** 有人斷線太久時由第幾位決定要不要繼續等；通常是房主，房主自己斷線就換別人 */
    judge: number;
    seats: (SeatInfo | null)[];
    /** 哪一條路線（ROUTES 的編號）、從第幾個存點出發、要不要自動滑行，準備時由房主選 */
    route: number;
    start: number;
    cruise: Cruise;
    /** 斷線的座位保留到什麼時候（伺服器時間）；0 是沒有人斷線 */
    hold: number;
    /** 保留時間已過，等房主決定 */
    asking: boolean;
    result: Result | null;
    /** 剛離開的人的暱稱；沒有就是空字串 */
    gone: string;
}

/** 一場結束時的成績單。names 是每個座位的稱呼。 */
export function tally({ team, carts, crew }: Match, names: readonly string[]): Result {
    const { time, crashes, chain, saves, falls, resets, roped, joint, waited, helped } = team;
    return { time, crashes, chain, saves, falls, resets, roped, joint, waited, helped, men: carts.map(({ here, hooked, flips, thrown, farthest }, i) => (here ? { name: names[i], hooked, flips, thrown, far: farthest, saved: crew.men[i].saved, rode: crew.men[i].rode } : null)) };
}

// ---------- 時間 ----------

/**
 * 領先量：每台電腦的畫面都比伺服器早幾毫秒，按鍵送到時伺服器剛好要算那一步。
 * 所有人用同一個領先量，兩邊的畫面才會停在同一刻；要改變時依伺服器時間慢慢滑過去，兩邊一起變。
 */
export interface Lead { from: number; to: number; at: number }
const LEAD_RATE = 0.05;

export function leadAt(lead: Lead, serverTime: number) {
    const span = lead.to - lead.from, moved = Math.min(Math.abs(span), Math.max(0, serverTime - lead.at) * LEAD_RATE);
    return lead.from + Math.sign(span) * moved;
}

/** 第 n 步在伺服器時間 zero + n × STEP 執行；running 是 false 時停在第 tick 步。 */
export interface ClockInfo {
    /** 哪一條路線（ROUTES 的編號）。這則訊息一定比狀態先到：路線不同，狀態有幾個數字也不同 */
    route: number;
    /** 每次重新開始或暫停後繼續都加一，舊的操作才不會混進來 */
    epoch: number;
    running: boolean;
    zero: number;
    tick: number;
    lead: Lead;
}

// ---------- 操作 ----------

/** 一步的操作幾個位元組；鏡頭朝向一圈分成幾格，剩下最高的那一位元放「用方向盤開」 */
const TURN = Math.PI * 2, KEY = 5, ROUND = 32768;
const BRAKE = 1, LEFT = 2, RIGHT = 4, ACT = 8, RETRY = 16, HOLD = 32, TURBO = 64, PULL = 128;

/** 操作先換成要傳的精度再使用，自己畫面上的預測才會和伺服器算的一樣。 */
export function snapDrive(d: Drive): Drive {
    const byte = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 127) / 127, yaw = Math.round((d.yaw / TURN - Math.floor(d.yaw / TURN)) * ROUND) % ROUND;
    return { ...d, x: byte(d.x), y: byte(d.y), yaw: yaw * TURN / ROUND };
}

/** 從第 first 步起連續幾步的操作。 */
export function packInputs(epoch: number, first: number, list: readonly Drive[]) {
    const out = new Uint8Array(5 + list.length * KEY), v = new DataView(out.buffer);
    v.setUint8(0, epoch & 255);
    v.setUint32(1, first, true);
    list.forEach((d, i) => {
        const o = 5 + i * KEY;
        v.setInt8(o, Math.round(d.x * 127));
        v.setInt8(o + 1, Math.round(d.y * 127));
        v.setUint16(o + 2, Math.round(d.yaw / TURN * ROUND) % ROUND + (d.wheel ? ROUND : 0), true);
        v.setUint8(o + 4, (d.brake ? BRAKE : 0) | (d.punch < 0 ? LEFT : d.punch > 0 ? RIGHT : 0) | (d.act ? ACT : 0) | (d.retry ? RETRY : 0) | (d.hold ? HOLD : 0) | (d.turbo ? TURBO : 0) | (d.pull ? PULL : 0));
    });
    return out;
}

/** 內容不合格式就回傳 null。 */
export function unpackInputs(data: Uint8Array, start = 0) {
    const size = data.length - start - 5;
    if (size < KEY || size % KEY) return null;
    const v = new DataView(data.buffer, data.byteOffset + start), list: Drive[] = [];
    for (let o = 5; o < size + 5; o += KEY) {
        const flags = v.getUint8(o + 4), turn = v.getUint16(o + 2, true);
        list.push({ x: Math.max(-127, v.getInt8(o)) / 127, y: Math.max(-127, v.getInt8(o + 1)) / 127, yaw: turn % ROUND * TURN / ROUND, wheel: turn >= ROUND, brake: !!(flags & BRAKE), punch: flags & LEFT ? -1 : flags & RIGHT ? 1 : 0, act: !!(flags & ACT), retry: !!(flags & RETRY), hold: !!(flags & HOLD), turbo: !!(flags & TURBO), pull: !!(flags & PULL) });
    }
    return { epoch: v.getUint8(0), first: v.getUint32(1, true), list };
}

/** 要馬上讓大家知道的改變：按下動作、煞車，或方向明顯不同。只是轉鏡頭、搖桿微微移動不算。 */
export function urgent(from: Drive, to: Drive) {
    return !!to.punch || to.act || to.retry || to.brake !== from.brake || to.hold !== from.hold || to.turbo !== from.turbo || to.pull !== from.pull || Math.abs(to.x - from.x) + Math.abs(to.y - from.y) > 0.3;
}

/** 沒收到某一步的操作時：沿用方向、煞車、超載、拉著的繩子與按著的空白鍵，但不重複按下的動作；太久沒消息就放開。 */
export function holdDrive(last: Drive, missing: number): Drive {
    return missing > RELEASE ? { ...IDLE, yaw: last.yaw } : { ...last, punch: 0, act: false, retry: false };
}

/** 晚到的「按下」併進下一步，動作才不會因為一時塞車而消失。 */
export function addPresses(to: Drive, from: Drive) {
    if (from.punch) to.punch = from.punch;
    to.act ||= from.act;
    to.retry ||= from.retry;
}

// ---------- 快照 ----------

export interface TimedEvent { tick: number; event: GameEvent }

/** 伺服器在第 tick 步算完的完整狀態，與上一份快照之後發生的事。 */
export interface Snapshot {
    tick: number;
    /** 算到這一步時，伺服器收到每位玩家到第幾步的操作 */
    got: number[];
    events: TimedEvent[];
    state: Float32Array;
}

const EVENT = 32;

/** 狀態大多是 0，只傳不是 0 的數字，前面用位元標出位置。 */
export function packState(s: Snapshot) {
    const count = s.state.reduce((n, v) => n + (v !== 0 ? 1 : 0), 0), head = 6 + s.got.length * 2 + s.events.length * EVENT, mask = head + Math.ceil(s.state.length / 8);
    const out = new Uint8Array(mask + count * 4), v = new DataView(out.buffer);
    v.setUint32(0, s.tick, true);
    v.setUint8(4, s.got.length);
    v.setUint8(5, s.events.length);
    let o = 6;
    for (const g of s.got) { v.setInt16(o, Math.max(-32768, Math.min(32767, g - s.tick)), true); o += 2; }
    for (const { tick, event: e } of s.events) {
        v.setUint8(o, e.type);
        v.setInt8(o + 1, e.a);
        v.setInt8(o + 2, e.b);
        v.setUint8(o + 3, Math.min(255, s.tick - tick));
        [e.p, e.q, e.x, e.y, e.z, e.power].forEach((n, i) => v.setFloat32(o + 4 + i * 4, n, true));
        o += EVENT;
    }
    o = mask;
    s.state.forEach((n, i) => {
        if (n === 0) return;
        out[head + (i >> 3)] |= 1 << (i & 7);
        v.setFloat32(o, n, true);
        o += 4;
    });
    return out;
}

/** size 是狀態有幾個數字；長度對不上代表兩邊的規則版本不同，回傳 null。 */
export function unpackState(data: Uint8Array, size: number): Snapshot | null {
    if (data.length < 6) return null;
    const v = new DataView(data.buffer, data.byteOffset), tick = v.getUint32(0, true), players = v.getUint8(4), events = v.getUint8(5), head = 6 + players * 2 + events * EVENT, mask = head + Math.ceil(size / 8);
    if (data.length < mask) return null;
    const s: Snapshot = { tick, got: [], events: [], state: new Float32Array(size) };
    let o = 6;
    for (let i = 0; i < players; i++, o += 2) s.got.push(tick + v.getInt16(o, true));
    for (let i = 0; i < events; i++, o += EVENT) {
        const [p, q, x, y, z, power] = [0, 1, 2, 3, 4, 5].map((k) => v.getFloat32(o + 4 + k * 4, true));
        s.events.push({ tick: tick - v.getUint8(o + 3), event: { type: v.getUint8(o), a: v.getInt8(o + 1), b: v.getInt8(o + 2), p, q, x, y, z, power } });
    }
    o = mask;
    for (let i = 0; i < size; i++) if (data[head + (i >> 3)] & 1 << (i & 7)) {
        if (o + 4 > data.length) return null;
        s.state[i] = v.getFloat32(o, true);
        o += 4;
    }
    return o === data.length ? s : null;
}

// ---------- 對時 ----------

/** 用戶端送出：自己的時間與上次量到的來回時間；伺服器原樣附上自己的時間送回。 */
export function packPing(sent: number, extra: number) {
    const out = new Uint8Array(16), v = new DataView(out.buffer);
    v.setFloat64(0, sent, true);
    v.setFloat64(8, extra, true);
    return out;
}

export function unpackPing(data: Uint8Array) {
    if (data.length !== 16) return null;
    const v = new DataView(data.buffer, data.byteOffset);
    return { sent: v.getFloat64(0, true), extra: v.getFloat64(8, true) };
}
