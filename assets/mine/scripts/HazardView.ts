import { _decorator, Component, Material, MeshRenderer, Node } from 'cc';
import { axeHead, ballThorns, bed, malletHead, sawDisc } from './Blades';
import { Carpenter } from './Carpenter';
import { depthBoard, door, gongFace, leverArm, wellFrame } from './Mason';
import { Stock } from './MeshKit';
import { Actor, Nearby, Rig, stand, Step } from './Nearby';
import { Role } from './sim/Cart';
import { Block, Prop } from './sim/Course';
import { Arm, Blast, Current, Flow, Harm, ropeOf } from './sim/Layout';
import type { Match } from './sim/Match';
import { Spot } from './sim/Path';
import { TUNE } from './sim/Tuning';
import { Dive } from './sim/Well';
const { ccclass, property } = _decorator;

/** 危險發作前幾秒，地上的警示開始往外長 */
const LEAD = 1.1;
/** 壓碎機、冰柱平常掛多高；冰柱與落石掉下來的加速度、落石從多高掉 */
const PRESS = 5.6, HUNG = 8.2, TIP = 2.7, FALLING = 30, DROP = 14;
/** 斧刃的中心、大木槌的中心離地多高 */
const AXE = 1.72, MALLET = 1.12;
/** 門打開要多少時間：線路剛通電到規則認為打開，正好滑到底 */
const OPEN = 0.5;
/** 雙鑼的拉環：頂端離地多高、在門前幾公尺（要和 sim/Gong 的位置對得上） */
const HANDLE = 1.9, AHEAD = 1.4;
/** 踏板的光線每隔幾公尺一節 */
const WIRE = 3.6;
/** 整條車道的危險（蒸氣、滾輪）比這個長；兩側用光條表示能不能走 */
const LANE = 8;
/** 井後面的深度牌：多寬、多高、牌子中心離井口邊緣多高；離井幾公尺 */
const BOARD = [3.4, 5, 3.7], BEYOND = 0.75;
const DEG = 180 / Math.PI;
const smooth = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

/**
 * 路上會動的危險與機關：採礦機、吊球、水車、壓碎機、冰柱、落石、岩漿與蒸氣、滾輪車道、轉盤、巨型礦車、感應門、閘門與踏板。
 * 全部照規則的狀態擺，不判定任何事。不動的部分（架子、警示框、噴口）由 RoadPlan 和路一起搭。
 */
@ccclass('HazardView')
export class HazardView extends Component {
    @property({ type: [Material], tooltip: '順序和 Carpenter 的 Coat 相同' })
    materials: Material[] = [];
    @property({ type: Node, tooltip: '現成模型的樣板，和 RoadView 共用' })
    templates: Node = null!;
    @property({ type: Material, tooltip: '燈：注意' })
    waiting: Material = null!;
    @property({ type: Material, tooltip: '燈：安全、已經打開' })
    good: Material = null!;
    @property({ type: Material, tooltip: '燈：危險' })
    danger: Material = null!;

    private match: Match = null!;
    private near: Nearby | null = null;
    private stock: Stock | null = null;
    private clock = 0;
    private late = 0;

    /** 換一場。 */
    open(match: Match) {
        const same = this.match?.route === match.route;
        this.match = match;
        if (same) return;
        this.near?.clear();
        this.near = new Nearby(this.list(), this.stock ??= new Stock(this.templates), this.materials, this.node);
    }

    /** viewers 是每個畫面看著的里程；late 是畫面比規則晚幾秒，會動的東西才能和補間過的車對齊。 */
    present(viewers: number[], late: number, dt: number) {
        this.clock += dt;
        this.late = late;
        this.near!.present(viewers, dt);
    }

    onDestroy() {
        this.near?.clear();
    }

