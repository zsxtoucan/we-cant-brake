import { Role } from './sim/Cart';
import type { Match } from './sim/Match';
import { Job, Task } from './sim/Layout';
import { TUNE } from './sim/Tuning';
import { Phase } from './sim/Work';

/** 每個人在機關裡的進度：還沒到、就位了、正在出力、出錯 */
export enum Duty { AWAY, READY, WORKING, SLIP }

export interface GateNote {
    title: string;
    /** 給自己的指示 */
    text: string;
    /** 指示的語氣：0 平常、1 要動手、2 警告、3 做得好 */
    tone: number;
    /** 整體進度 0～1；-1 是還沒開始 */
    progress: number;
    /** 每位在玩的人的進度，順序和 match.roster 相同 */
    duties: Duty[];
}

/** 機關的說明從工作區前面幾公尺開始顯示 */
const EARLY = 14;

/** 第 i 位玩家在機關附近時要看到的說明；不在附近就是 null。names 是大家的稱呼，act 是操作鍵的名稱。 */
export function gateNote(match: Match, i: number, names: readonly string[], act: string, sides: string): GateNote | null {
    const { work, carts, roster } = match, { task, state } = work, c = carts[i];
    if (!task || !c.here || !work.carrying && (c.at < task.from - EARLY || c.at > task.to + 2)) return null;
    const list = (ids: number[]) => (ids.length > 2 ? `${ids.length} 個人` : ids.map((j) => (j === i ? '你' : names[j])).join('、'));
    return task.job === Job.WINCH ? winch(match, i, task, list, act) : ferry(match, i, task, list, act, sides, state.phase);
}

function winch({ work, carts, roster }: Match, i: number, task: Task, list: (ids: number[]) => string, act: string): GateNote {
    const { state } = work, duties = roster.map((j) => (work.tight(j) ? Duty.WORKING : work.ready(j) ? Duty.READY : Duty.AWAY)), base = { title: task.name, duties };
    if (state.phase === Phase.DROP) return { ...base, text: '橋放下來了！', tone: 3, progress: 1 };
    const { side, row } = work.group(i), slack = roster.filter((j) => j !== i && !work.tight(j)), progress = state.hold > 0 ? state.hold / TUNE.winchHold : -1;
    if (carts[i].role === Role.RIDE ? !work.ready(i) : !work.ready(i)) return { ...base, text: carts[i].role === Role.RIDE ? '等駕駛開進他的光圈' : `開進${side < 0 ? '左' : '右'}邊第 ${row + 1} 個光圈（綠色箭頭）`, tone: 1, progress };
    if (!carts[i].grip) return { ...base, text: `${act}，拉緊鋼索！`, tone: 1, progress };
    if (slack.length) return { ...base, text: `拉住別放！還缺 ${list(slack)}`, tone: 0, progress };
    return { ...base, text: '大家撐住！橋快下來了', tone: 3, progress };
}

function ferry({ work, roster }: Match, i: number, task: Task, list: (ids: number[]) => string, act: string, sides: string, phase: Phase): GateNote {
    const { state, hands } = work, pulls = work.pulls(i), title = task.name;
    if (phase === Phase.WAIT) {
        const away = roster.filter((j) => !work.ready(j)), duties = roster.map((j) => (work.ready(j) ? Duty.READY : Duty.AWAY));
        return { title, duties, progress: -1, tone: work.ready(i) ? 0 : 1, text: !work.ready(i) ? '開上台子，停好' : away.length ? `等 ${list(away)} 上來` : '出發！' };
    }
    const job = pulls ? '拉繩' : '配重', good = (j: number) => (work.pulls(j) ? work.tight(j) : work.framed(j)), duties = roster.map((j) => (good(j) ? Duty.WORKING : state.slide > 0.25 ? Duty.SLIP : Duty.READY)), progress = work.travelled(task);
    if (phase === Phase.SETTLE) return { title, duties, progress, tone: 1, text: `你負責${job}：${pulls ? `${act}，不要放` : `用${sides}把配重推進亮框`}` };
    if (phase === Phase.BACK) return { title, duties, progress, tone: 2, text: '失衡了！退回去再來一次' };
    const bad = roster.filter((j) => !good(j)), { warning } = work;
    if (!pulls && warning >= 0) return { title, duties, progress, tone: 2, text: `亮框要換到${work.side > 0 ? '左' : '右'}邊了　${Math.ceil(warning)}` };
    if (!good(i)) return { title, duties, progress, tone: state.slide > 0.25 ? 2 : 1, text: pulls ? `${act}，拉住繩子！` : `${hands[i].weight < work.side * TUNE.frameAt ? '往右' : '往左'}推，讓配重進亮框` };
    return { title, duties, progress, tone: bad.length ? 0 : 3, text: bad.length ? `穩住！等 ${list(bad)}` : pulls ? '很好，拉住別放' : '很好，穩住！' };
}
