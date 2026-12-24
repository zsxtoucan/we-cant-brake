import { Block, Look, Prop, Rail, RoadData, Slab } from './Course';
import { Bend } from './Path';

// 第一章「水晶礦脈」：12 段、每段 300 公尺，內容照企劃 v0.5 第 5.1 節。改數字就能改地圖，伺服器與每台電腦會搭出一樣的路。

/** 存點。s 是光圈中心的里程；大家回到這裡時排在光圈後面。 */
export interface Stop { s: number; name: string }

/** 維修站：沒有車的人碰到就能領車。 */
export interface Depot { s: number; d: number }

export enum Job { WINCH, FERRY }

/** 渡台的一趟分成幾程：每一程走全程的多少、要幾秒。 */
export interface Leg { share: number; time: number }

/** 必須全員合作的機關。 */
export interface Task {
    job: Job;
    name: string;
    /** 工作區的頭尾；在裡面不能撥人，推擠也不會撞飛 */
    from: number; to: number;
    /** 絞盤：兩排工作位最前面一格的里程、離中心線多遠 */
    s: number; side: number;
    /** 渡台：長、寬，起點與終點的里程（中心） */
    long: number; wide: number; start: number; end: number;
    legs: Leg[];
    /** 左右兩組的工作互換 */
    swap: boolean;
    /** 完成後大家都算通過的存點；-1 是要自己開過去 */
    stop: number;
}

/** 左右來回掃的採礦機：里程、來回半幅、半寬、半長、錯開多少（0～1）、屬於哪一組踏板。 */
export interface Sweeper { s: number; reach: number; wide: number; long: number; phase: number; group: number }

/** 踏板：壓著讓第 group 組採礦機停下來，或升起第 guard 座橋的護欄。 */
export interface Plate { s: number; d: number; group: number; guard: number }

/** 有護網的橋：掛著可以撐比較久。 */
export interface Net { from: number; to: number }

/** 牌子：往右、往左、慢行、可以加速跳過去、會合。只有外觀。 */
export enum Mark { RIGHT, LEFT, SLOW, JUMP, MERGE }
export interface Sign { s: number; d: number; mark: Mark }

export interface Segment { s: number; name: string }

export interface Route extends RoadData {
    name: string;
    /** 路線或規則改了就換一個；連線時核對，不同就不能一起玩 */
    version: string;
    stops: Stop[];
    depots: Depot[];
    tasks: Task[];
    sweepers: Sweeper[];
    plates: Plate[];
    nets: Net[];
    signs: Sign[];
    segments: Segment[];
}

interface Way {
    /** 總共轉幾度（往右為正）、升高幾公尺 */
    turn?: number; rise?: number;
    /** 結尾的寬度；不填就和前面一樣 */
    wide?: number;
    left?: Rail; right?: Rail;
    look?: Look; sway?: number; guard?: number; after?: number; until?: number;
    h0?: number; h1?: number;
}

/** 一條路上並排的其中一條：開頭的左右邊緣、結尾的左右邊緣。 */
interface Lane extends Way { from: [number, number]; to: [number, number] }

const { NONE, SOFT, LOW } = Rail;

/** 一節一節往前鋪路。 */
class Builder implements Route {
    readonly name = 'crystal-vein';
    readonly version = 'crystal-vein-1';
    readonly bends: Bend[] = [];
    readonly slabs: Slab[] = [];
    readonly blocks: Block[] = [];
    readonly stops: Stop[] = [];
    readonly depots: Depot[] = [];
    readonly tasks: Task[] = [];
    readonly sweepers: Sweeper[] = [];
    readonly plates: Plate[] = [];
    readonly nets: Net[] = [];
    readonly signs: Sign[] = [];
    readonly segments: Segment[] = [];
    /** 鋪到哪裡、目前多寬、兩側的護欄 */
    s = 0;
    wide = 30;
    left = SOFT;
    right = SOFT;
    /** 這一段從哪裡開始；下面的 at 都從這裡算起 */
    private zero = 0;

    segment(name: string) {
        this.zero = this.s;
        this.segments.push({ s: this.s, name });
    }

    rails(left: Rail, right = left) {
        this.left = left;
        this.right = right;
    }

