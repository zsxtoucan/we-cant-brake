import { Block, Look, Prop, Rail, RoadData, Slab } from './Course';
import { Bend } from './Path';
import { TUNE } from './Tuning';

// 地圖資料的格式，與一節一節往前鋪路的工具。每個礦區的內容在 Mines1～3，改那裡的數字就能改地圖。

/** 存點。s 是光圈中心的里程；大家回到這裡時排在光圈後面。沒有名字的只用來重試。 */
export interface Stop { s: number; name: string }

/** 維修站：沒有車的人碰到就能領車。 */
export interface Depot { s: number; d: number }

/** 全員合作的機關：雙絞盤開橋、渡台、接力（一組按住、另一組過去接手）、報路（一組看、一組走）、共用安全繩、合力撞牆。 */
export enum Job { WINCH, FERRY, RELAY, SCOUT, ROPE, RAM }

/** 接力機關的通道長什麼樣：岩漿簾、急流、電門、彈射板。 */
export enum Pass { LAVA, WATER, POWER, SPRING }

/** 渡台的一趟分成幾程：每一程走全程的多少、要幾秒。 */
export interface Leg { share: number; time: number }

/** 必須全員合作的機關。 */
export interface Task {
    job: Job;
    name: string;
    /** 工作區的頭尾；在裡面不能丟連接繩，推擠也不會撞飛 */
    from: number; to: number;
    /** 這一岸的工作位：最前面一格的里程、離中心線多遠 */
    s: number; side: number;
    /** 渡台：長、寬，起點與終點的里程（中心）。接力、報路、安全繩：通道從哪裡到哪裡；安全繩的 long、wide 是出發的台子 */
    long: number; wide: number; start: number; end: number;
    legs: Leg[];
    /** 左右兩組的工作互換 */
    swap: boolean;
    /** 完成後大家都算通過的存點；-1 是要自己開過去 */
    stop: number;
    /** 接力、報路：對岸最前面一格工作位的里程 */
    far: number;
    pass: Pass;
    /** 報路：每一排壓碎機的里程 */
    rows: number[];
}

/** 左右來回掃的機器長什麼樣：採礦機、吊車擺錘、水車、擺動的大木槌、擺動的斧刃、在地上來回跑的圓鋸。敲到都是死；圓鋸很矮，跳得過去。 */
export enum Arm { DIGGER, BALL, WHEEL, LOG, AXE, SAW }
/** 左右來回掃的機器：里程、擺動的中心在哪裡、那裡的路比路線高多少、來回半幅、半寬、半長、錯開多少（0～1）、來回一次幾秒、屬於哪一組線路（-1 是停不下來）。 */
export interface Sweeper { s: number; d: number; h: number; reach: number; wide: number; long: number; phase: number; time: number; group: number; look: Arm }

/** 吊著擺的那幾種，吊索多長；不是吊著的是 0。 */
export const ropeOf = ({ look, reach }: Sweeper) => (look === Arm.BALL ? 9 : look === Arm.LOG || look === Arm.AXE ? Math.max(7, reach * 1.75) : 0);

/** 定時發作的危險：岩漿、蒸氣、壓碎機、冰柱、落石，只會把車拖慢的減速滾輪，從地板伸出來的地刺，以及一直都在的刺排。 */
export enum Harm { LAVA, STEAM, CRUSHER, ICICLE, ROCK, ROLLER, SPIKE, THORN }
/** 中心在哪裡、那裡的路比路線高多少、半寬、半長、多久一次、一次多久、錯開多少（0～1）、屬於哪一組線路（-1 是停不下來）。 */
export interface Blast { s: number; d: number; h: number; wide: number; long: number; kind: Harm; period: number; live: number; phase: number; group: number }

/** 碰到就死的那幾種；其他的是把人打飛。 */
export const deadly = (kind: Harm) => kind === Harm.LAVA || thorny(kind);
/** 很矮，跳得過去的刺。 */
export const thorny = (kind: Harm) => kind === Harm.SPIKE || kind === Harm.THORN;

/** 會帶著車走的地面：加速地板、輸送帶、水流、轉盤，以及會把鄰近兩台車吸在一起的磁力區。 */
export enum Flow { BOOST, BELT, STREAM, SPIN, MAGNET }
/** 範圍、往前與往右的速度 m/s（BOOST 是加到多快；SPIN 的 side 是每秒順時針轉多少弧度）、屬於哪一組線路（踩著踏板時停下來；BOOST 相反，通電才有）。 */
export interface Current { kind: Flow; s0: number; s1: number; l: number; r: number; along: number; side: number; group: number }

/** 會崩落的路：有人開上去 delay 秒後，從頭開始以 speed m/s 往前崩；崩完 back 秒後長回來，落後的人才過得去。gather 大於 0 時路口有門，還沒過去的人都到門前這麼長的地方、倒數完才一起出發。 */
export interface Fall { s0: number; s1: number; delay: number; speed: number; back: number; gather: number }

/** 雙人動力門：兩個不同的人先後高速通過 s 的感應帶，第 group 組線路就一直通電，前面的門打開。 */
export interface Duo { s: number; group: number }
/** 雙鑼門。從門往回 long 公尺、左右超過 side 的兩條發光區各對應一面鑼。 */
export interface GongGate { s: number; group: number; long: number; side: number; half: number }

