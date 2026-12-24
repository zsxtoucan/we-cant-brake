import { DurableObject } from 'cloudflare:workers';
import { fits, Line, newCode, RoomCore } from './RoomCore';

/**
 * 在水豚大廳（Cloudflare）裡執行的房間。tools/hub/sync.mjs 把這個檔案和共用的規則複製到大廳專案：
 *   GET  /api/no-brakes/rooms            → { rooms }，正在等人的房間
 *   POST /api/no-brakes/rooms            → { code }
 *   GET  /api/no-brakes/rooms/:code/ws   → 進房的 WebSocket，第一則訊息是 ['join', JoinOptions]
 * 文字訊息是 [種類, 內容]；位元組訊息的第一個位元組是種類。遊戲那一端在 net/HubSdk.ts。
 */
export const NO_BRAKES_PREFIX = '/api/no-brakes/';
const GAME = 'no-brakes';

/** 大廳提供的房間列表功能 */
interface Directory {
    listRooms(directory: DurableObjectNamespace, game: string, inspect: (code: string) => Promise<Response>): Promise<unknown[]>;
    registerRoom(directory: DurableObjectNamespace, game: string, code: string): Promise<void>;
}
interface Env { NO_BRAKES_ROOMS: DurableObjectNamespace; ROOM_DIRECTORY: DurableObjectNamespace }

