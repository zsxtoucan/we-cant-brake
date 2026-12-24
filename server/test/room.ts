import { randomBytes } from 'node:crypto';
import { matchMaker } from '@colyseus/core';
import * as sdk from '@colyseus/sdk';
import { IDLE, Role } from '../../assets/mine/scripts/sim/Cart';
import { DUO_YARD } from '../../assets/mine/scripts/sim/DuoYard';
import { HERE, packInputs, Phase, PROTOCOL, RoomInfo, Wire } from '../../assets/mine/scripts/net/Protocol';
import { HubSdk } from '../../assets/mine/scripts/net/HubSdk';
import { readCode, RoomLink, RoomSdk, SeatKey } from '../../assets/mine/scripts/net/RoomLink';
import type { Shown } from '../../assets/mine/scripts/net/Session';
import type { MineRoom } from '../src/MineRoom';
import { RoomCore } from '../src/RoomCore';
import { open } from '../src/server';
import { relay } from './relay';

// 開一台真的伺服器，用真的 WebSocket 連線，跑過房間的每一種情況。每個情況各開一間房，同時進行。
// node build/room.mjs [只跑名稱含這個字的]
// 加上 --hub http://127.0.0.1:8787/api/no-brakes 就改測已經開著的水豚大廳；那邊的倒數與保留時間要先改成和這裡一樣。
// 大廳的「太久沒有人操作」要指名才會跑，並且先把那邊的 idle 也改成幾秒
const args = process.argv.slice(2), hub = args.includes('--hub') ? args.splice(args.indexOf('--hub'), 2)[1] : '';
const HOLD = 1500;
Object.assign(RoomCore.times, { countdown: 700, hold: HOLD });
console.warn = () => {}; // Colyseus 連線被拒絕時的訊息
const port = hub ? Number(new URL(hub).port) : (await open(0, '127.0.0.1', 'none')).port, client = hub ? HubSdk : sdk as unknown as RoomSdk;
/** 經過這個連接埠的伺服器位址 */
const via = (port: number) => (hub ? `http://127.0.0.1:${port}${new URL(hub).pathname}` : `ws://127.0.0.1:${port}`), url = via(port);
/** 不說再見就切斷連線 */
const cut = (raw: any) => (hub ? raw.socket : raw.connection).close();

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function until(what: string, ok: () => unknown, ms = 4000) {
    for (const end = performance.now() + ms; !ok();) {
        if (performance.now() > end) throw new Error(`等不到：${what}`);
        await wait(5);
    }
}
function check(what: string, ok: unknown) {
    if (!ok) throw new Error(what);
}

/** 一台電腦：和遊戲裡一樣用 RoomLink 連線、每幀推進 Predictor。 */
class Pc {
    key: SeatKey | null = null;
    link!: RoomLink;
    drive = { ...IDLE };
    shown: Shown[] = [];
    frozen = false;
    private last = performance.now();
    private readonly timer = setInterval(() => this.frame(performance.now()), 8);

    constructor(readonly name: string, private readonly server = url) { this.reload(); }

    /** 重新整理網頁：記憶體全部清空，只剩存起來的憑證。 */
    reload() {
        this.link = new RoomLink(client, this.server, { secret: () => randomBytes(16).toString('hex'), keepSeat: (key) => { this.key = key; } });
    }

    frame(now: number) {
        const dt = (now - this.last) / 1000, p = this.link.predictor;
        this.last = now;
        this.link.tend(dt);
        if (!p || this.frozen) return;
        p.frame(now, Math.min(dt, 0.1), () => ({ ...this.drive }));
        this.shown.push(...p.take());
    }