    private slab(s0: number, s1: number, from: [number, number], to: [number, number], w: Way) {
        this.slabs.push({ s0, s1, l0: from[0], r0: from[1], l1: to[0], r1: to[1], h0: w.h0 ?? 0, h1: w.h1 ?? 0, left: w.left ?? this.left, right: w.right ?? this.right, after: w.after ?? -1, until: w.until ?? -1, guard: w.guard ?? -1, sway: w.sway ?? 0, look: w.look ?? Look.DECK });
    }

    /** 只有路線、沒有路面。 */
    gap(len: number, { turn = 0, rise = 0 }: Way = {}) {
        this.bends.push({ len, turn, rise });
        this.s += len;
    }

    /** 一整片路面，寬度慢慢變成 wide。 */
    run(len: number, w: Way = {}) {
        const a = this.wide / 2, b = (this.wide = w.wide ?? this.wide) / 2, s = this.s;
        this.gap(len, w);
        this.slab(s, this.s, [-a, a], [-b, b], w);
    }

    /** 固定寬度的橋，不影響前後的路寬。 */
    bridge(len: number, wide: number, w: Way = {}) {
        const s = this.s;
        this.gap(len, w);
        this.slab(s, this.s, [-wide / 2, wide / 2], [-wide / 2, wide / 2], { look: Look.BRIDGE, left: NONE, right: NONE, ...w });
    }

    /** 並排的幾條路，中間是空的。 */
    lanes(len: number, w: Way, ...list: Lane[]) {
        const s = this.s;
        this.gap(len, w);
        for (const lane of list) this.slab(s, this.s, lane.from, lane.to, lane);
    }

    stop(at: number, name: string) {
        this.stops.push({ s: this.zero + at, name });
    }

    depot(at: number, d: number) {
        this.depots.push({ s: this.zero + at, d });
    }

    sign(at: number, d: number, mark: Mark) {
        this.signs.push({ s: this.zero + at, d, mark });
    }

    private block(look: Prop, s: number, d: number, wide: number, tall: number, long: number, more: Partial<Block> = {}) {
        this.blocks.push({ s, d, h: 0, wide, tall, long, turn: 0, after: -1, until: -1, look, ...more });
    }

    /** 一堆木箱：每個 [往前, 往右, 疊在第幾層, 轉幾度]。 */
    crates(at: number, d: number, ...list: [number, number, number, number][]) {
        for (const [ds, dd, floor, turn] of list) this.block(Prop.CRATE, this.zero + at + ds, d + dd, 0.55, 1.1, 0.55, { h: floor * 1.1, turn });
    }

    /** 橫在路上的路障，從 a 到 b。 */
    barrier(at: number, a: number, b: number) {
        this.block(Prop.BARRIER, this.zero + at, (a + b) / 2, (b - a) / 2, 1.5, 0.35);
    }

    /** 分隔兩條路的岩柱。 */
    pillar(at: number, d: number, size: number) {
        this.block(Prop.PILLAR, this.zero + at, d, size, 9, size, { h: -3, turn: at * 37 % 90 });
    }

    /** 看不見的牆，擋住整條路。 */
    wall(s: number, half: number, more: Partial<Block> = {}) {
        this.block(Prop.WALL, s, 0, half, 9, 0.4, { h: -0.5, ...more });
    }

    /** 雙絞盤廣場：兩側是工作位，盡頭是吊起來的橋，完成後才放下。 */
    winch(name: string, plaza: number, gap: number, leaf: number) {
        const index = this.tasks.length, from = this.s;
        this.run(plaza - 8);
        const s = this.s - 3, side = this.wide / 2 - 3.4;
        this.run(8, { wide: leaf + 1 }); // 兩側護欄收到橋頭，才不會從橋的兩邊掉下去
        this.tasks.push({ job: Job.WINCH, name, from, to: this.s, s, side, long: 0, wide: 0, start: 0, end: 0, legs: [], swap: false, stop: -1 });
        this.wall(this.s - 0.5, this.wide / 2 + 1, { until: index });
        this.bridge(gap, leaf, { look: Look.LEAF, after: index, left: LOW, right: LOW });
    }

