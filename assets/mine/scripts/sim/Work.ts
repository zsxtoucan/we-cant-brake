import { Cart, clamp, Mode, Role } from './Cart';
import { Fx } from './Events';
import { Job, Task } from './Layout';
import type { Match } from './Match';
import { Spot } from './Path';
import { DT, TUNE } from './Tuning';

/** 機關進行到哪裡。絞盤：等大家就位拉緊、橋正在放下。渡台：等全員上台、滑到位置、航行、退回上一個穩定位置。安全繩：等全員到齊、扣好了（DROP）。接力與報路一直是 WAIT，換手看 leg */
export enum Phase { WAIT, DROP, SETTLE, SAIL, BACK }

/** 每位玩家在機關裡的操作。欄位只放數字與布林，才能存成快照。 */
export class Hand {
    /** 停妥在自己的工作位上 */
    post = false;
    /** 鋼索繃得多緊 0～1；超過 TIGHT 算拉緊 */
    tense = 0;
    /** 配重的位置 -1（左）～1（右）、移動速度。報路時是信號：哪一條車道 -1、0、1，以及有沒有在打信號 */
    weight = 0;
    drift = 0;
    /** 拉緊了，或在現在的亮框裡穩住了幾秒 */
    steady = 0;
    /** 渡台出發前，離台面中心往前、往右幾公尺 */
    fromS = 0; fromD = 0;
}

/** 目前這道機關的進度。 */
export class Gate {
    phase = Phase.WAIT;
    /** 這一步過了幾秒 */
    t = 0;
    /** 絞盤：全部一起繃緊了幾秒、橋面放下多少 0～1。接力與報路：按住了幾秒、通道開了多少 0～1 */
    hold = 0;
    drop = 0;
    /** 失敗幾次 */
    fails = 0;
    /** 渡台：第幾程（接力與報路：第幾棒）、這一程走了幾秒、走得多快 0～1、失衡了幾秒、歪向哪邊 -1～1 */
    leg = 0;
    run = 0;
    pace = 0;
    slide = 0;
    lean = 0;
    /** 報路：這一棒已經有人安全走過幾排，以及每一排是哪條車道（每排兩個位元），之後的人照著亮的走。撞牆：幾個人撞過了、是哪幾個人（位元） */
    rows = 0;
    lanes = 0;
}

/** 鋼索多緊算拉緊。繃緊和放鬆都要一小段時間才會跨過這條線，消息才來得及傳到每台電腦 */
export const TIGHT = 0.6;
/** 失衡多久之內還會繼續開：剛離開亮框一下下不會頓住 */
const GRACE = 0.25;
/** 工作位前後隔幾公尺；渡台上每人的位置離中心多遠、前後隔幾公尺 */
const POST_GAP = 5.4, SLOT_SIDE = 3.4, SLOT_GAP = 4.3;
/** 拉緊時橋先慢慢放下多少，扣住之後才整個落下 */
const PART = 0.55;
/** 通道關上時，還在裡面的人送回門前幾公尺 */
const RETREAT = 24;
/** 報路：離這一排壓碎機多近算正在通過；車道的分界離中心線多遠 */
const ROW_REACH = 1.2, LANE = 2.85;

const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * 全員合作的機關，一次只有一道。照在玩的人分成左右兩組，每個人都有自己的工作，搭便車的人也有。
 * 絞盤：每人停在自己的工作位按住空白鍵，全部一起繃緊兩秒，橋才放下。
 * 渡台：全員開上去，一組按住空白鍵拉繩，一組用左右鍵把配重推進亮框；亮框中途換邊兩次，失衡三秒退回去。
 * 接力：左組在這一岸按住，通道才開；右組過去按住之後，換左組過去。中途放手，還在通道裡的人會被送回來。
 * 報路：左組停在觀察台，看得到每一排壓碎機哪一條車道安全，用方向鍵打信號；右組照著走，再交換。
 * 安全繩：全員在台子上扣好才出發，前後相鄰的車隔太遠會互相拉扯，掉下去的人有隊友自動拉住。
 * 撞牆：好幾個人在幾秒內各撞一下，牆才會垮；同一個人重撞只算一次，搭便車的人跟著算。
 */
