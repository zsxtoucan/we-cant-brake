import { Drive, IDLE } from '../../assets/mine/scripts/sim/Cart';
import { Fx, GameEvent } from '../../assets/mine/scripts/sim/Events';
import { ClockInfo, Wire } from '../../assets/mine/scripts/net/Protocol';
import { Predictor } from '../../assets/mine/scripts/net/Predictor';
import { Authority } from '../src/Authority';

/** 固定亂數，每次測試的結果都一樣。 */
export function dice(seed: number) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** 一段單向線路：固定延遲＋抖動；掉包時要等重傳，後面的封包也跟著排隊（和 TCP、WebSocket 一樣）。單位 ms。 */
export interface Line { delay: number; jitter: number; loss: number; resend: number }
export interface Player { up: Line; down: Line; fps: number; clock: number; drift: number }

interface Mail { at: number; run: () => void }

/** 模擬真人：有時亂開，有時盯著隊友追過去；會轉鏡頭、煞車、撥得到人就撥、能互動就互動。 */
export class Human {
    private readonly d: Drive = { ...IDLE };
    private next = 0;
    private turn = 0;
    private chase = false;
    constructor(private readonly me: number, private readonly rnd: () => number) {}

    hand(p: Predictor, now: number): Drive {
        const { rnd, d } = this;
        if (now >= this.next) {
            this.next = now + 200 + rnd() * 900;
            d.x = rnd() < 0.55 ? 0 : rnd() < 0.5 ? 1 : -1;
            d.y = rnd() < 0.72 ? 1 : rnd() < 0.5 ? 0 : -1;
            d.brake = rnd() < 0.15;
            this.turn = (rnd() - 0.5) * 2.4;
            this.chase = rnd() < 0.55;
            if (this.chase) d.x = 0;
        }
        if (this.chase) {
            const me = p.view.carts[this.me], you = p.view.carts[1 - this.me], to = Math.atan2(you.x - me.x, me.z - you.z), off = Math.atan2(Math.sin(to - d.yaw), Math.cos(to - d.yaw));
            d.yaw += Math.max(-0.12, Math.min(0.12, off * 0.2)); // 手轉滑鼠的速度有限
        } else {
            d.yaw += this.turn / 60;
            if (Math.abs(d.yaw) > 1.1) this.turn = -Math.sign(d.yaw) * Math.abs(this.turn);
        }
        if (p.match.bond.on && now % 4000 > 2600) { // 合車一陣子後各往外拉，才會有分開的情況
            const o = p.match.outward(this.me), c = Math.cos(d.yaw), s = Math.sin(d.yaw);
            return { ...d, x: o.x * c + o.z * s, y: o.x * s - o.z * c, brake: false, punch: 0, act: false };
        }
        const { match } = p, target = match.aim(this.me), punch = target >= 0 && match.carts[this.me].cooldown <= 0 && rnd() < 0.1 ? (rnd() < 0.5 ? -1 : 1) : 0;
        return { ...d, punch, act: rnd() < 0.08 && !!match.crew.option(this.me), retry: false };
    }
}

export interface Sample { t: number; at: number[][] }
export interface Played { t: number; event: GameEvent; tick: number; sure: boolean }

/** 一台伺服器加上幾台電腦，全部跑在虛擬時間裡，每 0.5 毫秒推進一次。 */
export class World {
    now = 0;
    readonly server: Authority;
    readonly clients: Predictor[];
    /** 每台電腦每一幀實際畫出來的位置 */
    readonly frames: Sample[][];
    readonly played: Played[][];
    traffic = { up: 0, sent: 0, down: 0, packets: 0 };
    private wake = 0;
    private readonly mail: Mail[] = [];
    private readonly busy: number[][];
    private readonly nextFrame: number[];
    private readonly lastFrame: number[];
    hands: ((p: Predictor, now: number) => Drive)[];
    /** 讓某台電腦的畫面停住到這個時刻（切到別的分頁） */
    readonly frozen: number[];
    /** 讓某台電腦的線路整條斷到這個時刻 */
    readonly cut: number[];
    private readonly asleep: number[];

