import { Cart, clamp, Mode, Role } from './Cart';
import { Fx, RESET_ALL } from './Events';
import { Job } from './Layout';
import type { Match } from './Match';
import { Point, Spot } from './Path';
import { TUNE } from './Tuning';

/** 情境互動的種類：拉人、抓上隊友的車、載徒步的隊友、自願搭車的人下車、離隊伍太遠時叫安全繩、鉤住前車、解開車鉤、等復活的人原地跳一下、把後車甩出去 */
export const KINDS = ['rescue', 'board', 'scoop', 'jump', 'call', 'shed', 'unhook', 'hop', 'fling', 'lever', 'leap'] as const;
/** side 是按著哪一邊操作車鉤：-1 左、1 右、0 沒有；其他種類都是 0 */
export interface Option { kind: typeof KINDS[number]; target: number; side: number }

/** 空車要停的地方：里程、往右幾公尺、實際開在前面帶頭的是哪一台、那一台現在穩不穩 */
interface Berth { s: number; d: number; lead: number; firm: boolean }

/** 正在飛：沒有、飛去落腳點、飛到隊友頭上、跳進自己的車 */
export const NONE = 0, SHORE = 1, SEAT = 2, OWN = 3;

/** 每位玩家的救援狀態。欄位只放數字與布林，才能存成快照。 */
export class Man {
    /** 還能掛幾秒 */
    hang = 0;
    /** 掛點、朝外的方向、最後站穩的位置 */
    edgeX = 0; edgeY = 0; edgeZ = 0;
    outX = 0; outZ = 0;
    safeX = 0; safeY = 0; safeZ = 0;
    /** 卡在路邊的夾角裡，踩不到地多久了；沒有繩子連著，往深谷裡掉幾秒了 */
    stuck = 0;
    plunge = 0;
    /** 掛著時，誰正在拉我（沒有是 -1）、拉上來多少 0～1 */
    puller = -1;
    pull = 0;
    /** 拉著我的那條繩子最長幾公尺，超過就脫手 */
    reach = 0;
    /** 沒有車多久了：從確認救不回來開始算。徒步領車時，位置選好了還有幾秒出現 */
    cartless = 0;
    fresh = 0;
    /** 自己的空車從後面追上來幾秒了（0 是還沒來）、準備接在誰後面（是自己就代表停在路邊等）、排在哪一格（SLOTS） */
    berth = 0;
    base = 0;
    slot = 0;
    /** 剛回到自己的車，還有幾秒不能被隊友硬甩開 */
    reborn = 0;
    /** 意外丟了車的人，安全繩還有幾秒來接；0 是不接（自己跳車的） */
    rope = 0;
    /** 助推冷卻；原地跳還有幾秒落下 */
    push = 0;
    hop = 0;
    /** 坐在誰頭上、從駕駛往上數第幾層（0 開始）；自己抓上車的可以自己下車，等復活的不行 */
    host = -1;
    seat = 0;
    guest = false;
    /** 頭上腫到第幾階 0～5、再過幾秒完全消掉 */
    lump = 0;
    ache = 0;
    flips = 0;
    /** 飛行：目的地種類、起點、終點、總秒數、進度 0～1、弧線高度、落地後還有沒有車 */
    flight = NONE;
    fromX = 0; fromY = 0; fromZ = 0;
    toX = 0; toY = 0; toZ = 0;
    span = 0;
    t = 0;
    arc = 0;
    keepsCart = false;
    /** 救了幾個人、搭了幾秒的便車，過關畫面用 */
    saved = 0;
    rode = 0;
}

/** 掛著時離崖邊往外、往下幾公尺；從崖邊往內幾公尺是落腳點 */
const OUTWARD = 1.5, DROP = 1.15, INLAND = 2.4;
/** 放車前要檢查的格點；間距小於 1 m，木箱才不會剛好漏掉 */
const GRID = [-1.1, -0.37, 0.37, 1.1];
/** 在空中飛的時候，角色比坐著低一點；飛到座位的終點要高這麼多，接起來才剛好 */
const RISE = 0.35;
/** 挑隊友來載人時，前後幾公尺內的優先 */
const NEAR = 60;
/** 按著左右超過這麼多，空白鍵才算甩車 */
const SWAY = 0.5;
/** 空車開始追上來之後，幾秒扣上車尾；臨時換位置時最快用多快移過去 m/s */
const CLASP = 1, SHIFT = 9;
/** 空車可以停在車隊最後一台的哪裡：往後、往右幾公尺。先試正後方，有人擋著或剛好是缺口才換旁邊、再後面一點 */
const SLOTS = [[TUNE.trainGap, 0], [TUNE.trainGap, -2.9], [TUNE.trainGap, 2.9], [0, -3.2], [0, 3.2], [7.6, 0], [7.6, -2.9], [7.6, 2.9], [11.2, 0]] as const;

/**
 * 救援、頭頂復活與回到自己的車的裁判，由 Match 每一步推進。
 * 掉出邊緣 → 沒有繩子連著的直接掉進深谷，沒有人拉得到；用連接繩、車鉤、短繩或安全繩和隊友連著的，掛在崖邊 4 秒等他拉回來（車還在），
 * 拉不回來就手滑、車掉下去；底下有護網的話，時間到了會被彈回路上，車還在。車沒了或嚴重翻車解體 → 彈到隊友的頭上，好幾個人就一直往上疊。
 * 坐在頭上，命就綁在一起：駕駛翻車整疊跟著翻，駕駛掛在崖邊整疊一起等救援；他的車也沒了，才換到別人頭上，等的時間不重算。
 * 滿 8 秒：自己的空車從後面追上來、扣在車隊的尾巴，人跳進去。沒有地方放就先等，資格不會不見。
 * 沒有人能載就徒步，到存點圈、維修站或滿 8 秒領新車；全員都沒有車、也沒有人能救，才共同重生。
 */
export class Rescue {
    readonly men: Man[];
    private readonly spot = new Spot();

    constructor(private readonly match: Match) {
        this.men = match.carts.map(() => new Man());
    }

    /** 重新開始：清掉所有人的倒數與狀態。被敲的腫包留著。 */
    reset() {
        const { team, roster } = this.match;
        team.doom = team.gap = 0;
        for (const i of roster) {
            const m = this.men[i];
            m.cartless = m.rope = m.reborn = 0;
            this.settle(i);
        }
    }

    /** 剛站穩或剛領到車：清掉掛著、搭車、飛行的狀態。沒有車的人保留補車與安全繩的倒數。 */
    private settle(i: number) {
        const m = this.men[i], c = this.match.carts[i], { host } = m;
        m.hang = m.push = m.hop = m.fresh = m.pull = m.berth = m.base = m.slot = m.seat = c.heave = 0;
        if (c.hasCart) m.cartless = m.rope = 0;
        m.host = m.puller = -1;
        m.guest = false;
        m.flight = NONE;
        m.flips = c.flips;
        this.match.tie.clear(i);
        this.stood(m, c);
        c.face(null);
        this.release(i);
        if (host >= 0) this.stack(host);
    }

    /** 記住最後站穩的位置。 */
    private stood(m: Man, c: Point) {
        m.safeX = c.x;
        m.safeY = c.y;
        m.safeZ = c.z;
        m.stuck = m.plunge = 0;
    }

    /** 第 i 位正在拉誰；沒有是 -1。 */
    pulling(i: number) {
        for (const j of this.match.roster) if (this.men[j].puller === i) return j;
        return -1;
    }

    /** 第 i 位正在拉誰，包含安全繩上幫忙撐住的；沒有是 -1。 */
    holding(i: number) {
        const { roster, carts, tie } = this.match, own = this.pulling(i);
        return own >= 0 ? own : roster.find((j) => carts[j].role === Role.HANG && tie.holders(j).indexOf(i) >= 0) ?? -1;
    }

    /** 第 i 位放開手上的繩子，也不再從崖邊被拉。 */
    free(i: number) {
        this.release(i);
        this.men[i].stuck = this.men[i].plunge = 0;
    }

    private release(i: number) {
        const j = this.pulling(i);
        if (j >= 0) { this.men[j].puller = -1; this.men[j].pull = 0; }
    }

    // ---------- 疊在頭上 ----------

    /** 疊在第 i 位頭上的人，由下往上；包含正要飛上去的。 */
    riders(i: number) {
        const { men } = this;
        return this.match.roster.filter((j) => men[j].host === i && j !== i).sort((a, b) => men[a].seat - men[b].seat);
    }