export class Work {
    readonly hands: Hand[];
    readonly state = new Gate();
    private readonly spot = new Spot();

    constructor(private readonly match: Match) {
        this.hands = match.carts.map(() => new Hand());
    }

    /** 現在要完成的機關；全部完成就沒有。 */
    get task(): Task | undefined {
        return this.match.route.tasks[this.match.mine.done];
    }

    /** 全隊正搭著渡台：位置由台面決定，不受重力與碰撞影響。 */
    get carrying() {
        return this.state.phase >= Phase.SETTLE;
    }

    /** 通道現在開著：接力、報路有人守著，或安全繩已經扣好。 */
    get open() {
        const { task, state } = this;
        return !!task && (task.job === Job.ROPE ? state.phase === Phase.DROP : (task.job === Job.RELAY || task.job === Job.SCOUT) && state.drop > 0.5);
    }

    /** 全隊正串著共用安全繩。 */
    get tied() {
        return this.task?.job === Job.ROPE && this.state.phase === Phase.DROP;
    }

    /** 接力與報路：這一棒由第 i 位守著，其他人過去。 */
    holds(i: number) {
        return this.group(i).side === (this.state.leg ? 1 : -1);
    }

    /** 在工作區裡，或正搭著渡台：不能撥人，互相推擠也不會撞飛。 */
    calm(c: Cart) {
        const { task } = this;
        return this.carrying || !!task && c.at > task.from && c.at < task.to + 1;
    }

    /** 正在操作機關，空白鍵不拿來救人、上下車。 */
    busy(i: number) {
        return this.carrying || this.hands[i].post;
    }

    /** 第 i 位在哪一組（左 -1、右 1）、是組裡的第幾個。照座位順序左右輪流，3 人是 2／1、5 人是 3／2。 */
    group(i: number) {
        const k = this.match.roster.indexOf(i);
        return { side: k % 2 ? 1 : -1, row: k >> 1 };
    }

    /** 渡台上負責拉繩；不是的話就負責配重。 */
    pulls(i: number) {
        return this.group(i).side < 0 !== !!this.task?.swap;
    }

    tight(i: number) {
        return this.hands[i].tense >= TIGHT;
    }

    /** 工作位的里程與左右位置。絞盤是左右兩排；接力與報路時左組在這一岸、右組在對岸。 */
    post(i: number, task: Task) {
        const { side, row } = this.group(i);
        if (task.job === Job.WINCH) return { s: task.s - row * POST_GAP, d: side * task.side };
        const back = (row >> 1) * POST_GAP;
        return { s: side < 0 ? task.s - back : task.far + back, d: (row % 2 ? 1 : -1) * task.side };
    }

    /** 報路：第 k 排哪一條車道安全，-1 左、0 中、1 右。走過的不會再變；還沒走過的，每失敗一次就重新安排，只能靠觀察的人看。 */
    safe(task: Task, k: number) {
        const { leg, fails, rows, lanes } = this.state, n = Math.imul(Math.round(task.rows[k]) * 31 + leg * 977 + fails * 409 + k * 53 + 7, 2654435761) >>> 0;
        return (k < rows ? lanes >> k * 2 & 3 : (n >>> 11) % 3) - 1;
    }

    /** 報路：守著的人現在打的信號，-1 左、0 中、1 右；沒有人打是 null。 */
    get signal() {
        for (const i of this.match.roster) if (this.hands[i].drift && this.tight(i)) return this.hands[i].weight;
        return null;
    }

    /** 報路：離中心線這麼遠是在哪一條車道。 */
    lane(d: number) {
        return d < -LANE ? -1 : d > LANE ? 1 : 0;
    }

    /** 渡台上的位置，離台面中心往前、往右幾公尺。 */
    slot(i: number) {
        const { side, row } = this.group(i), rows = Math.ceil(this.match.roster.length / 2);
        return { s: ((rows - 1) / 2 - row) * SLOT_GAP, d: side * SLOT_SIDE };
    }