    private list(): Actor[] {
        const { route } = this.match, at = (s: number, far: number, make: Actor['make']): Actor => ({ s0: s - far, s1: s + far, make });
        return [
            ...route.blasts.filter((q) => q.kind !== Harm.THORN).map((q) => at(q.s, q.long, (rig) => this.blast(rig, q))),
            ...route.sweepers.map((q, k) => at(q.s, 2, (rig) => this.sweeper(rig, k))),
            ...route.currents.filter((q) => q.kind === Flow.SPIN).map((q) => ({ s0: q.s0, s1: q.s1, make: (rig: Rig) => this.disc(rig, q) })),
            ...route.plates.map((q, k) => { const end = this.wired(k); return { s0: Math.min(q.s, end) - 2, s1: Math.max(q.s, end) + 2, make: (rig: Rig) => this.plate(rig, k) }; }),
            ...route.duos.map((q, k) => at(q.s, 3, (rig) => this.sensor(rig, k))),
            ...route.gongs.map((q, k) => at(q.s, q.long, (rig) => this.gongs(rig, k))),
            ...route.wells.map((q, k) => ({ s0: q.from, s1: q.gate, make: (rig: Rig) => this.well(rig, k) })),
            ...route.giants.map((q, k) => ({ s0: q.s0, s1: q.s1, make: (rig: Rig) => this.giant(rig, k) })),
            ...route.blocks.filter((b) => b.look === Prop.FLAP || b.look === Prop.SHUTTER).map((b) => at(b.s, 2, (rig) => this.gate(rig, b))),
        ];
    }

    private paint(node: Node, m: Material) {
        const view = node.getComponent(MeshRenderer)!;
        if (view.sharedMaterials[0] !== m) view.setSharedMaterial(m, 0);
    }

    // ---------- 定時的危險 ----------

    private *blast(rig: Rig, q: Blast): Generator<void, Step> {
        const { path } = this.match.course, { wide, long, kind, period, live } = q, rest = period - live;
        if (long > LANE) return yield* this.lane(rig, q);
        if (kind === Harm.SPIKE) return yield* this.spikes(rig, q);
        stand(rig.node, path, q.s, q.d, 0, true);
        const mark = rig.add('Warn', rig.node, 0, 0.02, 0), jets = kind === Harm.LAVA || kind === Harm.STEAM, n = Math.max(1, Math.round(wide / 1.25));
        const parts = jets ? Array.from({ length: n }, (_, i) => rig.add(kind === Harm.LAVA ? 'Jet' : 'Steam', rig.node, wide * ((i + 0.5) / n * 2 - 1), 0, 0)) : [rig.add(kind === Harm.CRUSHER ? 'Crusher' : kind === Harm.ICICLE ? 'IceSpikes' : 'Boulder')], [body] = parts;
        if (kind === Harm.ICICLE) for (const [x, k] of [[-wide * 0.5, 0.8], [wide * 0.5, 0.86]]) parts.push(rig.add('IceSpikes', rig.node, x, 0, k > 0.82 ? 0.4 : -0.4));
        yield;
        let high = PRESS;
        return (dt) => {
            const { match, clock } = this, t = match.blast(q, -this.late), off = t <= -period, near = off ? 0 : t < 0 ? smooth(1 + t / LEAD) : 1, since = t < 0 ? t + rest : t + period; // since：上一次結束到現在幾秒
            mark.active = near > 0.02;
            if (mark.active) mark.setScale(wide * 2 * near, 1, long * 2 * near);
            if (jets) parts.forEach((jet, i) => {
                const wave = 0.86 + 0.14 * Math.sin(clock * 23 + i * 2.1), up = off ? 0 : t < 0 ? (t > -LEAD ? 0.12 + 0.1 * Math.sin(clock * 31 + i) : 0) : Math.min(1, t / 0.12, (live - t) / 0.22 + 0.05);
                jet.active = up > 0.01;
                jet.setScale(0.7 + 0.5 * up, 4.8 * up * wave, 0.7 + 0.5 * up);
                jet.setRotationFromEuler(0, i * 77 + Math.floor(clock * 12) * 47, 0);
            });
            else if (kind === Harm.CRUSHER) {
                const drop = off ? 0 : t >= 0 ? 1 : t > -0.13 ? (1 + t / 0.13) ** 2 : 1 - smooth(since / 0.9), goal = PRESS * (1 - drop); // 發作的那一刻剛好壓到地面
                high = off ? Math.min(PRESS, high + dt * 7) : goal;
                body.setPosition(!off && t < -0.13 && t > -0.8 ? Math.sin(clock * 80) * 0.05 : 0, high, 0);
                body.setScale(wide * 0.94, 1, long);
            } else if (kind === Harm.ICICLE) {
                const time = Math.sqrt(2 * (HUNG - TIP) / FALLING), falling = t < 0 && t > -time, grown = t < 0 && !falling ? smooth(since / 0.8) : 1, gone = t >= 0 ? 1 - smooth(t / 0.25) : 1, y = t >= 0 ? TIP * gone * 0.6 : falling ? HUNG - 0.5 * FALLING * (t + time) ** 2 : HUNG;
                parts.forEach((ice, i) => {
                    ice.active = grown * gone > 0.03;
                    ice.setPosition((i ? (i > 1 ? 0.5 : -0.5) * wide : 0) + (!falling && t < 0 && t > -time - 0.7 ? Math.sin(clock * 70 + i) * 0.06 : 0), y, i ? (i > 1 ? 0.4 : -0.4) : 0);
                    ice.setScale(1.1 + (1 - gone) * 0.5, grown * gone, 1.1 + (1 - gone) * 0.5);
                });
            } else {
                const time = Math.sqrt(2 * DROP / FALLING), gone = t >= 0 ? 1 - smooth((t - 0.12) / 0.3) : 1;
                body.active = t > -time && gone > 0.03;
                body.setPosition(0, t < 0 ? 1.1 + DROP - 0.5 * FALLING * (t + time) ** 2 : 1.1 * gone, 0);
                body.setScale(wide * 1.05 * gone, 2.2 * gone, long * 1.15 * gone);
                body.setRotationFromEuler(t * 160, q.s * 40, t * 90);
            }
        };
    }

