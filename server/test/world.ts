import { Bot } from '../../assets/mine/scripts/sim/Bot';
import { clamp, Drive, IDLE, Role, wrap } from '../../assets/mine/scripts/sim/Cart';
import { Fx, GameEvent } from '../../assets/mine/scripts/sim/Events';
import type { Match } from '../../assets/mine/scripts/sim/Match';
import { TUNE } from '../../assets/mine/scripts/sim/Tuning';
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
export interface Line { delay: number; jitter: number; loss: number; resend: number; /** 伺服器收到訊息時時鐘沒有更新，看到的是上一次計時器的時間（Cloudflare 就是這樣） */ stale?: boolean }
export interface Player { up: Line; down: Line; fps: number; clock: number; drift: number }

interface Mail { at: number; run: () => void }

/** 「往鏡頭的某個方向開」換成玩家真正的操作：開車時打方向盤、踩油門；目標在正後方又開得慢就倒車。 */
export function handle(match: Match, i: number, d: Drive): Drive {
    const c = match.carts[i], gas = Math.min(1, Math.hypot(d.x, d.y));
    if (c.role !== Role.DRIVE || c.aimed || match.pair(i) || gas < 0.05) return { ...d, wheel: gas < 0.05 };
    const off = wrap(d.yaw + Math.atan2(d.x, d.y) - c.heading), back = Math.abs(off) > 2 && c.speed < 5, x = clamp((back ? -wrap(off - Math.PI) : off) * 3, -1, 1);
    return { ...d, wheel: true, x: Math.abs(x) < 0.05 ? 0 : x, y: back ? -gas : Math.abs(off) < 1.2 ? gas : gas * 0.45 };
}

const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** 模擬真人：一半時間沿路開，其他時候亂開，或盯著最近的隊友追過去；會轉鏡頭、煞車、鉤得到人就鉤、能互動就互動。到了機關就認真合作。 */
export class Human {
    private readonly d: Drive = { ...IDLE };
    private readonly bot: Bot;
    private next = 0;
    private last = 0;
    private turn = 0;
    private grip = 0;
    private press = 0;
    private mood: 'road' | 'chase' | 'wild' = 'wild';
    constructor(private readonly me: number, private readonly rnd: () => number) {
        this.bot = new Bot(me, Math.round(rnd() * 8 - 4) / 5, 13.2 + rnd() * 2.2);
    }

    hand(p: Predictor, now: number): Drive {
        return handle(p.match, this.me, this.wish(p, now));
    }

    private wish(p: Predictor, now: number): Drive {
        const { rnd, d } = this, { match, view } = p, me = view.carts[this.me], dt = Math.min(0.1, (now - this.last) / 1000);
        this.last = now;
        if (!me.here) return d;
        const road = this.bot.think(match, dt), facing = match.spots[this.me].yaw;
        if (now >= this.next) {
            const r = rnd();
            this.next = now + 200 + rnd() * 900;
            this.mood = r < 0.5 ? 'road' : r < 0.78 ? 'chase' : 'wild';
            d.x = this.mood === 'chase' || rnd() < 0.55 ? 0 : rnd() < 0.5 ? 1 : -1;
            d.y = rnd() < 0.72 ? 1 : rnd() < 0.5 ? 0 : -1;
            d.brake = rnd() < 0.15;
            this.turn = (rnd() - 0.5) * 2.4;
        }
        const { mood } = this, bond = match.pair(this.me);
        if (mood === 'road' || match.work.calm(match.carts[this.me]) || match.work.carrying) {
            d.yaw += Math.max(-0.12, Math.min(0.12, turnTo(d.yaw, road.yaw))); // 手轉滑鼠的速度有限
            const off = d.yaw - road.yaw, c = Math.cos(off), s = Math.sin(off);
            return { ...road, yaw: d.yaw, x: road.x * c + road.y * s, y: road.y * c - road.x * s, punch: match.gongs.some((g) => g.near(match.spots[this.me].s)) ? road.punch : 0 };
        }
        const you = match.roster.filter((j) => j !== this.me).map((j) => view.carts[j]).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0];
        if (mood === 'chase' && you) d.yaw += Math.max(-0.12, Math.min(0.12, turnTo(d.yaw, Math.atan2(you.x - me.x, me.z - you.z)) * 0.2));
        else {
            d.yaw += this.turn / 60;
            if (Math.abs(turnTo(facing, d.yaw)) > 1.1) this.turn = -Math.sign(turnTo(facing, d.yaw)) * Math.abs(this.turn);
        }
        if (bond && !bond.free && rnd() < 0.006) return { ...d, punch: 1 }; // 偶爾按一下鬆鉤
        if (bond && now % 4000 > 2600) { // 合車一陣子後各往外拉，才會有彈開的情況
            const o = match.outward(this.me), c = Math.cos(d.yaw), s = Math.sin(d.yaw);
            return { ...d, x: o.x * c + o.z * s, y: o.x * s - o.z * c, brake: false, punch: 0, act: false };
        }
        const dir = rnd() < 0.5 ? -1 : 1, punch = match.grapple.aim(this.me, dir) >= 0 && rnd() < 0.1 ? dir : 0; // 看到人就丟鉤子，按住一陣子再放開
        if (punch) this.grip = now + 300 + rnd() * 3500;
        const act = rnd() < 0.08 && !!match.crew.option(this.me);
        if (act) this.press = now + 30 + rnd() ** 2 * 700; // 空白鍵有時候輕點、有時候按住
        return { ...d, punch, pull: now < this.grip, act, hold: now < this.press, retry: false };
    }
}

