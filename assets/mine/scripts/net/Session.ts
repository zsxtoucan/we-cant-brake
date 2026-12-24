import type { Drive } from '../sim/Cart';
import type { GameEvent } from '../sim/Events';
import type { Match } from '../sim/Match';
import type { View } from './View';

/** 這一幀要演出的事。 */
export interface Shown {
    event: GameEvent;
    /** 幾秒前發生的；晚知道的動畫從中間接著播 */
    age: number;
    /** 要播特效嗎；同一件事只播一次 */
    play: boolean;
    /** 已經確定發生（伺服器判定，或單機）；文字等到確定才顯示，不會先說「撞到了」又收回 */
    sure: boolean;
}

/** 一場遊戲的來源：單機練習或連線。畫面只看這裡，不必知道有沒有網路。 */
export interface Session {
    readonly match: Match;
    readonly view: View;
    /** 推進到這一刻。now 是毫秒，hand 讀第 i 位玩家現在的操作（只有真的要推進新的一步時才會呼叫）。 */
    frame(now: number, dt: number, hand: (i: number) => Drive): void;
    /** 取出要演出的事，取過就清掉。 */
    take(): Shown[];
}