    /** 一整條車道的危險：兩側的光條綠色可以走，快換的時候閃，紅色就別進去。 */
    private *lane(rig: Rig, q: Blast): Generator<void, Step> {
        const { path } = this.match.course, { wide, long, kind, live } = q, hot = kind === Harm.STEAM, n = Math.round(long / (hot ? 2.3 : 1.5)), rows: { node: Node; yaw: number; low: number }[] = [], bars: Node[] = [];
        for (let i = 0; i < n; i++) {
            const ds = long * ((i + 0.5) / n * 2 - 1), node = rig.add(hot ? 'Steam' : 'Roller');
            stand(node, path, q.s + ds, q.d + (hot ? (i % 2 ? 1 : -1) * wide * 0.45 : 0));
            rows.push({ node, yaw: -path.at(q.s + ds).yaw * DEG, low: node.position.y });
            if (i % 4 === 3) yield;
        }
        for (let s = -long; s < long; s += 4) for (const side of [-1, 1]) {
            const bar = rig.add('Bar');
            stand(bar, path, q.s + s + 2, q.d + side * (wide - 0.12), 0.03, true);
            bar.setScale(0.22, 1, 3.7);
            bars.push(bar);
        }
        return () => {
            const { match, clock } = this, t = match.blast(q, -this.late), on = t >= 0, soon = on ? live - t : -t, lit = soon < 1 && Math.sin(clock * 20) > 0 ? this.waiting : on ? this.danger : this.good, up = on ? Math.min(1, t / 0.2, (live - t) / 0.3 + 0.05) : t > -0.8 ? 0.12 : 0;
            for (const bar of bars) this.paint(bar, lit);
            rows.forEach(({ node, yaw, low }, i) => {
                if (hot) {
                    node.active = up > 0.01;
                    node.setScale(1.3 + 0.5 * up, 3.4 * up * (0.85 + 0.15 * Math.sin(clock * 19 + i * 1.7)), 1.3 + 0.5 * up);
                    return;
                }
                const { x, z } = node.position;
                node.setPosition(x, low + 0.04 - 0.24 * (1 - up), z); // 不轉的時候沉在地板下
                node.setScale(wide * 0.95, 1, 1);
                node.setRotationFromEuler(on ? clock * 620 % 360 : 0, yaw, 0);
            });
        };
    }