    /** 有人坐上來或離開：上面的人往下補滿，還在飛過來的排在最上面。 */
    private stack(host: number) {
        const { men, match } = this, up = (j: number) => (match.carts[j].role === Role.RIDE ? 0 : 1);
        this.riders(host).sort((a, b) => up(a) - up(b) || men[a].seat - men[b].seat || a - b).forEach((j, k) => { men[j].seat = k; });
    }

    /** 坐在第 i 位正下方的人，最底下的就是駕駛；不是坐在別人頭上就是 -1。敲頭只敲得到他。 */
    below(i: number) {
        const { men, match } = this, { host, seat } = men[i], { carts, roster } = match;
        return carts[i].role !== Role.RIDE ? -1 : roster.find((j) => j !== i && men[j].host === host && carts[j].role === Role.RIDE && men[j].seat === seat - 1) ?? host;
    }

    /** 疊在第 host 位頭上第 seat 層的位置（世界座標）。 */
    place(host: number, seat: number): Point {
        const { x, y, z } = this.match.carts[host];
        return { x, y: y + TUNE.stackBase + TUNE.stackStep * seat, z };
    }

    /** 里程 at 在還沒過的機關的哪一段：0 這一岸、1 接力或報路的通道裡、2 對岸。 */
    private stretch(at: number) {
        const { task } = this.match.work;
        if (!task?.end || at < (task.job === Job.RELAY || task.job === Job.SCOUT ? task.start : task.end)) return 0;
        return at > task.end ? 2 : 1;
    }

    /**
     * 誰來載第 i 位：還能開車、和他在同一段進度、頭上人最少的隊友裡隨機挑一位，附近的優先。沒有就是 -1。
     * 還沒過的機關，這一岸、通道裡、對岸各算一段：守在這一岸的人不能被帶進通道，門才不會一直關著；通道裡沒有人能載，才往回送到這一岸。
     * but 是正要離開的那一位，不能選；ahead 是只挑開在前面的。隨機要大家算出來都一樣，所以用一路累積下來的次數去湊。
     */
    carrier(i: number, but = -1, ahead = false) {
        const { carts, roster, team } = this.match, c = carts[i], part = this.stretch(c.at), from = (k: number) => roster.filter((j) => j !== i && j !== but && this.drives(j) && this.stretch(carts[j].at) === k && (!ahead || carts[j].at > c.at + NEAR / 3));
        let list = from(part);
        if (!list.length && part === 1) list = from(0);
        const near = list.filter((j) => Math.abs(carts[j].at - c.at) < NEAR);
        if (near.length) list = near;
        const load = list.map((j) => this.riders(j).length), least = Math.min(...load);
        list = list.filter((_, k) => load[k] === least);
        return list.length ? list[(Math.imul(team.falls * 31 + c.thrown * 17 + c.respawns * 13 + i * 7 + 3, 2654435761) >>> 9) % list.length] : -1;
    }

    /** 第 i 位正在開車，而且沒有往深谷裡掉。 */
    private drives(i: number) {
        return this.match.carts[i].role === Role.DRIVE && this.men[i].plunge === 0;
    }

    /** 還有別人開著車，不管在哪裡。 */
    private driven(but: number) {
        return this.match.roster.some((j) => j !== but && this.drives(j));
    }

    /** 沒有別人開著車，但馬上會有：連人帶車正飛回路上、被護網接住，或正被繩子拉上來。 */
    private hope(but: number) {
        const { carts, roster } = this.match;
        return roster.some((j) => j !== but && carts[j].role !== Role.DRIVE && (carts[j].role === Role.DIP && carts[j].hasCart || this.men[j].keepsCart && this.men[j].flight !== NONE || carts[j].hasCart && this.men[j].hang > 0 && (this.men[j].puller >= 0 || !!this.net(j))));
    }

    /** 第 host 位的車沒了或人要走了：頭上的人各自換到別的隊友頭上，等的時間不重算。沒有人能載就徒步：落在 to，沒有給就從原地跳下來。 */
    private spill(host: number, to?: Point) {
        const { match } = this, { vx, vz } = match.carts[host];
        this.riders(host).forEach((j, k) => {
            const next = this.carrier(j, host);
            if (next >= 0) {
                this.climb(j, next, 0.9, 3.2, 1.5, this.men[j].guest);
                match.fx(Fx.ROPED, j, next);
            } else if (to) this.fly(j, SHORE, 0.8 + k * 0.1, 2.4, false, to);
            else this.dismount(j, vx * 0.8 + (k % 2 ? -2 : 2), 4, vz * 0.8 + k, TUNE.hangTime);
        });
    }

    /** 中途加入的人：從隊友上方由安全繩垂下來坐好；沒有人開車就留在存點，用自己的車。 */
    arrive(i: number) {
        const { carts } = this.match, c = carts[i];
        Object.assign(this.men[i], new Man());
        this.settle(i);
        const host = this.carrier(i);
        if (host < 0) return;
        const h = carts[host];
        c.hasCart = false;
        c.x = h.x; c.y = h.y + 9; c.z = h.z;
        c.at = h.at;
        this.climb(i, host, 1.3, 0);
    }

    /** 有人要離開：他拉著的、疊在他頭上的、正要飛去他頭上的，都放開。 */
    forget(i: number) {
        this.release(i);
        this.spill(i);
    }

    // ---------- 情境互動 ----------

    /**
     * 現在按空白鍵會做什麼，一次只做一件，照順序：救人、（在工作位上就是操作機關，回傳 null）、上下車或原地跳、解開鉤著自己的連接繩、復活的車鉤、離隊伍太遠時叫安全繩。
     * 好幾個人都可以時找最近的。介面也用它顯示提示。late 是預備動作做完那一刻，放寬一點才不會按了沒反應；
     * side 是按下時按著哪一邊，only 是按下時選好的人，之後不會改成別人。
     */
    option(i: number, late = false, side = this.side(i), only = -1): Option | null {
        const { match, men } = this, { carts, work, hooks, grapple } = match, c = carts[i], more = late ? 1 : 0, does = (kind: Option['kind'], target: number, to = 0): Option => ({ kind, target, side: to });
        if (work.carrying || this.pulling(i) >= 0 || c.role === Role.HANG || c.role === Role.FLY || c.flip > 0 || c.bounced > 0) return null;
        const find = (range: number, drop: number, ok: (q: Cart, j: number) => boolean) => {
            let best = range + more, found = -1;
            for (const j of match.roster) {
                const q = carts[j], d = Math.hypot(q.x - c.x, q.z - c.z);
                if (j !== i && (only < 0 || j === only) && d <= best && Math.abs(q.y - c.y) < drop + more && ok(q, j)) { best = d; found = j; }
            }
            return found;
        };
        if (c.role === Role.DIP) return match.wells.some((w) => w.handy(i, late)) ? does('lever', i) : null;
        const hung = c.role !== Role.RIDE && (c.grounded || late) ? find(TUNE.rescueRange, 3.5, (q, j) => q.role === Role.HANG && men[j].hang > 0 && men[j].puller < 0) : -1;
        if (hung >= 0) return does('rescue', hung);
        if (work.busy(i)) return null;
        if (c.role === Role.RIDE) return does(men[i].guest ? 'jump' : 'hop', men[i].host);
        const foot = c.role === Role.FOOT, other = find(TUNE.hitchRange, 1.6, (q) => q.role === (foot ? Role.DRIVE : Role.FOOT) && q.flip <= 0 && q.bounced <= 0);
        if (other >= 0) return does(foot ? 'board' : 'scoop', other);
        if (grapple.rears(i).some((k) => !grapple.lines[k].lock)) return does('shed', i);
        const link = hooks.choice(i, side);
        if (link) return does(link.kind, link.target, side);
        const host = this.behind(i) > TUNE.callRange - more ? this.carrier(i, -1, true) : -1;
        if (host >= 0) return does('call', host);
        // 救人、解鉤、操作機關都先處理，剩下的空白鍵才用來跳球。
        return !late && this.canLeap(i) ? does('leap', i) : null;
    }