    /** 渡台：整隊開上去停好，一組拉繩、一組調配重，開到對岸。lift 是升高幾公尺。 */
    ferry(name: string, plaza: number, long: number, wide: number, gap: number, legs: Leg[], { lift = 0, swap = false, side = 0 } = {}) {
        const index = this.tasks.length, from = this.s, dock = (after: number, until: number) => {
            const s = this.s;
            this.gap(long);
            this.slab(s, this.s, [-wide / 2, wide / 2], [-wide / 2, wide / 2], { look: Look.RAFT, left: SOFT, right: SOFT, after, until });
            return s + long / 2;
        };
        if (plaza) { this.run(plaza - 12); this.run(12, { wide }); } // 收到和渡台一樣寬，才不會從旁邊掉下去
        const start = dock(-1, index);
        this.wall(this.s - 0.4, wide / 2, { until: index });
        this.gap(1); // 坡度只在懸空的地方改變，兩邊的碼頭才是平的
        this.gap(gap - 2, { rise: lift });
        this.gap(1);
        this.wall(this.s + 0.4, wide / 2, { after: index });
        const end = dock(index, -1);
        this.stops.push({ s: end, name: '' });
        this.tasks.push({ job: Job.FERRY, name, from, to: start + long / 2, s: start, side, long, wide, start, end, legs, swap, stop: this.stops.length - 1 });
    }

    /** 收尾：整段剛好 300 公尺。 */
    close(len: number) {
        const left = this.zero + len - this.s;
        if (Math.abs(left) > 1e-6) throw new Error(`${this.segments[this.segments.length - 1].name}：長度差 ${left} 公尺`);
    }
}

