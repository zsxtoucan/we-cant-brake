import { ARMS, HARMS, wiring } from './Lookout';
import { Fx, GameEvent, RESET_ALL, RESET_ASKED, RESET_PAIR } from './sim/Events';
import { Arm, Harm } from './sim/Layout';
import type { Match } from './sim/Match';
import { TUNE } from './sim/Tuning';

/** 說給誰聽：這台電腦前面的人是誰、大家的稱呼、怎麼把話顯示出來 */
export interface Audience {
    readonly rules: Match;
    readonly names: readonly string[];
    readonly mine: readonly number[];
    readonly online: boolean;
    /** 角落裡最近發生的一件事，給測試時看數字用 */
    lastEvent: string;
    say(text: string, seconds: number, weight?: number): void;
}

const kmh = (speed: number) => (speed * 3.6).toFixed(0);
/** 被定時的危險打中時的說法 */
const HURT: Record<Harm, string> = { [Harm.LAVA]: '被岩漿噴飛了！', [Harm.STEAM]: '被蒸氣沖飛了！', [Harm.CRUSHER]: '被壓碎機壓到了！', [Harm.ICICLE]: '被冰柱砸中了！', [Harm.ROCK]: '被落石砸中了！', [Harm.ROLLER]: '' };

/**
 * 把確定發生的事說給這台電腦前面的人聽。和自己有關的才說得急，只和隊友有關的用比較小的份量，不會蓋掉重要的訊息。
 * say 的第三個數字是份量：0 有空才說、1 一般、2 全隊都要知道。
 */
