import { clamp, Role } from './Cart';
import { Fx } from './Events';
import type { GongGame } from './Gong';
import type { Match } from './Match';
import { wipe } from './State';
import { TUNE } from './Tuning';

/** 車頭、車尾的鉤子離車中心幾公尺 */
const NOSE = 1.1, TAIL = 1.05;
/** 瞄準時角度差幾弧度以內就算一樣準，改挑比較近的 */
const ALIKE = 0.16;

/** 第 i 位丟出去的連接繩，每個人最多一條。欄位只放數字與布林，才能存成快照；沒有丟的時候全部是 0。 */
export class Line {
    /** 還要飛幾秒、這一趟一共飛幾秒 */
    fly = 0;
    span = 0;
    /** 鉤到了 */
    on = false;
    /** 用哪一邊的鍵丟的：-1 左、1 右；往哪個方向飛（弧度），撲空時畫面用 */
    dir = 0;
    yaw = 0;
    /** 鎖定的是第幾位、第幾個拉環，都從 1 算起；兩個都是 0 就是撲空 */
    to = 0;
    post = 0;
    /** 鉤在對方車尾的哪一個鉤點：1 左、2 右 */
    slot = 0;
    /** 放開了：還有幾秒鬆開 */
    free = 0;
    /** 鉤住幾秒了；連續超過極限幾秒了 */
    age = 0;
    over = 0;
    /** 剛被第幾位鉤過（從 1 算起），還有幾秒不能反過來鉤他 */
    ban = 0;
    shy = 0;
    /** 有人吊在橋下的井裡：扣成生命繩，放不開也拉不斷 */
    lock = false;
}

/** 繩子現在是哪一段：垂著、拉直、繃緊、快斷 */
export enum Pull { SLACK, TAUT, TIGHT, LIMIT }

/** 一條繩子從丟的人車頭，到那一頭：方向（水平，乘上長度就是水平距離）與長度 */
interface Reach { x: number; z: number; far: number }

/**
 * 連接繩：開車時按住左右鍵，把鉤子往左前、右前丟出去，鉤住隊友的車尾；按著就一直連著，放開就平順解開。
 * 每個人往前丟一條、車尾有兩個鉤點，所以可以排成一列、一個拖兩個的 Y 字，或六個人的樹狀，全由玩家自己鉤出來。
 * 繩子有彈性，兩台車互相拉，所以後車踩煞車能拉住快滑出去的前車，也可能一起被拖下去。
 * 難拉斷、好放手：連續超過極限一段時間才會斷，回到安全長度就重新計時。被鉤住的人按空白鍵，把拉著自己的繩子全部解開。
 * 進工作區、套上安全繩、合車、沒了車、重來時自動收掉，要重新按才會再丟。
 */
export class Grapple {
    readonly lines: Line[];

    constructor(private readonly match: Match) {
        this.lines = match.carts.map(() => new Line());
    }

    // ---------- 誰連著誰 ----------

    /** 第 i 位的鉤子丟出去了，還在飛或已經鉤到。 */
    busy(i: number) {
        const l = this.lines[i];
        return l.on || l.fly > 0;
    }

    /** 第 i 位鉤著的隊友；沒有是 -1。 */
    front(i: number) {
        const l = this.lines[i];
        return l.on ? l.to - 1 : -1;
    }

    /** 正鉤著第 i 位的人。 */
    rears(i: number) {
        return this.match.roster.filter((k) => this.front(k) === i);
    }

    /** 和第 i 位用連接繩連著的人，不分前後。 */
    mates(i: number) {
        const j = this.front(i), list = this.rears(i);
        if (j >= 0) list.push(j);
        return list;
    }

    /** 這兩位在同一串繩子上：碰到只會滑開或撞飛，不會合車；不然 Y 字的兩台後車會自己黏在一起。 */
    joined(i: number, j: number) {
        const root = (k: number) => { for (let n = 0; n < this.lines.length && this.front(k) >= 0; n++) k = this.front(k); return k; };
        return root(i) === root(j);
    }

    // ---------- 瞄準 ----------

    /** 第 i 位正在雙鑼前面：這裡左右鍵只拉鑼的拉環。 */
    private gate(i: number): GongGame | undefined {
        return this.match.gongs.find((g) => g.near(this.match.spots[i].s));
    }

    /** 第 i 位的車頭到第 j 位的車尾。 */
    reach(i: number, j: number): Reach {
        const { carts } = this.match, c = carts[i], q = carts[j], x = q.x - Math.sin(q.heading) * TAIL - c.x - Math.sin(c.heading) * NOSE, z = q.z + Math.cos(q.heading) * TAIL - c.z + Math.cos(c.heading) * NOSE;
        return { x, z, far: Math.hypot(x, q.y - c.y, z) };
    }

