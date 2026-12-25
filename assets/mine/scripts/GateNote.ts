import { Role } from './sim/Cart';
import type { Match } from './sim/Match';
import { Job, Pass, Task } from './sim/Layout';
import { TUNE } from './sim/Tuning';
import { Phase } from './sim/Work';

/** 每個人在機關裡的進度：還沒到、就位了、正在出力（或做完了）、出錯 */
export enum Duty { AWAY, READY, WORKING, SLIP }

/** 指示的語氣，畫面依它換底色：平常、要動手、警告、做得好 */
export enum Tone { CALM, ACT, WARN, GOOD }

interface Advice {
    /** 給自己的指示 */
    text: string;
    tone: Tone;
    /** 整體進度 0～1；-1 是還沒開始 */
    progress: number;
    /** 每位在玩的人的進度，順序和 match.roster 相同 */
    duties: Duty[];
    /** 還在開車：前方的危險比這個說明急 */
    soft?: boolean;
}
export interface GateNote extends Advice { title: string }

/** 操作鍵的說法，鍵盤與手指不同：按住互動鍵、推配重、打信號。 */
export interface Words { act: string; sides: string; point: string }

interface Ask { match: Match; i: number; task: Task; words: Words; /** 把幾個人說成一句話 */ list(ids: number[]): string }

/** 機關的說明從工作區前面幾公尺開始顯示 */
const EARLY = 14;
/** 接力要按住的是什麼，順序和 Pass 相同 */
const VALVES: Record<Pass, string> = { [Pass.LAVA]: '冷卻閥', [Pass.WATER]: '水閘', [Pass.POWER]: '電門', [Pass.SPRING]: '擋板' };
/** 報路的三條車道 */
export const WAYS = ['左邊', '中間', '右邊'];

/** 第 i 位玩家在機關附近時要看到的說明；不在附近就是 null。names 是大家的稱呼。 */
export function gateNote(match: Match, i: number, names: readonly string[], words: Words): GateNote | null {
    const { work, carts } = match, { task } = work, c = carts[i];
    if (!task || !c.here || !work.carrying && (c.at < task.from - EARLY || c.at > task.to + 2)) return null;
    const list = (ids: number[]) => (ids.length > 2 ? `${ids.length} 個人` : ids.map((j) => (j === i ? '你' : names[j])).join('、'));
    return { title: task.name, ...ADVICE[task.job]({ match, i, task, words, list }) };
}

/** 走到自己的光圈：坐在別人頭上時由駕駛開過去。 */
function toPost({ match, i }: Ask, where: string) {
    return match.carts[i].role === Role.RIDE ? '等駕駛開進他的光圈' : `開進${where}光圈（綠色箭頭）`;
}

function winch(ask: Ask): Advice {
    const { match, i, words, list } = ask, { work, roster, carts } = match, { state } = work, duties = roster.map((j) => (work.tight(j) ? Duty.WORKING : work.ready(j) ? Duty.READY : Duty.AWAY));
    if (state.phase === Phase.DROP) return { duties, text: '橋放下來了！', tone: Tone.GOOD, progress: 1 };
    const { side, row } = work.group(i), slack = roster.filter((j) => j !== i && !work.tight(j)), progress = state.hold > 0 ? state.hold / TUNE.winchHold : -1;
    if (!work.ready(i)) return { duties, text: toPost(ask, `${side < 0 ? '左' : '右'}邊第 ${row + 1} 個`), tone: Tone.ACT, progress };
    if (!carts[i].grip) return { duties, text: `${words.act}，拉緊鋼索！`, tone: Tone.ACT, progress };
    if (slack.length) return { duties, text: `拉住別放！還缺 ${list(slack)}`, tone: Tone.CALM, progress };
    return { duties, text: '大家撐住！橋快下來了', tone: Tone.GOOD, progress };
}

