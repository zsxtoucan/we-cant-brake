import { Bot } from '../sim/Bot';
import { Cart, Drive, IDLE, Role } from '../sim/Cart';
import { Fx } from '../sim/Events';
import { Match } from '../sim/Match';
import { ROUTE } from '../sim/Route';
import { DT } from '../sim/Tuning';
import type { Session, Shown } from './Session';
import { View } from './View';

/** 每位電腦隊友喜歡靠哪邊開、平常開多快 */
const HABITS = [[0, 12], [-0.55, 12.4], [0.55, 12], [-0.25, 11.6], [0.3, 11.8], [0.85, 11.4]];
/** 練習時，玩家做到了這些事，電腦隊友就不必再停著等 */
const DONE = new Set([Fx.HIT, Fx.CRASH, Fx.SWIPE, Fx.JOIN, Fx.SAVED, Fx.FISHED, Fx.BOARD, Fx.SCOOP, Fx.SLIP, Fx.ROPED, Fx.RESET]);
/** 玩家開到所有隊友前面這麼遠，也不用再等 m */
const PAST = 8;

/** 電腦隊友在等什麼：沒有、等玩家先動一下、停在原地給玩家練習 */
enum Rest { NONE, START, DRILL }

/** 單機練習：同一份規則直接在這台電腦上跑，隊友由電腦駕駛，或由第二位玩家用同一台電腦開。 */
export class Practice implements Session {
    readonly match = new Match(ROUTE);
    readonly view = new View(this.match);
    /** 第二台車由電腦開；關掉就給第二位玩家 */
    botOn = true;
    /** 連你一共幾個人、從第幾個存點出發 */
    players = 4;
    stop = 0;
    private bots: Bot[] = [];
    private rest = Rest.NONE;
    private left = 0;
    private readonly shown: Shown[] = [];

    /** 由電腦駕駛。 */
    private auto(i: number) {
        return i > 1 || i === 1 && this.botOn;
    }

    frame(_now: number, dt: number, hand: (i: number) => Drive) {
        const { match } = this;
        this.left += Math.min(dt, 0.1);
        for (; this.left >= DT; this.left -= DT) {
            const list = match.carts.map((c, i) => (!c.here ? IDLE : !this.auto(i) ? hand(i) : this.rest ? { ...IDLE, yaw: match.spots[i].yaw } : this.bots[i].think(match, DT)));
            const mine = list.filter((_, i) => !this.auto(i)), retry = mine.some((d) => d.retry);
            if (this.rest === Rest.START && mine.some((d) => d.x || d.y || d.punch || d.act) || this.rest === Rest.DRILL && this.passed()) this.rest = Rest.NONE;
            match.step(list.map((d) => ({ ...d, retry }))); // 單機時一個人按就重來
            this.view.advance();
            for (const event of match.events) {
                if (this.rest === Rest.DRILL && DONE.has(event.type)) this.rest = Rest.NONE;
                for (const b of this.bots) b.hear(event);
                this.shown.push({ event, age: 0, play: true, sure: true });
            }
        }
        this.view.draw(this.left / DT, dt);
    }

    private passed() {
        const { carts, roster } = this.match, ahead = (c: Cart) => carts[0].at > c.at + PAST;
        return roster.every((i) => i === 0 || ahead(carts[i]) || carts[i].role === Role.HANG);
    }

    /** 照 players 與 stop 開始新的一輪；電腦隊友等玩家先動。 */
    start(players = this.players, stop = this.stop) {
        this.bots = HABITS.map(([lane, pace], i) => new Bot(i, lane, pace));
        this.match.begin(HABITS.slice(0, players).map((_, i) => i), stop);
        this.match.events.length = this.shown.length = 0;
        this.rest = Rest.START;
        this.view.reset();
    }

    /** 擺好練習的場面：list 是前幾位的位置，其他人排在 parked 後面停著。mess 可以再改車的狀態。 */
    drill(list: { s: number; d: number }[], parked: number, checkpoint: number, mess?: (match: Match) => void) {
        const { match } = this, row = match.roster.map((_, k) => list[k] ?? { s: parked - 5 * ((k - list.length) >> 1), d: (k - list.length) % 2 ? 4 : -4 });
        match.place(row, checkpoint, 0);
        mess?.(match);
        for (const b of this.bots) b.reset();
        this.rest = Rest.DRILL;
        this.view.reset();
    }

    take() {
        return this.shown.splice(0);
    }
}