    /** 亮框在哪一邊、半寬多少。 */
    get side() {
        return this.state.leg % 2 ? -1 : 1;
    }

    get half() {
        return this.state.fails >= TUNE.easeAfter ? TUNE.frameEasy : TUNE.frameHalf;
    }

    /** 配重在亮框裡。 */
    framed(i: number) {
        return Math.abs(this.hands[i].weight - this.side * TUNE.frameAt) <= this.half;
    }

    /** 亮框快要換邊了，還有幾秒；還早或不會再換就是 -1。 */
    get warning() {
        const { state, task } = this, leg = state.phase === Phase.SAIL && task ? task.legs[state.leg] : undefined, left = leg && state.leg < task!.legs.length - 1 && state.run > 0 ? leg.time - state.run : Infinity;
        return left <= TUNE.warnTime + (state.fails >= TUNE.easeAfter ? 1 : 0) ? left : -1;
    }

    /** 放開手上的操作，這道機關重頭來。 */
    reset() {
        Object.assign(this.state, new Gate());
        for (const h of this.hands) Object.assign(h, new Hand());
    }

    /** 人數變了：渡台開到一半就回起點，再重新分組。 */
    abort() {
        const { state, match, task } = this;
        if (this.carrying && task) {
            state.phase = Phase.SAIL;
            state.leg = state.run = state.lean = 0;
            this.carry(task);
            for (const i of match.roster) if (match.carts[i].role !== Role.RIDE) match.carts[i].face(null);
        } else if (task && (task.job === Job.RELAY || task.job === Job.SCOUT || task.job === Job.ROPE)) this.retreat(task, (i) => match.spots[i].s > task.start - 1); // 重新分組之後，已經過去的人也要回來
        this.reset();
    }

    /** 把符合條件的人送回門前。回傳送了幾個人。 */
    private retreat(task: Task, who: (i: number) => boolean, type?: Fx) {
        const { match } = this, { carts, roster } = match, list = roster.filter((i) => { const { role } = carts[i]; return (role === Role.DRIVE || role === Role.FOOT) && who(i); });
        list.forEach((i, k) => {
            if (type !== undefined) match.fx(type, i, -1, match.mine.done, 0, carts[i].x, carts[i].y + 1, carts[i].z, 0.6);
            match.crew.back(i, task.start - RETREAT, (k - (list.length - 1) / 2) * 3.4);
        });
        return list.length;
    }

    step(dt = DT) {
        const { task, match } = this;
        if (!task || !match.roster.length) return;
        for (const b of match.bonds) if (b.on && (this.calm(match.carts[b.left]) || this.calm(match.carts[b.right]))) match.unlink(b); // 每個人要去自己的工作位
        this.state.t += dt;
        if (task.job === Job.WINCH) this.winch(task, dt);
        else if (task.job === Job.FERRY) this.ferry(task, dt);
        else if (task.job === Job.ROPE) this.tie(task);
        else if (task.job === Job.RAM) this.lapse(dt);
        else this.relay(task, dt);
    }

    /** 完成：之後的橋、對岸的碼頭從這一刻起就在。 */
    private finish() {
        const { match } = this;
        match.mine.done++;
        match.course.done = match.mine.done;
        this.reset();
    }

    private go(phase: Phase) {
        this.state.phase = phase;
        this.state.t = 0;
    }

    private pullRope(h: Hand, on: boolean, dt: number) {
        h.tense = clamp(h.tense + (on ? dt / TUNE.tenseTime : -dt / TUNE.looseTime), 0, 1);
    }

    // ---------- 絞盤 ----------