function ferry({ match, i, task, words, list }: Ask): Advice {
    const { work, roster } = match, { state, hands } = work, pulls = work.pulls(i);
    if (state.phase === Phase.WAIT) {
        const away = roster.filter((j) => !work.ready(j)), duties = roster.map((j) => (work.ready(j) ? Duty.READY : Duty.AWAY));
        return { duties, progress: -1, tone: work.ready(i) ? Tone.CALM : Tone.ACT, text: !work.ready(i) ? '開上台子，停好' : away.length ? `等 ${list(away)} 上來` : '出發！' };
    }
    const good = (j: number) => (work.pulls(j) ? work.tight(j) : work.framed(j)), duties = roster.map((j) => (good(j) ? Duty.WORKING : state.slide > 0.25 ? Duty.SLIP : Duty.READY)), progress = work.travelled(task);
    if (state.phase === Phase.SETTLE) return { duties, progress, tone: Tone.ACT, text: `你負責${pulls ? `拉繩：${words.act}，不要放` : `配重：用${words.sides}把配重推進亮框`}` };
    if (state.phase === Phase.BACK) return { duties, progress, tone: Tone.WARN, text: '失衡了！退回去再來一次' };
    const bad = roster.filter((j) => !good(j)), { warning } = work;
    if (!pulls && warning >= 0) return { duties, progress, tone: Tone.WARN, text: `亮框要換到${work.side > 0 ? '左' : '右'}邊了　${Math.ceil(warning)}` };
    if (!good(i)) return { duties, progress, tone: state.slide > 0.25 ? Tone.WARN : Tone.ACT, text: pulls ? `${words.act}，拉住繩子！` : `${hands[i].weight < work.side * TUNE.frameAt ? '往右' : '往左'}推，讓配重進亮框` };
    return { duties, progress, tone: bad.length ? Tone.CALM : Tone.GOOD, text: bad.length ? `穩住！等 ${list(bad)}` : pulls ? '很好，拉住別放' : '很好，穩住！' };
}

/** 接力與報路：這一棒誰守著、誰要過去、還差誰。 */
function shift({ match, task }: Ask) {
    const { work, roster, spots } = match, { leg } = work.state, scout = task.job === Job.SCOUT, over = (j: number) => spots[j].s > task.end;
    const slack = roster.filter((j) => work.holds(j) && !work.tight(j)), pass = roster.filter((j) => !work.holds(j)), done = (j: number) => over(j) && (scout || !!leg || work.tight(j)), left = pass.filter((j) => !done(j));
    const duties = roster.map((j) => (work.holds(j) ? work.tight(j) ? Duty.WORKING : work.ready(j) ? Duty.READY : Duty.AWAY : done(j) ? Duty.WORKING : over(j) ? Duty.READY : Duty.AWAY));
    return { slack, left, over, duties, progress: (leg + (pass.length - left.length) / Math.max(1, pass.length)) / 2 };
}

function relay(ask: Ask): Advice {
    const { match, i, task, words, list } = ask, { work, spots } = match, { slack, left, over, duties, progress } = shift(ask), valve = VALVES[task.pass], tell = (text: string, tone: Tone): Advice => ({ duties, progress, text, tone });
    if (work.holds(i) || !work.state.leg && over(i)) {
        if (!work.ready(i)) return tell(toPost(ask, over(i) ? '對岸的' : '自己的'), Tone.ACT);
        if (!work.tight(i)) return tell(`${words.act}，${work.holds(i) ? `打開${valve}` : '準備換手'}！`, Tone.ACT);
        if (!work.holds(i)) return tell(left.length ? `按住！等 ${list(left)} 過來` : '換手！', Tone.CALM);
        return slack.length ? tell(`按住別放！還缺 ${list(slack)}`, Tone.CALM) : tell(left.length ? `別放手！等 ${list(left)} 過去` : '大家都過去了！', Tone.GOOD);
    }
    if (over(i)) return tell(left.length ? `過來了！等 ${list(left)}` : '全員通過！', Tone.GOOD);
    if (spots[i].s > task.start) return tell('快衝過去！隊友一放手就會關上', Tone.WARN);
    return work.open ? tell('路開了，衝過去！', Tone.ACT) : tell(slack.length ? `在門前等，${list(slack)} 正要打開${valve}` : '準備好！路就要開了', Tone.CALM);
}

