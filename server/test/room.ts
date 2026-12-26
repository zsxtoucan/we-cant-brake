import { randomBytes } from 'node:crypto';
import { matchMaker } from '@colyseus/core';
import * as sdk from '@colyseus/sdk';
import { IDLE, Role } from '../../assets/mine/scripts/sim/Cart';
import { Cruise } from '../../assets/mine/scripts/sim/Match';
import { MAPS, ROUTE, startsOf, TRIAL } from '../../assets/mine/scripts/sim/Route';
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
    /** 按一下就放開的按鍵 */
    press: Partial<typeof IDLE> = {};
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
        p.frame(now, Math.min(dt, 0.1), () => { const d = { ...this.drive, ...this.press }; this.press = {}; return d; });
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

const NAMES = ['小鴨', '小熊', '小雞', '小蛙', '小企鵝', '水豚'];

/** 大家按準備，房主按開始。 */
async function launch(pcs: Pc[]) {
    const host = pcs.find((pc) => pc.link.me === pc.info.host)!, rest = pcs.filter((pc) => pc !== host);
    for (const pc of rest) pc.link.ready(true);
    await until('大家都準備好', () => rest.every((pc) => host.info.seats[pc.link.me]?.ready));
    host.link.ready(true);
    await until('開始', () => pcs.every((pc) => pc.info.phase === Phase.PLAYING && pc.link.predictor!.running));
}

/** n 台電腦進同一間房，第一台是房主；start 是要不要開始玩並等倒數結束，via 可以讓某一台走別的線路。 */
async function crowd(n: number, start: boolean, via: Record<number, string> = {}) {
    const pcs = NAMES.slice(0, n).map((name, i) => new Pc(name, via[i])), [host, ...rest] = pcs;
    check('建房', await host.link.create(host.name));
    await until('房間資料', () => host.info);
    for (const pc of rest) check(`${pc.name}加入`, await pc.link.join(host.info.code, pc.name));
    await until('大家都在', () => pcs.every((pc) => pc.info?.seats.filter(Boolean).length === n));
    if (start) {
        await launch(pcs);
        await until('倒數結束', () => pcs.every((pc) => pc.link.predictor!.countdown(performance.now()) === 0));
    }
    return { pcs, done: () => { for (const pc of pcs) pc.close(); } };
}

async function pair(start: boolean, second?: string) {
    const { pcs: [a, b], done } = await crowd(2, start, second ? { 1: second } : {});
    return { a, b, done };
}

/** 要直接改伺服器裡面才測得到，大廳版略過；規則是同一份程式 */
const LOCAL = ['過關與再來一次', '過關後才進來', '太久沒有人操作', '斷線後太久沒有人操作', '一直重連但沒有人操作', '讓出座位又自動坐回來'];