/** 某一刻每台車的位置、角色、換車次數與車頭方向；沒有人的座位是 null */
export interface Sample { t: number; at: (number[] | null)[] }

/** 疊在頭上的人，頭頂被晃到離正上方多遠：往右、往後 m；沒有坐在別人頭上是 0。 */
function swung({ crew, tower, carts }: Match, i: number) {
    const { host, seat } = crew.men[i], list = carts[i].role === Role.RIDE ? crew.riders(host).filter((j) => crew.men[j].seat <= seat) : [];
    return (['roll', 'pitch'] as const).map((k) => list.reduce((sum, j) => sum + Math.sin(tower.sways[j][k] * Math.PI / 180) * TUNE.stackStep, 0));
}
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
    private woke = 0;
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

    constructor(readonly players: Player[], private readonly rnd: () => number, route = 0) {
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
        this.clients = everyone.map((i) => new Predictor(i, (type, data) => this.up(i, type, data), route));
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
            const now = this.players[i].up.stale ? this.woke : this.now;
            if (type === Wire.INPUT) this.server.input(i, data, now);
            else if (type === Wire.PING) { const v = new DataView(data.buffer.slice(0)); v.setFloat64(8, now, true); const back = new Uint8Array(v.buffer); this.down(i, (p, local) => p.receive(Wire.PING, back, local)); }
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
            if (this.now >= this.wake) { this.server.advance(this.now); this.woke = this.now; this.wake = this.now + 15.6; } // Windows 的計時器約 15.6 毫秒才醒一次
            this.clients.forEach((p, i) => {
                if (this.now < this.nextFrame[i] || this.now < this.frozen[i]) return;
                const dt = (this.now - this.lastFrame[i]) / 1000;
                this.lastFrame[i] = this.now;
                this.nextFrame[i] = Math.max(this.nextFrame[i] + 1000 / this.players[i].fps, this.now - 1000 / this.players[i].fps);
                p.frame(this.local(i), dt, () => this.hands[i](p, this.now));
                this.frames[i].push({ t: this.now, at: p.view.carts.map((c, i) => (c.here ? [c.x, c.y, c.z, c.role, c.respawns, c.heading, ...swung(p.match, i)] : null)) });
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
    水豚大廳: { delay: 35, jitter: 8, loss: 0.15, resend: 28, stale: true }, // 2026-12-24 從台灣量到新加坡節點：來回中位 75、90% 101、95% 142 ms
    大廳順暢時: { delay: 32, jitter: 2, loss: 0, resend: 0, stale: true }, // 2026-12-25 下午量到的：來回一直是 64～70 ms，伺服器回報的時刻卻忽早忽晚 18 ms
    跨國連線: { delay: 75, jitter: 12, loss: 0.005, resend: 220 },
};

export const fxName = (type: number) => Fx[type];