function crystalVein() {
    const b = new Builder();

    // ==================== 第一幕：學會控制自己的車 ====================
    b.segment('寬礦洞起跑');
    b.wall(0.4, 15);
    b.run(40);
    b.stop(16, '起點');
    b.run(60);
    b.crates(62, -7, [0, 0, 0, 8], [0.2, 1.2, 0, -10], [0, 0.6, 1, 24]);
    b.crates(78, 6, [0, 0, 0, -6], [1.3, 0.3, 0, 14]);
    b.crates(96, -2, [0, 0, 0, 30]);
    b.run(60, { turn: 28, rise: -1.5, wide: 28 });
    b.run(70, { rise: -1.5, wide: 26 }); // 練點煞：三道路障左右交錯
    b.sign(158, -11, Mark.SLOW);
    b.sign(158, 11, Mark.SLOW);
    b.barrier(180, -13, 0.5);
    b.barrier(200, -0.5, 13);
    b.barrier(220, -13, 0.5);
    b.run(50, { turn: -24 });
    b.run(20, { wide: 24 });
    b.stop(290, '第 1 段');
    b.close(300);

    b.segment('漏斗彎與慢車道');
    b.run(40, { rise: -2, wide: 22 });
    b.run(50, { rise: -5, wide: 19 });
    b.sign(70, -8, Mark.SLOW);
    b.sign(74, 8, Mark.RIGHT);
    // 內側快但越來越窄，外側是有軟護欄的慢車道
    b.lanes(20, { turn: -16, rise: -1.2 }, { from: [-9.5, -0.01], to: [-9.5, -1], right: NONE }, { from: [-0.01, 9.5], to: [2.5, 11], left: NONE });
    b.lanes(36, { turn: -32, rise: -1.8 }, { from: [-9.5, -1], to: [-8, -1.5], left: LOW, right: NONE }, { from: [2.5, 11], to: [2.5, 11], left: NONE });
    b.lanes(14, { turn: -12 }, { from: [-8, -1.5], to: [-10, 0.01], left: LOW, right: NONE }, { from: [2.5, 11], to: [-0.01, 10], left: NONE });
    b.pillar(112, 0.75, 0.9);
    b.pillar(124, 0.6, 1);
    b.pillar(137, 0.5, 0.9);
    b.sign(150, -7, Mark.MERGE);
    b.wide = 20;
    b.run(20, { wide: 22 });
    b.run(50, { turn: 40, rise: -2 });
    b.barrier(205, -11, -2);
    b.run(50);
    b.crates(248, 3, [0, 0, 0, 12], [0.1, 1.2, 0, 3], [1.2, 0.5, 0, 40]);
    b.run(20, { wide: 24 });
    b.stop(290, '第 2 段');
    b.close(300);

    b.segment('短木橋與護網');
    b.run(30, { wide: 22 });
    b.sign(24, 8, Mark.SLOW);
    b.run(15, { wide: 9 });
    b.nets.push({ from: b.s, to: b.s + 28 });
    b.bridge(28, 8);
    b.run(12, { wide: 20 });
    b.run(35, { turn: 35 });
    b.sign(102, -6, Mark.RIGHT);
    b.nets.push({ from: b.s, to: b.s + 10 });
    b.lanes(10, {}, { from: [2, 9.5], to: [2, 9.5], look: Look.BRIDGE, left: NONE, right: LOW }); // 左半邊斷掉，右邊是安全橋
    b.run(40, { turn: -20 });
    b.sign(150, -8, Mark.SLOW);
    b.run(15, { wide: 9 });
    b.nets.push({ from: b.s, to: b.s + 30 });
    b.bridge(30, 8, { sway: 0.06 });
    b.run(15, { wide: 22 });
    b.run(50, { turn: -30, wide: 24 });
    b.depot(255, 8);
    b.run(20);
    b.stop(290, '第 3 段');
    b.close(300);

    b.segment('斷橋雙絞盤');
    b.rails(LOW);
    b.run(40);
    b.run(30, { left: NONE, right: NONE });
    b.crates(52, -4, [0, 0, 0, 5], [0.2, 1.2, 0, -18]);
    b.crates(60, 5, [0, 0, 0, -9]);
    b.run(30);
    b.run(70, { turn: -50, wide: 20 });
    b.sign(160, -7, Mark.SLOW);
    b.rails(SOFT);
    b.run(50, { rise: -4, wide: 11 });
    b.run(10, { wide: 26 });
    b.stop(236, '');
    b.winch('雙絞盤開橋', 34, 16, 9);
    b.wide = 22;
    b.run(20);
    b.stop(290, '第 4 段');
    b.close(300);

    // ==================== 第二幕：看懂彼此的訊號 ====================
    b.segment('採礦機');
    b.rails(LOW);
    b.run(40, { turn: 30, wide: 26 });
    b.depot(30, -9);
    b.sign(42, -8, Mark.SLOW);
    b.run(130, { wide: 18 });
    for (const [i, at] of [62, 84, 116, 138].entries()) b.sweepers.push({ s: 1200 + at, reach: 5.6, wide: 2.6, long: 1, phase: i % 2 / 2, group: i >> 1 });
    b.plates.push({ s: 1200 + 98, d: 5.6, group: 0, guard: -1 }, { s: 1200 + 152, d: -5.6, group: 1, guard: -1 });
    b.sign(170, 7, Mark.LEFT);
    b.lanes(16, { turn: 8 }, { from: [-9, -0.01], to: [-11, -2.5], right: NONE }, { from: [-0.01, 9], to: [1.5, 9], left: NONE });
    b.lanes(24, { turn: 12 }, { from: [-11, -2.5], to: [-11, -2.5], right: NONE }, { from: [1.5, 9], to: [1.5, 9], left: NONE });
    b.lanes(10, { turn: 5 }, { from: [-11, -2.5], to: [-10, 0.01], right: NONE }, { from: [1.5, 9], to: [-0.01, 10], left: NONE });
    b.pillar(192, -0.5, 1);
    b.pillar(204, -0.5, 1.1);
    b.wide = 20;
    b.run(40, { turn: -30, wide: 22 });
    b.barrier(238, 0, 11);
    b.run(40);
    b.stop(290, '第 5 段');
    b.close(300);

    b.segment('岩柱分岔');
    b.run(30);
    b.sign(24, 0, Mark.MERGE);
    b.lanes(20, {}, { from: [-11, -0.01], to: [-15, -6], right: NONE }, { from: [-0.01, 11], to: [6, 15], left: NONE });
    b.lanes(50, { turn: 28 }, { from: [-15, -6], to: [-15, -6] }, { from: [6, 15], to: [6, 15] });
    b.lanes(20, { turn: -12 }, { from: [-15, -6], to: [-15, -6] }, { from: [6, 15], to: [6, 15] });
    // 左邊有跳台，右邊要左右閃
    b.lanes(7, { turn: -4 }, { from: [-15, -6], to: [-15, -6], h1: 1.5, look: Look.RAMP }, { from: [6, 15], to: [6, 15] });
    b.lanes(4.5, { turn: -3 }, { from: [6, 15], to: [6, 15] });
    b.lanes(18.5, { turn: -9 }, { from: [-15, -6], to: [-15, -6], h0: 0.4 }, { from: [6, 15], to: [6, 15] });
    b.lanes(50, { rise: -3 }, { from: [-15, -6], to: [-15, -6] }, { from: [6, 15], to: [6, 15] });
    b.sign(108, -14, Mark.JUMP);
    b.barrier(76, 6, 10.5);
    b.barrier(98, 10.5, 15);
    b.barrier(122, 6, 10.5);
    b.barrier(168, -15, -10.5);
    b.barrier(182, 10.5, 15);
    for (let at = 58; at < 200; at += 12) b.pillar(at, Math.sin(at) * 1.5, 2.2);
    b.sign(196, -7, Mark.MERGE);
    b.sign(196, 7, Mark.MERGE);
    b.lanes(30, {}, { from: [-15, -6], to: [-7, 0.01], right: NONE }, { from: [6, 15], to: [-0.01, 7], left: NONE });
    b.wide = 14;
    b.run(40, { wide: 22 });
    b.run(30, { wide: 24 });
    b.stop(290, '第 6 段');
    b.close(300);

    b.segment('搖晃配重橋');
    b.run(40, { turn: -25, wide: 22 });
    b.sign(32, 8, Mark.SLOW);
    const tilting = (len: number, wide: number, rise: number, sway: number) => { // 兩側低一階是緩衝帶，滑下去還能開回來
        const inner = wide / 2;
        b.lanes(len - 12, { rise: rise * (len - 12) / len }, { from: [-inner, inner], to: [-inner, inner], look: Look.BRIDGE, sway, left: NONE, right: NONE }, { from: [-inner - 7, -inner - 0.6], to: [-inner - 7, -inner - 0.6], h0: -1.6, h1: -1.6, left: SOFT, right: NONE }, { from: [inner + 0.6, inner + 7], to: [inner + 0.6, inner + 7], h0: -1.6, h1: -1.6, left: NONE, right: SOFT });
        b.lanes(12, { rise: rise * 12 / len }, { from: [-inner, inner], to: [-inner, inner], look: Look.BRIDGE, left: NONE, right: NONE }, { from: [-inner - 7, -inner], to: [-inner - 5, -inner], h0: -1.6, left: SOFT, right: NONE, look: Look.RAMP }, { from: [inner, inner + 7], to: [inner, inner + 5], h0: -1.6, left: NONE, right: SOFT, look: Look.RAMP });
    };
    tilting(50, 10, 2, 0.08);
    b.run(40, { turn: 30 });
    b.depot(118, -8);
    tilting(60, 9, 3, 0.1);
    b.run(40, { turn: -20 });
    b.depot(222, 8);
    b.run(40, { wide: 24 });
    b.run(30);
    b.stop(290, '第 7 段');
    b.close(300);

    b.segment('配重渡台');
    b.run(50, { rise: -3, wide: 20 });
    b.sign(38, -7, Mark.SLOW);
    b.bridge(40, 8.4, { sway: 0.07 });
    b.wide = 20;
    b.run(30, { turn: 40, wide: 22 });
    b.barrier(118, -11, -1);
    b.run(40, { turn: -20 });
    b.rails(SOFT);
    b.stop(168, '');
    b.wide = 24;
    b.ferry('配重渡台', 36, 14, 14, 36, [{ share: 1 / 3, time: 4 }, { share: 1 / 3, time: 4 }, { share: 1 / 3, time: 4 }]);
    b.wide = 14;
    b.run(40, { wide: 22 });
    b.stop(290, '第 8 段');
    b.close(300);

    // ==================== 第三幕：照顧整支車隊 ====================
    b.segment('高速彎與缺口');
    b.rails(LOW);
    b.run(40, { wide: 24 });
    b.sign(34, -9, Mark.SLOW);
    b.run(70, { rise: -8, wide: 16 });
    b.run(30, { turn: -28, rise: -1.5, wide: 18 });
    b.run(40, { turn: -37, rise: -1.5, right: NONE, wide: 20 });
    b.sign(172, -8, Mark.JUMP);
    b.sign(172, 9, Mark.RIGHT);
    // 內側要有速度才跳得過去，外側是窄橋，也是拉人的好位置
    b.lanes(8, {}, { from: [-10, 4], to: [-10, 4], h1: 1.6, look: Look.RAMP, right: NONE }, { from: [4, 10], to: [5, 10], left: NONE });
    b.lanes(5.5, {}, { from: [5, 10], to: [5, 10], look: Look.BRIDGE, left: NONE, right: LOW });
    b.lanes(16.5, {}, { from: [-10, 4], to: [-10, 4], h0: -0.6, right: NONE }, { from: [5, 10], to: [4, 10], left: NONE });
    b.wide = 20;
    b.run(40, { wide: 26 });
    b.depot(228, 9);
    b.run(30, { turn: 30, wide: 24 });
    b.run(20);
    b.stop(290, '第 9 段');
    b.close(300);

    b.segment('雙線下坡與窄橋');
    b.run(30);
    b.sign(24, 0, Mark.SLOW);
    b.lanes(20, { rise: -1 }, { from: [-12, -0.01], to: [-12, -2.5], right: NONE }, { from: [-0.01, 12], to: [2.5, 12], left: NONE });
    b.lanes(50, { turn: 20, rise: -6 }, { from: [-12, -2.5], to: [-12, -3], right: NONE }, { from: [2.5, 12], to: [3, 12], left: NONE });
    b.lanes(20, { rise: -1 }, { from: [-12, -3], to: [-9, 0.01], right: NONE }, { from: [3, 12], to: [-0.01, 9], left: NONE });
    for (const at of [58, 72, 88, 100]) b.pillar(at, 0, 1.3);
    b.wide = 18;
    b.rails(SOFT);
    b.run(20, { wide: 8 });
    b.bridge(45, 6.6, { guard: 0 });
    b.rails(LOW);
    b.run(15, { wide: 22 });
    b.plates.push({ s: 2700 + 192, d: 5, group: -1, guard: 0 });
    b.run(50, { turn: -40 });
    b.depot(236, -8);
    b.run(30, { wide: 24 });
    b.run(20);
    b.stop(290, '第 10 段');
    b.close(300);

    b.segment('長下坡連續收窄');
    b.run(25, { wide: 22 });
    b.sign(18, -8, Mark.SLOW);
    b.run(45, { rise: -5.4, wide: 14 });
    b.run(30, { rise: -3.6, wide: 9, left: NONE, right: NONE });
    b.run(40, { wide: 22 });
    b.sign(134, 8, Mark.SLOW);
    b.run(45, { rise: -5.4, turn: 21, wide: 14 });
    b.run(30, { rise: -3.6, turn: 14, wide: 8.4, left: NONE, right: NONE });
    b.run(45, { wide: 24 });
    b.depot(236, 7);
    b.run(40);
    b.stop(290, '第 11 段');
    b.close(300);

    b.segment('全員升降');
    b.run(40, { turn: -30, wide: 20 });
    b.run(40);
    for (const [i, at] of [54, 74].entries()) b.sweepers.push({ s: 3300 + at, reach: 6.2, wide: 2.8, long: 1, phase: i / 2, group: 2 });
    b.plates.push({ s: 3300 + 88, d: -6, group: 2, guard: -1 });
    b.rails(SOFT);
    b.run(20, { wide: 26 });
    b.stop(98, '');
    b.winch('升降機引橋', 34, 16, 9);
    b.wide = 20;
    b.run(16, { wide: 14 });
    b.stop(156, '');
    b.ferry('全員升降', 0, 14, 14, 40, [{ share: 0, time: 2.5 }, { share: 0, time: 2.5 }, { share: 1, time: 10 }], { lift: 22, swap: true });
    b.wide = 14;
    b.run(46, { wide: 22 });
    b.run(20);
    b.stop(286, '終點');
    b.wall(b.s - 0.4, 11);
    b.close(300);
    return b;
}

/** 第一章的路線。 */
export const ROUTE: Route = crystalVein();
/** 可以從哪些存點出發：有名字的，不含終點。 */
export const STARTS = ROUTE.stops.map((_, k) => k).filter((k) => ROUTE.stops[k].name && k < ROUTE.stops.length - 1);