    /** late 是已經蹲下去、正要離地：剛好衝出邊緣也還跳得起來。 */
    private canLeap(i: number, late = false) {
        const { match } = this, bond = match.pair(i);
        if (bond && (!bond.locked || bond.free || bond.tug > 0.05)) return false;
        const ready = (j: number) => {
            const c = match.carts[j];
            return (c.role === Role.DRIVE && c.hasCart || c.role === Role.FOOT) && (c.grounded || late && c.vy > -2) && !c.frozen && !c.jumpWait && !c.kick && !c.bounced
                && !c.flip && !c.tip && (late || !c.reach) && !match.work.busy(j) && this.pulling(j) < 0 && this.holding(j) < 0;
        };
        return ready(i) && (!bond || ready(bond.left === i ? bond.right : bond.left));
    }

    /** 先蹲一下，大球兩個人一起蹲。 */
    private crouch(i: number) {
        const { match } = this, bond = match.pair(i);
        for (const j of bond ? [bond.left, bond.right] : [i]) {
            const c = match.carts[j];
            c.reach = TUNE.jumpWind;
            c.reachFor = KINDS.indexOf('leap');
            c.reachSide = 0;
            c.reachAt = j;
        }
    }

    /** 兩人同時按也只起跳一次。只改垂直速度，前進慣性、空中轉向和繩子仍由原本物理處理。 */
    private leap(i: number) {
        const { match } = this, bond = match.pair(i);
        for (const j of bond ? [bond.left, bond.right] : [i]) {
            const c = match.carts[j];
            c.jumpWait = TUNE.jumpCooldown;
            c.vy = TUNE.jumpSpeed;
            c.grounded = false;
        }
    }

    /** 按著哪一邊：-1 左、1 右、0 沒有。 */
    private side(i: number) {
        const { stickX } = this.match.carts[i];
        return Math.abs(stickX) > SWAY ? Math.sign(stickX) : 0;
    }

    /** 最近的隊友在前面幾公尺；自己不是最後一個就是 0。 */
    behind(i: number) {
        const { carts, roster } = this.match, { at } = carts[i];
        return Math.max(0, Math.min(...roster.filter((j) => j !== i && carts[j].role !== Role.HANG && carts[j].role !== Role.DIP).map((j) => carts[j].at - at)));
    }

    /** 按下空白鍵：做得到就先做預備動作，過了前搖才生效。 */
    act(i: number) {
        const { match, men } = this, c = match.carts[i];
        if (c.reach > 0 || men[i].hop > 0) return;
        const o = this.option(i);
        if (o?.kind === 'leap') { this.crouch(i); return; }
        if (o) {
            const no = o.side ? match.hooks.refuse(i) : 0;
            if (no) { match.fx(Fx.NOFLING, i, o.target, no); return; } // 按著左右是要甩車；後面沒有車、或後車剛復活，就只提示
            c.reach = match.pace.wind;
            c.reachFor = KINDS.indexOf(o.kind);
            c.reachSide = o.side;
            c.reachAt = o.target;
            c.reachYaw = (c.wheel ? c.heading : c.look) + (Math.sign(c.stickX) || (match.spots[i].d > 0 ? -1 : 1)) * Math.PI / 2; // 按下時就決定往哪邊跳，起跳前才換方向的話，隊友的畫面會來不及知道
        } else if (!match.work.busy(i) && this.pulling(i) < 0 && c.role !== Role.HANG && c.role !== Role.FLY && match.roster.some((j) => j !== i && men[j].hang > 0)) match.fx(Fx.FAR, i);
    }

    /** 預備動作做完：還做得到同一件事才生效；中途被撞、被載走就作罷，不改做別的。 */
    grasp(i: number) {
        const { match } = this, { carts, hooks } = match, c = carts[i];
        if (KINDS[c.reachFor] === 'leap') { c.reach = 0; if (this.canLeap(i, true)) this.leap(i); return; }
        const o = this.option(i, true, c.reachSide, c.reachAt);
        c.reach = 0;
        if (o?.kind !== KINDS[c.reachFor] || o.target !== c.reachAt && o.kind !== 'hop' && o.kind !== 'call') return;
        if (o.kind === 'rescue') this.hold(i, o.target);
        else if (o.kind === 'hop') this.men[i].hop = TUNE.hopTime;
        else if (o.kind === 'jump') {
            const h = carts[o.target];
            this.dismount(i, h.vx * 0.8 + Math.sin(c.reachYaw) * 4.5, 6, h.vz * 0.8 - Math.cos(c.reachYaw) * 4.5, 0);
            match.fx(Fx.JUMP, i, o.target);
        } else if (o.kind === 'board') {
            this.climb(i, o.target, 0.4, 1.6, 1.5, true);
            match.fx(Fx.BOARD, i, o.target);
        } else if (o.kind === 'scoop') {
            this.climb(o.target, i, 0.4, 1.6, 1.5, true);
            match.fx(Fx.SCOOP, i, o.target);
        } else if (o.kind === 'shed') match.grapple.shed(i);
        else if (o.kind === 'fling') hooks.fling(i, o.side);
        else if (o.kind === 'lever') match.wells.find((w) => w.handy(i, true))!.pull(i);
        else if (o.kind === 'unhook') { if (!o.side) hooks.release(i); }
        else {
            this.lift(i, o.target);
            match.fx(Fx.CALL, i, o.target);
        }
    }

    /** 坐在頭上時按左右鍵：敲正下方那一位的頭。先舉手，過了前搖才敲到。 */
    slap(i: number, dir: number) {
        const { match } = this, c = match.carts[i], target = this.below(i);
        if (target < 0 || c.cooldown > 0 || c.swing > 0) return;
        c.cooldown = TUNE.knockRest;
        c.swingAt = target;
        c.swingDir = dir;
        c.swing = match.pace.wind;
    }

    /** 敲下去：正下方還是原本那一位才算，中間的人剛離開就作罷。只有外觀，不影響車子。 */
    knock(i: number) {
        const { match, men } = this, c = match.carts[i], j = c.swingAt;
        c.swing = 0;
        if (this.below(i) !== j) return;
        const m = men[j], { x, y, z } = match.carts[j].role === Role.RIDE ? this.place(m.host, m.seat) : match.carts[j];
        m.lump = Math.min(TUNE.lumpStay.length, m.lump + 1);
        m.ache = TUNE.lumpStay[m.lump - 1] + TUNE.lumpFade[m.lump - 1];
        match.fx(Fx.KNOCK, i, j, c.swingDir, m.lump, x, y + 2.3, z);
    }

    /** 安全繩把人帶到隊友頭上，自己的車留在原地不要了。 */
    private lift(i: number, host: number) {
        const { match } = this;
        this.abandon(i);
        this.wrecked(i);
        this.climb(i, host, 1.2, 9, 3);
    }

    /** 第 i 位的車沒了，從現在開始等新的。本來就沒有車的，等的時間不重算。 */
    private wrecked(i: number) {
        const c = this.match.carts[i];
        if (c.hasCart) this.men[i].cartless = 0;
        c.hasCart = false;
    }

    /** 離開自己的車之前：分開合車、解開前後的車鉤，頭上的人換到別人那裡。 */
    private abandon(i: number, to?: Point) {
        const { match } = this, bond = match.pair(i);
        if (bond) match.unlink(bond);
        match.hooks.drop(i);
        this.spill(i, to);
    }

    /** 送回路上的某個地方：接力機關關上、走錯車道時用。車還在就連車、連頭上的人一起。 */
    back(i: number, s: number, d: number, time = 1.1, height = 4.5) {
        const { match } = this, c = match.carts[i], bond = match.pair(i), { course } = match, top = course.top(s, d), p = course.path.place(s, d, 0);
        if (bond) match.unlink(bond);
        match.hooks.drop(i);
        this.release(i);
        this.fly(i, SHORE, time, height, c.hasCart, { x: p.x, y: top ?? p.y, z: p.z });
        c.face(course.path.at(s).yaw);
    }

    /** 掉進深谷的人，車沒了，由安全繩帶到隊友頭上；同一段路沒有人能載就送回最後站穩的地方。沒有人在開車就回傳 false。 */
    retrieve(i: number) {
        const { match } = this, host = this.carrier(i), { safeX: x, safeY: y, safeZ: z } = this.men[i];
        if (host >= 0) this.lift(i, host);
        else if (this.driven(i) || this.hope(i)) {
            this.abandon(i, { x, y, z });
            this.wrecked(i);
            this.fly(i, SHORE, 1.1, 4.5, false, { x, y, z });
        } else return false;
        match.fx(Fx.SLIP, i, host);
        return true;
    }