    // ---------- 來回掃的機器 ----------

    /** 地刺：要出來之前先露一點尖端，發作的那一刻剛好全部伸出來。 */
    private *spikes(rig: Rig, { s, d, h, wide, long, phase, period, live, ...q }: Blast): Generator<void, Step> {
        const work = new Carpenter(7), all = { s, d, h, wide, long, phase, period, live, ...q };
        stand(rig.node, this.match.course.path, s, d, h, true);
        bed(work.frame.steel, wide, long, 1, (x, z) => [x, 0, -z], [0, 1, 0]);
        const bank = rig.group();
        yield* rig.build(work, bank);
        const mark = rig.add('Warn', rig.node, 0, 0.03, 0);
        yield;
        return () => {
            const t = this.match.blast(all, -this.late), near = t < 0 ? smooth(1 + t / LEAD) : 1, back = 1 - smooth((t + period - live) / 0.22);
            const up = t >= 0 ? 1 : t > -0.1 ? 1 + t * 7 : Math.max(back, t > -LEAD ? 0.2 + 0.07 * Math.sin(this.clock * 40) : 0);
            bank.active = up > 0.02;
            if (bank.active) bank.setScale(1, up, 1);
            mark.active = near > 0.02;
            if (mark.active) mark.setScale(wide * 2 * near, 1, long * 2 * near);
        };
    }

    private *sweeper(rig: Rig, k: number): Generator<void, Step> {
        const q = this.match.route.sweepers[k], { path } = this.match.course, rope = ropeOf(q);
        if (q.look >= Arm.LOG) {
            const work = new Carpenter(k), low = q.look === Arm.SAW, tall = q.look === Arm.LOG ? MALLET : AXE;
            if (low) sawDisc(work); else if (q.look === Arm.LOG) malletHead(work, rope); else axeHead(work, rope);
            const head = rig.group();
            yield* rig.build(work, head);
            return () => {
                const { d, up } = this.match.sweeper(k, -this.late);
                stand(rig.node, path, q.s, d, q.h + (low ? 0.03 : tall + up));
                head.setRotationFromEuler(0, 0, low ? -d / 1.1 * DEG - this.clock * 900 % 360 : Math.asin((d - q.d) / rope) * DEG);
            };
        }
        const digger = q.look === Arm.DIGGER, body = rig.add(digger ? 'Sweeper' : q.look === Arm.BALL ? 'WreckBall' : 'WaterWheel'), drills = digger ? ['DrillL', 'DrillR'].map((n) => body.getChildByName(n)!) : [], lamp = digger ? body.getChildByName('Lamp')! : null;
        const barbs = rig.group();
        if (q.look === Arm.BALL) { const work = new Carpenter(k); ballThorns(work, 1.42); yield* rig.build(work, barbs); }
        let turn = 0;
        yield;
        return (dt) => {
            const { match, clock } = this, { d, up } = match.sweeper(k, -this.late), rate = 1 - match.gangs[q.group].stop, stopped = rate < 0.1;
            if (q.look === Arm.BALL) { // 吊在高處的鐵球：支點不動，左右擺
                stand(rig.node, path, q.s, d, 1.62 + up);
                for (const part of [body, barbs]) part.setRotationFromEuler(0, 0, Math.asin(d / rope) * DEG);
                return;
            }
            if (!digger) {
                stand(rig.node, path, q.s, d, 2.3);
                body.setRotationFromEuler(0, 0, -d / 2.38 * DEG);
                return;
            }
            stand(rig.node, path, q.s, d, Math.sin(clock * 47 + k) * 0.012 * rate);
            turn += rate * dt * 620;
            drills.forEach((drill, i) => drill.setRotationFromEuler(turn, i ? 0 : 180, 0));
            const size = stopped ? 1 : 0.8 + 0.5 * Math.max(0, Math.sin(clock * 11));
            lamp!.setScale(size, 1, size);
            this.paint(lamp!, stopped ? this.good : this.waiting);
        };
    }

