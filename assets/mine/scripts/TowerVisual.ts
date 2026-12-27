import { math, Quat, Vec3 } from 'cc';
import { CartVisual, SEAT_Y } from './CartVisual';
import type { DuoMatch } from './DuoMatch';
import { home } from './Home';
import { Role } from './sim/Cart';
import { Spot } from './sim/Path';
import { OWN, SEAT } from './sim/Rescue';
import { TUNE } from './sim/Tuning';

const { clamp, clamp01 } = math, DEG = 180 / Math.PI, STEP = 1 / 60;
/** 規則算好的晃動，畫面上每過這麼多秒追上 63%：高更新率的螢幕才順，連線校正時也不會一跳；每往上一層晚幾秒才跟著原地轉；晃到底的加速度 m/s²；跟著坡面斜幾成 */
const FOLLOW = 0.03, LAG = 0.05, FULL = 10, SLOPE = 0.4;
/** 上面每多一個人，下面的人被壓扁幾成；原地跳多高 m；翻車時被拋多高、每往上一層再多高 m */
const SQUASH = 0.035, HOP = 0.55, TOSS = 1.3, TOSS_MORE = 0.45;
/** 頭上有矮樑時整疊人縮到剛好過得去：帽子上面留幾公尺、提早幾秒開始縮、最多縮幾成 */
const SPARE = 0.3, EARLY = 0.3, DUCK = 0.55;
/** 中間有人離開，上面的人掉下來：一個比一個晚幾秒、重力、落下時彈回幾成速度 */
const DOMINO = 0.07, GRAVITY = 24, BOUNCE = 0.24;
/** 換到別的位置時，畫面上的落差每過這麼多秒剩下 1/e；超過 LEAP 公尺就直接跳過去 */
const EASE = 0.045, LEAP = 6;
/** 光暈離鏡頭幾公尺以內完整、再過幾公尺收完；霧從 36 m 開始，會把光暈染成一團白 */
const HAZE = 24, HAZE_FADE = 8;
/** 空車從後面幾公尺追上來、幾秒扣上（和規則的 CLASP 相同）；人什麼時候開始轉身看車、轉多久、什麼時候蹲下（空車出發後幾秒） */
const APPROACH = 16, CLASP = 1, TURN = 0.55, TURN_TIME = 0.45, CROUCH = TUNE.reviveShow - TUNE.reviveJump - 0.22;

const smooth = (t: number) => { t = clamp01(t); return t * t * (3 - 2 * t); };

/** 一個人在人塔上的樣子。位置都是規則的座標，原點搬家時才不會跳。 */
class Perch {
    /** 畫面上往左歪、往後仰幾度，以及被撞得原地轉的時候轉到幾度 */
    roll = 0;
    pitch = 0;
    turn = 0;
    /** 坐在誰頭上、第幾層；沒有就 -1 */
    host = -1;
    seat = -1;
    /** 下面空了一格：還有多高、往下掉多快、再過幾秒才開始掉 */
    high = 0;
    fall = 0;
    wait = 0;
    /** 換位置時還沒消掉的落差 */
    readonly gap = new Vec3();
    /** 上一幀身體畫在哪裡、角色的根在哪裡；空車上一幀在哪裡 */
    readonly shown = new Vec3();
    readonly root = new Vec3();
    readonly cart = new Vec3();
}

/**
 * 疊在頭上的人，以及自己的空車追上來的演出；只有外觀，判定在 sim/Rescue，每一層怎麼晃在 sim/Tower。
 */
export class TowerVisual {
    private readonly perches: Perch[] = [];
    /** 每台車現在有幾成在翻滾：翻滾時頭上的人改成跟著沒有翻的車身，自己在空中翻 */
    private readonly loft: number[] = [];
    private readonly base = new Quat();
    private readonly turn = new Quat();
    private readonly extra = new Quat();
    private readonly p = new Vec3();
    private readonly q = new Vec3();
    private readonly at = new Vec3();
    private readonly spot = new Spot();
    private clock = 0;