    /** 第幾個拉環（從 1 算起）在哪裡。 */
    ring(post: number) {
        return this.match.gongs[(post - 1) >> 1].rings[(post - 1) & 1];
    }

    /** 第 i 位的車頭到他丟的那一頭；撲空的是 null。 */
    length(i: number): Reach | null {
        const { to, post } = this.lines[i];
        return to ? this.reach(i, to - 1) : post ? this.stretch(i, post) : null;
    }

    /** 第 i 位的車頭到第幾個拉環。 */
    private stretch(i: number, post: number): Reach {
        const c = this.match.carts[i], p = this.ring(post), x = p.x - c.x - Math.sin(c.heading) * NOSE, z = p.z - c.z + Math.cos(c.heading) * NOSE;
        return { x, z, far: Math.hypot(x, p.y - c.y - 0.5, z) };
    }

    /** 第 i 位的繩子繃到哪一段。 */
    pull(i: number) {
        const l = this.lines[i], { carts } = this.match, far = l.on ? this.length(i)!.far : 0;
        if (l.lock && (carts[i].role === Role.DIP || carts[l.to - 1].role === Role.DIP)) return Pull.TAUT; // 一頭吊在橋下
        return far >= TUNE.lineLimit ? Pull.LIMIT : far >= TUNE.lineTight ? Pull.TIGHT : far > TUNE.lineLength ? Pull.TAUT : Pull.SLACK;
    }

    /** 第 i 位的左右鍵現在丟得出去。 */
    ready(i: number) {
        const { carts, hooks } = this.match, c = carts[i];
        return hooks.driving(i, true) && c.flip <= 0 && c.bounced <= 0 && c.cooldown <= 0 && !this.busy(i) && !hooks.linked(i);
    }

    /** 兩台車中間有別的路口或深谷，不在同一條路上。衝過斷口時一前一後，不算。 */
    private apart(i: number, j: number) {
        const { carts, spots, course } = this.match, c = carts[i], q = carts[j];
        return c.grounded && q.grounded && Math.abs(spots[i].d - spots[j].d) > 4 && course.ground((c.x + q.x) / 2, (c.y + q.y) / 2 + 0.8, (c.z + q.z) / 2, 3, c.at) === null;
    }

    /** 第 i 位車尾的兩個鉤點都有人鉤著了。 */
    full(i: number) {
        return this.rears(i).length >= TUNE.lineMany;
    }

    /** 第 i 位可以去鉤第 j 位：不能互鉤、重複鉤、繞成一圈，也不能鉤剛復活的、隔著牆或在另一條路上的。 */
    private open(i: number, j: number) {
        const { match, lines } = this, { hooks, crew } = match, mine = lines[i];
        if (j === i || !hooks.driving(j, true) || crew.men[j].reborn > 0 || hooks.rear(j) >= 0 || this.gate(j) || mine.shy > 0 && mine.ban === j + 1) return false;
        // 起跑時可再鉤另一組，已用短繩連在一起的人不重複鉤，也不讓兩組互鉤成環。
        if (match.tie.starting(i) || match.tie.starting(j)) {
            const group = new Set([i]);
            for (const k of group) {
                for (const mate of match.tie.line(k)) group.add(mate);
                for (const mate of this.mates(k)) group.add(mate);
            }
            if (group.has(j)) return false;
        }
        for (let k = j, n = 0; k >= 0 && n <= lines.length; n++, k = Math.max(this.front(k), hooks.front(k))) if (k === i) return false;
        return match.sees(i, j) && !this.apart(i, j);
    }

    /** 現在按 dir 那一邊的鍵會鉤到誰；沒有是 -1。左前歸左鍵、右前歸右鍵，正前方兩個鍵都可以；純並排、在自己前面卻看不到車尾的不算。
     *  瞄準的那一台已經滿了就是鉤不到，不會改鉤別人。 */
    aim(i: number, dir: number) {
        const { match } = this, { carts, roster } = match, c = carts[i], s = Math.sin(c.look), o = -Math.cos(c.look);
        let best = Infinity, found = -1;
        if (!this.ready(i) || this.gate(i)) return -1;
        for (const j of roster) {
            if (j === i) continue;
            const q = carts[j], { x, z, far } = this.reach(i, j), front = x * s + z * o, side = (z * s - x * o) * dir, off = Math.atan2(side, front), behind = (c.x - q.x) * -Math.sin(q.heading) + (c.z - q.z) * Math.cos(q.heading);
            if (far > TUNE.throwRange || front < 0.5 || side < -Math.max(TUNE.throwDead, front * 0.1) || off > TUNE.throwWide || behind < -0.3 * far || !this.open(i, j)) continue;
            const cost = Math.floor(Math.abs(off - TUNE.throwAim) / ALIKE) * 100 + far;
            if (cost < best) { best = cost; found = j; }
        }
        return found >= 0 && this.full(found) ? -1 : found;
    }