/** 橋下開閘。from 是場地的開頭；緩坡從 slope 往下到 lip，井口在 lip 到 end、左右各 half 公尺；拉桿在 side 那一側的井壁上（-1 左、1 右）；門在 gate，屬於第幾組線路。 */
export interface Shaft { name: string; from: number; slope: number; lip: number; end: number; half: number; side: number; gate: number; group: number }

/** 失控的巨型礦車：有人開過 s0 之後 lead 公尺，它就從 s0 追上來，以 speed m/s 滾到 s1；屬於哪一組線路（踩著踏板時變慢）。 */
export interface Giant { s0: number; s1: number; lead: number; speed: number; group: number }

/** 踏板：壓著讓第 group 組線路的機器停下來、橋伸出來，或升起第 guard 座橋的護欄。 */
export interface Plate { s: number; d: number; group: number; guard: number }

/** 有護網的橋：掉下去可以撐 time 秒，沒有人來拉就被網子彈回路上，車還在。只有第一次學過橋、學短繩的地方才有。 */
export interface Net { from: number; to: number; time: number }

/** 短繩路段：開進 from 到 start 的停車區，就和前後的隊友兩台一組扣上繩子，start 的門只讓扣上的人過；過了 end 自動解開。wide 是停車區的寬度。 */
export interface Leash { name: string; from: number; start: number; end: number; wide: number }

/** 牌子：往右、往左、慢行、可以加速跳過去、會合。只有外觀。 */
export enum Mark { RIGHT, LEFT, SLOW, JUMP, MERGE }
export interface Sign { s: number; d: number; mark: Mark }

export interface Segment { s: number; name: string }

/** 礦區：從哪裡開始、名稱、難度 1～7，用 Themes 裡的第幾種外觀。 */
export interface Area { s: number; name: string; level: number; look: number }

/** 要跳的地方：往上的台階、整條斷開的缺口、矮欄。s 是起跳前最後站得住的里程，long 是缺口多長（台階與矮欄是 0），high 是要跳多高；左右從 l 到 r。電腦駕駛照著起跳，畫面照著畫箭頭。 */
export interface Hop { s: number; long: number; l: number; r: number; high: number }

export interface Route extends RoadData {
    name: string;
    /** 路線或規則改了就換一個；連線時核對，不同就不能一起玩 */
    version: string;
    areas: Area[];
    segments: Segment[];
    stops: Stop[];
    depots: Depot[];
    tasks: Task[];
    /** 每組線路放開踏板後還會撐幾秒 */
    groups: number[];
    sweepers: Sweeper[];
    blasts: Blast[];
    currents: Current[];
    falls: Fall[];
    duos: Duo[];
    gongs: GongGate[];
    wells: Shaft[];
    giants: Giant[];
    /** 有幾座天秤橋 */
    scales: number;
    plates: Plate[];
    nets: Net[];
    leashes: Leash[];
    signs: Sign[];
    hops: Hop[];
    /** 路面上的洞；路面已經照著切好了，這裡只是給畫面看 */
    holes: Hole[];
}

/** 路面上的洞：里程 s0～s1、左右 l～r。 */
export interface Hole { s0: number; s1: number; l: number; r: number }

export interface Way {
    /** 總共轉幾度（往右為正）、升高幾公尺 */
    turn?: number; rise?: number;
    /** 中間隆起幾公尺（負的是凹下去），頭尾的高度不變；長的路會自動分成好幾個。0 是要平的，不填就看這一區的 roll */
    hill?: number;
    /** 結尾的寬度；不填就和前面一樣 */
    wide?: number;
    left?: Rail; right?: Rail;
    look?: Look; sway?: number; guard?: number; after?: number; until?: number;
    h0?: number; h1?: number;
    ice?: number; reach?: number; time?: number; phase?: number; power?: number; fall?: number; lean?: number;
}

/** 一條路上並排的其中一條：開頭的左右邊緣、結尾的左右邊緣。 */
export interface Lane extends Way { from: [number, number]; to: [number, number] }

/** 台階：count 階、每階長 len、一階高 high（負的是往下）。slope 是旁邊留一條幾公尺寬的斜坡，給不想跳、沒有球的人走；在 side 那一側（-1 左、1 右）。 */
export interface Stairs extends Way { slope?: number; side?: -1 | 1 }

const { NONE, SOFT, LOW } = Rail;
/** 一個丘陵大約幾公尺長；一般路面超過 ROLL 公尺才會自動起伏，每段最後 REST 公尺是平的，存點與出發的地方才停得住 */
const HILL = 30, ROLL = 24, REST = 58;
/** 台階比這個高，就一定要跳才上得去 */
const MUST = 0.9;
/** 起跑線後面幾公尺兩側有護欄；路面切開時，一塊最短幾公尺 */
const SAFE_START = 40, PIECE = 3;
/** 走出洞口的地方：最後一座升降機到頂之後 */
export const EXIT = 14270;
/** 每一段的長度 m；最後 10 公尺前是存點 */
export const SEGMENT = 300;