    /** 在車身更新之後呼叫。 */
    present(match: DuoMatch, dt: number) {
        const { carts, stage, rules } = match, { crew } = rules;
        dt = clamp(dt, 0.001, 0.05);
        this.clock += dt;
        while (this.perches.length < carts.length) {
            this.perches.push(new Perch());
            this.loft.push(0);
        }
        carts.forEach(({ state, node }, i) => {
            const me = stage.visuals[i], m = crew.men[i];
            me.layer = -1;
            me.topmost = me.crouch = false;
            me.sway = me.weight = 0;
            me.hurt = m.lump;
            me.healing = m.lump ? clamp01(m.ache / TUNE.lumpFade[m.lump - 1]) : 0;
            me.glow = state.hasCart || state.role !== Role.RIDE && m.flight !== OWN ? 0 : this.glow(m.cartless);
            me.clear = clamp01(1 - (stage.chases.reduce((d, c) => (c.node.active ? Math.min(d, Vec3.distance(c.node.worldPosition, node.worldPosition)) : d), 1e3) - HAZE) / HAZE_FADE);
            if (!node.active) me.roam(null);
        });
        for (const i of rules.roster) if (carts[i].node.active) this.stack(match, i, dt);
        carts.forEach(({ state, node }, i) => {
            if (node.active && state.role !== Role.RIDE) this.leave(match, i, dt);
            const p = this.perches[i], w = node.worldPosition;
            p.root.set(w.x + home.x, w.y, w.z + home.z);
            if (node.active) this.wagon(match, i, dt); // 人都擺好才擺空車：車殼掛在人身上，先擺的話會被人轉身帶歪
        });
    }

    /** 等復活時帽燈越來越亮，最後兩秒一閃一閃。 */
    private glow(waited: number) {
        const t = clamp01(waited / TUNE.reviveTime);
        return t * t * (t > 0.75 ? 0.85 + 0.15 * Math.sin(this.clock * 14) : 0.85);
    }

