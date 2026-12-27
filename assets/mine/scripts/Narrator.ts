import { Fx, GameEvent } from './sim/Events';
import type { Match } from './sim/Match';
import { TUNE } from './sim/Tuning';

/** 說給誰聽：這台電腦前面的人是誰、大家的稱呼、怎麼把話顯示出來 */
export interface Audience {
    readonly rules: Match;
    readonly names: readonly string[];
    readonly mine: readonly number[];
    /** 最近發生的一件事，打開選單時看得到，測試時對數字用 */
    lastEvent: string;
    say(text: string, seconds: number): void;
}

const kmh = (speed: number) => (speed * 3.6).toFixed(0);

/** 遊戲裡發生的事都看得到，不用文字再講一遍；只有隊友進出要說是誰。其他的記成一行數字，打開選單才看得到。 */
export function narrate(game: Audience, { type, a, b, p, q }: GameEvent) {
    const { names } = game, name = (i: number) => (game.mine.length === 1 && game.mine[0] === i ? '你' : names[i]), note = (text: string) => { game.lastEvent = text; };
    switch (type) {
        case Fx.ENTER: if (game.mine.indexOf(a) < 0) game.say(`${names[a]} 加入了`, 2); break;
        case Fx.LEAVE: game.say(`${names[a]} 離開了`, 2); break;

        case Fx.HOOK: note(`鉤住　${name(a)} 鉤 ${b < 0 ? '拉環' : name(b)}`); break;
        case Fx.UNHOOK: note(`解開　${name(a)}${b < 0 ? '' : `、${name(b)}`}`); break;
        case Fx.SNAPPED: note(`繩子斷了　${name(a)}${b < 0 ? '' : `、${name(b)}`}`); break;
        case Fx.CRASH: case Fx.SWIPE: note(`${type === Fx.CRASH ? '追撞' : '側撞'}　靠近 ${kmh(p)} km/h　隊友 ${kmh(q)} km/h`); break;
        case Fx.JOIN: note(p ? `迎頭合體　靠近 ${kmh(q)} km/h` : '雙人大球'); break;
        case Fx.PART: note(p ? `分球　${name(p - 1)} 按的` : '自動分球'); break;
        case Fx.GONG: note(p ? `${name(a)} 拉緊${p < 0 ? '左' : '右'}鑼` : `${name(a)}、${name(b)} 一起拉開門`); break;
        case Fx.CLASPED: note(`下井　${name(b)} 吊著 ${name(a)}`); break;
        case Fx.LEVER: note(`開閘　${name(a)} 拉下拉桿${b < 0 ? '' : `，${name(b)} 吊著`}`); break;
        case Fx.SNAP: note(`拉扯分離　${TUNE.tugTime} 秒`); break;
        case Fx.BONK: note(`撞上路障　${kmh(q)} km/h`); break;
        case Fx.WRECK: note(`球破了　當時 ${kmh(q)} km/h`); break;
        case Fx.HANG: note(`掛在崖邊　${name(a)}`); break;
        case Fx.PLUNGE: note(`掉進深谷　${name(a)}`); break;
        case Fx.YANK: note(`繩子一扯　${p.toFixed(1)} m/s`); break;
        case Fx.SAVED: case Fx.FISHED: note(`救援　${name(a)} ${type === Fx.SAVED ? '拉起' : '撈起'} ${name(b)}${q ? `　剩 ${q.toFixed(1)} 秒` : ''}`); break;
        case Fx.NET: note(`護網　${name(a)} 彈回路上`); break;
        case Fx.SLIP: note(`手滑　${name(a)}${b < 0 ? '' : ` 到 ${name(b)} 頭上`}`); break;
        case Fx.ROPED: note(`換人載　${name(a)} 到 ${name(b)} 頭上`); break;
        case Fx.KNOCK: note(`敲頭　${name(a)} 敲 ${name(b)}　第 ${q} 下`); break;
        case Fx.REJOIN: note(`復活　${name(a)}${b < 0 ? '' : ` 接在 ${name(b)} 後面`}`); break;
        case Fx.SPARE: note(p ? '存點圈領新球' : '自動補球'); break;
        case Fx.STRANDED: note('全隊落難'); break;
    }
}