    // ---------- 地上的東西 ----------

    /** 轉盤：和規則同一個時鐘，角度每台電腦都一樣。 */
    private *disc(rig: Rig, { s0, s1, l, r, side }: Current): Generator<void, Step> {
        const { match } = this, s = (s0 + s1) / 2, size = Math.min(s1 - s0, r - l) / 2, wet = match.route.areas.filter((a) => a.s <= s).length === 4;
        stand(rig.node, match.course.path, s, (l + r) / 2, 0.03, true);
        const disc = rig.add(wet ? 'Swirl' : 'SpinDisc');
        disc.setScale(size, 1, size);
        return () => disc.setRotationFromEuler(0, -(this.match.mine.clock - this.late) * side * DEG % 360, 0);
    }

    /** 踏板的光線要鋪到哪裡：它控制的機器裡最遠的那一台，橋的話到橋頭；沒有就是踏板自己。 */
    private wired(k: number) {
        const { plates, slabs, sweepers, blasts, currents } = this.match.route, { s, group, guard } = plates[k], mine = (q: { group: number }) => group >= 0 && q.group === group;
        const bridges = slabs.filter((b) => (guard >= 0 ? b.guard === guard : group >= 0 && b.power === group)).map((b) => (b.s0 > s ? b.s0 - 1 : b.s1 + 1));
        return [...bridges, ...[...sweepers.filter(mine), ...blasts.filter(mine)].map((q) => q.s), ...currents.filter(mine).map((q) => (q.s0 + q.s1) / 2)].reduce((far, q) => (Math.abs(q - s) > Math.abs(far - s) ? q : far), s);
    }

    /** 踏板，還有一條從它通到機器的光線：沒踩時一節一節往機器那邊亮過去，踩住就從腳邊變綠。不用文字也看得出踩下去會動到什麼。 */
    private *plate(rig: Rig, k: number): Generator<void, Step> {
        const { course } = this.match, { s, d, guard } = this.match.route.plates[k], end = this.wired(k), way = Math.sign(end - s), wires: { node: Node; far: number }[] = [];
        for (let far = TUNE.plateRadius + 1.6; far < Math.abs(end - s); far += WIRE) {
            if (course.top(s + way * far, d) === null) continue;
            const node = rig.add('Bar');
            stand(node, course.path, s + way * far, d, 0.03, true);
            wires.push({ node, far });
            if (wires.length % 5 === 0) yield;
        }
        stand(rig.add('PlateBase'), course.path, s, d, 0, true);
        const cap = rig.add('PlateCap');
        let deep = 0, flow = 0;
        return (dt) => {
            const { match } = this, down = guard >= 0 && match.mine.raised >> guard & 1 || match.roster.some((i) => { const c = match.carts[i], at = match.spots[i]; return c.role === Role.DRIVE && c.grounded && Math.hypot(at.s - s, at.d - d) < TUNE.plateRadius; });
            deep += ((down ? 1 : 0) - deep) * (1 - Math.exp(-14 * dt));
            stand(cap, course.path, s, d, -0.11 * deep, true);
            flow = down ? flow + dt * 60 : 0; // 綠光跑到幾公尺外了
            for (const { node, far } of wires) {
                const lit = flow > far;
                this.paint(node, lit ? this.good : this.waiting);
                node.setScale(lit || ((this.clock * 16 - far) % 26 + 26) % 26 < 4 ? 0.34 : 0.15, 1, WIRE * 0.66);
            }
        };
    }

