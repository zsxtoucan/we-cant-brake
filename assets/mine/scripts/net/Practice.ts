import { Bot } from '../sim/Bot';
import { Course } from '../sim/Course';
import { DUO_YARD } from '../sim/DuoYard';
import type { Drive } from '../sim/Cart';
import { Match } from '../sim/Match';
import { DT } from '../sim/Tuning';
import type { Session, Shown } from './Session';
import { View } from './View';

/** 單機練習：同一份規則直接在這台電腦上跑，另一台車由陪練車或第二位玩家駕駛。 */
export class Practice implements Session {
    readonly match = new Match(new Course(DUO_YARD));
    readonly view = new View(this.match);
    readonly bot = new Bot(1, 0);
    botOn = true;
    private left = 0;
    private readonly shown: Shown[] = [];

    frame(_now: number, dt: number, hand: (i: number) => Drive) {
        this.left += Math.min(dt, 0.1);
        for (; this.left >= DT; this.left -= DT) {
            const mine = hand(0), other = this.botOn ? this.bot.think(this.match, DT) : hand(1);
            mine.retry = other.retry = mine.retry || other.retry; // 單機時一個人按就重來
            this.match.step([mine, other]);
            this.view.advance();
            for (const event of this.match.events) {
                this.bot.hear(event);
                this.shown.push({ event, age: 0, play: true, sure: true });
            }
        }
        this.view.draw(this.left / DT, dt);
    }

    /** 從頭開始。 */
    start() {
        this.match.begin();
        this.bot.reset();
        this.match.events.length = this.shown.length = 0;
        this.refresh();
    }

    /** 直接改了車的位置之後呼叫。 */
    refresh() {
        this.view.reset();
    }

    take() {
        return this.shown.splice(0);
    }
}