/** 一節一節往前鋪路。下面的 at 都從這一段的開頭算起，d 是離中心線往右幾公尺。 */
export class Builder implements Route {
    readonly bends: Bend[] = [];
    readonly slabs: Slab[] = [];
    readonly blocks: Block[] = [];
    readonly areas: Area[] = [];
    readonly segments: Segment[] = [];
    readonly stops: Stop[] = [];
    readonly depots: Depot[] = [];
    readonly tasks: Task[] = [];
    readonly groups: number[] = [];
    readonly sweepers: Sweeper[] = [];
    readonly blasts: Blast[] = [];
    readonly currents: Current[] = [];
    readonly falls: Fall[] = [];
    readonly duos: Duo[] = [];
    readonly gongs: GongGate[] = [];
    readonly wells: Shaft[] = [];
    readonly giants: Giant[] = [];
    readonly plates: Plate[] = [];
    readonly nets: Net[] = [];
    readonly leashes: Leash[] = [];
    readonly signs: Sign[] = [];
    readonly hops: Hop[] = [];
    readonly holes: Hole[] = [];
    /** 不要補陷阱的路段：練習場 */
    readonly quiets: { from: number; to: number }[] = [];
    scales = 0;
    /** 鋪到哪裡、目前多寬、兩側的護欄、多滑 */
    s = 0;
    wide = 30;
    left = SOFT;
    right = SOFT;
    ice = 0;
    /** 這一區的一般路面自動起伏幾公尺；0 是平的 */
    roll = 0;
    private swells = 0;
    /** 接下來的路屬於第幾段崩落；-1 是不會崩 */
    fall = -1;
    /** 升起護欄的橋有幾座 */
    private guards = 0;
    /** 這一段從哪裡開始 */
    private zero = 0;

    constructor(readonly name: string, readonly version: string) {}

    /** 目前鋪到這一段的第幾公尺。 */
    get at() {
        return this.s - this.zero;
    }

    // ---------- 路面 ----------

    /** look 是用 Themes 裡的第幾種外觀；不填就照順序。 */
    area(name: string, level: number, look = this.areas.length) {
        this.areas.push({ s: this.s, name, level, look });
    }

    /** 新的一段。 */
    segment(name: string) {
        this.zero = this.s;
        this.segments.push({ s: this.s, name });
    }

    /** 收尾：整段剛好 300 公尺，最後是有名字的存點。 */
    close(name = `第 ${this.segments.length} 段`, at = SEGMENT - 10) {
        const left = SEGMENT - this.at;
        if (Math.abs(left) > 1e-6) throw new Error(`${this.segments[this.segments.length - 1].name}：長度差 ${left} 公尺`);
        this.stop(at, name);
    }

    rails(left: Rail, right = left) {
        this.left = left;
        this.right = right;
    }

    private slab(s0: number, s1: number, from: [number, number], to: [number, number], w: Way) {
        this.slabs.push({
            s0, s1, l0: from[0], r0: from[1], l1: to[0], r1: to[1], h0: w.h0 ?? 0, h1: w.h1 ?? 0, left: w.left ?? this.left, right: w.right ?? this.right, after: w.after ?? -1, until: w.until ?? -1, guard: w.guard ?? -1,
            sway: w.sway ?? 0, ice: w.ice ?? this.ice, reach: w.reach ?? 0, time: w.time ?? 1, phase: w.phase ?? 0, power: w.power ?? -1, fall: w.fall ?? this.fall, lean: w.lean ?? -1, look: w.look ?? Look.DECK,
        });
    }

    /** 只有路線、沒有路面。hill 會把這一節拆成一上一下，轉的角度平均分給每一節。 */
    gap(len: number, { turn = 0, rise = 0, hill = 0 }: Way = {}) {
        const n = hill ? Math.max(1, Math.round(len / HILL)) * 2 : 1;
        for (let k = 0; k < n; k++) this.bends.push({ len: len / n, turn: turn / n, rise: rise / n + (k % 2 ? -hill : hill) });
        this.s += len;
    }

    /** 沒有指定的一般路面，夠長又不太陡就自動起伏，一個隆起、一個凹下。 */
    private swell(len: number, { hill, rise = 0, ice = this.ice }: Way) {
        if (hill !== undefined) return hill;
        if (!this.roll || len < ROLL || ice || this.fall >= 0 || Math.abs(rise) / len > 0.09 || this.at + len > SEGMENT - REST) return 0;
        return this.swells++ % 2 ? -this.roll : this.roll;
    }

    /** 一整片路面，寬度慢慢變成 wide。 */
    run(len: number, w: Way = {}) {
        const a = this.wide / 2, b = (this.wide = w.wide ?? this.wide) / 2, s = this.s;
        this.gap(len, { ...w, hill: this.swell(len, w) });
        this.slab(s, this.s, [-a, a], [-b, b], w);
    }