    /** 第 i 位在雙鑼前面按 dir 那一邊的鍵，會鉤到第幾個拉環（從 1 算起）；搆不到、不在那裡是 0。 */
    grip(i: number, dir: number) {
        const { match } = this, game = this.gate(i), post = game ? match.gongs.indexOf(game) * 2 + (dir < 0 ? 1 : 2) : 0;
        return post && this.ready(i) && this.stretch(i, post).far <= TUNE.throwRange ? post : 0;
    }

    /** 第 i 位鉤上第 j 位時用車尾的哪一個鉤點（1 左、2 右）：靠近自己這一側的，被佔了就用另一個。 */
    socket(i: number, j: number) {
        const { carts } = this.match, c = carts[i], q = carts[j], near = (c.x - q.x) * Math.cos(q.heading) + (c.z - q.z) * Math.sin(q.heading) < 0 ? 1 : 2;
        return this.rears(j).some((k) => k !== i && this.lines[k].slot === near) ? 3 - near : near;
    }

    // ---------- 丟、放、解 ----------

    /** 按下左右鍵：馬上丟出去，鎖定這一刻瞄準的人；沒有人可以鉤就撲空。已經丟著一條時，另一個鍵不會搶。 */
    launch(i: number, dir: number) {
        const { match } = this, l = this.lines[i], c = match.carts[i], range = TUNE.throwRange;
        if (this.busy(i)) {
            if (l.dir === dir && !l.free) l.free = match.pace.wind; // 同一個鍵放開又按下，中間那一步沒讀到：當作放開
            return;
        }
        if (!this.ready(i)) return;
        const j = this.aim(i, dir);
        Object.assign(l, { dir, yaw: c.look + dir * TUNE.throwAim, to: j + 1, post: this.grip(i, dir) });
        l.fly = l.span = match.pace.wind + (this.length(i)?.far ?? range) / TUNE.throwSpeed;
        match.fx(Fx.THROW, i, j, dir, l.post);
    }

    /** 收掉第 i 位丟出去的繩子，速度都不變。過一下才能再丟，剛才被鉤的人也不能馬上反鉤回來。 */
    private cut(i: number) {
        const { lines, match } = this, l = lines[i], c = match.carts[i], { ban, shy } = l;
        if (!this.busy(i)) return;
        if (l.on && l.to) Object.assign(lines[l.to - 1], { ban: i + 1, shy: TUNE.throwRest });
        c.cooldown = Math.max(c.cooldown, TUNE.throwRest);
        wipe(l);
        l.ban = ban;
        l.shy = shy;
    }

    /** 被鉤住的第 i 位按了空白鍵：拉著自己的繩子一次全部解開，不必對方同意。 */
    shed(i: number) {
        for (const k of this.rears(i)) {
            if (this.lines[k].lock) continue;
            this.cut(k);
            this.match.fx(Fx.UNHOOK, i, k);
        }
    }

    /** 有人下井時，這一條扣成生命繩；人上來了就解開。 */
    lock(i: number, on: boolean) {
        const l = this.lines[i], { to } = l;
        if (on) l.free = l.over = 0;
        else if (l.lock) {
            this.cut(i);
            this.match.fx(Fx.UNHOOK, i, to - 1);
        }
        l.lock = on;
    }

    /** 和第 i 位有關的繩子全部收掉：掛到崖邊由救援接手、沒了車、復活接上車隊、離開的時候。 */
    drop(i: number) {
        this.cut(i);
        this.match.roster.forEach((k) => { if (this.lines[k].to === i + 1) this.cut(k); });
    }

    /** 重來、重新擺位置。 */
    reset() {
        this.lines.forEach(wipe);
    }

    /** 兩頭都還在開車、都不在別的機關裡，這條繩子才留著。 */
    private valid(i: number) {
        const { hooks, carts } = this.match, { to, post, lock } = this.lines[i], at = this.gate(i), here = (k: number) => hooks.driving(k) || carts[k].role === Role.DIP;
        if (lock) return here(i) && here(to - 1);
        if (!hooks.driving(i, true) || hooks.linked(i)) return false;
        if (post) return !!at;
        return !at && (!to || hooks.driving(to - 1, true) && hooks.rear(to - 1) < 0 && !this.gate(to - 1));
    }