    // ---------- 每一步 ----------

    /** 駕駛之前：頭上的人壓重心、助推、後仰，先作用到駕駛的車上。好幾個人一起出力時取平均，加起來不會比一個人大，搶不走方向盤。 */
    assist(dt: number) {
        const { match, men } = this, { carts } = match;
        for (const i of match.roster) {
            const c = carts[i], m = men[i];
            m.push = Math.max(0, m.push - dt);
            if (c.role !== Role.RIDE) continue;
            const h = carts[m.host], { speed } = h, share = 1 / Math.max(1, this.riders(m.host).filter((j) => carts[j].role === Role.RIDE).length);
            if (h.role !== Role.DRIVE || h.flip > 0) { c.heave = 0; continue; }
            const gas = Math.min(1, Math.hypot(h.wishX, h.wishZ));
            if (speed > 1 && h.grounded && h.kick <= 0) {
                // 往旁邊壓：駕駛有踩油門時幫忙轉向；滑行時只輕推，不能當成駕駛在轉向，否則側向抓地會把車煞住
                const nx = -h.vz / speed, nz = h.vx / speed, lean = (c.wishX * nx + c.wishZ * nz) * share, steer = lean * 0.3 * gas, nudge = lean * 5 * (1 - gas) * dt;
                if (h.wheel) h.helm = clamp(h.helm + lean * 0.35 * gas, -1, 1);
                h.wishX += nx * steer;
                h.wishZ += nz * steer;
                const l = Math.max(1, Math.hypot(h.wishX, h.wishZ));
                h.wishX /= l;
                h.wishZ /= l;
                h.vx += nx * nudge;
                h.vz += nz * nudge;
                if (c.stickY < -SWAY && (h.wantBrake || gas < 0.1)) { // 往後仰：駕駛在煞車或滑行時幫忙慢下來，踩著油門時不搶
                    const k = Math.max(0, 1 - TUNE.leanBrake * share * dt / speed);
                    h.vx *= k;
                    h.vz *= k;
                }
            }
            if (c.heave <= 0) { // 先蹬腿，過了前搖才推到；駕駛正在煞車就不推
                if (c.stickY <= 0 || m.push > 0 || !h.grounded || h.kick > 0 || h.wantBrake || match.work.calm(h)) continue;
                c.heave = match.pace.wind;
                m.push = TUNE.pushCooldown;
            }
            if ((c.heave -= dt) >= 1e-6) continue;
            c.heave = 0;
            if (!h.grounded || h.kick > 0) { m.push = 0; continue; } // 車子剛好離地或被撞，這一下不算
            const dx = speed > 1.5 ? h.vx / speed : Math.sin(h.heading), dz = speed > 1.5 ? h.vz / speed : -Math.cos(h.heading), add = clamp(TUNE.maxSpeed + TUNE.pushLimit - speed, 0, TUNE.pushSpeed * share);
            h.vx += dx * add;
            h.vz += dz * add;
            h.measure(); // 讓駕駛端知道這是外力，超過極速的部分才會慢慢掉而不是立刻被切掉
            match.fx(Fx.PUSH, i, m.host, 0, 0, h.x - dx * 1.4, h.y + 0.5, h.z - dz * 1.4, 0);
        }
    }

    /** 駕駛與碰撞之後：翻車輕重、墜落、掛繩、拉人、飛行、回到自己的車、全隊重生。 */
    step(dt: number) {
        const { match, men } = this, { carts, roster, team, work } = match;
        for (const i of roster) {
            const c = carts[i], m = men[i];
            c.braced = match.tie.on(i) && this.holding(i) >= 0; // 串在安全繩上的，兩邊的人都算在拉
            m.hop = Math.max(0, m.hop - dt);
            m.reborn = Math.max(0, m.reborn - dt);
            if (m.lump && (m.ache = Math.max(0, m.ache - dt)) === 0) m.lump = 0;
        }
        if (work.carrying) { // 渡台上的人和車都固定在台面上；空車等靠岸之後再來
            for (const i of roster) {
                if (!carts[i].hasCart) men[i].cartless += dt;
                men[i].berth = 0;
                if (carts[i].role === Role.RIDE) this.follow(i, 0);
            }
            return;
        }
        for (const i of roster) {
            const c = carts[i], m = men[i], paired = !!match.pair(i);
            if (c.flips !== m.flips) { // 輕微翻車自動扶正，頭上的人跟著翻一圈；嚴重翻車整台解體。合著車時有隊友穩住，不會解體
                m.flips = c.flips;
                if (!paired && c.flipFrom > TUNE.wreckSpeed) this.wreck(i, c.flipFrom);
            }
            m.cartless = c.hasCart ? 0 : m.cartless + dt;
            this.burden(i, dt);
            if (m.flight) this.glide(i, dt);
            else if (c.role === Role.HANG) { this.belay(i); this.dangle(i, dt); }
            else if (c.role === Role.RIDE) this.follow(i, dt);
            else if (c.role === Role.DIP || !match.pair(i) && match.wells.some((w) => w.take(i))) m.plunge = 0;
            else if (c.grounded) this.stood(m, c);
            else if (m.plunge > 0) m.plunge += dt;
            else if (!paired && (this.falling(i) || this.wedged(i, dt))) this.tumble(i, dt);
            if (c.role === Role.FOOT) {
                this.recall(i, dt);
                if (c.role === Role.FOOT && !c.hasCart) this.resupply(i, dt);
            }
        }
        team.gap = Math.max(0, team.gap - dt);
        const due = roster.filter((i) => carts[i].role === Role.RIDE && men[i].cartless > TUNE.reviveTime - TUNE.reviveShow);
        if (due.length) for (const i of due.sort((a, b) => men[b].cartless - men[a].cartless || a - b)) this.comeback(i, dt); // 先到期的先回去
        for (const i of roster) if (men[i].puller >= 0) this.haul(i, dt);
        this.judge(dt);
    }

    /** 頭上載著人：往旁邊滑的時候收得慢一點。有人上下車時慢慢變，不會突然一滑。 */
    private burden(i: number, dt: number) {
        const { carts, roster } = this.match, c = carts[i], n = c.role === Role.DRIVE ? roster.filter((j) => this.men[j].host === i && carts[j].role === Role.RIDE).length : 0, most = dt * (1 - TUNE.stackGrip[TUNE.stackGrip.length - 1]) / TUNE.stackEase, aim = 1 - TUNE.stackGrip[n];
        c.loose = Math.abs(aim - c.loose) < 1e-6 ? aim : c.loose + clamp(aim - c.loose, -most, most);
    }

    /** 車子移動之後，頭上的人跟到駕駛的位置。 */
    settleRiders() {
        const { carts, roster } = this.match;
        for (const i of roster) {
            const c = carts[i];
            if (c.role !== Role.RIDE) continue;
            const h = carts[this.men[i].host];
            c.x = h.x;
            c.y = h.y;
            c.z = h.z;
            c.at = h.at;
            c.heading = h.heading;
        }
    }

    /** 車子整台解體：人彈到隊友的頭上，8 秒後回到自己的車。沒有人能載就飛出去徒步。speed 是起煞或被打中時的速度。 */
    wreck(i: number, speed: number) {
        const { match } = this, c = match.carts[i], { x, y, z } = c;
        this.abandon(i);
        const host = this.carrier(i);
        match.fx(Fx.WRECK, i, host, 0, speed, x, y + 1, z, 0.9);
        c.hasCart = false;
        this.men[i].cartless = 0;
        if (host >= 0) {
            c.thrown++;
            this.climb(i, host, 1.1, 5, 1.6);
        } else {
            c.flip = 0;
            c.role = Role.FOOT;
            c.swing = c.reach = 0;
            c.vx *= 0.8;
            c.vy = 7.5;
            c.vz *= 0.8;
            c.knock(0.55, 0.72, 0.8);
            this.men[i].rope = TUNE.hangTime;
        }
        match.protect(i, 1);
    }

    /** 掉出路面，底下也沒有地方可以落腳。 */
    falling(i: number) {
        const { course, carts } = this.match, c = carts[i];
        return c.vy <= 0 && c.y < Math.min(this.men[i].safeY, course.floor(c.at)) - 1.1 && course.ground(c.x, c.y + 0.5, c.z, 12, c.at) === null;
    }

