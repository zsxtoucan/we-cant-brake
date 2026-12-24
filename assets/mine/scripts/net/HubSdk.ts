import type { RoomSdk } from './RoomLink';

/**
 * 水豚大廳的房間在 Cloudflare 上執行，用的是一般的 WebSocket。這裡做成和 Colyseus 用戶端一樣的樣子，RoomLink 不必知道差別。
 * 文字訊息是 [種類, 內容]；位元組訊息的第一個位元組是種類。伺服器那一端在 server/src/hub.ts。
 */
class HubRoom {
    readonly reconnection = { enabled: false };
    private readonly works = new Map<string | number, (message: any) => void>();
    private gone: (code: number) => void = () => {};

    constructor(readonly roomId: string, private readonly socket: WebSocket) {
        socket.onmessage = ({ data }) => this.hear(data);
        socket.onclose = ({ code }) => this.gone(code);
    }

    private hear(data: string | ArrayBuffer) {
        if (typeof data !== 'string') {
            const bytes = new Uint8Array(data);
            this.works.get(bytes[0])?.(bytes.subarray(1));
            return;
        }
        const [type, message] = JSON.parse(data);
        if (type === 'beat') this.send('beat'); // 切到別的分頁時畫面停住，由伺服器來問，回答了才不會被當成斷線
        else this.works.get(type)?.(message);
    }

    private put(data: string | Uint8Array) {
        if (this.socket.readyState === WebSocket.OPEN) this.socket.send(data);
    }

    onMessage(type: string | number, work: (message: any) => void) {
        this.works.set(type, work);
    }

    onLeave(work: (code: number) => void) {
        this.gone = work;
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

    /** consented 是自己按離開，座位會馬上空出來。 */
    async leave(consented = true) {
        if (consented) this.send('leave');
        this.socket.close();
        return 0;
    }
}

class HubClient {
    private readonly stop = new AbortController();

    constructor(private readonly endpoint: string) {}

    async create(_room: string, options: object) {
        const reply = await fetch(`${this.endpoint}/rooms`, { method: 'POST', signal: this.stop.signal });
        if (!reply.ok) throw new Error('server');
        const { code } = await reply.json() as { code: string };
        return this.joinById(code, options);
    }

    /** 進房資料（含座位憑證）放在第一則訊息，不放在網址裡，才不會留在紀錄上。被拒絕時伺服器會關掉連線並說明原因。 */
    joinById(code: string, options: object) {
        return new Promise<HubRoom>((done, fail) => {
            const socket = new WebSocket(`${this.endpoint.replace(/^http/, 'ws')}/rooms/${code}/ws`);
            this.stop.signal.addEventListener('abort', () => socket.close());
            socket.binaryType = 'arraybuffer';
            socket.onopen = () => socket.send(JSON.stringify(['join', options]));
            socket.onclose = ({ reason }) => fail({ message: reason });
            socket.onmessage = () => done(new HubRoom(code, socket)); // 第一則訊息代表進房了，之後的才是房間的內容
        });
    }

    quit() {
        this.stop.abort();
    }
}

export const HubSdk: RoomSdk = { Client: HubClient };