    constructor(readonly players: Player[], private readonly rnd: () => number) {
        const everyone = players.map((_, i) => i);
        this.busy = everyone.map(() => [0, 0]);
        this.nextFrame = everyone.map(() => rnd() * 16);
        this.lastFrame = everyone.map(() => 0);
        this.frozen = everyone.map(() => 0);
        this.cut = everyone.map(() => 0);
        this.asleep = everyone.map(() => 0);
        this.frames = everyone.map(() => []);
        this.played = everyone.map(() => []);
        this.hands = everyone.map((i) => { const h = new Human(i, dice(1000 + i + Math.floor(rnd() * 1e6))); return (p, now) => h.hand(p, now); });
        this.clients = everyone.map((i) => new Predictor(i, (type, data) => this.up(i, type, data)));
        this.server = new Authority({
            bytes: (type, data, to, except) => everyone.forEach((i) => { if ((to === undefined || to === i) && i !== except) { this.traffic.down += data.length; this.traffic.packets++; this.down(i, (p, local) => p.receive(type, data, local)); } }),
            clock: (info: ClockInfo, to) => everyone.forEach((i) => { if (to === undefined || to === i) { const copy = JSON.parse(JSON.stringify(info)); this.down(i, (p) => p.setClock(copy)); } }),
        });
    }

    local(i: number) {
        const { clock, drift } = this.players[i];
        return this.now * (1 + drift) + clock;
    }

    /** 某台電腦睡到這個時刻：畫面和它自己的時鐘都停住，期間的訊息醒來才收到。 */
    sleep(i: number, until: number) {
        this.players[i].clock -= until - this.now;
        this.asleep[i] = this.frozen[i] = this.lastFrame[i] = until;
    }

    private post(i: number, way: 0 | 1, run: () => void) {
        const line = way ? this.players[i].down : this.players[i].up;
        let at = this.now + line.delay + this.rnd() * line.jitter;
        while (this.rnd() < line.loss) at += line.resend;
        at = Math.max(at, this.busy[i][way], this.cut[i]);
        this.busy[i][way] = at;
        this.mail.push({ at, run });
    }

    private up(i: number, type: Wire, data: Uint8Array) {
        this.traffic.up += data.length;
        this.traffic.sent++;
        this.post(i, 0, () => {
            if (type === Wire.INPUT) this.server.input(i, data, this.now);
            else if (type === Wire.PING) { const v = new DataView(data.buffer.slice(0)); v.setFloat64(8, this.now, true); const back = new Uint8Array(v.buffer); this.down(i, (p, local) => p.receive(Wire.PING, back, local)); }
        });
    }

    private down(i: number, run: (p: Predictor, local: number) => void) {
        const hear = () => {
            if (this.now < this.asleep[i]) this.mail.push({ at: this.asleep[i], run: hear });
            else run(this.clients[i], this.local(i));
        };
        this.post(i, 1, hear);
    }

    run(ms: number, each?: () => void) {
        for (const end = this.now + ms; this.now < end; this.now += 0.5) {
            for (let k = 0; k < this.mail.length; k++) if (this.mail[k].at <= this.now) { const [m] = this.mail.splice(k--, 1); m.run(); }
            if (this.now >= this.wake) { this.server.advance(this.now); this.wake = this.now + 15.6; } // Windows 的計時器約 15.6 毫秒才醒一次
            this.clients.forEach((p, i) => {
                if (this.now < this.nextFrame[i] || this.now < this.frozen[i]) return;
                const dt = (this.now - this.lastFrame[i]) / 1000;
                this.lastFrame[i] = this.now;
                this.nextFrame[i] = Math.max(this.nextFrame[i] + 1000 / this.players[i].fps, this.now - 1000 / this.players[i].fps);
                p.frame(this.local(i), dt, () => this.hands[i](p, this.now));
                this.frames[i].push({ t: this.now, at: p.view.carts.map((c) => [c.x, c.y, c.z, c.role, c.respawns, c.heading]) });
                for (const s of p.take()) if (s.play) this.played[i].push({ t: this.now, event: s.event, tick: 0, sure: s.sure });
            });
            each?.();
        }
    }
}

export const LINES: Record<string, Line> = {
    同一台電腦: { delay: 0.3, jitter: 0.5, loss: 0, resend: 0 },
    同一個網路: { delay: 2, jitter: 3, loss: 0, resend: 0 },
    台灣一般網路: { delay: 12, jitter: 6, loss: 0.001, resend: 60 },
    無線網路不穩: { delay: 20, jitter: 25, loss: 0.01, resend: 80 },
    水豚大廳: { delay: 35, jitter: 8, loss: 0.15, resend: 28 }, // 2026-12-24 從台灣量到新加坡節點：來回中位 75、90% 101、95% 142 ms
    跨國連線: { delay: 75, jitter: 12, loss: 0.005, resend: 220 },
};

export const fxName = (type: number) => Fx[type];