    /**
     * 台階。路線本身是平順的斜坡，每一階是架在上面的平台，所以旁邊留下來的斜坡和台階頭尾一定接得上。
     * 往下的直接衝出去就會飛起來；往上的要跳才上得去，沒跳會被彈回來。
     */
    steps(count: number, len: number, high: number, { slope = 0, side = 1, turn = 0, wide = this.wide, ...w }: Stairs = {}) {
        const a = this.wide / 2, b = wide / 2, up = Math.max(0, high), down = Math.max(0, -high);
        for (let k = 0; k < count; k++) {
            const s = this.s, at = (n: number) => a + (b - a) * n / count, [p, q] = [at(k), at(k + 1)], cut = (x: number): [number, number] => (side > 0 ? [-x, x - slope] : [slope - x, x]);
            this.gap(len, { turn: turn / count, rise: high });
            this.slab(s, this.s, cut(p), cut(q), { ...w, h0: up, h1: down, look: Look.STEP, ...slope ? side > 0 ? { right: NONE } : { left: NONE } : {} });
            if (slope) this.slab(s, this.s, side > 0 ? [p - slope, p] : [-p, slope - p], side > 0 ? [q - slope, q] : [-q, slope - q], { ...w, ...side > 0 ? { left: NONE } : { right: NONE } });
            if (high > MUST) this.hops.push({ s, long: 0, l: cut(p)[0], r: cut(p)[1], high });
        }
        this.wide = wide;
    }

    /** 整條路斷開 len 公尺，沒有跳台：要自己跳過去。 */
    trench(len: number, w: Way = {}) {
        this.hop(len);
        this.gap(len, w);
    }

    /** 記下從這裡開始有 len 公尺要跳過去；預設是整條路寬。 */
    hop(long: number, l = -this.wide / 2, r = this.wide / 2) {
        this.hops.push({ s: this.s, long, l, r, high: 0 });
    }

    /** 矮欄，從 a 到 b；跳得過去，直接撞上去會被彈回來。 */
    hurdle(at: number, a: number, b: number) {
        const s = this.zero + at, high = 0.6;
        this.block(Prop.HURDLE, s, (a + b) / 2, (b - a) / 2, high, 0.3);
        this.hops.push({ s, long: 0, l: a, r: b, high });
    }

    /** 路障、木箱、水晶放在台階或高架路上時，跟著墊高到那裡的路面。鋪完才呼叫。 */
    settle() {
        for (const b of this.blocks) if (b.look === Prop.CRATE || b.look === Prop.BARRIER || b.look === Prop.SPRING || b.look === Prop.HURDLE) {
            let top = 0;
            for (const { s0, s1, l0, l1, r0, r1, h0, h1 } of this.slabs) {
                const t = (b.s - s0) / (s1 - s0), mix = (p: number, q: number) => p + (q - p) * t;
                if (t >= 0 && t <= 1 && b.d >= mix(l0, l1) && b.d <= mix(r0, r1)) top = mix(h0, h1) || top;
            }
            b.h += top;
        }
    }