    /** 第 host 位頭上的人，由下往上擺。 */
    private stack(match: DuoMatch, host: number, dt: number) {
        const { carts, stage, rules } = match, { crew, tower } = rules, cart = carts[host].state, under = stage.visuals[host];
        const all = crew.riders(host), list = all.filter((j) => carts[j].state.role === Role.RIDE && carts[j].node.active);
        if (!list.length) { this.loft[host] = 0; return; }
        const k = 1 - Math.exp(-dt / LAG), quick = 1 - Math.exp(-dt / FOLLOW), { p, base, turn, extra, at } = this;
        let { spin } = under;
        const u = cart.flip > 0 ? 1 - cart.flip / TUNE.flipTime : 0, free = this.loft[host] += ((cart.flip > 0 ? 1 : 0) - this.loft[host]) * (1 - Math.exp(-dt / 0.04));
        Quat.fromEuler(turn, 0, -under.heading * DEG, 0);
        Quat.slerp(base, turn, under.node.worldRotation, SLOPE); // 站在斜坡上會自己站直一點
        under.weight = SQUASH * list.length;
        const low = under.standing + under.crown, tall = list.reduce((h, j) => h + stage.visuals[j].crown, 0), duck = clamp(1 - (match.road.plan.headroom(cart.at, 1.5 + cart.speed * EARLY) - SPARE - low) / tall, 0, DUCK);
        this.crown(under, free, p);
        let lift = 0, gaps = 0;
        list.forEach((j, n) => {
            const me = stage.visuals[j], c = carts[j].state, m = crew.men[j], perch = this.perches[j], w = tower.sways[j], tight = c.wantBrake;
            const fresh = perch.host !== host;
            if (fresh) {
                perch.roll = perch.pitch = perch.high = perch.fall = perch.wait = 0;
                perch.turn = spin;
                me.thud(1.5);
                (n ? stage.visuals[list[n - 1]] : under).thud(1.8);
            } else if (perch.seat > n) { // 下面有人離開了，一個接一個掉下來
                perch.high += (perch.seat - n) * me.crown;
                perch.wait = DOMINO * gaps++;
            }
            perch.roll += (w.roll - perch.roll) * quick;
            perch.pitch += (w.pitch - perch.pitch) * quick;
            spin = perch.turn += (((spin - perch.turn) % 360 + 540) % 360 - 180) * k;
            lift = Math.max(lift, this.settle(perch, lift, dt, me, n ? stage.visuals[list[n - 1]] : under)) + (m.hop > 0 ? HOP * Math.sin(Math.PI * (1 - m.hop / TUNE.hopTime)) : 0);
            Quat.fromEuler(extra, perch.pitch, 0, perch.roll);
            Quat.multiply(turn, base, extra);
            Quat.fromEuler(extra, 0, spin + 180 * smooth((m.berth - TURN) / TURN_TIME), 0);
            Quat.multiply(turn, turn, extra);
            const up = lift + (TOSS + TOSS_MORE * n) * Math.sin(Math.PI * u) * (u > 0 ? 1 : 0);
            carts[j].node.setWorldPosition(carts[host].node.worldPosition);
            me.heading = under.heading;
            me.layer = n;
            me.topmost = n === all.length - 1;
            me.crouch = m.berth > CROUCH;
            me.sway = tight ? 0 : clamp01(Math.max(Math.abs(w.side), Math.abs(w.along)) / FULL) * (0.45 + 0.11 * n);
            me.weight = 1 - (1 - SQUASH * (list.length - 1 - n)) * (1 - duck);
            me.sit(u > 0 ? under.outward * 360 * smooth((u - 0.03 * n) / (1 - 0.03 * n)) : 0);
            Vec3.transformQuat(at, at.set(0, SEAT_Y, 0), turn);
            Vec3.subtract(at, p, at);
            if (fresh) this.meet(perch, host, this.q.set(p.x, p.y + up, p.z), carts[host].node.worldPosition);
            perch.gap.multiplyScalar(Math.exp(-dt / EASE));
            at.add(perch.gap);
            at.y += up;
            me.node.setWorldPosition(at);
            me.node.setWorldRotation(turn);
            perch.host = host;
            perch.seat = n;
            this.remember(perch, me);
            this.crown(me, free, p).subtract(perch.gap);
            p.y -= up;
        });
    }

    /** 頭頂可以坐人的地方（畫面座標）。翻滾時用沒有翻的車身去算，free 是幾成。 */
    private crown(v: CartVisual, free: number, out: Vec3) {
        Vec3.transformMat4(out, out.set(0, v.crown, 0), v.seat.worldMatrix);
        return free < 0.01 ? out : Vec3.lerp(out, out, Vec3.transformMat4(this.q, this.q.set(v.tumble.position.x, v.standing + v.crown, 0), v.node.worldMatrix), free);
    }

    /** 下面空了一格：等一下、掉下來、輕輕彈一下。floor 是下面那個人現在離開原位多高；回傳自己多高。 */
    private settle(perch: Perch, floor: number, dt: number, me: CartVisual, below: CartVisual) {
        if (perch.high <= 0) return 0;
        if ((perch.wait -= dt) > 0) return perch.high;
        perch.fall += GRAVITY * dt;
        perch.high -= perch.fall * dt;
        if (perch.high > floor) return perch.high;
        me.thud(perch.fall * 0.3);
        below.thud(perch.fall * 0.25);
        perch.fall *= -BOUNCE;
        perch.high = perch.fall < -0.5 ? floor + 0.001 : 0;
        return perch.high;
    }