    /** 鉤子飛到了：按下時鎖定的那一位還搆得到才算，不會改鉤別人。 */
    private land(i: number) {
        const { match } = this, l = this.lines[i], { to, post, dir } = l, j = to - 1;
        l.fly = 0;
        if (!post && (!to || this.reach(i, j).far > TUNE.throwRange + 2 || !this.open(i, j) || this.full(j))) {
            this.cut(i);
            match.fx(Fx.MISS, i);
            return;
        }
        if (post) { l.on = true; match.fx(Fx.HOOK, i, -1, dir, post); return; }
        const q = match.carts[j];
        l.slot = this.socket(i, j);
        l.on = true;
        match.carts[i].hooked++;
        match.fx(Fx.HOOK, i, j, dir, 0, q.x - Math.sin(q.heading) * TAIL, q.y + 0.6, q.z + Math.cos(q.heading) * TAIL, 0.12);
    }

    // ---------- 每一步 ----------

    step(dt: number) {
        const { match, lines } = this, { roster, carts, pace } = match;
        for (const i of roster) {
            const l = lines[i];
            if (l.shy > 0 && (l.shy = Math.max(0, l.shy - dt)) === 0) l.ban = 0;
            if (!this.busy(i)) continue;
            if (!this.valid(i)) { this.cut(i); continue; }
            if (l.lock) { l.age += dt; continue; }
            if (!carts[i].wantPull && !l.free) l.free = pace.wind; // 放開的消息要先傳到大家那裡，才會同時看到鬆開
            else if (l.free && (l.free -= dt) < 1e-6) {
                const { on, to } = l;
                this.cut(i);
                if (on) match.fx(Fx.UNHOOK, i, to - 1);
                continue;
            }
            if (l.on) l.age += dt;
            else if ((l.fly -= dt) < 1e-6) this.land(i);
        }
        this.haul(dt);
        for (const i of roster) {
            const l = lines[i];
            if (!l.on || l.lock) continue;
            l.over = this.length(i)!.far >= TUNE.lineLimit || l.over >= TUNE.lineTime - pace.wind ? l.over + dt : 0; // 最後一瞬間不再反悔，大家才會看到同一個結果
            if (l.over > TUNE.lineTime - 1e-6) this.snap(i);
        }
    }

    /** 繃緊的繩子沿著自己拉兩頭。好幾條繩子拉同一台車時，合起來不超過上限；拉環只擋住往外滑，不會把車拉向牆。 */
    private haul(dt: number) {
        const { match, lines } = this, { carts, roster } = match, sum = carts.map(() => ({ x: 0, z: 0 })), list: { i: number; j: number; x: number; z: number; pull: number }[] = [];
        for (const i of roster) {
            const l = lines[i], c = carts[i];
            if (!l.on || l.lock && (c.role === Role.DIP || carts[l.to - 1].role === Role.DIP)) continue; // 吊著人的那一段由 Well 算
            const { x, z, far } = this.length(i)!, over = far - TUNE.lineLength, ux = x / (far || 1), uz = z / (far || 1), q = l.to ? carts[l.to - 1] : null;
            if (over <= 0) continue;
            const apart = ((q ? q.vx : 0) - c.vx) * ux + ((q ? q.vz : 0) - c.vz) * uz, pull = clamp(over * TUNE.linePull + apart * TUNE.lineDamp, 0, q ? TUNE.lineMost : Math.max(0, apart) / dt);
            list.push({ i, j: l.to - 1, x: ux, z: uz, pull });
            sum[i].x += ux * pull;
            sum[i].z += uz * pull;
            if (q) { sum[l.to - 1].x -= ux * pull; sum[l.to - 1].z -= uz * pull; }
        }
        const ease = sum.map(({ x, z }) => Math.min(1, TUNE.lineSum / (Math.hypot(x, z) || 1)));
        for (const { i, j, x, z, pull } of list) {
            const add = pull * Math.min(ease[i], j < 0 ? 1 : ease[j]) * dt;
            carts[i].vx += x * add;
            carts[i].vz += z * add;
            carts[i].measure();
            if (j < 0) continue;
            carts[j].vx -= x * add;
            carts[j].vz -= z * add;
            carts[j].measure();
        }
    }

    /** 拉斷：只有這一種會讓兩頭往外彈一下，彈多遠有上限。 */
    private snap(i: number) {
        const { match } = this, l = this.lines[i], j = l.to - 1, a = match.carts[i], b = j < 0 ? null : match.carts[j], { x, z, far } = this.length(i)!, cx = a.x + x / 2, cz = a.z + z / 2;
        this.cut(i);
        for (const [c, dir] of [[a, -1], [b, 1]] as const) {
            if (!c || c.role !== Role.DRIVE) continue;
            c.vx += x / far * dir * TUNE.lineSnap;
            c.vz += z / far * dir * TUNE.lineSnap;
            c.vy = Math.max(c.vy, 1.8);
            c.knock(0.12, 0.3, 0.3, false);
            c.measure();
        }
        match.fx(Fx.SNAPPED, i, j, 0, 0, cx, a.y + 1, cz, 0.3);
    }
}