    /** 半個車身掉出路邊，卡在橋和下一塊路面的夾角裡：開不動也掉不下去。卡一下子就算掉出去，換人來拉。 */
    private wedged(i: number, dt: number) {
        const { course, carts } = this.match, c = carts[i], m = this.men[i];
        m.stuck = c.speed < 1.2 && Math.abs(c.vy) < 1.2 && course.ground(c.x, c.y + 0.5, c.z, 12, c.at) === null ? m.stuck + dt : 0;
        return m.stuck > 0.8;
    }

    /** 掉出去了：跟著崩落的路掉下去就回到橋頭重來；有繩子連著、或底下有護網，就掛在崖邊；其他人直接掉進深谷，沒有人拉得到。頭上的人都跟著。 */
    private tumble(i: number, dt: number) {
        const { match } = this, k = match.sunk(match.carts[i].at);
        if (k < 0) {
            if (match.tie.on(i) || this.mate(i) >= 0 || this.net(i)) this.hang(i);
            else this.plunge(i, dt);
            return;
        }
        const { x, y, z } = match.carts[i], lane = match.roster.indexOf(i) - (match.roster.length - 1) / 2;
        match.slides[k].fails++;
        match.team.falls++;
        this.back(i, match.route.falls[k].s0 - TUNE.dashBack, lane * 2.4);
        match.fx(Fx.SUNK, i, -1, k, 0, x, y + 1, z, 0.4);
    }

    /** 用車鉤或連接繩連著第 i 位、正站在路上而且騰得出手的隊友，離得近的那一位；沒有是 -1。 */
    private mate(i: number) {
        const { hooks, grapple, carts } = this.match, c = carts[i], far = (j: number) => Math.hypot(carts[j].x - c.x, carts[j].z - c.z);
        return [hooks.front(i), hooks.rear(i), ...grapple.mates(i)].filter((j) => j >= 0 && carts[j].role === Role.DRIVE && carts[j].grounded && this.pulling(j) < 0 && far(j) < TUNE.lineLimit + 4).sort((a, b) => far(a) - far(b))[0] ?? -1;
    }

    /** 掉進深谷：車鉤鬆開，人和車一路往下掉。 */
    private plunge(i: number, dt: number) {
        const { match } = this, { hooks, team } = match, c = match.carts[i];
        hooks.drop(i);
        this.release(i);
        c.swing = c.reach = 0;
        this.men[i].plunge = dt;
        team.falls++;
        match.fx(Fx.PLUNGE, i, -1, 0, 0, c.x, c.y, c.z, -1);
    }

    /** 已經掉得夠深，該由安全繩帶回來了。 */
    gone(i: number) {
        return this.men[i].plunge > TUNE.plungeTime;
    }

    /** 掛到最近的崖邊。 */
    private hang(i: number) {
        const { match } = this, { course, hooks } = match, c = match.carts[i], m = this.men[i], { vx, vy, vz } = c;
        const low = course.floor(c.at), top = Math.max(m.safeY, low) + 1.6, deep = top - Math.min(m.safeY, low) + 1.8, floor = (x: number, z: number) => course.ground(x, top, z, deep, c.at), turn = Math.PI / 8;
        let found = false;
        for (let r = 0.25; r < 6 && !found; r += 0.25) for (let k = 0; k < 16 && !found; k++) {
            const x = c.x + Math.cos(k * turn) * r, z = c.z + Math.sin(k * turn) * r, y = floor(x, z);
            if (y !== null) { m.edgeX = x; m.edgeY = y; m.edgeZ = z; found = true; }
        }
        if (!found) { m.edgeX = m.safeX; m.edgeY = m.safeY; m.edgeZ = m.safeZ; }
        let ox = 0, oz = 0;
        for (let k = 0; k < 16; k++) { const x = Math.cos(k * turn), z = Math.sin(k * turn); if (floor(m.edgeX + x * 0.9, m.edgeZ + z * 0.9) === null) { ox += x; oz += z; } }
        if (Math.hypot(ox, oz) < 0.1) { ox = c.x - m.edgeX; oz = c.z - m.edgeZ; }
        if (Math.hypot(ox, oz) < 0.1) { ox = 0; oz = -1; }
        const l = Math.hypot(ox, oz);
        m.outX = ox / l;
        m.outZ = oz / l;
        m.hang = this.net(i)?.time ?? TUNE.hangTime;
        m.rope = m.fresh = m.pull = m.stuck = 0;
        m.puller = -1;
        m.reach = 0;
        this.release(i);
        c.freeze(true);
        c.role = Role.HANG;
        c.grounded = false;
        c.swing = c.reach = 0;
        c.face(Math.atan2(-m.outX, m.outZ)); // 車頭轉回來面向崖邊
        c.mode = Mode.HELP;
        match.team.falls++;
        match.fx(Fx.HANG, i);
        const near = this.mate(i);
        hooks.drop(i);
        if (near >= 0) this.hold(near, i); // 正好用車鉤或連接繩連著：離得近的那一台直接變成拉人
        if (match.tie.on(i)) match.tie.drop(i, vx, vy, vz);
    }

    /** 串著安全繩時，繩子上相鄰的人自動拉住掉下去的人，不必按鍵。兩邊都有人就由近的那個主拉，另一個幫忙撐。 */
    private belay(i: number) {
        const { match, men } = this, { carts } = match, m = men[i], far = (j: number) => Math.hypot(carts[j].x - carts[i].x, carts[j].z - carts[i].z);
        if (!match.tie.on(i) || m.puller >= 0 || m.hang <= 0) return;
        const list = match.tie.holders(i).filter((j) => this.pulling(j) < 0).sort((a, b) => far(a) - far(b) || a - b);
        if (list.length) this.hold(list[0], i);
    }

    /** 第 i 位開始拉掛在崖邊的第 j 位。 */
    private hold(i: number, j: number) {
        const { team, carts } = this.match;
        this.men[j].puller = i;
        this.men[j].pull = 0;
        this.men[j].reach = Math.max(TUNE.rescueRange, Math.hypot(carts[j].x - carts[i].x, carts[j].z - carts[i].z)) + 2.2;
        team.helped ||= carts[j].at;
        this.match.fx(Fx.GRAB, i, j);
    }

    /** 第 i 位底下的護網；沒有就是 undefined。 */
    net(i: number) {
        const { route, carts } = this.match, { at } = carts[i];
        return route.nets.find((n) => at > n.from - 2 && at < n.to + 2);
    }

    /** 護網把人彈回路上，車還在，頭上的人也跟著。 */
    private bounce(i: number) {
        const { match } = this, c = match.carts[i], { x, y, z } = c, to = this.ashore(i);
        this.fly(i, SHORE, 0.8, 3.2, c.hasCart, this.clearing(i, { ...to, at: c.at }, to, true) ?? to);
        c.face(match.spots[i].yaw);
        match.fx(Fx.NET, i, -1, 0, 0, x, y, z, 0.2);
    }

    private dangle(i: number, dt: number) {
        const { carts, roster, tie } = this.match, c = carts[i], m = this.men[i], t = m.hang, k = 1 - Math.exp(-12 * dt), net = this.net(i);
        if (tie.knots[i].loose) { tie.fall(c, m.outX, m.outZ, dt); return; }
        c.x += (m.edgeX + m.outX * OUTWARD + Math.sin(t * 4.3) * 0.1 - c.x) * k;
        c.y += (m.edgeY - DROP + m.pull * 0.5 + Math.sin(t * 9) * 0.05 - c.y) * k;
        c.z += (m.edgeZ + m.outZ * OUTWARD - c.z) * k;
        c.speed = 0;
        if (m.puller >= 0) return; // 有人在拉就不倒數
        if (net && !roster.some((j) => carts[j].role === Role.DRIVE || carts[j].role === Role.FOOT)) m.hang = Math.min(m.hang, TUNE.netBack); // 沒有人能來拉，網子就早一點彈
        m.hang = Math.max(0, m.hang - dt);
        if (m.hang > 0) return;
        if (net) this.bounce(i);
        else this.slip(i);
    }

    /**
     * 手滑：車掉下去，安全繩把人送到隊友頭上，疊在他頭上的人也各自換過去。
     * 能開車的都在機關的另一邊，就先回到崖上徒步，等自己的新車。完全沒有人在開車就先掛著，由 judge 判定。
     */
    private slip(i: number) {
        const { match } = this, c = match.carts[i], host = this.carrier(i), stay = !this.driven(i);
        if (c.hasCart) {
            match.fx(Fx.DROP, i);
            c.hasCart = false;
            this.men[i].cartless = 0;
        }
        if (stay) return;
        if (host >= 0) this.climb(i, host, 0.9, 3.2);
        else this.fly(i, SHORE, 0.8, 2.4, false, this.ashore(i));
        match.fx(Fx.SLIP, i, host);
        this.spill(i, this.ashore(i));
    }