    /** 剛換位置：記下和上一幀畫面的落差，慢慢消掉。body 是新的位置；落差以第 host 位的車為準，他現在在 now，車開得再快也不會算錯。 */
    private meet(perch: Perch, host: number, body: Readonly<Vec3>, now: Readonly<Vec3>) {
        const { shown, gap } = perch, was = this.perches[host].root;
        gap.set(shown.x - was.x - body.x + now.x, shown.y - was.y - body.y + now.y, shown.z - was.z - body.z + now.z);
        if (gap.length() > LEAP) gap.set(0, 0, 0);
    }

    /** 記下這一幀身體畫在哪裡。 */
    private remember(perch: Perch, me: CartVisual) {
        const { x, y, z } = me.tumble.worldPosition;
        perch.shown.set(x + home.x, y, z + home.z);
    }

    /** 不在別人頭上的人：剛離開人塔時把落差慢慢消掉；彈上去的在空中翻一圈，跳回自己車裡的轉身落座。 */
    private leave(match: DuoMatch, i: number, dt: number) {
        const { carts, stage, rules } = match, me = stage.visuals[i], perch = this.perches[i], m = rules.crew.men[i], { role } = carts[i].state;
        if (role === Role.FLY && m.flight === OWN) me.twist(180 * (1 - smooth((m.t - 0.3) / 0.55)));
        else if (role === Role.FLY && m.flight === SEAT && m.arc > 1 && m.arc < 8) me.somersault(-360 * smooth(m.t));
        if (perch.host >= 0) {
            this.meet(perch, perch.host, me.tumble.worldPosition, carts[perch.host].node.worldPosition);
            perch.host = perch.seat = -1;
        }
        const { gap } = perch;
        if (gap.lengthSqr() > 1e-6) {
            gap.multiplyScalar(Math.exp(-dt / EASE));
            me.node.setWorldPosition(Vec3.add(this.at, me.node.worldPosition, gap));
        }
        this.remember(perch, me);
    }

    /** 快復活了：自己的空車從後面追上來，扣在車隊的尾巴；人跳進去之前都跟著車隊走。 */
    private wagon(match: DuoMatch, i: number, dt: number) {
        const { carts, stage, rules, session } = match, { crew, course } = rules, m = crew.men[i], me = stage.visuals[i], { role } = carts[i].state, own = role === Role.FLY && m.flight === OWN, { late } = session.view;
        if (!own && !(role === Role.RIDE && m.berth > 0)) { me.roam(null); return; }
        let lead = m.base === i ? -1 : m.base;
        for (let n = 0; n < carts.length && lead >= 0 && crew.returning(lead); n++) lead = crew.men[lead].base === lead ? -1 : crew.men[lead].base; // 前面也是還沒有人的空車，就看更前面那台
        const real = lead < 0 ? null : rules.carts[lead], seen = lead < 0 ? null : carts[lead].state, x = m.toX + (real ? seen!.x - real.x + real.vx * STEP : 0), z = m.toZ + (real ? seen!.z - real.z + real.vz * STEP : 0); // 規則先算落點才開車，差一步的路
        const { s, d } = course.path.find(x, z, rules.carts[lead < 0 ? m.host < 0 ? i : m.host : lead].at, this.spot), t = own ? 1 : clamp01((m.berth - late) / CLASP), back = APPROACH * (1 - t) ** 2, road = course.path.place(s - back, d, 0), y = course.top(s - back, d) ?? m.toY, { yaw, grade } = course.path.at(s - back, this.spot);
        const old = this.perches[i].cart, far = me.away ? Math.hypot(road.x - old.x, road.z - old.z) : 0;
        old.set(road.x, y, road.z);
        me.roam(this.at.set(road.x - home.x, y, road.z - home.z), yaw, Math.atan(grade) * DEG, far < 3 ? far : 0);
        me.rolled = s - back;
    }

    /** 空車已經扣上前面那台了，可以畫車鉤。 */
    clasped(match: DuoMatch, i: number) {
        const m = match.rules.crew.men[i], { role } = match.carts[i].state;
        return match.stage.visuals[i].away && m.base !== i && (m.berth >= CLASP || role === Role.FLY);
    }
}