    private winch(task: Task, dt: number) {
        const { match, hands, state } = this, { roster, carts } = match, dropping = state.phase === Phase.DROP;
        for (const i of roster) hands[i].post = carts[i].role !== Role.RIDE && this.park(i, task, dt, dropping);
        let slack = -1;
        for (const i of roster) {
            const h = hands[i], c = carts[i];
            if (c.role === Role.RIDE) h.post = hands[match.crew.men[i].host].post; // 搭便車的人在隊友的車上一起操作
            this.pullRope(h, h.post && (c.grip || dropping), dt);
            if (!this.tight(i)) slack = i;
        }
        if (dropping) {
            state.drop = PART + (1 - PART) * Math.min(1, state.t / TUNE.winchDrop) ** 2;
            if (state.t < TUNE.winchDrop) return;
            const index = match.mine.done;
            this.finish();
            match.fx(Fx.BRIDGE, -1, -1, index);
            return;
        }
        if (slack < 0) {
            if (state.hold === 0) match.fx(Fx.TIGHT, -1, -1, match.mine.done);
            state.hold += dt;
            state.drop = Math.min(PART, state.drop + PART * dt / TUNE.winchHold);
            if (state.hold >= TUNE.winchHold) this.go(Phase.DROP);
        } else {
            if (state.hold > 0.2) match.fx(Fx.LOOSE, slack, -1, match.mine.done);
            state.hold = 0;
            state.drop = Math.max(0, state.drop - 0.12 * dt);
        }
    }

    /** 開進自己的工作位、放開方向鍵或按住空白鍵，就自動停妥。回傳停妥了沒有。 */
    private park(i: number, task: Task, dt: number, locked: boolean) {
        const { match } = this, c = match.carts[i], at = match.spots[i], p = this.post(i, task), far = Math.hypot(at.s - p.s, at.d - p.d);
        if (c.role !== Role.DRIVE && c.role !== Role.FOOT || far > TUNE.postRadius || !c.grounded || c.bounced > 0 || c.flip > 0) return false;
        if (!locked && !c.grip && Math.hypot(c.stickX, c.stickY) > 0.3) return false;
        const k = Math.min(1, 5 / Math.max(far * 6, 1e-6)) * 6, vx = (at.fx * (p.s - at.s) + at.rx * (p.d - at.d)) * k - c.vx, vz = (at.fz * (p.s - at.s) + at.rz * (p.d - at.d)) * k - c.vz, d = Math.hypot(vx, vz), pull = Math.min(1, 45 * dt / Math.max(d, 1e-6));
        c.vx += vx * pull;
        c.vz += vz * pull;
        if (c.speed < 1.5) {
            c.mode = Mode.WORK;
            c.heading += Math.atan2(Math.sin(at.yaw - c.heading), Math.cos(at.yaw - c.heading)) * (1 - Math.exp(-5 * dt));
        }
        return c.speed < 6;
    }

    // ---------- 接力與報路 ----------

    private relay(task: Task, dt: number) {
        const { match, hands, state } = this, { roster, carts, spots } = match, index = match.mine.done, scout = task.job === Job.SCOUT;
        for (const i of roster) { // 右組第一棒過去之後就可以先按住，換手時通道才不會關上
            const mine = this.holds(i) || !scout && !state.leg && spots[i].s > task.end;
            hands[i].post = mine && carts[i].role !== Role.RIDE && this.park(i, task, dt, false);
        }
        let slack = -1;
        for (const i of roster) {
            const h = hands[i], c = carts[i];
            if (c.role === Role.RIDE) h.post = hands[match.crew.men[i].host].post;
            this.pullRope(h, h.post && (c.grip || scout), dt);
            h.drift = scout && h.post && c.grip && (Math.abs(c.stickX) > 0.4 || c.stickY > 0.4) ? 1 : 0;
            h.weight = h.drift && Math.abs(c.stickX) > 0.4 ? Math.sign(c.stickX) : 0;
            if (this.holds(i) && !this.tight(i)) slack = i;
        }
        const was = this.open;
        if (slack < 0) state.hold += dt;
        else {
            if (state.hold > 0.4 && !scout) match.fx(Fx.LOOSE, slack, -1, index);
            state.hold = 0;
        }
        state.drop = clamp(state.drop + (slack < 0 ? dt / TUNE.passOpen : -dt / (state.fails >= TUNE.easeAfter ? TUNE.passEasy : TUNE.passShut)), 0, 1);
        const inside = (i: number) => spots[i].s > task.start && spots[i].s < task.end;
        if (scout) this.crush(task);
        else if (was && !this.open && this.retreat(task, inside, Fx.SHUT)) state.fails++;
        const pass = roster.filter((i) => !this.holds(i));
        if (!pass.every((i) => spots[i].s > task.end + 1 && carts[i].role !== Role.FLY && carts[i].role !== Role.HANG && (scout || state.leg || this.tight(i)))) return;
        if (state.leg) {
            this.finish();
            match.fx(Fx.CROSSED, -1, -1, index);
            return;
        }
        state.leg = 1;
        state.hold = state.rows = state.lanes = 0;
        if (scout) state.drop = 0;
        match.fx(Fx.RELAY, -1, -1, index);
    }