    /** 丟了車又徒步太久：安全繩送到隊友頭上。正在拉人就等拉完。 */
    private recall(i: number, dt: number) {
        const m = this.men[i];
        if (m.rope <= 0 || this.pulling(i) >= 0) return;
        m.rope = Math.max(0.01, m.rope - dt);
        const host = m.rope > 0.01 || this.match.carts[i].bounced > 0 ? -1 : this.carrier(i);
        if (host < 0) return;
        this.climb(i, host, 0.8, 2.6);
        this.match.fx(Fx.ROPED, i, host);
    }

    /** 離第 i 位最近、正在開車的隊友；頭上已經有很多人的排後面。徒步的人往他那裡跑。沒有就 -1。 */
    driver(i: number) {
        const { carts, roster } = this.match, c = carts[i];
        let best = Infinity, found = -1;
        for (const j of roster) {
            const q = carts[j];
            if (j === i || !this.drives(j)) continue;
            const cost = Math.hypot(q.x - c.x, q.y - c.y, q.z - c.z) + this.riders(j).length * 6;
            if (cost < best) { best = cost; found = j; }
        }
        return found;
    }

    /** 拉起第 i 位：救援者會被往崖邊拖，踩煞車頂住；往反方向開會拉得更快。兩個人在同一條安全繩上時怎麼拖在 Tie，而且不會脫手。 */
    private haul(i: number, dt: number) {
        const { match } = this, m = this.men[i], j = m.puller, tied = match.tie.line(i).indexOf(j) >= 0, by = match.carts[j], target = match.carts[i], dx = target.x - by.x, dz = target.z - by.z, d = Math.max(0.01, Math.hypot(dx, dz)), x = dx / d, z = dz / d, upset = by.bounced > 0 || by.flip > 0;
        if (target.role !== Role.HANG || !by.here || by.role !== Role.DRIVE && by.role !== Role.FOOT || !tied && (upset || d > m.reach)) {
            m.puller = -1;
            m.pull = 0;
            if (target.role === Role.HANG && !tied) match.fx(Fx.SLACK, j, i);
            return;
        }
        by.braced = true;
        if (tied && (upset || !match.tie.firm(i))) return;
        const toward = by.vx * x + by.vz * z, away = Math.max(0, -(by.wishX * x + by.wishZ * z));
        if (!tied && by.role === Role.DRIVE && !by.wantBrake && toward < TUNE.dragSpeed) {
            const add = Math.min(TUNE.dragSpeed - toward, (TUNE.pullDrag + TUNE.coastDeceleration) * dt);
            by.vx += x * add;
            by.vz += z * add;
        }
        m.pull += dt / ((tied ? TUNE.tieTime : TUNE.pullTime) * (by.role === Role.FOOT ? 1.5 : 1)) * (1 + away * 0.5);
        if (m.pull < 1) return;
        const left = m.hang;
        m.puller = -1;
        m.pull = 0;
        match.team.saves++;
        this.men[j].saved++;
        if (!target.hasCart && by.role === Role.DRIVE) {
            this.climb(i, j, 0.5, 1.8);
            match.fx(Fx.FISHED, j, i, 0, left);
            return;
        }
        this.fly(i, SHORE, 0.62, 2.1, target.hasCart, this.clearing(i, by, tied ? match.tie.berth(i, j) : target) ?? this.ashore(i));
        target.face(match.spots[j].yaw); // 飛回來的途中車頭轉回道路方向
        match.fx(Fx.SAVED, j, i, 0, left);
    }

    /** 跳到隊友的頭上，或由安全繩送上去；離得越遠飛越久，最多 most 秒。guest 是自己要搭的，隨時可以下車。 */
    private climb(i: number, host: number, time: number, height: number, most = 1.5, guest = false) {
        const { carts } = this.match, c = carts[i], h = carts[host], m = this.men[i];
        this.release(i);
        this.fly(i, SEAT, clamp(Math.hypot(c.x - h.x, c.y - h.y, c.z - h.z) / (most > 1.6 ? 45 : 24), time, most), height, false);
        m.host = host;
        m.seat = this.men.length; // 先排最上面，stack 再往下補
        m.guest = guest;
        m.rope = 0;
        this.stack(host);
        c.face(h.heading); // 途中先轉向座位的方向
    }

    /** 飛到一半，要去的那台車也掉下去了，又沒有別人能載：落在崖上，才有機會把他拉回來。 */
    private bail(i: number, host: number) {
        this.fly(i, SHORE, 0.5, 1.6, false, this.ashore(host));
        this.men[i].rope = TUNE.hangTime;
    }

    /** 飛完落地：有車就開車，沒車就徒步。 */
    private stand(i: number) {
        const c = this.match.carts[i];
        c.freeze(false);
        c.role = c.hasCart ? Role.DRIVE : Role.FOOT;
        this.settle(i);
        this.match.protect(i, 1);
        this.match.fx(Fx.LAND, i, -1, 0, 0, c.x, c.y + 0.4, c.z, 0.2);
    }

    /** 下車或被甩出去：從頭上的位置變成徒步。rope 是幾秒後由安全繩來接，0 是不接。 */
    private dismount(i: number, vx: number, vy: number, vz: number, rope: number) {
        const c = this.match.carts[i], m = this.men[i], old = m.host;
        if (c.role === Role.RIDE) Object.assign(c, this.place(old, m.seat));
        m.host = -1;
        m.guest = false;
        m.flight = NONE;
        m.berth = m.base = m.slot = m.seat = m.hop = 0;
        c.heave = c.swing = c.reach = 0;
        m.rope = rope;
        this.release(i);
        c.freeze(false);
        c.role = Role.FOOT;
        c.face(null);
        c.vx = vx;
        c.vy = vy;
        c.vz = vz;
        c.measure();
        c.knock(0.25, 0.5, 0.5);
        this.match.protect(i, 0.9);
        if (old >= 0) this.stack(old);
    }

    private follow(i: number, dt: number) {
        const c = this.match.carts[i], h = this.match.carts[this.men[i].host];
        this.men[i].rode += dt;
        c.x = h.x; c.y = h.y; c.z = h.z;
        c.vx = h.vx; c.vy = h.vy; c.vz = h.vz;
        c.at = h.at;
        c.speed = h.speed;
        c.grounded = h.grounded;
        c.mode = h.role === Role.HANG ? Mode.HELP : Mode.RIDE;
    }

    /** to 是落腳點；飛到隊友頭上、跳進自己的車時，終點會跟著車移動，由 glide 每一步重算。 */
    private fly(i: number, flight: number, time: number, height: number, keepsCart: boolean, to?: Point) {
        const c = this.match.carts[i], m = this.men[i], old = m.host;
        if (c.role === Role.RIDE) {
            Object.assign(c, this.place(old, m.seat));
            c.y += RISE;
        }
        c.freeze(true);
        c.still();
        c.role = Role.FLY;
        c.face(null);
        c.grounded = false;
        c.mode = Mode.FLY;
        c.swing = c.reach = c.heave = 0; // 換了位置，還沒做完的動作都不算
        m.hang = m.fresh = m.hop = m.seat = 0;
        m.host = -1;
        m.guest = false;
        m.flight = flight;
        m.fromX = c.x; m.fromY = c.y; m.fromZ = c.z;
        if (to) { m.toX = to.x; m.toY = to.y; m.toZ = to.z; }
        if (flight !== OWN) m.berth = m.base = m.slot = 0;
        m.span = time;
        m.t = 0;
        m.arc = height;
        m.keepsCart = keepsCart;
        if (old >= 0) this.stack(old);
    }