    get info() { return this.link.info as RoomInfo; }
    get raw() { return (this.link as unknown as { room: any }).room; }
    /** 用上次的憑證回來。 */
    back(key = this.key!) { return this.link.back(key, this.name); }
    /** 連線突然中斷，不是自己按離開。 */
    unplug() { cut(this.raw); }
    /** 關掉網頁：連線中斷，而且不會自己重連。 */
    quit() {
        const { raw, link } = this;
        this.reload();
        Object.assign(link, { room: null, seat: null });
        cut(raw);
    }
    close() { clearInterval(this.timer); this.link.leave(); }
}

/** 直接看伺服器裡面；大廳在別的程式裡執行，看不到 */
const inside = (code: string) => (hub ? null : (matchMaker.getLocalRoomById(code) as unknown as MineRoom).core);
/** 讓伺服器以為已經過了 ms 毫秒沒有人操作 */
const doze = (code: string, ms: number) => { const core = inside(code) as unknown as { active: number } | null; if (core) core.active -= ms; };

async function pair(start: boolean, second?: string) {
    const a = new Pc('小鴨'), b = new Pc('小熊', second);
    check('建房', await a.link.create(a.name));
    await until('房間資料', () => a.info);
    check('加入', await b.link.join(a.info.code, b.name));
    await until('兩人都在', () => a.info?.seats[1] && b.info?.seats[1]);
    if (start) {
        a.link.ready(true);
        b.link.ready(true);
        await until('開始', () => a.info.phase === Phase.PLAYING && b.info.phase === Phase.PLAYING);
        await until('倒數結束', () => a.link.predictor!.running && a.link.predictor!.countdown(performance.now()) === 0 && b.link.predictor!.countdown(performance.now()) === 0);
    }
    return { a, b, done: () => { a.close(); b.close(); } };
}

/** 要直接改伺服器裡面才測得到，大廳版略過；規則是同一份程式 */
const LOCAL = ['過關與再來一次', '太久沒有人操作', '斷線後太久沒有人操作', '一直重連但沒有人操作', '讓出座位又自動坐回來'];