    /** 報路：走進不安全的車道就被壓飛，送回起點；走對了，那一排就一直亮著。 */
    private crush(task: Task) {
        const { match, state } = this, { spots, carts, roster } = match;
        for (let k = 0; k < task.rows.length; k++) {
            if (this.retreat(task, (i) => Math.abs(spots[i].s - task.rows[k]) < ROW_REACH && carts[i].immune <= 0 && carts[i].y < spots[i].y + 2.6 && this.lane(spots[i].d) !== this.safe(task, k), Fx.WRONG)) {
                state.fails++;
                return;
            }
            if (k === state.rows && roster.some((i) => !this.holds(i) && spots[i].s > task.rows[k] + ROW_REACH && spots[i].s < task.end + 1)) {
                state.lanes |= this.safe(task, k) + 1 << k * 2;
                state.rows++;
            }
        }
    }

    // ---------- 合力撞牆 ----------

    /** 牆要幾個人撞過才會垮。 */
    get need() {
        return Math.max(2, Math.ceil(this.match.roster.length * 0.6));
    }

    /** 第 i 位撞到牆了：第一次撞才算，搭他車的人和扣在一起的隊友也算。 */
    ram(i: number) {
        const { match, state, task } = this, index = match.mine.done;
        if (task?.job !== Job.RAM) return;
        const before = state.rows, crew = [i, match.mate(i)];
        for (const j of crew) if (j >= 0) for (const k of [j, ...match.crew.riders(j)]) if (!(state.lanes >> k & 1)) { state.lanes |= 1 << k; state.rows++; }
        if (state.rows === before) return;
        if (!before) state.hold = state.fails >= TUNE.easeAfter ? TUNE.ramEasy : TUNE.ramTime;
        if (state.rows < this.need) { match.fx(Fx.CRACK, i, -1, state.rows, this.need); return; }
        const { x, y, z } = match.carts[i];
        this.finish();
        match.fx(Fx.BREAK, i, -1, index, 0, x, y + 1.5, z, 0.9);
    }

    /** 太久沒湊滿人數，裂縫會合起來，重新算。 */
    private lapse(dt: number) {
        const { state } = this;
        if (!state.rows || (state.hold -= dt) > 0) return;
        state.hold = state.rows = state.lanes = 0;
        state.fails++;
    }

    // ---------- 共用安全繩 ----------

    private tie(task: Task) {
        const { match, state } = this, { roster, spots, carts } = match, index = match.mine.done;
        if (state.phase === Phase.WAIT) {
            if (!roster.every((i) => this.aboard(i, task))) state.t = 0;
            if (state.t < TUNE.boardTime) return;
            this.go(Phase.DROP);
            match.fx(Fx.TIED, -1, -1, index);
        } else if (roster.every((i) => spots[i].s > task.end + 1 && carts[i].role !== Role.HANG && carts[i].role !== Role.FLY)) {
            this.finish();
            match.fx(Fx.CROSSED, -1, -1, index);
        }
    }