    private glide(i: number, dt: number) {
        const { match } = this, { carts, course } = match, c = carts[i], m = this.men[i];
        if (m.flight === OWN && m.base !== i) {
            this.fit(i, m.span * (1 - m.t));
            this.trail(i, dt);
        }
        const seat = m.flight === SEAT ? this.place(m.host, m.seat) : null, x = seat ? seat.x : m.toX, y = seat ? seat.y : m.toY, z = seat ? seat.z : m.toZ;
        m.t = Math.min(1, m.t + dt / m.span);
        c.x = m.fromX + (x - m.fromX) * m.t;
        c.y = m.fromY + (y + (m.flight === SHORE ? 0 : RISE) - m.fromY) * m.t + m.arc * 4 * m.t * (1 - m.t);
        c.z = m.fromZ + (z - m.fromZ) * m.t;
        if (!seat) course.track(c);
        else c.at += (carts[m.host].at - c.at) * Math.min(1, dt / (m.span * (1 - m.t) + dt)); // 可能一口氣飛過好幾個彎，里程直接照比例算
        if (m.t < 1) return;
        const { flight, host } = m;
        if (flight === OWN) { this.rejoin(i); return; }
        if (flight === SHORE) { this.stand(i); return; }
        const h = carts[host];
        if (h.role === Role.DRIVE || h.role === Role.FLY && this.men[host].keepsCart) {
            m.flight = NONE;
            c.role = Role.RIDE;
            c.face(null);
            this.stack(host);
            this.follow(i, 0);
            return;
        }
        const next = this.carrier(i); // 飛到一半，隊友也掉下去或沒車了：換一個人載
        if (next >= 0) this.climb(i, next, 0.6, 2.4, 1.5, m.guest);
        else if (h.role === Role.HANG) this.bail(i, host);
        else this.dismount(i, 0, 3, 0, TUNE.hangTime);
    }

    // ---------- 回到自己的車 ----------

    /** 第 i 位的空車正在追上來，或人正跳進去。 */
    returning(i: number) {
        return this.men[i].berth > 0;
    }

    /** 空車要接在誰後面：駕駛那一列的最後一台；已經有別人的空車排在那裡，就再往後排。 */
    private last(i: number) {
        const { men, match } = this;
        let j = match.hooks.tail(men[i].host);
        for (let n = 0; n < men.length; n++) {
            const k = men.findIndex((m, x) => x !== i && x !== j && this.returning(x) && m.base === j);
            if (k < 0) break;
            j = k;
        }
        return j;
    }

    /** 第 j 位的車 ahead 秒後在路上的哪裡（還在追上來的空車就算它要停的位置）、實際開在前面帶頭的是哪一台、那一台現在穩不穩。沒有人在開就是 null。 */
    private anchor(j: number, ahead: number, deep = 0): Berth | null {
        const { match } = this, c = match.carts[j], at = match.spots[j];
        if (this.returning(j)) return deep > this.men.length ? null : this.berthing(j, ahead, deep + 1);
        if (!c.here || c.role !== Role.DRIVE) return null;
        return { s: at.s + (c.vx * at.fx + c.vz * at.fz) * ahead, d: at.d + (c.vx * at.rx + c.vz * at.rz) * Math.min(ahead, 0.4), lead: j, firm: c.grounded && c.flip <= 0 && c.bounced <= 0 };
    }

    /** 第 i 位的空車照現在選的那一格，ahead 秒後該停在路上的哪裡。停在路邊等的沒有跟著誰，是 null。 */
    private berthing(i: number, ahead: number, deep = 0): Berth | null {
        const { base, slot } = this.men[i], q = base === i ? null : this.anchor(base, ahead, deep), [back, side] = SLOTS[slot];
        return q && { ...q, s: q.s - back, d: q.d + side };
    }

    /** ahead 秒後要落座時，現在選的那一格放不放得下：看的是那時候會到的地方，落下去才不會剛好是缺口。 */
    private clear(i: number, ahead: number) {
        const { match, men } = this, { course, carts } = match, m = men[i];
        if (m.base === i) { // 停在路邊等的，位置不變；車隊開走了就不算
            const { s, d } = course.path.find(m.toX, m.toZ, carts[m.host].at, this.spot);
            return carts[m.host].speed < 5 && this.roomy(i, s, d, 0);
        }
        const q = this.berthing(i, ahead);
        return !!q && q.firm && this.roomy(i, q.s, q.d, ahead);
    }

    /** 原本那一格還放得下就不換；放不下才照順序找別格，都不行就維持原本的。 */
    private fit(i: number, ahead: number) {
        const m = this.men[i], was = m.slot;
        if (this.clear(i, ahead)) return true;
        if (m.base === i) return false;
        for (m.slot = 0; m.slot < SLOTS.length; m.slot++) if (m.slot !== was && this.clear(i, ahead)) return true;
        m.slot = was;
        return false;
    }

    /** 路上的 (s, d) 在 ahead 秒後放得下第 i 位的車：有路、夠平、旁邊沒有別台車，不在還沒過關的通道裡、也不在短繩的門口，路也沒有正在崩。 */
    private roomy(i: number, s: number, d: number, ahead: number) {
        const { match } = this, { course, route, work, slides, roster, spots, carts } = match, { task } = work, top = course.top(s, d);
        if (top === null || task && task.job !== Job.WINCH && task.job !== Job.RAM && s > task.start - 2 && s < task.end + 2 || route.leashes.some((q) => s > q.start - 3 && s < q.start + 2)) return false;
        if (route.falls.some((f, k) => slides[k].t > 0 && s > f.s0 - 2 && s < Math.min(f.s1, course.fronts[k] + 6 + ahead * 10))) return false;
        for (const j of roster) {
            const c = carts[j], near = j === i ? null : this.returning(j) ? this.berthing(j, ahead) : c.role === Role.DRIVE || c.role === Role.FOOT ? { s: spots[j].s + (c.vx * spots[j].fx + c.vz * spots[j].fz) * ahead, d: spots[j].d } : null;
            if (near && Math.hypot(near.s - s, near.d - d) < 2.4) return false;
        }
        const { x, z } = course.path.place(s, d, 0);
        return this.level(x, top, z, s);
    }

    /** 空車（或正在跳進去的人要落下的地方）跟著車隊往前走，記在 toX～toZ；換到別格時慢慢移過去。start 是剛開始追，直接擺好。 */
    private trail(i: number, dt: number, start = false) {
        const { match, men } = this, { course, carts } = match, m = men[i], q = this.berthing(i, 0);
        if (!q) return;
        const { vx, vz, y } = carts[q.lead], { x, z } = course.path.place(q.s, q.d, 0), dx = x - m.toX - vx * dt, dz = z - m.toZ - vz * dt, far = Math.hypot(dx, dz), k = start || far < SHIFT * dt ? 1 : SHIFT * dt / far;
        m.toX += vx * dt + dx * k;
        m.toZ += vz * dt + dz * k;
        const at = course.path.find(m.toX, m.toZ, q.s, this.spot);
        m.toY = course.top(at.s, at.d) ?? y;
    }

    /**
     * 快滿時間了：空車從後面追上來，扣在車隊的尾巴，人再跳進去。
     * 正後方有人擋著或是缺口，就停在旁邊或再後面一點；都放不下、駕駛扣著安全繩、還沒過的通道就先等，資格不會不見。
     * 駕駛落難就取消，之後重來，所以不會有兩台自己的車。
     */
    private comeback(i: number, dt: number) {
        const { match, men } = this, { carts, team, work, hooks, tie } = match, m = men[i], { host } = m, h = carts[host];
        if (h.role !== Role.DRIVE) { m.berth = 0; return; }
        if (m.berth === 0 && team.gap > 0) return; // 同時到期的一台一台來
        const busy = tie.on(host) || work.busy(host) && (work.task?.job === Job.WINCH || work.holds(i) === work.holds(host)); // 和駕駛一起按住機關的先留在車上；要去另一邊的人不能被綁在這裡
        if (m.berth === 0 || m.base !== i && !this.returning(m.base) && hooks.tail(host) !== m.base) { // 還沒選，或車隊的尾巴換人了
            m.base = this.last(i);
            m.slot = 0;
        }
        let ok = !busy && this.fit(i, TUNE.reviveShow - m.berth);
        if (!ok && !busy && m.berth === 0 && h.speed < 1.5) { // 車隊停著，後面又放不下：停在駕駛旁邊
            const at = match.spots[host], p = this.clearing(i, h, { x: h.x - at.fx * TUNE.trainGap, y: h.y, z: h.z - at.fz * TUNE.trainGap });
            if (p) {
                m.base = i;
                m.toX = p.x; m.toY = p.y; m.toZ = p.z;
                ok = this.clear(i, 0);
            }
        }
        if (!ok) { // 放不下：空車慢慢退回去
            m.berth = Math.max(0, m.berth - 2 * dt);
            if (m.berth === 0) m.base = m.slot = 0;
            return;
        }
        if (m.berth === 0) team.gap = TUNE.reviveGap;
        this.trail(i, dt, m.berth === 0);
        const was = m.berth;
        m.berth += dt;
        if (was < CLASP && m.berth >= CLASP) match.fx(Fx.CLASP, i, m.base === i ? -1 : m.base);
        if (m.berth < TUNE.reviveShow - TUNE.reviveJump) return;
        this.fly(i, OWN, TUNE.reviveJump, 2, true);
        carts[i].face(h.heading);
    }