const CASES: Record<string, () => Promise<string | void>> = {
    async 建房與房號加入() {
        const { a, b, done } = await pair(false);
        check('房號格式', /^[A-HJKMNP-Z2-9]{6}$/.test(a.info.code));
        check('座位', a.link.me === 0 && b.link.me === 1 && a.info.host === 0);
        check('暱稱', a.info.seats[0]!.name === '小鴨' && a.info.seats[1]!.name === '小熊');
        const c = new Pc('第三人');
        check('滿房', !await c.link.join(a.info.code, 'x') && c.link.trouble === 'full');
        check('打錯房號', !await c.link.join('QQQQQQ', 'x') && c.link.trouble === 'missing');
        const pass = 'x'.repeat(32), turn = 1;
        for (const options of [{ protocol: PROTOCOL + 1, map: DUO_YARD.version, pass, turn }, { protocol: PROTOCOL, map: 'old', pass, turn }, { protocol: PROTOCOL, map: DUO_YARD.version }, {}]) {
            const error = await new client.Client(url).create('mine', options).then(() => null, (e: Error) => e);
            check('版本不同不能進房', error?.message === 'VERSION');
        }
        done(); c.close();
        const d = new Pc(''), long = '\u0000 \u200b　超級無敵霹靂長的名字真的很長  ';
        await d.link.create(long);
        await until('房間資料', () => d.info);
        check('暱稱整理過', d.info.seats[0]!.name === '超級無敵霹靂長的名字真的');
        const e = new Pc('');
        check('房號不分大小寫', await e.link.join(` ${d.info.code.toLowerCase().replace(/(..)/, '$1-')} `, '') && readCode(' ab-c2de7 ') === 'ABC2DE');
        await until('兩人都在', () => e.info?.seats[1]);
        check('空白暱稱', e.info.seats[1]!.name === '礦工');
        d.close(); e.close();
    },

    async 準備與倒數() {
        const { a, b, done } = await pair(false);
        a.link.ready(true);
        await until('看到對方準備', () => b.info.seats[0]!.ready);
        a.link.ready(false);
        await until('取消準備', () => !b.info.seats[0]!.ready);
        b.link.ready(true);
        await wait(100);
        check('一個人準備不會開始', a.info.phase === Phase.LOBBY);
        a.link.ready(true);
        await until('開始', () => a.info.phase === Phase.PLAYING && b.link.predictor!.running);
        a.drive.y = 1;
        const left = b.link.predictor!.countdown(performance.now()), z = a.link.predictor!.view.carts[0].z;
        check('倒數', left > 0.2 && left < 0.75);
        let still = true;
        while (a.link.predictor!.countdown(performance.now()) > 0) { still &&= a.link.predictor!.view.carts[0].z === z; await wait(5); }
        check('倒數時不會動', still);
        await until('起跑', () => b.link.predictor!.view.carts[0].z < z - 1);
        done();
        return `開始前倒數 ${left.toFixed(2)} 秒`;
    },

    async 兩邊畫面一致() {
        const { a, b, done } = await pair(true), far: number[] = [];
        for (let i = 0; i < 400; i++) {
            const t = i / 60;
            Object.assign(a.drive, { y: 1, x: Math.sin(t * 2), yaw: Math.sin(t) * 0.6, punch: i % 50 ? 0 : 1 });
            Object.assign(b.drive, { y: Math.cos(t), x: Math.sin(t * 3), yaw: Math.cos(t) * 0.9, punch: 0 });
            await wait(8);
            const now = performance.now();
            a.frame(now); b.frame(now);
            [0, 1].forEach((k) => { const p = a.link.predictor!.view.carts[k], q = b.link.predictor!.view.carts[k]; far.push(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)); });
        }
        far.sort((x, y) => x - y);
        const [mid, p95] = [far[far.length >> 1], far[Math.floor(far.length * 0.95)]];
        const seen = (pc: Pc) => pc.shown.filter((s) => s.play).map((s) => `${s.event.type}:${s.event.a}:${s.event.b}`).join();
        check(`位置差太多：${p95.toFixed(3)} m`, p95 < 0.05);
        check('兩邊看到的事一樣', a.shown.length && seen(a) === seen(b));
        done();
        return `位置差中位 ${(mid * 100).toFixed(2)} cm、95% ${(p95 * 100).toFixed(2)} cm，${a.shown.filter((s) => s.play).length} 件事兩邊相同`;
    },

    async 斷線自動重連() {
        const { a, b, done } = await pair(true), start = b.link.predictor!.view.carts[1].z;
        a.drive.y = b.drive.y = 1;
        await wait(900);
        let retried = false, paused = 0;
        const cut = performance.now();
        b.link.onChange = () => { retried ||= b.link.retrying; };
        a.link.onChange = () => { if (!paused && a.info?.phase === Phase.PAUSED && a.info.hold > 0 && !a.info.seats[1]!.online) paused = performance.now() - cut; }; // 同一台電腦上幾毫秒就接回來，要在通知到的當下看
        b.unplug();
        await until('隊友看到暫停', () => paused);
        await until('接回來', () => a.info.phase === Phase.PLAYING && b.info?.phase === Phase.PLAYING && !b.link.retrying);
        const back = performance.now() - cut;
        await wait(80); // 倒數中，兩邊都停在伺服器判定的位置
        const now = b.link.predictor!.match.carts[1], at = a.link.predictor!.match.carts[1];
        check('斷線的人知道自己在重連', retried);
        check('座位與存點不變', b.link.me === 1 && now.checkpoint === at.checkpoint && now.z < start - 2 && Math.hypot(now.x - at.x, now.z - at.z) < 0.01);
        const z = now.z;
        await until('又可以開', () => a.link.predictor!.view.carts[1].z < z - 1);
        done();
        return `${paused.toFixed(0)} ms 後暫停，${back.toFixed(0)} ms 後接回`;
    },

    async 重新整理網頁() {
        const { a, b, done } = await pair(true);
        a.drive.y = b.drive.y = 1;
        await wait(900);
        b.quit();
        await until('暫停', () => a.info.phase === Phase.PAUSED);
        await wait(40);
        const at = { ...a.link.predictor!.match.carts[1] };
        check('用憑證回來', await b.back());
        await until('繼續', () => a.info.phase === Phase.PLAYING && b.link.predictor?.running);
        await until('收到狀態', () => b.link.predictor!.tick > 0);
        const c = b.link.predictor!.match.carts[1];
        check('座位、位置、存點都還在', b.link.me === 1 && c.checkpoint === at.checkpoint && Math.hypot(c.x - at.x, c.z - at.z) < 0.5);
        done();
    },

    async 同一個座位在別處打開() {
        const { a, b, done } = await pair(true), copy = new Pc('小熊');
        a.drive.y = b.drive.y = copy.drive.y = 1;
        await wait(500);
        check('接手座位', await copy.back(b.key!));
        await until('原本的視窗知道', () => b.link.trouble === 'taken' && !b.link.info);
        await until('收到狀態', () => copy.link.predictor?.running && copy.link.predictor.tick > 0);
        const z = a.link.predictor!.view.carts[1].z;
        await until('接著開', () => a.link.predictor!.view.carts[1].z < z - 1);
        check('隊友不受影響', copy.link.me === 1 && a.info.phase === Phase.PLAYING && a.info.seats[1]!.online);
        const late = await new client.Client(url).joinById(a.info.code, { name: '', protocol: PROTOCOL, map: DUO_YARD.version, pass: copy.key!.pass, turn: 5 }).then(() => null, (e: Error) => e);
        check('晚到的舊連線不能搶回去', late?.message === 'old' && copy.link.me === 1 && !copy.link.trouble);
        done(); copy.close();
    },

    async 接上的回覆掉了() {
        const { a, b, done } = await pair(true), { key } = b;
        b.quit();
        await until('暫停', () => a.info.phase === Phase.PAUSED);
        for (let i = 0; i < 3; i++) { // 伺服器已經接受，但那台電腦沒收到回覆，線路又斷了
            const ghost = await new client.Client(url).joinById(key!.code, { name: '', protocol: PROTOCOL, map: DUO_YARD.version, pass: key!.pass, turn: Date.now() });
            ghost.reconnection.enabled = false;
            cut(ghost);
            await wait(20);
        }
        check('座位還在', await b.back() && await until('繼續', () => a.info.phase === Phase.PLAYING && b.link.me === 1).then(() => true));
        done();
    },

    async 線路悄悄斷掉() {
        const line = await relay(port), { a, b, done } = await pair(true, via(line.port));
        a.drive.y = b.drive.y = 1;
        await wait(600);
        const cut = performance.now();
        line.hang(true);
        await until('自己發現沒有回應', () => b.link.retrying, 7000);
        const found = performance.now() - cut;
        await until('隊友看到暫停', () => a.info.phase === Phase.PAUSED, 7000);
        const paused = performance.now() - cut, at = { ...a.link.predictor!.match.carts[1] };
        await wait(300);
        line.hang(false);
        const open = performance.now();
        await until('接回來', () => !b.link.retrying && b.info?.phase === Phase.PLAYING && a.info.phase === Phase.PLAYING);
        const back = performance.now() - open;
        await wait(40);
        const now = b.link.predictor!.match.carts[1];
        check('座位與位置不變', b.link.me === 1 && Math.hypot(now.x - at.x, now.z - at.z) < 0.5);
        done(); line.close();
        return `${(found / 1000).toFixed(1)} 秒發現、${(paused / 1000).toFixed(1)} 秒暫停，線路恢復後 ${back.toFixed(0)} ms 接回`;
    },

    async 房主斷線太久() {
        const { a, b, done } = await pair(true), { code } = a.info;
        a.quit();
        await until('暫停', () => b.info.phase === Phase.PAUSED);
        await until('問留下的人', () => b.info.asking && b.info.judge === 1, 3000);
        b.link.verdict(true);
        await until('繼續等', () => !b.info.asking && b.info.hold > 0);
        await until('再問一次', () => b.info.asking, 3000);
        b.link.verdict(false);
        await until('回到準備', () => b.info.phase === Phase.LOBBY && !b.info.seats[0] && b.info.host === 1 && b.info.gone === '小鴨');
        check('被請離後還能回到同一間房', await a.back());
        await until('坐空位', () => b.info.seats[0]?.name === '小鴨' && a.info?.code === code && a.link.me === 0 && !b.info.gone);
        const c = new Pc('第三人');
        a.quit();
        await until('準備畫面也保留座位', () => !b.info.seats[0]?.online);
        check('保留時別人不能坐', !await c.link.join(code, '') && c.link.trouble === 'full');
        await until('過了時間就讓出來', () => !b.info.seats[0], 3000);
        check('別人坐進來', await c.link.join(code, ''));
        check('原本的人回不來', !await a.back() && a.link.trouble === 'full' && !a.key);
        c.close();
        check('房主沒有換回來', b.info.host === 1);
        done();
    },

    async 主動離開() {
        const { a, b, done } = await pair(true);
        b.link.leave();
        check('自己這邊立刻離開', !b.link.info && b.key === null);
        await until('隊友回到準備', () => a.info.phase === Phase.LOBBY && !a.info.seats[1] && a.info.gone === '小熊' && !a.link.predictor!.running);
        done();
    },

    async 兩人都斷線() {
        const { a, b, done } = await pair(true);
        a.drive.y = b.drive.y = 1;
        await wait(500);
        for (const pc of [a, b]) pc.quit();
        await wait(HOLD + 1000);
        check('先回來的人', await a.back());
        await until('等隊友', () => a.info?.phase === Phase.PAUSED && a.info.hold > 0 && !a.info.seats[1]!.online && !a.info.asking);
        check('隊友也回來', await b.back());
        await until('接著玩', () => a.info.phase === Phase.PLAYING && b.info?.phase === Phase.PLAYING && b.link.me === 1 && b.link.predictor!.view.carts[1].z < 0);
        done();
    },

    /** 平板切去通訊軟體傳連結時，網頁會被凍住，房間不能不見。 */
    async 加入時線路不通() {
        const line = await relay(port), a = new Pc('小鴨'), b = new Pc('小熊', via(line.port));
        await a.link.create(a.name);
        await until('房間資料', () => a.info);
        line.hang(true);
        check('等太久就放棄', !await b.link.join(a.info.code, b.name) && b.link.trouble === 'server');
        line.hang(false);
        await wait(150); // 放棄的那條如果還留著，現在就會接通
        check(`再按一次就進得來（${b.link.trouble}）`, await b.link.join(a.info.code, b.name));
        await until('看到朋友', () => a.info.seats[1]?.online);
        for (let i = 0; i < 60; i++) {
            await wait(10);
            check('朋友沒有被擠掉', a.info.seats[1]?.online && !b.link.retrying && b.link.me === 1);
        }
        a.close(); b.close(); line.close();
    },

    async 房主去傳連結() {
        const a = new Pc('小鴨'), b = new Pc('小熊');
        await a.link.create(a.name);
        await until('房間資料', () => a.info);
        const { code } = a.info;
        a.quit();
        await wait(HOLD + 1000);
        check('朋友進得來', await b.link.join(code, b.name));
        await until('看到房主斷線', () => b.info?.seats[0]?.name === '小鴨' && !b.info.seats[0].online && b.info.host === 0);
        check('房主回來', await a.back());
        await until('兩人都在', () => a.info?.seats[1] && b.info.seats[0]!.online && a.link.me === 0 && a.info.host === 0 && !a.info.hold);
        a.quit();
        await until('太久沒回來就讓出座位，朋友當房主', () => !b.info.seats[0] && b.info.host === 1);
        check('還是回得來', await a.back());
        await until('坐空位', () => b.info.seats[0]?.name === '小鴨' && a.info?.host === 1 && a.link.me === 0);
        a.close(); b.close();
    },

    async 房主離開時隊友斷線() {
        const { a, b, done } = await pair(false), { code } = a.info;
        b.quit();
        await until('看到斷線', () => !a.info.seats[1]!.online);
        a.link.leave();
        await wait(100);
        check('隊友回得來', await b.back());
        await until('變成房主', () => b.info?.host === 1 && !b.info.seats[0] && b.info.seats[1]!.online);
        check('房間又在找人', hub || inside(code)!.listing?.name === '小熊的礦車隊');
        done();
    },

    async 太久沒有人操作() {
        const { a, b, done } = await pair(false), { code } = a.info;
        doze(code, RoomCore.times.idle - 400);
        await wait(200);
        b.link.here();
        await wait(400);
        check('有人在操作就不關', a.info && b.info);
        const began = performance.now();
        doze(code, RoomCore.times.idle);
        await until('兩邊都知道原因', () => a.link.trouble === 'asleep' && b.link.trouble === 'asleep', 8000);
        const took = performance.now() - began, c = new Pc('');
        check('座位不留', !a.link.info && !b.link.info && !a.key && !b.key);
        check('房號失效', !await c.link.join(code, '') && c.link.trouble === 'missing');
        if (!hub) await until('房間關掉', () => !matchMaker.getLocalRoomById(code));
        done(); c.close();
        return hub ? `${(took / 1000).toFixed(1)} 秒後關房` : undefined;
    },

    async 一直重連但沒有人操作() {
        const { a, b, done } = await pair(false), { code } = a.info;
        doze(code, RoomCore.times.idle - 300);
        b.unplug();
        await until('接回來', () => !b.link.retrying && b.info);
        doze(code, HERE - 300); // 重連多留的那一分鐘也快用完了
        b.unplug();
        await until('只多留一次', () => a.link.trouble === 'asleep', 2000);
        done();
    },

    async 讓出座位又自動坐回來() {
        const { a, b, done } = await pair(false), { code } = a.info;
        b.quit();
        await until('過了時間就讓出來', () => !a.info.seats[1], 4000);
        doze(code, RoomCore.times.idle - 5000);
        check('坐回空位', await b.back());
        doze(code, HERE - 300);
        await until('不算有人操作，時間到就關房', () => a.link.trouble === 'asleep', 2000);
        done();
    },

    async 斷線後太久沒有人操作() {
        const { a, b, done } = await pair(false), { code } = a.info;
        doze(code, RoomCore.times.idle - 400);
        b.unplug();
        await until('自己接回來', () => !b.link.retrying && b.info);
        await wait(700);
        check('接回來後至少留一分鐘', a.info && b.info);
        for (const pc of [a, b]) pc.quit();
        if (hub) await wait(6000);
        else {
            await wait(100);
            doze(code, RoomCore.times.idle);
            await until('沒有人的房間也會關', () => !matchMaker.getLocalRoomById(code));
        }
        const c = new Pc('');
        check('房號失效', !await c.link.join(code, '') && c.link.trouble === 'missing');
        check('回不去時說房間關了', !await a.back() && a.link.trouble === 'closed' && !a.key);
        done(); c.close();
    },

    async 過關與再來一次() {
        const { a, b, done } = await pair(true), { match } = inside(a.info.code)!.authority;
        await wait(200);
        for (const c of match.carts) c.checkpoint = match.last;
        await until('過關', () => a.info.phase === Phase.FINISHED && b.info.phase === Phase.FINISHED);
        check('成績', a.info.result && a.info.result.time > 0 && a.info.result.punches.length === 2);
        a.link.ready(true); b.link.ready(true);
        await until('新的一輪', () => a.info.phase === Phase.PLAYING && !a.info.result && match.shared === 0);
        await until('兩邊都從頭開始', () => [a, b].every((p) => p.link.predictor!.running && p.link.predictor!.match.shared === 0));
        done();
    },

    async 切到別的分頁() {
        const { a, b, done } = await pair(true);
        a.drive.y = b.drive.y = 1;
        await until('開到有速度', () => a.link.predictor!.view.carts[1].speed > 8);
        b.link.away(true);
        b.frozen = true;
        await until('隊友看得到', () => a.info.seats[1]!.away);
        await until('放開油門', () => a.link.predictor!.match.carts[1].wishZ === 0, 600);
        await wait(700);
        b.frozen = false;
        b.link.away(false);
        await until('回來繼續開', () => a.link.predictor!.match.carts[1].wishZ < 0 && !a.info.seats[1]!.away);
        done();
    },

    async 異常操作() {
        const { a, b, done } = await pair(true), { epoch } = (b.link.predictor as unknown as { info: { epoch: number } }).info, seen = a.link.predictor!;
        const authority = inside(a.info.code)?.authority, box = (authority as unknown as { inboxes: { got: number }[] } | undefined)?.inboxes[1], go = { ...IDLE, y: 1, yaw: Math.PI };
        await wait(300);
        b.frozen = true;
        await wait(300);
        const quiet = box?.got, { z } = seen.match.carts[1], tick = authority?.tick ?? seen.tick;
        for (let i = 0; i < 40; i++) b.raw.sendBytes(Wire.INPUT, randomBytes(i)); // 亂碼
        b.raw.sendBytes(Wire.INPUT, packInputs(epoch, tick + 500, [go])); // 灌到未來
        b.raw.sendBytes(Wire.INPUT, packInputs(epoch + 1, tick + 1, [go])); // 別的回合
        b.raw.sendBytes(Wire.INPUT, packInputs(epoch, 5, [go, go, go])); // 重播舊的
        b.raw.sendBytes(Wire.INPUT, packInputs(epoch, tick, Array(70).fill(go))); // 一次塞太多
        b.raw.send('ready', 'x'); b.raw.send('verdict'); b.raw.send('away', { on: 'yes' });
        await wait(250);
        const now = seen.match.carts[1];
        check(`不合理的操作不能生效（${quiet} → ${box?.got}）`, box?.got === quiet && Math.abs(now.z - z) < 0.05 && a.info.phase === Phase.PLAYING);
        const room = b.raw, left = new Promise<number>((r) => room.onLeave(r));
        for (let i = 0; i < 1500; i++) room.sendBytes(Wire.INPUT, packInputs(epoch, 1, [go])); // 洗版
        check('洗版會被切斷', await Promise.race([left, wait(2000).then(() => 0)]) === 4002);
        check('隊友不受影響', a.link.predictor!.match.carts[0].role === Role.DRIVE);
        done();
    },
};

const [only] = args, began = performance.now();
let failed = 0;
await Promise.all(Object.entries(CASES).filter(([name]) => (!only || name.includes(only)) && !(hub && !only && LOCAL.includes(name))).map(async ([name, work]) => {
    try {
        const note = await work();
        console.log(`✓ ${name}${note ? `：${note}` : ''}`);
    } catch (e) {
        failed++;
        console.log(`✗ ${name}：${(e as Error).stack?.split('\n').slice(0, 3).join(' ')}`);
    }
}));
if (hub && !only) console.log(`－ 大廳版略過：${LOCAL.join('、')}`);
console.log(`${hub ? '大廳' : ''}房間測試 ${failed ? `${failed} 項失敗` : '全部通過'}，${((performance.now() - began) / 1000).toFixed(1)} 秒`);
process.exit(failed ? 1 : 0);