    /** 串著的繩子：照前後順序，相鄰兩台隔太遠就互相拉。誰在前誰在後每一步重算，超車也不會打結。 */
    tether(dt: number) {
        if (!this.tied) return;
        const { carts, spots, roster } = this.match, line = roster.filter((i) => carts[i].role === Role.DRIVE || carts[i].role === Role.FOOT).sort((a, b) => spots[b].s - spots[a].s || a - b);
        for (let k = 1; k < line.length; k++) {
            const a = carts[line[k - 1]], b = carts[line[k]], dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, d = Math.hypot(dx, dy, dz), over = d - TUNE.tieLength;
            if (over <= 0) continue;
            const x = dx / d, z = dz / d, apart = (a.vx - b.vx) * x + (a.vz - b.vz) * z, pull = Math.min(TUNE.tieMost, over * TUNE.tiePull + Math.max(0, apart) * 2) * dt;
            a.vx -= x * pull; a.vz -= z * pull;
            b.vx += x * pull; b.vz += z * pull;
        }
    }

    // ---------- 渡台 ----------

    /** 停在出發的台子上：渡台的台面，或扣安全繩的地方。 */
    private aboard(i: number, task: Task) {
        const c = this.match.carts[i], at = this.match.spots[i], middle = task.job === Job.ROPE ? task.start - task.long / 2 : task.start;
        return (c.role === Role.DRIVE || c.role === Role.FOOT || c.role === Role.RIDE) && Math.abs(at.s - middle) < task.long / 2 && Math.abs(at.d) < task.wide / 2 && c.grounded && c.speed < 4 && c.bounced <= 0 && c.flip <= 0;
    }

    /** 已經做到這一刻該做的：停在台子上、站在自己的工作位，或已經通過。介面用它數還缺幾個人。 */
    ready(i: number) {
        const { task, state } = this;
        if (!task) return false;
        if (task.job === Job.WINCH) return this.hands[i].post;
        if (task.job === Job.RAM) return !!(state.lanes >> i & 1);
        if (task.job === Job.FERRY) return this.carrying || this.aboard(i, task);
        if (task.job === Job.ROPE) return state.phase === Phase.DROP ? this.match.spots[i].s > task.end : this.aboard(i, task);
        return this.holds(i) || !state.leg && task.job === Job.RELAY ? this.hands[i].post : this.match.spots[i].s > task.end;
    }

    private ferry(task: Task, dt: number) {
        const { match, hands, state } = this, { roster } = match;
        if (state.phase === Phase.WAIT) {
            if (!roster.every((i) => this.aboard(i, task))) state.t = 0;
            if (state.t < TUNE.boardTime) return;
            for (const i of roster) {
                hands[i].fromS = match.spots[i].s - task.start;
                hands[i].fromD = match.spots[i].d;
                match.carts[i].reach = match.carts[i].swing = match.carts[i].heave = 0;
            }
            this.go(Phase.SETTLE);
            match.fx(Fx.SAIL, -1, -1, match.mine.done);
        }
        this.operate(dt);
        if (state.phase === Phase.SETTLE) {
            if (state.t >= TUNE.settleTime) this.go(Phase.SAIL);
        } else if (state.phase === Phase.BACK) {
            state.run = Math.max(0, state.run - 2.5 * dt);
            state.lean *= Math.exp(-3 * dt);
            if (state.run === 0) {
                state.slide = state.pace = 0;
                this.go(Phase.SAIL);
            }
        } else if (this.sail(task, dt)) {
            this.carry(task);
            this.arrive(task);
            return;
        }
        this.carry(task);
    }

    /** 每個人的繩子與配重。 */
    private operate(dt: number) {
        const { match, hands, state } = this, time = match.mine.clock;
        for (const i of match.roster) {
            const h = hands[i], c = match.carts[i];
            if (this.pulls(i)) {
                this.pullRope(h, c.grip, dt);
                h.steady = this.tight(i) ? h.steady + dt : 0;
                continue;
            }
            h.drift += (c.stickX * TUNE.weightPush + Math.sin(time * 1.3 + i * 1.7) * TUNE.weightDrift - h.drift * TUNE.weightDrag) * dt; // 台面一直輕輕搖，放著不管會慢慢滑走
            h.weight += h.drift * dt;
            if (Math.abs(h.weight) > 1) { h.weight = Math.sign(h.weight); h.drift = 0; }
            h.steady = this.framed(i) && state.phase === Phase.SAIL ? h.steady + dt : 0;
        }
    }