    /** 兩面鑼、垂下來的拉環和發光箭頭。有人拉緊的那一邊搖晃、發亮，鬆手就暗掉；搖擺按拉緊的時刻算，回到場內不用重播。 */
    private *gongs(rig: Rig, k: number): Generator<void, Step> {
        const { s, half, side, long } = this.match.gongs[k].gate;
        stand(rig.node, this.match.course.path, s, 0);
        const animate: Step[] = [];
        for (const dir of [-1, 1]) {
            const x = dir * (half + side) / 2, disk = rig.group(rig.node, x, 2.65, 0.72);
            const work = new Carpenter(512);
            gongFace(work);
            yield* rig.build(work, disk);
            const bulb = rig.add('Bulb', disk, 0, 0, 0.59);
            bulb.setScale(1.8, 1.8, 1.8);
            const ring = rig.add('PullRing', rig.node, x, HANDLE, AHEAD), chain = rig.add('Chain', rig.node, x, 2.72, AHEAD);
            chain.setScale(0.5, 0.2, 0.5);
            let tug = 0;
            const bars: Node[] = [];
            const bar = (d: number, z: number, w: number, length: number, turn = 0) => {
                const node = rig.add('Bar', rig.node, d * dir, 0.055, z);
                node.setScale(w, 1, length);
                node.setRotationFromEuler(0, turn * dir, 0);
                bars.push(node);
            };
            bar(side, long / 2, 0.18, long);
            bar((side + half) / 2, long, half - side, 0.22);
            for (const z of [4, 8, 12]) {
                bar(side + 2.4, z - 0.6, 2.5, 0.48, -29);
                bar(side + 2.4, z + 0.6, 2.5, 0.48, 29);
            }
            yield;
            animate.push(() => {
                const { lights, gate } = this.match.gongs[k], hit = lights.open ? -1 : dir < 0 ? lights.left : lights.right;
                const age = hit > 0 ? Math.max(0, this.match.team.time - hit - this.late) : 10;
                const slide = smooth(this.match.gangs[gate.group].stop / OPEN), shake = Math.exp(-age * 4);
                disk.setPosition(x + dir * (half + 0.5) * 0.94 * slide, 2.65, 0.72 + 0.35 * shake);
                disk.setRotationFromEuler(15 * shake * Math.sin(26 * age), 0, 22 * shake * Math.sin(34 * age));
                const scale = 1 + 0.18 * shake;
                disk.setScale(scale, scale, scale);
                const mat = hit ? this.good : this.waiting;
                tug += ((hit > 0 ? 1 : 0) - tug) * 0.25; // 被拉住：拉環往玩家那邊翹起來
                this.paint(bulb, mat);
                ring.active = chain.active = slide < 1;
                ring.setPosition(x, HANDLE + 0.12 * tug, AHEAD + 0.35 * tug);
                ring.setRotationFromEuler(-50 * tug + 4 * Math.sin(this.clock * 1.7 + dir), 0, 3 * Math.sin(this.clock * 1.3 + dir));
                for (const bar of bars) {
                    bar.active = slide < 1;
                    this.paint(bar, mat);
                }
            });
        }
        return (dt) => { for (const step of animate) step(dt); };
    }

