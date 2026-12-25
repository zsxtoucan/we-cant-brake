import { Role } from './sim/Cart';
import type { Match } from './sim/Match';
import { Job, Task } from './sim/Layout';
import { TUNE } from './sim/Tuning';
import { Phase } from './sim/Work';

/** 每個人在機關裡的進度：還沒到、就位了、正在出力（或做完了）、出錯 */
export enum Duty { AWAY, READY, WORKING, SLIP }

/** 上方那排圓點要畫什麼。該怎麼做由場景自己說，這裡只有進度。 */
export interface GateNote {
    /** 整體進度 0～1；-1 是還沒開始 */
    progress: number;
    /** 每位在玩的人的進度，順序和 match.roster 相同 */
    duties: Duty[];
}

/** 從工作區前面幾公尺開始顯示 */
const EARLY = 14;

/** 第 i 位玩家在全員合作的機關附近時，大家做到哪裡；不在附近就是 null。 */
export function gateNote(match: Match, i: number): GateNote | null {
    const { task } = match.work, c = match.carts[i];
    if (!task || !c.here || !match.work.carrying && (c.at < task.from - EARLY || c.at > task.to + 2)) return null;
    return NOTES[task.job](match, task);
}

/** 還在等人到齊。 */
function waiting({ work, roster }: Match): GateNote {
    return { progress: -1, duties: roster.map((j) => (work.ready(j) ? Duty.READY : Duty.AWAY)) };
}

function winch({ work, roster }: Match): GateNote {
    const { phase, hold } = work.state;
    return { progress: phase === Phase.DROP ? 1 : hold > 0 ? hold / TUNE.winchHold : -1, duties: roster.map((j) => (work.tight(j) ? Duty.WORKING : work.ready(j) ? Duty.READY : Duty.AWAY)) };
}

function ferry(match: Match, task: Task): GateNote {
    const { work, roster } = match, { phase, slide } = work.state;
    if (phase === Phase.WAIT) return waiting(match);
    return { progress: work.travelled(task), duties: roster.map((j) => ((work.pulls(j) ? work.tight(j) : work.framed(j)) ? Duty.WORKING : slide > 0.25 ? Duty.SLIP : Duty.READY)) };
}

/** 接力與報路：守著的人按住了沒有，要過去的人到了沒有。 */
function shift({ work, roster, spots }: Match, task: Task): GateNote {
    const { leg } = work.state, over = (j: number) => spots[j].s > task.end, done = (j: number) => over(j) && (task.job === Job.SCOUT || !!leg || work.tight(j)), pass = roster.filter((j) => !work.holds(j));
    const duties = roster.map((j) => (work.holds(j) ? work.tight(j) ? Duty.WORKING : work.ready(j) ? Duty.READY : Duty.AWAY : done(j) ? Duty.WORKING : over(j) ? Duty.READY : Duty.AWAY));
    return { progress: (leg + pass.filter(done).length / Math.max(1, pass.length)) / 2, duties };
}

function rope(match: Match, task: Task): GateNote {
    const { work, roster, spots, carts } = match;
    if (!work.tied) return waiting(match);
    const last = Math.min(...roster.map((j) => spots[j].s));
    return { progress: Math.max(0, Math.min(1, (last - task.start) / (task.end - task.start))), duties: roster.map((j) => (carts[j].role === Role.HANG ? Duty.SLIP : spots[j].s > task.end ? Duty.WORKING : Duty.READY)) };
}

function ram({ work, roster, spots }: Match, task: Task): GateNote {
    const { need, state: { lanes, rows } } = work;
    return { progress: rows ? rows / need : -1, duties: roster.map((j) => (lanes >> j & 1 ? Duty.WORKING : spots[j].s > task.from ? Duty.READY : Duty.AWAY)) };
}

const NOTES: Record<Job, (match: Match, task: Task) => GateNote> = { [Job.WINCH]: winch, [Job.FERRY]: ferry, [Job.RELAY]: shift, [Job.SCOUT]: shift, [Job.ROPE]: rope, [Job.RAM]: ram };