    /** 跳進自己的車：跟著車隊的速度往前，接得上就直接扣在尾巴。剛落座的一小段時間不會被撞、被鉤，也不會被硬甩開。 */
    private rejoin(i: number) {
        const { match, men } = this, { carts, course } = match, c = carts[i], m = men[i], { base, toX, toY, toZ } = m, q = this.berthing(i, 0), lead = q && carts[q.lead], by = carts[base], close = !!q && Math.hypot(by.x - toX, by.z - toZ) < TUNE.hookLength + 1;
        const at = course.path.find(toX, toZ, by.at, this.spot);
        if (course.top(at.s, at.d) === null || !this.level(toX, toY, toZ, at.s)) { // 飛到一半，底下剛好變成缺口：跳回隊友頭上，等一下再來；沒有人能載就連車落在附近的路上
            const host = this.carrier(i);
            if (host >= 0) this.climb(i, host, 0.5, 2.2);
            else this.fly(i, SHORE, 0.5, 1.6, true, this.refuge(i));
            return;
        }
        c.freeze(false);
        c.role = Role.DRIVE;
        c.hasCart = true;
        c.x = toX; c.y = toY; c.z = toZ;
        if (lead) { c.vx = lead.vx; c.vz = lead.vz; }
        c.grounded = true;
        c.measure();
        this.settle(i);
        m.reborn = TUNE.reviveSafe;
        match.protect(i, TUNE.reviveSafe);
        match.fx(Fx.REJOIN, i, close && match.hooks.couple(i, base) ? base : -1, 0, 0, toX, toY + 0.8, toZ, 0.3);
    }

    /** 沒有車的人站的地方能不能領車：存點圈是整條路寬，維修站是一個圈。 */
    private supplied(i: number) {
        const { route, spots } = this.match, { s, d } = spots[i];
        return route.stops.some((r, k) => k > 0 && Math.abs(r.s - s) < TUNE.ringRadius) || route.depots.some((r) => Math.hypot(r.s - s, r.d - d) < TUNE.ringRadius + 0.8);
    }

    /** 徒步的人到存點圈、維修站，或沒車滿時間，就在原地補一台：先選好位置，過了前搖才出現。正在拉人就等拉完，不然繩子會脫手。 */
    private resupply(i: number, dt: number) {
        const { match } = this, c = match.carts[i], m = this.men[i], pulling = this.pulling(i) >= 0;
        if (m.fresh <= 0) {
            if (m.cartless < 1.5 || !c.grounded || c.bounced > 0 || pulling || m.cartless < TUNE.reviveTime && !this.supplied(i)) return;
            const s = this.clearing(i, c, { x: c.x + Math.cos(c.heading) * 3, y: c.y, z: c.z + Math.sin(c.heading) * 3 }, true);
            if (!s) return; // 旁邊沒有空位，晚一點再補
            m.toX = s.x; m.toY = s.y; m.toZ = s.z;
            m.fresh = match.pace.wind;
        }
        if ((m.fresh -= dt) >= 1e-6) return;
        m.fresh = 0;
        if (pulling) return;
        const { vx, vz } = c, early = m.cartless < TUNE.reviveTime;
        c.freeze(false);
        c.role = Role.DRIVE;
        c.hasCart = true;
        c.x = m.toX;
        c.y = m.toY + 1.1;
        c.z = m.toZ;
        c.vx = vx * 0.9;
        c.vy = 0;
        c.vz = vz * 0.9;
        this.settle(i);
        match.protect(i, 0.9);
        match.fx(Fx.SPARE, i, -1, early ? 1 : 0, 0, m.toX, m.toY + 0.8, m.toZ, 0.4);
    }

    /** 底下夠平，木箱上不算。 */
    private level(x: number, y: number, z: number, near: number) {
        const { course } = this.match;
        return GRID.every((u) => GRID.every((w) => { const h = course.ground(x + u, y + 1.4, z + w, 2.6, near); return h !== null && Math.abs(h - y) < 0.45; }));
    }

    /** 那裡 far 公尺內沒有別人的車、也沒有別人站著。 */
    private vacant(i: number, x: number, z: number, far: number) {
        const { carts, roster } = this.match;
        return !roster.some((j) => { const c = carts[j]; return j !== i && (c.role === Role.DRIVE || c.role === Role.FOOT) && Math.hypot(c.x - x, c.z - z) < far; });
    }

    /** 在 p 旁邊約 2.9 m 找一塊放得下車、也沒有別台車的地面，越靠近 near 越好；here 為 true 時先試原地。 */
    private clearing(i: number, p: Point & { at: number }, near: Point, here = false): Point | null {
        const { course } = this.match, solid = (x: number, z: number) => course.ground(x, p.y + 1.4, z, 2.6, p.at), middle = here && this.vacant(i, p.x, p.z, 2.6) ? solid(p.x, p.z) : null;
        if (middle !== null && this.level(p.x, middle, p.z, p.at)) return { x: p.x, y: middle, z: p.z };
        let best = Infinity, spot: Point | null = null;
        for (let k = 0; k < 16; k++) {
            const a = k * Math.PI / 8, dx = Math.cos(a), dz = Math.sin(a), x = p.x + dx * 2.9, z = p.z + dz * 2.9, y = solid(x, z), d = Math.hypot(x - near.x, z - near.z);
            if (y === null || Math.abs(y - p.y) > 0.7 || d >= best || !this.vacant(i, x, z, 2.6) || !this.level(x, y, z, p.at)) continue;
            const rise = (y - p.y) / 2.9, l = Math.hypot(1, rise);
            if (course.cast(p.x, p.y + 0.6, p.z, dx / l, rise / l, dz / l, 4.2, p.at) >= 0) continue; // 中間隔著牆或木箱
            best = d;
            spot = { x, y, z };
        }
        return spot;
    }

    /** 從第 i 位現在的里程往回找，路上第一個站得穩的地方。 */
    private refuge(i: number): Point {
        const { course, carts, spots } = this.match, { at } = carts[i];
        for (let s = at; s > at - 60; s -= 2) for (const d of [spots[i].d, 0, -2.4, 2.4]) {
            const y = course.top(s, d), { x, z } = course.path.place(s, d, 0);
            if (y !== null && this.level(x, y, z, s)) return { x, y, z };
        }
        const { safeX: x, safeY: y, safeZ: z } = this.men[i];
        return { x, y, z };
    }

    /** 崖邊往內的落腳點；那裡沒有地面就回到他最後站穩的位置。 */
    private ashore(i: number): Point {
        const m = this.men[i], x = m.edgeX - m.outX * INLAND, z = m.edgeZ - m.outZ * INLAND, y = this.match.course.ground(x, m.edgeY + 1.4, z, 2.6, this.match.carts[i].at);
        return y === null ? { x: m.safeX, y: m.safeY, z: m.safeZ } : { x, y, z };
    }

    /** 還有車能開、等著被護網彈回去，或還有人能把掛著的車拉回來，就繼續；否則全隊回共同存點。 */
    private judge(dt: number) {
        const { match, men } = this, { carts, team, roster } = match, drivable = roster.some((i) => carts[i].role === Role.DRIVE || carts[i].role === Role.DIP || men[i].flight !== NONE && men[i].keepsCart || carts[i].hasCart && men[i].hang > 0 && this.net(i));
        const savable = roster.some((i) => carts[i].hasCart && men[i].hang > 0) && roster.some((i) => carts[i].role === Role.FOOT || carts[i].role === Role.FLY);
        if (!roster.length || drivable || savable) { team.doom = 0; return; }
        if (team.doom === 0) match.fx(Fx.STRANDED);
        team.doom += dt;
        if (team.doom > 1.4) match.regroup(RESET_ALL);
    }
}