const CASES: Record<string, () => Promise<string | void>> = {
    async 建房與房號加入() {
        const { a, b, done } = await pair(false);
        check('房號格式', /^[A-HJKMNP-Z2-9]{6}$/.test(a.info.code));
        check('座位', a.link.me === 0 && b.link.me === 1 && a.info.host === 0);
        check('暱稱', a.info.seats[0]!.name === '小鴨' && a.info.seats[1]!.name === '小熊');
        const c = new Pc('第三人');
        check('打錯房號', !await c.link.join('QQQQQQ', 'x') && c.link.trouble === 'missing');
        const pass = 'x'.repeat(32), turn = 1;
        for (const options of [{ protocol: PROTOCOL + 1, map: MAPS, pass, turn }, { protocol: PROTOCOL, map: 'old', pass, turn }, { protocol: PROTOCOL, map: MAPS }, {}]) {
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
        b.link.ready(true);
        await until('看到對方準備', () => a.info.seats[1]!.ready);
        b.link.ready(false);
        await until('取消準備', () => !a.info.seats[1]!.ready);
        a.link.ready(true);
        await wait(100);
        check('朋友還沒準備，房主不能開始', a.info.phase === Phase.LOBBY);
        b.link.ready(true);
        await until('朋友準備好', () => a.info.seats[1]!.ready);
        await wait(60);
        check('房主沒按就不會開始', a.info.phase === Phase.LOBBY);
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

    async 四個人的畫面一致() {
        const { pcs, done } = await crowd(4, true), [a, ...rest] = pcs, far: number[] = [];
        for (let i = 0; i < 400; i++) {
            const t = i / 60;
            pcs.forEach((pc, k) => Object.assign(pc.drive, { y: k % 2 ? Math.cos(t + k) : 1, x: Math.sin(t * (2 + k / 2)), yaw: Math.sin(t + k) * 0.7, punch: (i + k * 13) % 100 ? 0 : 1, pull: (i + k * 13) % 100 < 70 }));
            await wait(8);
            const now = performance.now();
            for (const pc of pcs) pc.frame(now);
            for (const pc of rest) a.link.predictor!.view.carts.forEach((p, k) => { const q = pc.link.predictor!.view.carts[k]; if (p.here) far.push(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)); });
        }
        far.sort((x, y) => x - y);
        const [mid, p95] = [far[far.length >> 1], far[Math.floor(far.length * 0.95)]];
        const seen = (pc: Pc) => pc.shown.filter((s) => s.play).map((s) => `${s.event.type}:${s.event.a}:${s.event.b}`).sort().join(); // 同一瞬間的兩件事，先後可能不同
        check(`位置差太多：${p95.toFixed(3)} m`, p95 < 0.05);
        check('每個人看到的事一樣', a.shown.length && rest.every((pc) => seen(pc) === seen(a)));
        done();
        return `位置差中位 ${(mid * 100).toFixed(2)} cm、95% ${(p95 * 100).toFixed(2)} cm，${a.shown.filter((s) => s.play).length} 件事四邊相同`;
    },

    async 六個人與滿房() {
        const { pcs, done } = await crowd(6, false), [a, , , , , f] = pcs, g = new Pc('第七人'), { code } = a.info;
        check('照進來的順序坐', pcs.every((pc, i) => pc.link.me === i && pc.info.host === 0 && pc.info.seats[i]!.name === NAMES[i]));
        await until('準備畫面就看得到六台車', () => pcs.every((pc) => pc.link.predictor?.match.roster.length === 6));
        check('滿房', !await g.link.join(code, 'x') && g.link.trouble === 'full');
        f.quit();
        await until('看到斷線', () => !a.info.seats[5]!.online);
        check('斷線的人座位留著', !await g.link.join(code, 'x') && g.link.trouble === 'full');
        for (const pc of pcs.slice(1, 5)) pc.link.ready(true);
        a.link.ready(true);
        await wait(100);
        check('少一個人就還不能開始', a.info.phase === Phase.LOBBY);
        check('本人回得來', await f.back());
        await until('又到齊', () => a.info.seats[5]!.online && f.link.me === 5);
        await launch(pcs);
        await until('六個人都起跑', () => pcs.every((pc) => pc.link.predictor!.countdown(performance.now()) === 0));
        done(); g.close();
    },

    async 中途加入與離開() {
        const { pcs, done } = await crowd(4, true), [a, b, c, d] = pcs, e = new Pc('晚到的人'), { code } = a.info, all = [...pcs, e], alone = (pc: Pc) => pc.link.predictor!.match;
        for (const pc of all) pc.drive.y = 1;
        await wait(600);
        check('玩到一半也進得來', await e.link.join(code, e.name));
        await until('大家看到他', () => pcs.every((pc) => pc.info.seats[4]?.name === e.name && alone(pc).carts[4].here));
        await until('他進到同一場遊戲', () => e.info?.phase === Phase.PLAYING && e.link.me === 4 && alone(e).roster.length === 5);
        await until('先搭隊友的車', () => all.every((pc) => alone(pc).carts[4].role === Role.RIDE));
        check('其他人沒有停下來', pcs.every((pc) => pc.info.phase === Phase.PLAYING && pc.link.predictor!.countdown(performance.now()) === 0));
        c.link.leave();
        await until('少一個人繼續玩', () => [a, b, d, e].every((pc) => pc.info.gone === '小雞' && !pc.info.seats[2] && pc.info.phase === Phase.PLAYING && !alone(pc).carts[2].here));
        a.link.leave();
        await until('房主離開就換人，還是繼續玩', () => b.info.host === 1 && !b.info.seats[0] && b.info.phase === Phase.PLAYING && alone(b).roster.length === 3);
        d.link.leave(); e.link.leave();
        await until('剩一個人就回到準備', () => b.info.phase === Phase.LOBBY && b.info.seats.filter(Boolean).length === 1 && !b.link.predictor!.running);
        done(); e.close();
    },

    async 斷線的人讓大家先玩() {
        const { pcs, done } = await crowd(4, true), [a, b, , d] = pcs;
        await wait(300);
        d.quit();
        await until('先停下來等他', () => a.info.phase === Phase.PAUSED && a.info.hold > 0);
        b.link.verdict(false);
        await wait(80);
        check('不是房主不能決定', a.info.phase === Phase.PAUSED && a.info.seats[3]);
        a.link.verdict(false);
        await until('三個人先玩', () => a.info.phase === Phase.PLAYING && !a.info.seats[3] && a.info.gone === '小蛙' && a.link.predictor!.match.roster.length === 3);
        check('他回得來', await d.back());
        await until('回來就直接加入', () => pcs.every((pc) => pc.info?.phase === Phase.PLAYING && pc.link.predictor!.match.roster.length === 4) && d.link.me === 3);
        done();
    },

    async 從後面的段落開始() {
        const { a, b, done } = await pair(false), fourth = ROUTE.stops.findIndex((s) => s.name === '第 4 段');
        b.link.start(fourth);
        for (const stop of [4, 99, -1, ROUTE.stops.length - 1, 'x']) a.raw.send('start', { route: 0, stop });
        a.raw.send('start');
        await wait(100);
        check('只有房主能選，而且只能選有名字的段落', a.info.start === 0);
        a.link.start(fourth);
        await until('大家都看到車子移過去', () => [a, b].every((pc) => pc.info.start === fourth && pc.link.predictor!.match.carts[1].at > 1150));
        await launch([a, b]);
        await until('從那裡出發，之前的機關都開著', () => [a, b].every((pc) => pc.link.predictor!.match.mine.done === 1 && pc.link.predictor!.match.shared === fourth));
        b.link.leave();
        await until('回到準備，還記得走到哪裡', () => a.info.phase === Phase.LOBBY && a.info.start === fourth);
        done();
    },

    async 房主換路線() {
        const { a, b, done } = await pair(false), rules = (pc: Pc) => pc.link.predictor!.match, [, second] = startsOf(TRIAL), size = rules(a).size, on = (pc: Pc, route: number) => pc.info.route === route && rules(pc).route === [ROUTE, TRIAL][route];
        b.link.start(second, 1);
        for (const choice of [{ route: 2, stop: 0 }, { route: -1, stop: 0 }, { route: '1', stop: 0 }, { route: 1, stop: second + 1 }, { route: 1, stop: 40 }, { route: 1 }, { stop: second }]) a.raw.send('start', choice);
        await wait(100);
        check('只有房主能換，而且只能選有的路線與段落', [a, b].every((pc) => on(pc, 0) && pc.info.start === 0));
        a.link.start(second, 1);
        await until('兩邊都換到試玩路線', () => [a, b].every((pc) => on(pc, 1) && pc.info.start === second && Math.abs(rules(pc).carts[1].at - TRIAL.stops[second].s) < 12));
        check('狀態的大小跟著換', rules(a).size !== size);
        const late = new Pc('晚到的人');
        check('換了之後也進得來', await late.link.join(a.info.code, late.name));
        await until('進來就是試玩路線', () => late.info && on(late, 1) && rules(late).roster.length === 3);
        await launch([a, b, late]);
        a.drive.y = b.drive.y = 1;
        await until('從那裡起跑', () => [a, b, late].every((pc) => rules(pc).carts[0].at > TRIAL.stops[second].s + 3));
        a.link.start(0, 0);
        b.quit();
        await until('看到斷線', () => !a.info.seats[1]!.online);
        check('開始之後不能換', on(a, 1));
        check('斷線的人回得來', await b.back());
        await until('回來還是同一場', () => b.info?.phase === Phase.PLAYING && on(b, 1) && rules(b).carts[0].at > TRIAL.stops[second].s + 3);
        b.link.leave(); late.link.leave();
        await until('回到準備，還是試玩路線', () => a.info.phase === Phase.LOBBY && on(a, 1));
        a.link.start(0, 0);
        await until('換回完整路線', () => on(a, 0) && a.info.start === 0 && rules(a).size === size && rules(a).carts[0].here && rules(a).carts[0].at === ROUTE.stops[0].s);
        done(); late.close();
    },

    async 自動滑行由房主決定() {
        const { a, b, done } = await pair(false), pace = (pc: Pc) => pc.link.predictor!.match.pace.cruise;
        b.link.cruise(Cruise.OFF);
        for (const cruise of [3, -1, 0.5, '1', null]) a.raw.send('cruise', { cruise });
        a.raw.send('cruise');
        await wait(100);
        check('只有房主能選，而且只能選那三種', a.info.cruise === Cruise.TRIAL);
        a.link.cruise(Cruise.ALL);
        await until('大家都看到', () => [a, b].every((pc) => pc.info.cruise === Cruise.ALL));
        await launch([a, b]);
        await until('兩邊的規則一起換', () => [a, b].every((pc) => pace(pc) === Cruise.ALL));
        a.link.cruise(Cruise.OFF);
        await wait(100);
        check('開始之後不能改', a.info.cruise === Cruise.ALL && [a, b].every((pc) => pace(pc) === Cruise.ALL));
        const cart = (pc: Pc) => pc.link.predictor!.match.carts[0];
        a.drive.y = 1;
        await until('開出起點的停車區', () => !cart(a).at || !a.link.predictor!.match.parking(cart(a).at + 1), 8000);
        a.drive.y = 0;
        await wait(1200);
        check('放開之後還是一直往前滑', [a, b].every((pc) => cart(pc).speed > 4));
        done();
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
        const late = await new client.Client(url).joinById(a.info.code, { name: '', protocol: PROTOCOL, map: MAPS, pass: copy.key!.pass, turn: 5 }).then(() => null, (e: Error) => e);
        check('晚到的舊連線不能搶回去', late?.message === 'old' && copy.link.me === 1 && !copy.link.trouble);
        done(); copy.close();
    },

    async 接上的回覆掉了() {
        const { a, b, done } = await pair(true), { key } = b;
        b.quit();
        await until('暫停', () => a.info.phase === Phase.PAUSED);
        for (let i = 0; i < 3; i++) { // 伺服器已經接受，但那台電腦沒收到回覆，線路又斷了
            const ghost = await new client.Client(url).joinById(key!.code, { name: '', protocol: PROTOCOL, map: MAPS, pass: key!.pass, turn: Date.now() });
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
        check('座位與位置不變', b.link.me === 1 && Math.hypot(now.x - at.x, now.z - at.z) < 0.5 + 17 * (performance.now() - open) / 1000); // 接回來之後已經又往前開了一點
        done(); line.close();
        return `${(found / 1000).toFixed(1)} 秒發現、${(paused / 1000).toFixed(1)} 秒暫停，線路恢復後 ${back.toFixed(0)} ms 接回`;
    },

    async 房主斷線太久() {
        const { a, b, done } = await pair(true), { code } = a.info;
        a.quit();
        await until('暫停', () => b.info.phase === Phase.PAUSED);
        b.link.verdict(false);
        await wait(50);
        check('只剩一個人，要等保留時間過完才能決定', b.info.phase === Phase.PAUSED);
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
        check('別人坐別的位子', await c.link.join(code, c.name));
        await until('沒有搶走保留的座位', () => b.info.seats[2]?.name === c.name && b.info.seats[0]?.name === '小鴨');
        await until('過了時間就讓出來', () => !b.info.seats[0], 3000);
        check('房主沒有換回來', b.info.host === 1);
        c.close(); done();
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
        for (const i of match.roster) match.carts[i].checkpoint = match.last;
        await until('過關', () => a.info.phase === Phase.FINISHED && b.info.phase === Phase.FINISHED);
        const { result } = a.info;
        check('成績', result && result.time > 0 && result.chain >= 0 && result.men.length === 6 && result.men[1]?.name === '小熊' && result.men[1].far >= 0 && !result.men[2]);
        await launch([a, b]);
        check('新的一輪', !a.info.result && match.shared === 0);
        await until('兩邊都從頭開始', () => [a, b].every((p) => p.link.predictor!.match.shared === 0));
        done();
    },

    async 過關後才進來() {
        const { a, b, done } = await pair(true), { match } = inside(a.info.code)!.authority, c = new Pc('第三人'), finish = async () => { for (const i of match.roster) match.carts[i].checkpoint = match.last; await until('過關', () => a.info.phase === Phase.FINISHED); };
        await finish();
        check('進得來', await c.link.join(a.info.code, c.name));
        await until('先看成績', () => c.info?.phase === Phase.FINISHED && c.info.result && match.roster.length === 2);
        a.press = b.press = { retry: true };
        await until('兩個人在終點按重來，三個人一起重新開始', () => [a, b, c].every((pc) => pc.info?.phase === Phase.PLAYING && pc.link.predictor!.match.roster.length === 3 && pc.link.predictor!.match.shared === 0));
        await finish();
        b.link.leave();
        await until('有人看完成績先走，畫面不變', () => a.info.phase === Phase.FINISHED && !a.info.seats[1] && a.info.result?.men[1]?.name === '小熊');
        await launch([a, c]);
        await until('剩下的人再玩一次', () => match.roster.join() === '0,2' && match.shared === 0);
        done(); c.close();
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