function scout(ask: Ask): Advice {
    const { match, i, words, list } = ask, { work } = match, { slack, left, over, duties, progress } = shift(ask), tell = (text: string, tone: Tone): Advice => ({ duties, progress, text, tone });
    if (work.holds(i)) {
        if (!work.ready(i)) return tell(toPost(ask, '觀察台的'), Tone.ACT);
        const { drift, weight } = work.hands[i];
        return drift ? tell(`你正在報：走${WAYS[weight + 1]}`, Tone.GOOD) : tell(`看左邊的燈號圖，${words.point}報路`, Tone.ACT);
    }
    if (over(i)) return tell(left.length ? `過來了！等 ${list(left)}` : '全員通過！', Tone.GOOD);
    if (!work.open) return tell(slack.length ? `在門前等 ${list(slack)} 到觀察台` : '準備好！門就要開了', Tone.CALM);
    const { signal } = work;
    return signal === null ? tell('停在這一排前面，聽隊友報路', Tone.WARN) : tell(`隊友報路：走${WAYS[signal + 1]}！`, Tone.ACT);
}

function rope({ match, i, task, list }: Ask): Advice {
    const { work, roster, spots, carts } = match, over = (j: number) => spots[j].s > task.end;
    if (!work.tied) {
        const away = roster.filter((j) => !work.ready(j)), duties = roster.map((j) => (work.ready(j) ? Duty.READY : Duty.AWAY));
        return { duties, progress: -1, tone: work.ready(i) ? Tone.CALM : Tone.ACT, text: !work.ready(i) ? '開上前面的台子停好，扣上安全繩' : away.length ? `等 ${list(away)} 上來扣繩子` : '扣好了，出發！' };
    }
    const hung = roster.filter((j) => carts[j].role === Role.HANG), left = roster.filter((j) => !over(j)), last = Math.min(...roster.map((j) => spots[j].s));
    const duties = roster.map((j) => (carts[j].role === Role.HANG ? Duty.SLIP : over(j) ? Duty.WORKING : Duty.READY)), progress = Math.max(0, Math.min(1, (last - task.start) / (task.end - task.start)));
    if (hung.length && hung.indexOf(i) < 0) return { duties, progress, tone: Tone.WARN, text: `${list(hung)} 掉下去了！${match.crew.holding(i) >= 0 ? '踩住煞車，別被一起拖下去' : '先停下來，別再往前拉'}` };
    if (over(i)) return { duties, progress, tone: Tone.GOOD, text: left.length ? `到對岸了！等 ${list(left)}` : '全員通過！' };
    return { duties, progress, tone: Tone.CALM, text: '前後別拉太開；有人掉下去，馬上踩住煞車', soft: true };
}

function ram({ match, i, task }: Ask): Advice {
    const { work, roster, spots } = match, { need, state } = work, hit = (j: number) => !!(state.lanes >> j & 1), left = need - state.rows, time = Math.ceil(state.hold);
    const duties = roster.map((j) => (hit(j) ? Duty.WORKING : spots[j].s > task.from ? Duty.READY : Duty.AWAY)), progress = state.rows ? state.rows / need : -1;
    if (!state.rows) return { duties, progress, tone: Tone.ACT, text: `一起全速撞！幾秒內要有 ${need} 個人撞到`, soft: true };
    return { duties, progress, tone: hit(i) ? Tone.GOOD : Tone.WARN, text: hit(i) ? `撞裂了！等 ${left} 個隊友來撞　${time}` : `快跟著撞！還差 ${left} 個人　${time}` };
}

const ADVICE: Record<Job, (ask: Ask) => Advice> = { [Job.WINCH]: winch, [Job.FERRY]: ferry, [Job.RELAY]: relay, [Job.SCOUT]: scout, [Job.ROPE]: rope, [Job.RAM]: ram };