    /** 橋下開閘：井架、護網、拉桿，以及從拉桿一路連到門的光線。井後面的深度牌讓橋上的人看得到下面的人在哪裡；沒有人下去的時候，自己演一遍怎麼做。 */
    private *well(rig: Rig, k: number): Generator<void, Step> {
        const game = this.match.wells[k], { lip, end, gate, half, side } = game.shaft, { path } = this.match.course, long = end - lip, ahead = path.find(game.lever.x, game.lever.z, lip, new Spot()).s - lip, floor = 0.76, out = side * half;
        stand(rig.node, path, lip, 0, game.brink - path.place(lip, 0, 0).y);
        const work = new Carpenter(7300 + k);
        wellFrame(work, half, long, TUNE.wellNet, TUNE.wellDepth, side, ahead);
        yield* rig.build(work);
        const arm = rig.group(rig.node, out - side * 0.3, -TUNE.wellDepth, -ahead), grip = new Carpenter(7400 + k);
        leverArm(grip);
        yield* rig.build(grip, arm);
        const knob = rig.add('Bulb', arm, 0, 1.25, 0), lamps = [-1, 1].map((x) => rig.add('Bulb', rig.node, x * (half + 0.2), 2.15, 0.1));
        for (const lamp of lamps) lamp.setScale(1.3, 1.3, 1.3);
        const bars: Node[] = [], bar = (x: number, y: number, z: number, wide: number, length: number, turn = 0) => {
            const node = rig.add('Bar', rig.node, x, y, z);
            node.setRotationFromEuler(0, 0, turn);
            node.setScale(wide, 1, length);
            bars.push(node);
        };
        for (const [y, tall] of [[-TUNE.wellDepth - 1.05, 0.16], [-TUNE.wellDepth + 1.05, 0.16]]) bar(out - side * 0.02, y, -ahead, tall, 1.5, 90); // 拉桿的框
        for (const z of [-0.75, 0.75]) bar(out - side * 0.02, -TUNE.wellDepth, z - ahead, 2.1, 0.16, 90);
        bar(out - side * 0.02, (1.1 - TUNE.wellDepth) / 2, -ahead, TUNE.wellDepth - 1.1, 0.2, 90); // 沿著井壁往上
        const lane = out + side * 0.5, far = gate - lip - 0.7;
        for (let z = ahead; z < far - 0.1; z += 1.6) bar(lane, floor, -z - 0.7, 0.22, 1.3);
        for (let x = half + 0.5; x > -half - 0.5; x -= 1.3) bar(side * x - side * 0.5, floor, -far, 1, 0.22);
        yield;
        const [wide, tall, high] = BOARD, scale = (tall - 0.9) / TUNE.wellNet, level = (deep: number) => tall / 2 - 0.45 - deep * scale, board = rig.group(rig.node, 0, high, -long - BEYOND), plate = new Carpenter(7500 + k);
        depthBoard(plate, wide, tall, level(TUNE.wellDepth), side, high - floor + 0.06);
        yield* rig.build(plate, board);
        const flat = (name: string, z: number) => { const node = rig.add(name, board, 0, 0, z); node.setRotationFromEuler(90, 0, 0); return node; }; // 平躺的光條立起來，貼在牌面上
        const band = flat('Bar', 0.08), line = flat('Bar', 0.1), dot = rig.add('Bulb', board, 0, 0, 0.18);
        band.setPosition(0, level(TUNE.wellDepth), 0.05);
        band.setScale(wide - 0.5, 1, TUNE.wellBand * 2 * scale);
        dot.setScale(1, 1, 1);
        return () => {
            const { match, clock } = this, { latch } = game, { roster, team } = match, i = roster.find((j) => game.dips[j].mode === Dive.ROPED) ?? -1, dip = i < 0 ? null : game.dips[i];
            const pulled = !latch.by ? 0 : latch.by < 0 ? 1 : smooth((team.time - this.late - latch.since) / 0.3), t = clock % 6.5, room = half - 1.1; // 示範：慢慢放下去，左右盪兩下，碰到拉桿
            const deep = dip ? dip.deep : Math.min(1, t / 2) * TUNE.wellDepth * (t > 5.6 ? 1 - smooth((t - 5.6) / 0.8) : 1), x = dip ? dip.x : t < 2 || t > 5.6 ? 0 : side * -Math.cos((t - 2) * 2.62) * room * Math.min(1, (t - 2) / 3);
            const right = Math.abs(deep - TUNE.wellDepth) <= TUNE.wellBand, near = right && x * side > room - TUNE.wellReach, now = game.open || dip && right;
            arm.setRotationFromEuler(0, 0, side * (18 + 118 * pulled));
            knob.setScale(1, 1, 1);
            if (!game.open && dip && game.handy(i)) { const k = 1.25 + 0.3 * Math.sin(clock * 16); knob.setScale(k, k, k); }
            this.paint(knob, game.open || dip && game.handy(i) ? this.good : this.waiting);
            for (const lamp of lamps) this.paint(lamp, now ? this.good : this.waiting);
            for (const b of bars) this.paint(b, game.open ? this.good : this.waiting);
            this.paint(band, game.open || right ? this.good : this.waiting);
            line.active = dot.active = !game.open || !!dip;
            if (!dot.active) return;
            const px = x / room * (wide / 2 - 0.5), py = level(deep), top = level(0) + 0.2;
            dot.setPosition(px, py, 0.18);
            this.paint(dot, near ? this.good : dip ? this.danger : this.waiting);
            line.setPosition(px / 2, (py + top) / 2, 0.12);
            line.setRotationFromEuler(90, 0, 0);
            line.setScale(0.1, 1, Math.max(0.05, top - py));
        };
    }