    /** 開一步；整趟走完回傳 true。 */
    private sail(task: Task, dt: number) {
        const { match, hands, state } = this, { roster } = match, leg = task.legs[state.leg];
        const balanced = roster.every((i) => (this.pulls(i) ? this.tight(i) : this.framed(i))), started = state.run > 0;
        state.slide = !started || balanced ? Math.max(0, state.slide - 2 * dt) : state.slide + dt;
        state.lean += ((started && !balanced ? -this.side * Math.min(1, state.slide / 2) : 0) - state.lean) * (1 - Math.exp(-3 * dt));
        if (state.slide >= TUNE.slideTime) {
            state.fails++;
            this.go(Phase.BACK);
            match.fx(Fx.SLIDE, -1, -1, match.mine.done);
            return false;
        }
        const move = started ? state.slide < GRACE : roster.every((i) => hands[i].steady >= TUNE.steadyTime); // 每個人都在新的亮框裡穩住了才開
        state.pace += ((move ? 1 : 0) - state.pace) * (1 - Math.exp(-5 * dt));
        if (move || started) state.run += state.pace * dt;
        if (state.run < leg.time) return false;
        if (state.leg === task.legs.length - 1) return true;
        state.leg++;
        state.run = state.pace = state.slide = 0;
        for (const i of roster) hands[i].steady = 0;
        match.fx(Fx.SHIFT, -1, -1, this.side);
        return false;
    }

    /** 台面走了全程的多少 0～1；每一程都從靜止慢慢加速、再慢慢停下。 */
    travelled(task: Task) {
        const { leg, run } = this.state, done = task.legs.slice(0, leg).reduce((n, l) => n + l.share, 0);
        return done + task.legs[leg].share * smooth(Math.min(1, run / task.legs[leg].time));
    }

    /** 台面中心現在的里程、高度與方向。升降機在橫越空隙時就升到對岸的高度，不會撞上對岸的邊緣。 */
    deck(task: Task, out: Spot) {
        const { path } = this.match.course, far = task.end - task.start, go = this.carrying ? this.travelled(task) * far : 0, low = path.at(task.start, out).y, high = path.at(task.end, out).y;
        path.at(task.start + go, out);
        out.y = low + (high - low) * smooth(clamp((go - 0.5) / (far - task.long - 1), 0, 1));
        return out;
    }

    /** 車子跟著台面走；失衡時往低的那邊滑一點。 */
    private carry(task: Task) {
        const { match, hands, state } = this, at = this.deck(task, this.spot), k = state.phase === Phase.SETTLE ? smooth(Math.min(1, state.t / TUNE.settleTime)) : 1, middle = match.course.path.place(at.s, 0, 0);
        for (const i of match.roster) {
            const c = match.carts[i], h = hands[i];
            if (c.role === Role.RIDE) continue;
            const to = this.slot(i), s = h.fromS + (to.s - h.fromS) * k, d = h.fromD + (to.d - h.fromD) * k + state.lean * 1.3;
            c.still();
            c.x = middle.x + at.fx * s + at.rx * d;
            c.y = at.y - d * state.lean * 0.12;
            c.z = middle.z + at.fz * s + at.rz * d;
            c.at = at.s + s;
            c.grounded = true;
            c.mode = Mode.WORK;
            c.face(at.yaw);
        }
    }

    /** 靠岸：每個人都算通過這道機關。 */
    private arrive(task: Task) {
        const { match } = this, index = match.mine.done;
        for (const i of match.roster) {
            const c = match.carts[i];
            c.checkpoint = Math.max(c.checkpoint, task.stop);
            if (c.role !== Role.RIDE) c.face(null);
        }
        this.finish();
        match.fx(Fx.DOCK, -1, -1, index);
    }
}