const answer = (body: object, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function noBrakesRoute(request: Request, env: Env, { listRooms, registerRoom }: Directory): Promise<Response> {
    const { pathname } = new URL(request.url), room = (code: string) => env.NO_BRAKES_ROOMS.get(env.NO_BRAKES_ROOMS.idFromName(code));
    if (pathname === `${NO_BRAKES_PREFIX}rooms`) {
        if (request.method === 'GET') return answer({ rooms: await listRooms(env.ROOM_DIRECTORY, GAME, (code) => room(code).fetch('https://room/')) });
        if (request.method === 'POST') {
            for (let i = 0; i < 5; i++) {
                const code = newCode();
                if (!(await room(code).fetch(`https://room/${code}`, { method: 'PUT' })).ok) continue; // 剛好和別間同號
                await registerRoom(env.ROOM_DIRECTORY, GAME, code);
                return answer({ code });
            }
            return answer({ error: '暫時無法建立房間，請再試一次。' }, 503);
        }
    }
    const code = /^\/api\/no-brakes\/rooms\/([A-Z0-9]{6})\/ws$/.exec(pathname)?.[1];
    if (!code) return answer({ error: '找不到頁面' }, 404);
    return request.headers.get('Upgrade') === 'websocket' ? room(code).fetch(request) : answer({ error: '需要 WebSocket 連線' }, 426);
}

/** 多久檢查一次有沒有該推進的步數 ms，有訊息時也會順便推進；沒有人連著時只要顧保留時間，放慢就好 */
const LOOP = 5, SLOW = 1000;
/** 沒有人連著時，隔多久用鬧鐘叫醒一次 ms；一分多鐘沒有動靜，Cloudflare 就會把房間從記憶體清掉 */
const NAP = 30_000;
/** 這麼久沒有消息就問一聲，再久就當斷線 ms。畫面開著時每半秒就有對時，只有切到別的分頁才問得到 */
const QUIET = 2000, LOST = 6000;
/** 一條連線每秒最多幾則訊息、一則最多多長；正常遠低於這個數字 */
const RATE = 600, SIZE = 1024;
/** 拒絕進房與洗版的關閉代碼 */
const REFUSED = 4200, FLOOD = 4002;

class Socket implements Line {
    joined = false;
    /** 最後一次有消息、最後一次問的時間 */
    heard = Date.now();
    asked = 0;
    private second = 0;
    private count = 0;

    constructor(private readonly socket: WebSocket) {}

    /** 記下有消息，回傳這一秒是不是太多則了。 */
    flood() {
        this.heard = Date.now();
        const second = Math.floor(this.heard / 1000);
        if (second !== this.second) { this.second = second; this.count = 0; }
        return ++this.count > RATE;
    }

    private put(data: string | Uint8Array) {
        try { this.socket.send(data); } catch { /* 已經斷了，等關閉的通知 */ }
    }

    send(type: string, message: unknown = null) {
        this.put(JSON.stringify([type, message]));
    }

    sendBytes(type: number, data: Uint8Array) {
        const out = new Uint8Array(data.length + 1);
        out[0] = type;
        out.set(data, 1);
        this.put(out);
    }

    leave(code: number, reason = '') {
        try { this.socket.close(code, reason); } catch { /* 已經關了 */ }
    }
}

/** 一間房。大家都離開或太久沒人回來就清空；程式更新時大廳會重新啟動，進行中的房間也會跟著關掉。 */
export class NoBrakesRoom extends DurableObject {
    private core: RoomCore | null = null;
    private timer: ReturnType<typeof setInterval> | null = null;
    private readonly lines = new Set<Socket>();
    /** 設過鬧鐘，關房時要把紀錄清掉 */
    private napped = false;

    async fetch(request: Request): Promise<Response> {
        if (request.method === 'PUT') {
            if (this.core) return new Response(null, { status: 409 });
            this.core = new RoomCore(new URL(request.url).pathname.slice(1), () => this.close());
            this.pace(SLOW);
            return new Response(null, { status: 201 });
        }
        if (request.headers.get('Upgrade') === 'websocket') return this.accept();
        if (!this.core) return new Response(null, { status: 410 }); // 房間關了，大廳就不會再問
        const { listing } = this.core;
        return listing ? Response.json(listing) : new Response(null, { status: 404 });
    }

    private accept() {
        const [mine, theirs] = Object.values(new WebSocketPair()), line = new Socket(theirs), gone = () => this.drop(line, false);
        theirs.binaryType = 'arraybuffer';
        theirs.accept();
        if (this.core) {
            if (!this.lines.size) this.pace(LOOP);
            this.lines.add(line);
            theirs.addEventListener('message', ({ data }) => this.hear(line, data as string | ArrayBuffer));
            theirs.addEventListener('close', gone);
            theirs.addEventListener('error', gone);
        } else line.leave(REFUSED, 'missing');
        return new Response(null, { status: 101, webSocket: mine } as ResponseInit);
    }

    private hear(line: Socket, data: string | ArrayBuffer) {
        const { core } = this;
        if (!core || !this.lines.has(line)) return;
        if (line.flood() || (typeof data === 'string' ? data.length : data.byteLength) > SIZE) {
            line.leave(FLOOD);
            this.drop(line, false);
        } else if (typeof data !== 'string') {
            const bytes = new Uint8Array(data);
            core.bytes(line, bytes[0], bytes.subarray(1));
        } else {
            let type: unknown, message: unknown;
            try { [type, message] = JSON.parse(data); } catch { return; }
            if (type === 'join') this.join(core, line, message);
            else if (type === 'leave') {
                line.leave(1000);
                this.drop(line, true);
            } else if (typeof type === 'string') core.message(line, type, message);
        }
    }

    private join(core: RoomCore, line: Socket, options: unknown) {
        if (line.joined) return;
        const no = fits(options) ? core.refuse(options) : 'VERSION';
        if (no || !fits(options)) {
            line.leave(REFUSED, no);
            this.drop(line, false);
            return;
        }
        line.joined = true;
        line.send('in');
        core.join(line, options);
    }

    private drop(line: Socket, consented: boolean) {
        if (!this.lines.delete(line)) return;
        this.core?.leave(line, consented);
        if (!this.core || this.lines.size) return;
        this.pace(SLOW);
        this.nap();
    }

    private nap() {
        this.napped = true;
        return this.ctx.storage.setAlarm(Date.now() + NAP).catch(() => undefined); // 設不成就算了，頂多房間早一點不見
    }

    /** 鬧鐘響了：還是沒有人就再睡一輪。有人在玩就什麼都不做，寫入會讓送給玩家的訊息等一下。 */
    async alarm() {
        if (!this.core) await this.wipe(); // 程式更新過，房間已經不在了，只剩紀錄
        else if (!this.lines.size) await this.nap();
    }

    /** 清掉鬧鐘和它留下的紀錄 */
    private wipe() {
        this.napped = false;
        return this.ctx.storage.deleteAll().catch(() => undefined);
    }

    private pace(ms: number) {
        if (this.timer) clearInterval(this.timer);
        this.timer = setInterval(() => this.loop(), ms);
    }

    private loop() {
        const now = Date.now();
        for (const line of this.lines) {
            if (now - line.heard > LOST) {
                line.leave(1001);
                this.drop(line, false);
            } else if (now - Math.max(line.heard, line.asked) > QUIET) {
                line.asked = now;
                line.send('beat');
            }
        }
        this.core?.loop();
    }

    private close() {
        if (this.timer) clearInterval(this.timer);
        this.core = null;
        for (const line of this.lines) line.leave(1000);
        this.lines.clear();
        if (this.napped) void this.wipe();
    }
}