    /** 雙人感應帶：第一個人衝過去亮一半，第二個人也衝過去就全綠、前面的門打開。 */
    private *sensor(rig: Rig, k: number): Generator<void, Step> {
        const { match } = this, { s, group } = match.route.duos[k], { path } = match.course, slab = match.route.slabs.find((b) => s >= b.s0 && s < b.s1)!, l = slab.l0 + 0.6, r = slab.r0 - 0.6, strips = [0, 1].map((i) => rig.add('Bar', rig.node, (l + r) / 2 + (r - l) * (i ? 0.25 : -0.25), 0.03, 0)), bulbs = [l, r].map((x) => rig.add('Bulb', rig.node, x, 2.45, 0));
        stand(rig.node, path, s + TUNE.duoLong / 2, 0, 0, true);
        for (const strip of strips) strip.setScale((r - l) / 2 - 0.3, 1, TUNE.duoLong);
        return () => {
            const { first } = this.match.pairings[k], open = this.match.gangs[group].halt > 0, wink = Math.sin(this.clock * 14) > 0;
            [strips, bulbs].forEach((pair) => pair.forEach((node, i) => this.paint(node, open || first && !i ? this.good : first && wink ? this.danger : this.waiting)));
        };
    }

    /** 失控的巨型礦車，從後面滾過來。 */
    private *giant(rig: Rig, k: number): Generator<void, Step> {
        const body = rig.group(), wheels: Node[] = [];
        rig.add('GiantCart', body);
        yield;
        for (const x of [-2.7, 2.7]) for (const z of [-1.7, 1.7]) wheels.push(rig.add('GiantWheel', body, x, 1.2, z));
        return () => {
            const { match, clock } = this, s = match.giant(k);
            body.active = s >= 0;
            if (s < 0) return;
            stand(body, match.course.path, s, Math.sin(clock * 2.3) * 0.25, Math.abs(Math.sin(clock * 9)) * 0.12, true);
            const { x, y } = body.eulerAngles;
            body.setRotationFromEuler(x + Math.sin(clock * 7) * 1.2, y, Math.sin(clock * 5.3) * 2);
            for (const w of wheels) w.setRotationFromEuler(-s / 1.2 * DEG % 360, 0, 0);
        };
    }

    /** 會打開的門：撞得開的閘門往前甩開，其他的往兩側滑開。 */
    private *gate(rig: Rig, b: Block): Generator<void, Step> {
        const flap = b.look === Prop.FLAP, half = b.wide;
        stand(rig.node, this.match.course.path, b.s, b.d);
        const leaves: Node[] = [];
        for (const side of [-1, 1]) {
            const hinge = rig.group(rig.node, side * half, 0, 0), work = new Carpenter(9500 + side);
            hinge.setRotationFromEuler(0, side < 0 ? 0 : 180, 0);
            door(work, half - 0.04, b.tall, b.tall > 3);
            yield* rig.build(work, hinge);
            leaves.push(hinge);
        }
        let shown = -1;
        return (dt) => {
            const { match } = this, goal = b.power >= 0 ? Math.min(1, match.gangs[b.power].stop / OPEN) : match.course.begun[b.fall] ? 1 : 0;
            shown = shown < 0 ? goal : b.power >= 0 ? goal : shown + Math.max(-dt / 0.6, Math.min(dt / 0.25, goal - shown));
            const k = smooth(shown);
            leaves.forEach((leaf, i) => {
                const side = i ? 1 : -1;
                if (flap) leaf.setRotationFromEuler(0, (i ? 180 : 0) - side * k * 100, 0);
                else leaf.setPosition(side * half * (1 + 0.94 * k), 0, 0);
            });
        };
    }
}