export function narrate(game: Audience, { type, a, b, p, q }: GameEvent) {
    const { rules, names } = game, { route, work } = rules, alone = game.mine.length === 1, here = (i: number) => game.mine.indexOf(i) >= 0, name = (i: number) => (alone && here(i) ? '你' : names[i]), mine = here(a), hit = here(b), either = mine || hit, own = mine ? 1 : 0;
    const say = game.say.bind(game), note = (text: string) => { game.lastEvent = text; }, me = game.mine[0];
    switch (type) {
        // ---------- 互撞 ----------
        case Fx.MISS: if (mine) say('揮空！靠近前面那台車', 0.7, 0); break;
        case Fx.COUPLED: if (mine) say('已合車！反向拉開再撥', 0.9); break;
        case Fx.PEACE: if (mine) say('這裡要一起合作，先別動手', 0.9); break;
        case Fx.HIT:
            note(`撥人　側向 ${kmh(q)} km/h`);
            if (either) say(mine ? p < 0 ? '← 借過！左前撥開' : '右前撥開！借過 →' : `${name(a)} 把你撥開了！`, 1);
            break;
        case Fx.RAM:
            note(`側撞　橫移 ${kmh(q)} km/h`);
            if (either) say(mine ? `側撞！把 ${name(b)} 頂出去` : `${name(a)} 從旁邊把你頂開了！`, 1);
            break;
        case Fx.CRASH: case Fx.SWIPE:
            note(`${type === Fx.CRASH ? '追撞' : '側撞'}　靠近 ${kmh(p)} km/h　前車 ${kmh(q)} km/h`);
            if (either) say(p > 9 ? '誰把我撞飛了！' : type === Fx.CRASH ? '借過一下！' : '別擠！', 1);
            break;
        case Fx.BOWL: if (either) say('哎唷！看路啊', 0.9); break;
        case Fx.JOIN:
            note(p ? `迎頭合車　靠近 ${kmh(q)} km/h` : '合車');
            if (either) say(p ? '煞不住啦！撞成雙人車！' : '撞成雙人車！各往外拉就會彈開', 1.8);
            break;
        case Fx.SNAP: note(`拉扯分離　${TUNE.tugTime} 秒`); if (either) say('啪！各走各的', 1.1); break;
        case Fx.HOOK: if (either) say(mine ? `鉤住 ${name(b)} 了！繃緊時放手會被甩出去` : `${name(a)} 從後面鉤住你了！`, 1.4); break;
        case Fx.UNHOOK: if (either) say(mine && p > 2 ? '放手！甩出去！' : '拖繩解開了', 0.9); break;
        case Fx.SNAPPED: if (either) say('啪！拖繩繃斷了', 1.1); break;

        // ---------- 救援與搭車 ----------
        case Fx.HANG:
            note(`掛在崖邊　${name(a)}`);
            if (work.tied) { say(mine ? '飛出去了！抓緊繩子' : `${name(a)} 飛出去了！${rules.tie.holders(a).some(here) ? '踩住煞車！' : '先停下來！'}`, 1.4, 2); break; }
            say(alone && mine ? '你掛在崖邊！抓緊等隊友來拉' : `${name(a)} 掛在崖邊！快去拉`, 1.4, 2);
            break;
        case Fx.YANK:
            if (hit) note(`繩子一扯　${p.toFixed(1)} m/s`);
            if (hit && p > q) say(q < 1 ? '頂住了！' : '被扯過去了！踩住煞車！', 0.9, 2);
            break;
        case Fx.GRAB: if (work.tied ? hit : either) say(mine ? '拉住了！踩煞車頂住' : `${name(a)} 拉住你了！`, 0.9, 2); break;
        case Fx.SLACK: if (either) say('繩子脫手了！再拉一次', 1, 2); break;
        case Fx.SAVED: case Fx.FISHED:
            note(`救援　${name(a)} ${type === Fx.SAVED ? '拉起' : '撈起'} ${name(b)}　剩 ${q.toFixed(1)} 秒`);
            say(!either ? `${name(a)} 救回了 ${name(b)}！` : type === Fx.SAVED ? '拉上來了！' : '撈起來了！先搭隊友的車', 1.3, either ? 2 : 0);
            break;
        case Fx.SLIP: note(`手滑　${name(a)} 搭 ${name(b)} 的車`); say(mine ? '手滑了！安全繩送上隊友的車' : `${name(a)} 手滑了，搭上${hit && alone ? '你' : ` ${name(b)} `}的車`, 1.3); break;
        case Fx.ROPED: note(`安全繩　${name(a)} 搭 ${name(b)} 的車`); if (either) say(mine ? '安全繩把你送上隊友的車' : `${name(a)} 搭上你的車`, 1.3); break;
        case Fx.BOARD: if (either) say(mine ? '搭便車！' : `${name(a)} 上車了！`, 1.3); break;
        case Fx.SCOOP: if (either) say(mine ? `${name(b)} 上車了！` : '上車！', 1.3); break;
        case Fx.JUMP: if (mine) say('跳車！', 0.7); break;
        case Fx.PUSH: if (either) say('嘿咻！助推', 0.6, 0); break;
        case Fx.WRECK:
            note(`車子解體　當時 ${kmh(q)} km/h`);
            say(alone && mine ? '你的車解體了！快搭隊友的車' : `${name(a)} 的車解體了！載他一程`, 1.6);
            break;
        case Fx.SPARE: note(p ? '存點圈領新車' : '自動補車'); say(`${name(a)}領到新車！`, 1.2, own); break;
        case Fx.FAR: if (mine) say('再靠近崖邊一點才拉得到', 0.8); break;
        case Fx.STRANDED: say('大家都沒車了……', 1.4, 2); break;
        case Fx.RESET: say(p === RESET_ASKED ? game.online ? '全隊重來，回共同存點' : '' : p === RESET_PAIR ? '整台雙人車掉下去了！' : p === RESET_ALL ? '全隊重生，回共同存點' : '掉下去了！回共同存點', 1.6, 2); break;
        case Fx.CALL: say(mine ? '安全繩送你追上隊伍！' : `${name(a)} 搭安全繩追上來了`, 1.3, own); break;

        // ---------- 路上的東西 ----------
        case Fx.SWEPT: {
            const arm = ARMS[route.sweepers.reduce((best, k) => (Math.abs(k.s - rules.carts[a].at) < Math.abs(best.s - rules.carts[a].at) ? k : best)).look as Arm];
            note(`${arm}　${name(a)}`);
            say(`${name(a)}${mine ? '' : ' '}被${arm}掃飛了！`, 1.1, own);
            break;
        }
        case Fx.BLAST: note(`${HARMS[p as Harm]}　${name(a)}`); say(`${name(a)}${mine ? '' : ' '}${HURT[p as Harm]}`, 1.1, own); break;
        case Fx.BONK: note(`撞上路障　${kmh(q)} km/h`); if (mine) say('撞上了！再快一點車子就會解體', 1); break;
        case Fx.SPRING: if (mine) say('彈出去了！', 0.8); break;
        case Fx.SURGE: if (mine) say('過熱暴衝！！抓好方向', 1, 1); break;
        case Fx.HALT: say(`${mine ? '' : `${name(a)} 踩住踏板，`}${wiring(route, p).done}${mine ? '！踩著別走，讓隊友先過' : '！快過'}`, 1.5); break;
        case Fx.RAILS: say('橋的護欄升起來了！', 1.3); break;
        case Fx.FLAP: say(mine ? '撞開了！後面的快衝' : '閘門撞開了！趁現在衝過去', 1.2, own); break;
        case Fx.FIRST: say(mine ? '過了感應帶！等隊友兩秒內跟上' : `${name(a)} 過感應帶了，快跟上！`, 1.6, 2); break;
        case Fx.OPENED: say('動力門打開了！', 1.5, 2); break;
        case Fx.CRUMBLE: say(route.falls[p].gather ? '橋開始崩了！全速衝過去！' : '後面的路開始崩了！別停！', 1.8, 2); break;
        case Fx.SUNK: say(mine ? '跟著橋掉下去了！回橋頭再衝一次' : `${name(a)} 跟著橋掉下去了`, 1.4, own); break;
        case Fx.GIANT: say('巨型礦車來了！！快跑！', 2, 2); break;
        case Fx.ROLLED: say(`${name(a)}${mine ? '' : ' '}被巨型礦車撞飛了！`, 1.2, own); break;

        // ---------- 全員合作 ----------
        case Fx.TIGHT: say('全部拉緊了！撐住兩秒', 1.6, 2); break;
        case Fx.LOOSE: say(mine ? '你鬆手了！再按住' : `${name(a)} 鬆手了！`, 1.3, 2); break;
        case Fx.BRIDGE: say('橋放下來了，衝！', 1.8, 2); break;
        case Fx.SAIL: say('全員到齊，出發！', 1.6, 2); break;
        case Fx.SHIFT: say(p < 0 ? '換邊！配重推到左邊' : '換邊！配重推到右邊', 1.5, 2); break;
        case Fx.SLIDE: say('失衡了！台子退回去，再來一次', 1.8, 2); break;
        case Fx.DOCK: say('靠岸了！大家都過關', 1.8, 2); break;
        case Fx.RELAY: say(work.group(me).side < 0 ? '換手！輪到你們過去' : '換手！換你們幫隊友', 1.8, 2); break;
        case Fx.CROSSED: say('全員通過！', 1.8, 2); break;
        case Fx.SHUT: say(mine ? '門關上了，把你送回門前' : `${name(a)} 被送回門前了`, 1.3, own); break;
        case Fx.WRONG: say(mine ? '走錯車道！回門前再來一次' : `${name(a)} 走錯車道，被壓飛了`, 1.4, 2); break;
        case Fx.TIED: say('全隊扣上安全繩了！一起走', 1.8, 2); break;
        case Fx.CRACK: say(`${name(a)}${mine ? '' : ' '}撞裂了牆！還要 ${q - p} 個人`, 1.4, 2); break;
        case Fx.BREAK: say('牆垮了！！衝！', 1.8, 2); break;
        case Fx.ENTER: say(mine ? '你加入了！先搭隊友的車，到存點圈領車' : `${name(a)} 加入了！`, 2, 2); break;
        case Fx.LEAVE: say(`${name(a)} 離開了`, 1.6); break;
    }
}