    /** 在一般路面上挖洞：路面沿著洞的邊緣切成好幾塊，洞旁邊沒有護欄。 */
    punch(holes: Hole[]) {
        this.holes.push(...holes);
        for (const b of this.slabs.splice(0)) {
            const snap = (s: number) => (Math.abs(s - b.s0) < 0.7 ? b.s0 : Math.abs(s - b.s1) < 0.7 ? b.s1 : s); // 不留下薄薄一片
            const mine = holes.map((q) => ({ ...q, s0: snap(q.s0), s1: snap(q.s1) })).filter((q) => q.s0 < b.s1 - 0.01 && q.s1 > b.s0 + 0.01);
            if (!mine.length || b.look !== Look.DECK) { this.slabs.push(b); continue; }
            const mix = (p: number, q: number, s: number) => p + (q - p) * (s - b.s0) / (b.s1 - b.s0);
            const cuts = [b.s0, ...mine.reduce<number[]>((o, q) => o.concat(q.s0, q.s1), []).filter((s) => s > b.s0 + 0.01 && s < b.s1 - 0.01).sort((p, q) => p - q), b.s1].filter((s, k, all) => !k || s > all[k - 1] + 0.01);
            for (let k = 1; k < cuts.length; k++) {
                const [s0, s1] = [cuts[k - 1], cuts[k]], [l0, l1, r0, r1] = [mix(b.l0, b.l1, s0), mix(b.l0, b.l1, s1), mix(b.r0, b.r1, s0), mix(b.r0, b.r1, s1)];
                let from: number | null = null; // 上一個洞的右邊；還沒遇到洞就是路的左邊緣
                const keep = (to: number | null) => { // 兩個洞中間、或洞和路邊之間留下來的路
                    const slab = { ...b, s0, s1, l0: from ?? l0, l1: from ?? l1, r0: to ?? r0, r1: to ?? r1, h0: mix(b.h0, b.h1, s0), h1: mix(b.h0, b.h1, s1), left: from === null ? b.left : NONE, right: to === null ? b.right : NONE };
                    if (Math.min(slab.r0 - slab.l0, slab.r1 - slab.l1) > 0.4) this.slabs.push(slab);
                };
                for (const q of mine.filter((q) => q.s0 < s1 - 0.01 && q.s1 > s0 + 0.01 && Math.min(q.r, r0, r1) - Math.max(q.l, l0, l1) > 0.6).sort((p, q) => p.l - q.l)) {
                    if (from === null || q.l > from) keep(q.l);
                    from = Math.max(from ?? -Infinity, q.r);
                }
                keep(null);
            }
        }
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

    /** 跳台接一道斷口：前面 8 公尺往上斜，飛過 gap 公尺，落在低一點的路上。整條路寬都斷掉，要有速度才過得去。 */
    leap(gap: number, land: number, w: Way = {}) {
        this.run(8, { ...w, h1: 1.6, look: Look.RAMP });
        this.gap(gap);
        this.run(land, { ...w, h0: -0.6 });
    }

    /**
     * 路架在深谷上：一般路面兩側的護欄都拿掉，掉下去就沒了。只有這些地方留著：起跑線、終點、機關的工作區、崩落橋前的集合區、短繩的停車區、雙鑼門前、
     * 會噴發、掉落、來回掃的機器旁邊（木槌、斧刃、圓鋸和刺除外），還有被輸送帶、水流往旁邊推的那一側。每一區都鋪完才呼叫；一塊路面只有一部分要留，就切成幾塊。
     */
    expose() {
        type Zone = { from: number; to: number; side: number }; // side：-1 只留左邊、1 只留右邊、0 兩邊都留
        const zones: Zone[] = [
            { from: -1, to: SAFE_START, side: 0 },
            { from: EXIT - 12, to: 1e9, side: 0 }, // 走出洞口之後底下是草地，不是深谷
            { from: this.stops[this.stops.length - 1].s - 16, to: 1e9, side: 0 },
            ...this.tasks.map((t) => ({ from: t.from - 20, to: Math.max(t.to, t.end) + 4, side: 0 })), // 開過去集合的那一段也算
            ...this.falls.filter((f) => f.gather > 0).map((f) => ({ from: f.s0 - f.gather - 2, to: f.s0 + 1, side: 0 })),
            ...this.leashes.map((q) => ({ from: q.from - 2, to: q.start + 1, side: 0 })),
            ...this.gongs.map((g) => ({ from: g.s - g.long - 4, to: g.s + 2, side: 0 })),
            ...this.wells.map((w) => ({ from: w.from - 4, to: w.gate + 4, side: 0 })),
            ...this.blasts.filter((q) => q.kind < Harm.ROLLER).map((q) => ({ from: q.s - q.long - 5, to: q.s + q.long + 7, side: 0 })), // 定時的機關：要閃已經夠忙了，不再疊上懸崖
            ...this.sweepers.filter((q) => q.look < Arm.LOG).map((q) => ({ from: q.s - q.long - 4, to: q.s + q.long + 8, side: 0 })),
            ...this.currents.filter((c) => c.kind === Flow.SPIN || c.side !== 0).map((c) => ({ from: c.s0 - 1, to: c.s1 + 6, side: c.kind === Flow.SPIN ? 0 : Math.sign(c.side) })),
        ];
        const kept = (a: number, b: number, side: number) => zones.some((z) => z.from < b - 0.01 && z.to > a + 0.01 && (z.side === 0 || z.side === side)), all = this.slabs.splice(0);
        for (const b of all) {
            const plain = (b.look === Look.DECK || b.look === Look.RAMP || b.look === Look.STEP) && b.after < 0 && b.until < 0 && b.guard < 0 && b.power < 0 && !b.reach;
            if (!plain || !b.left && !b.right) { this.slabs.push(b); continue; }
            const cuts = [b.s0], movable = b.look === Look.DECK && !b.sway && b.fall < 0 && b.lean < 0;
            if (movable) for (const s of zones.reduce<number[]>((o, z) => o.concat(z.from, z.to), []).sort((p, q) => p - q)) if (s > cuts[cuts.length - 1] + PIECE && s < b.s1 - PIECE) cuts.push(s);
            cuts.push(b.s1);
            const mix = (p: number, q: number, s: number) => p + (q - p) * (s - b.s0) / (b.s1 - b.s0);
            let last: Slab | null = null;
            for (let k = 1; k < cuts.length; k++) {
                const [s0, s1] = [cuts[k - 1], cuts[k]], left = kept(s0, s1, -1) ? b.left : NONE, right = kept(s0, s1, 1) ? b.right : NONE;
                if (last && last.left === left && last.right === right) Object.assign(last, { s1, l1: mix(b.l0, b.l1, s1), r1: mix(b.r0, b.r1, s1), h1: mix(b.h0, b.h1, s1) }); // 和前一塊一樣就不必切
                else this.slabs.push(last = { ...b, s0, s1, l0: mix(b.l0, b.l1, s0), l1: mix(b.l0, b.l1, s1), r0: mix(b.r0, b.r1, s0), r1: mix(b.r0, b.r1, s1), h0: mix(b.h0, b.h1, s0), h1: mix(b.h0, b.h1, s1), left, right });
            }
        }
    }

    // ---------- 存點與牌子 ----------

    stop(at: number, name = '') {
        this.stops.push({ s: this.zero + at, name });
    }

    depot(at: number, d: number) {
        this.depots.push({ s: this.zero + at, d });
    }

    sign(at: number, d: number, mark: Mark) {
        this.signs.push({ s: this.zero + at, d, mark });
    }

    net(from: number, to: number, time = TUNE.netTime) {
        this.nets.push({ from: this.zero + from, to: this.zero + to, time });
    }

    // ---------- 障礙 ----------

    private block(look: Prop, s: number, d: number, wide: number, tall: number, long: number, more: Partial<Block> = {}) {
        this.blocks.push({ s, d, h: 0, wide, tall, long, turn: 0, after: -1, until: -1, gate: false, leash: -1, power: -1, fall: -1, spring: 0, look, ...more });
    }

    /** 一堆木箱：每個 [往前, 往右, 疊在第幾層, 轉幾度]。 */
    crates(at: number, d: number, ...list: [number, number, number, number][]) {
        for (const [ds, dd, floor, turn] of list) this.block(Prop.CRATE, this.zero + at + ds, d + dd, 0.55, 1.1, 0.55, { h: floor * 1.1, turn });
    }

    /** 隨手堆的木箱，以 d 為中心；size 是 1～3 個。 */
    pile(at: number, d: number, size = 2) {
        const all: [number, number, number, number][] = [[0, size > 1 ? -0.6 : 0, 0, at * 29 % 40 - 20], [0.2, 0.6, 0, at * 17 % 30 - 15], [0, 0, 1, at * 13 % 50 - 25]];
        this.crates(at, d, ...all.slice(0, size));
    }

    /** 橫在路上的路障，從 a 到 b。 */
    barrier(at: number, a: number, b: number) {
        this.block(Prop.BARRIER, this.zero + at, (a + b) / 2, (b - a) / 2, 1.5, 0.35);
    }

    /** 左右交錯的路障：從 at 開始，每隔 step 公尺一道，每道留下 open 公尺寬的缺口。 */
    slalom(at: number, count: number, step: number, half: number, open: number) {
        for (let i = 0; i < count; i++) if (i % 2) this.barrier(at + i * step, -half, half - open); else this.barrier(at + i * step, open - half, half);
    }

    /** 分隔兩條路的岩柱。 */
    pillar(at: number, d: number, size: number) {
        this.block(Prop.PILLAR, this.zero + at, d, size, 9, size, { h: -3, turn: at * 37 % 90 });
    }

    /** 彈射水晶：碰到就被彈開。 */
    springs(speed: number, ...list: [number, number][]) {
        for (const [at, d] of list) this.block(Prop.SPRING, this.zero + at, d, 0.95, 2.6, 0.95, { turn: at * 53 % 90, spring: speed });
    }

    /** 這一段從 from 到 to 不補陷阱。 */
    quiet(from: number, to: number) {
        this.quiets.push({ from: this.zero + from, to: this.zero + to });
    }

    /** 看不見的牆，擋住整條路。 */
    wall(s: number, half: number, more: Partial<Block> = {}) {
        this.block(Prop.WALL, s, 0, half, 9, 0.4, { h: -0.5, ...more });
    }

    // ---------- 會動的東西 ----------

    /** 新的一組線路；放開踏板後還會撐 hold 秒。 */
    group(hold = TUNE.haltTime) {
        return this.groups.push(hold) - 1;
    }

    /** 踏板：讓第 group 組線路停機或通電。 */
    plate(at: number, d: number, group: number) {
        this.plates.push({ s: this.zero + at, d, group, guard: -1 });
    }

    /** 升起護欄的踏板。回傳橋要填的 guard。 */
    guard(at: number, d: number) {
        this.plates.push({ s: this.zero + at, d, group: -1, guard: this.guards });
        return this.guards++;
    }

    /** 左右掃的機器：採礦機、擺錘、水車。 */
    sweeper(at: number, reach: number, phase: number, group = this.group(), { wide = 2.6, time = TUNE.sweepTime, look = Arm.DIGGER } = {}) {
        this.sweepers.push({ s: this.zero + at, d: 0, h: 0, reach, wide, long: 1, phase, time, group, look });
    }

    /** 定時的危險，占左右 wide、前後 long 的一半。 */
    blast(kind: Harm, at: number, d: number, wide: number, long: number, phase: number, { period = 4.6, live = 1.2, group = -1 } = {}) {
        this.blasts.push({ s: this.zero + at, d, h: 0, wide, long, kind, period, live, phase: (phase % 1 + 1) % 1, group });
    }

    /** 一排排輪流發作的危險，每排占滿左、中、右，同一時間總有一條能走。shift 是下一排晚多少（0～1）。 */
    wave(kind: Harm, at: number, rows: number, step: number, half: number, shift = 0.4, more: { period?: number; live?: number; group?: number; long?: number } = {}) {
        const wide = half / 3;
        for (let r = 0; r < rows; r++) for (let c = 0; c < 3; c++) this.blast(kind, at + r * step, (c - 1) * wide * 2, wide - 0.3, more.long ?? 1.5, r * shift + c / 3, more);
    }

    /** 一塊接一塊、各自左右漂的台子：count 塊，每塊長 long、寬 wide，中間隔 0.35 公尺。 */
    floes(count: number, long: number, wide: number, reach: number, time: number, w: Way = {}) {
        for (let i = 0; i < count; i++) {
            this.lanes(long, w, { from: [-wide / 2, wide / 2], to: [-wide / 2, wide / 2], look: Look.FLOE, left: NONE, right: NONE, reach, time, phase: i * 0.27 % 1, ...w });
            this.gap(0.35);
        }
    }

    /** 加速地板：踩上去加到 speed；side 是同時往右推多快。 */
    boost(at: number, len: number, l: number, r: number, speed: number, side = 0, group = -1) {
        this.currents.push({ kind: Flow.BOOST, s0: this.zero + at, s1: this.zero + at + len, l, r, along: speed, side, group });
    }

    /** 交叉加速板：左右兩條斜向加速，在 at 之後大約 20 公尺的中央交會；外側留著平速的路。 */
    cross(at: number, near: number, far: number, speed = 18, side = 6) {
        this.boost(at, 10, -far, -near, speed, side);
        this.boost(at, 10, near, far, speed, -side);
    }

    /** 磁力合車區。 */
    magnet(at: number, len: number, half: number) {
        this.currents.push({ kind: Flow.MAGNET, s0: this.zero + at, s1: this.zero + at + len, l: -half, r: half, along: 0, side: 0, group: -1 });
    }

    /** 接力加速門：第一台車撞開閘門會慢下來，後面的車趁門開著、加速地板通電時衝過去。 */
    flap(at: number, half: number, speed = 18) {
        const group = this.group(3.2);
        this.block(Prop.FLAP, this.zero + at, 0, half, 3.6, 0.3, { power: group });
        this.boost(at + 2, 12, -half, half, speed, 0, group);
    }

    /** 移動安全車道：路分成三條，亮燈的那條輪流換；踩到沒亮的會發作（預設只是把車拖慢）。beat 是每幾秒換一次；下一條會提早 early 秒亮，才來得及換過去。 */
    shuffle(at: number, len: number, half: number, beat = 2.2, kind = Harm.ROLLER, early = 1) {
        const third = half * 2 / 3, long = len / 2, order = [[0], [1, 3], [2]]; // 左、中、右、中，一共四拍
        order.forEach((lit, lane) => {
            const period = beat * (lit.length > 1 ? 2 : 4), live = period - beat - early;
            this.blast(kind, at + long, (lane - 1) * third, third / 2 - 0.35, long, 1 - (lit[0] + 1) * beat / period, { period, live });
        });
    }

    /** 輸送帶：往前 along、往右 side。 */
    belt(at: number, len: number, l: number, r: number, along: number, side = 0, group = -1) {
        this.currents.push({ kind: Flow.BELT, s0: this.zero + at, s1: this.zero + at + len, l, r, along, side, group });
    }

    /** 水流。 */
    stream(at: number, len: number, l: number, r: number, along: number, side: number, group = -1) {
        this.currents.push({ kind: Flow.STREAM, s0: this.zero + at, s1: this.zero + at + len, l, r, along, side, group });
    }

    /** 轉盤：中心在 (at, d)，半徑 size，每秒順時針轉 turn 弧度。 */
    spin(at: number, d: number, size: number, turn: number, group = -1) {
        this.currents.push({ kind: Flow.SPIN, s0: this.zero + at - size, s1: this.zero + at + size, l: d - size, r: d + size, along: 0, side: turn, group });
    }

    /** 失控的巨型礦車：從 at 追到 to。 */
    giant(at: number, to: number, speed: number, group = -1, lead = 32) {
        this.giants.push({ s0: this.zero + at, s1: this.zero + to, lead, speed, group });
    }

    /** 接下來鋪的路會崩落，直到 solid。gather 是門前要集合的長度，0 是有人開上去就開始。 */
    crumble(delay: number, speed: number, back = 6, gather = 0) {
        this.fall = this.falls.push({ s0: this.s, s1: this.s, delay, speed, back, gather }) - 1;
        if (gather) this.block(Prop.SHUTTER, this.s - 0.5, 0, this.wide / 2 - 0.2, 3.6, 0.3, { fall: this.fall });
    }

    /** 雙人動力門：感應帶在 at，門在 far 公尺後。 */
    duo(at: number, far: number, half: number) {
        const group = this.group(1e5);
        this.duos.push({ s: this.zero + at, group });
        this.block(Prop.SHUTTER, this.zero + at + far, 0, half, 3.4, 0.4, { power: group });
    }

    /** 兩位玩家各拉住一側的拉環才開門。side 是拉環區的內緣離路中間幾公尺。 */
    gongGate(at: number, long: number, side: number) {
        const s = this.zero + at, group = this.group(1e5), half = this.wide / 2;
        this.gongs.push({ s, group, long, side, half });
        this.block(Prop.SHUTTER, s, 0, half + 0.5, 4.5, 0.4, { power: group });
    }

    /** 橋下開閘：plaza 公尺的煞車區，中間是往下的緩坡和井口，兩側的橋面繞得過去，盡頭是要拉下拉桿才開的門。 */
    well(name: string, plaza: number, side: number) {
        const from = this.s, half = 3.8, edge = this.wide / 2, drop = 0.7, left: Lane = { from: [-edge, -half], to: [-edge, -half], right: LOW }, right: Lane = { from: [half, edge], to: [half, edge], left: LOW };
        this.run(plaza, { hill: 0 });
        const slope = this.s;
        this.lanes(4, {}, left, { from: [-half, half], to: [-half, half], h1: -drop, left: NONE, right: NONE }, right);
        const lip = this.s;
        this.lanes(7, {}, left, right);
        const end = this.s;
        this.run(9);
        const gate = this.s, group = this.group(1e5);
        this.block(Prop.SHUTTER, gate, 0, edge + 0.5, 4.5, 0.4, { power: group });
        this.wells.push({ name, from, slope, lip, end, half, side, gate, group });
    }

    /** 之後的路不會崩了。 */
    solid() {
        if (this.fall >= 0) this.falls[this.fall].s1 = this.s;
        this.fall = -1;
    }

    /** 兩人短繩：開進 long 公尺長的停車區就和隊友扣成一組，不必停下來；body 是綁著走的路，走完自動解開。 */
    leash(name: string, long: number, body: () => void) {
        const from = this.s, { wide } = this;
        this.run(long, { hill: 0 });
        const start = this.s;
        this.wall(start - 0.5, wide / 2 + 1, { leash: this.leashes.length });
        body();
        this.leashes.push({ name, from, start, end: this.s, wide });
    }

    // ---------- 全員合作的機關 ----------

    private task(job: Job, name: string, from: number, more: Partial<Task>) {
        this.tasks.push({ job, name, from, to: this.s, s: 0, side: 0, long: 0, wide: 0, start: 0, end: 0, legs: [], swap: false, stop: -1, far: 0, pass: Pass.LAVA, rows: [], ...more });
    }

    /** 雙絞盤廣場：兩側是工作位，盡頭是吊起來的橋，完成後才放下。 */
    winch(name: string, plaza: number, gap: number, leaf: number) {
        const index = this.tasks.length, from = this.s, hill = 0;
        this.run(plaza - 8, { hill });
        const s = this.s - 3, side = this.wide / 2 - 3.4;
        this.run(8, { wide: leaf + 1 }); // 兩側護欄收到橋頭，才不會從橋的兩邊掉下去
        this.task(Job.WINCH, name, from, { s, side });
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
        if (plaza) { this.run(plaza - 12, { hill: 0 }); this.run(12, { wide }); } // 收到和渡台一樣寬，才不會從旁邊掉下去
        const start = dock(-1, index);
        this.wall(this.s - 0.4, wide / 2, { until: index });
        this.gap(1); // 坡度只在懸空的地方改變，兩邊的碼頭才是平的
        this.gap(gap - 2, { rise: lift });
        this.gap(1);
        this.wall(this.s + 0.4, wide / 2, { after: index });
        const end = dock(index, -1);
        this.stops.push({ s: end, name: '' });
        this.task(Job.FERRY, name, from, { to: start + long / 2, s: start, side, long, wide, start, end, legs, swap, stop: this.stops.length - 1 });
    }

    /** 通道兩頭的門：接力、報路、安全繩開著時才過得去，完成後就一直開著。 */
    private door(s: number, half: number, index: number) {
        this.wall(s, half, { until: index, gate: true });
    }

    /** 接力：左組在這一岸按住，右組穿過 gap 公尺長的通道到對岸按住，換左組過去。 */
    relay(name: string, pass: Pass, plaza: number, gap: number, wide: number, shore: number, w: Way = {}) {
        const index = this.tasks.length, from = this.s, full = this.wide, side = full / 2 - 3.4, hill = 0;
        this.run(plaza - 8, { hill });
        const s = this.s - 3;
        this.run(8, { wide: wide + 1 });
        const start = this.s;
        this.door(start - 0.5, wide / 2 + 1, index);
        this.bridge(gap, wide, { look: Look.PASS, left: LOW, right: LOW, ...w });
        const end = this.s;
        this.door(end + 0.5, wide / 2 + 1, index);
        this.run(8, { wide: full });
        const far = this.s + 4;
        this.run(shore - 8, { hill });
        this.task(Job.RELAY, name, from, { s, side, wide, start, end, far, pass });
    }

    /** 報路：一組在觀察台看哪一條車道安全、打信號；另一組照著信號穿過一排排壓碎機，再交換。 */
    scout(name: string, plaza: number, rows: number, shore: number) {
        const index = this.tasks.length, from = this.s, full = this.wide, side = full / 2 - 3.4, wide = 17, STEP = 15, hill = 0;
        this.run(plaza - 8, { hill });
        const s = this.s - 3;
        this.run(8, { wide });
        const start = this.s, list = Array.from({ length: rows }, (_, i) => start + 12 + i * STEP);
        this.door(start - 0.5, wide / 2 + 1, index);
        for (const at of list) for (const d of [-2.85, 2.85]) this.block(Prop.DIVIDER, at, d, 0.22, 1.3, 2.6);
        this.run(12 + rows * STEP - 3, { hill });
        const end = this.s;
        this.door(end + 0.5, wide / 2 + 1, index);
        this.run(8, { wide: full });
        const far = this.s + 4;
        this.run(shore - 8, { hill });
        this.task(Job.SCOUT, name, from, { s, side, wide, start, end, far, rows: list });
    }

    /** 合力撞牆：long 公尺的助跑道盡頭有一道牆，要好幾個人在短時間內各撞一下才會垮。 */
    ram(name: string, long: number) {
        const index = this.tasks.length, from = this.s, { wide } = this;
        this.run(long, { hill: 0 });
        const start = this.s;
        this.block(Prop.BRICK, start - 1, 0, wide / 2 - 0.2, 5, 0.6, { until: index });
        this.wall(start - 1, wide / 2 + 1, { h: 4.5, until: index });
        this.task(Job.RAM, name, from, { long, wide, start, end: start });
    }

    /** 共用安全繩：全員在台子上扣好繩子才出發，body 是串著繩子要走的路。 */
    rope(name: string, long: number, body: () => void) {
        const index = this.tasks.length, from = this.s, { wide } = this;
        this.run(long, { hill: 0 });
        const start = this.s;
        this.door(start - 0.5, wide / 2 + 1, index);
        body();
        this.task(Job.ROPE, name, from, { long, wide, start, end: this.s });
    }
}
