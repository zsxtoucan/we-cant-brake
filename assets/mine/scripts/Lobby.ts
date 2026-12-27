import { _decorator, Color, Component, EditBox, EventKeyboard, Game, game, Graphics, input, Input, instantiate, KeyCode, Label, Node, UITransform } from 'cc';
import { DuoHud } from './DuoHud';
import { DuoMatch } from './DuoMatch';
import { MineMusic } from './MineMusic';
import { WaitingRoom } from './WaitingRoom';
import { km, stars } from './Guide';
import { CORAL, CREAM, MINT, ORANGE, paintButton, paintCard, paintField, PLUM, setText } from './HudPaint';
import { CODE, IDLE_MINUTES, Phase, Result, RoomInfo, Score, tally } from './net/Protocol';
import { readCode, RoomLink, SeatKey, Trouble } from './net/RoomLink';
import { platform } from './Platform';
import { Cruise, SEATS } from './sim/Match';
import { HIGHS, ROUTE, ROUTES, startsOf, STARTS, TRIAL } from './sim/Route';
const { ccclass, property } = _decorator;

enum Page { HOME, ROOM, DIALOG, PLAY, MENU, SOLO }

/** 至少幾個人才能開始，和伺服器相同 */
const LEAST = 2;

interface Button { label: Label; page: Page; color: () => Color; act: () => void; on: () => boolean }

const TROUBLE: Record<Trouble, string> = {
    '': '',
    server: '連不上房間伺服器，請檢查網路或伺服器，再試一次。',
    missing: '找不到這個房號，請確認有沒有打錯。',
    full: '這間房已經滿了。',
    version: '你和伺服器的遊戲版本不同，請重新整理網頁。',
    closed: '房間已經關了，請重新建房。',
    taken: '這個座位已經在另一個視窗打開了。',
    asleep: `${IDLE_MINUTES} 分鐘沒有人操作，房間先關了，請重新建房。`,
};
/** 這些都算有人在操作 */
const ACTS = [Input.EventType.KEY_DOWN, Input.EventType.MOUSE_MOVE, Input.EventType.TOUCH_START, Input.EventType.TOUCH_MOVE] as const;

/** 名單上有人與沒有人的字色 */

/** 可以從哪裡出發：哪一條路線（ROUTES 的編號）的第幾個存點。最前面是 1 公里試玩路線，再來是高低礦坑，接著是完整路線的每一段。選單裡換的是這張表的編號 */
interface Place { route: number; stop: number }
const SHORT = [TRIAL, HIGHS], PLACES = [...SHORT, ROUTE].reduce<Place[]>((list, q) => list.concat(startsOf(q).map((stop) => ({ route: ROUTES.indexOf(q), stop }))), []);
const placeOf = (route: number, stop: number) => PLACES.findIndex((p) => p.route === route && p.stop === stop);
/** 從那裡出發是第幾段（0 起算）、第幾區（兩條短路線各算一區，是 -2 和 -1）。 */
const segmentOf = ({ route, stop }: Place) => ROUTES[route].segments.findIndex((q) => q.s > ROUTES[route].stops[stop].s - 20);
const areaOf = (p: Place) => (ROUTES[p.route] !== ROUTE ? SHORT.indexOf(ROUTES[p.route]) - SHORT.length : ROUTE.areas.filter((q) => q.s <= ROUTE.segments[segmentOf(p)].s + 1).length - 1);
const startName = (place: number) => {
    const p = PLACES[place], route = ROUTES[p.route], stop = route.stops[p.stop], k = segmentOf(p);
    if (route.wells.some((w) => stop.name === w.name)) return `${stop.s} m　${stop.name}`;
    if (route.gongs.some((g) => stop.s < g.s && stop.s >= g.s - g.long - 14)) return `${stop.s} m　${stop.name}`;
    return `第 ${k + 1} 段　${route.segments[k].name}`;
};
const areaName = (place: number) => {
    const k = areaOf(PLACES[place]), { name, stops } = ROUTES[PLACES[place].route], long = stops[stops.length - 1].s;
    return k < 0 ? `${name}　${km(long, long % 1000 ? 1 : 0)} 公里` : `第 ${k + 1} 區　${ROUTE.areas[k].name}　${stars(ROUTE.areas[k].level)}`;
};

/** 選前一段或後一段出發，到底就停住；換區會跳到那一區的第一段。 */
const nextStart = (place: number, by: number) => Math.max(0, Math.min(PLACES.length - 1, place + by));
const nextArea = (place: number, by: number) => { const k = PLACES.findIndex((p) => areaOf(p) === areaOf(PLACES[place]) + by); return k < 0 ? place : k; };

/** 自動滑行的選項，順序和 Cruise 相同 */
const CRUISES = ['關閉', '只在練習區', '全程'];
const cruiseName = (cruise: Cruise) => `自動滑行　${CRUISES[cruise]}`;

/** 上次在完整路線上走到第幾個存點；地圖換過就不算，沒有是 0。 */
function lastTrip() {
    const [map, stop] = platform.trip.split(':');
    return map === ROUTE.version && STARTS.indexOf(Number(stop)) > 0 ? Number(stop) : 0;
}

/** 幾小時幾分幾秒。 */
const span = (time: number) => `${time >= 3600 ? `${Math.floor(time / 3600)} 小時 ` : ''}${Math.floor(time / 60) % 60} 分 ${Math.floor(time % 60)} 秒`;

/** 過關時的稱號：每一項頒給數字最大的那一位，沒有人做過就不頒。 */
const TITLES: { title: string; key: Exclude<keyof Score, 'name'>; least: number; say(n: number): string }[] = [
    { title: '救援王', key: 'saved', least: 1, say: (n) => `救了 ${n} 次` },
    { title: '套索高手', key: 'hooked', least: 1, say: (n) => `鉤中 ${n} 次` },
    { title: '翻滾王', key: 'flips', least: 1, say: (n) => `翻了 ${n} 次` },
    { title: '空中飛人', key: 'thrown', least: 1, say: (n) => `被撞飛 ${n} 次` },
    { title: '最遠彈飛', key: 'far', least: 8, say: (n) => `飛了 ${Math.round(n)} 公尺` },
    { title: '最愛坐頭上', key: 'rode', least: 3, say: (n) => `坐了 ${Math.round(n)} 秒` },
];

function praise({ men }: Result) {
    const list = men.filter((m): m is Score => !!m), lines = TITLES.map(({ title, key, least, say }) => {
        const best = Math.max(...list.map((m) => m[key]));
        return best >= least ? `${title}　${list.filter((m) => m[key] === best).map((m) => m.name).slice(0, 2).join('、')}（${say(best)}）` : '';
    }), calm = list.filter((m) => !m.flips && !m.thrown);
    if (calm.length) lines.push(`最冷靜　${calm.map((m) => m.name).slice(0, 3).join('、')}（沒翻倒也沒被撞飛）`);
    return lines.filter(Boolean);
}

/** 試玩路線多說兩行：自由踩球、綁著繩子、一起出力各佔多少，第一次等人與拉人在哪裡。調路線時看這個 */
function trialNote({ time, roped, joint, waited, helped }: Result) {
    const share = (t: number) => `${Math.round(t / Math.max(1, time) * 100)}%`, first = [waited && `第一次等隊友　${Math.round(waited)} 公尺`, helped && `第一次拉住朋友　${Math.round(helped)} 公尺`].filter(Boolean);
    return [`自由踩球 ${share(time - roped - joint)}　綁著繩子 ${share(roped)}　一起出力 ${share(joint)}`, ...(first.length ? [first.join('　')] : [])];
}

/** 成績單的文字。 */
const report = (r: Result, route: number) => [`${span(r.time)}　互撞 ${r.crashes}${r.chain > 1 ? `（最長 ${r.chain} 連撞）` : ''}　救援 ${r.saves}　墜落 ${r.falls}　重來 ${r.resets}`, ...(ROUTES[route] === TRIAL ? trialNote(r) : []), '', ...praise(r)];

/**
 * 房間介面：暱稱、建房、用房號加入、選出發點、準備、遊戲中的選單、斷線等待與過關成績。
 * 要顯示哪一頁完全依 RoomLink 的資料決定，自己不記流程；單機練習也從這裡開始。
 */
@ccclass('Lobby')
export class Lobby extends Component {
    @property(DuoMatch)
    match: DuoMatch = null!;
    @property(DuoHud)
    hud: DuoHud = null!;
    @property(Graphics)
    paint: Graphics = null!;
    @property({ type: [Node], tooltip: '首頁、房間、對話框、遊戲中、選單、單機練習，依序' })
    pages: Node[] = [];

    @property(EditBox)
    nameBox: EditBox = null!;
    @property(EditBox)
    codeBox: EditBox = null!;
    @property(Label)
    create: Label = null!;
    @property({ type: Label, tooltip: '從上次走到的地方建房；沒有紀錄就不顯示' })
    trip: Label = null!;
    @property(Label)
    join: Label = null!;
    @property(Label)
    solo: Label = null!;
    @property({ type: Label, tooltip: '回到上次的房間；沒有就不顯示' })
    back: Label = null!;
    @property({ type: Label, tooltip: '首頁的狀態與錯誤' })
    homeNote: Label = null!;
    @property({ type: Label, tooltip: '首頁的操作說明；鍵盤與手指的內容不同' })
    keys: Label = null!;
    @property({ type: Label, tooltip: '首頁的全螢幕按鈕；不支援的瀏覽器不顯示' })
    expand: Label = null!;
    @property({ type: Label, tooltip: '回水豚大廳；不是放在大廳裡就不顯示' })
    outside: Label = null!;

    @property(Label)
    roomCode: Label = null!;
    @property(Label)
    copy: Label = null!;
    @property([Label])
    seatNames: Label[] = [];
    @property([Label])
    seatStates: Label[] = [];
    @property({ type: Label, tooltip: '從哪一段出發' })
    from: Label = null!;
    @property({ type: Label, tooltip: '房主換前一個出發點' })
    fromLess: Label = null!;
    @property({ type: Label, tooltip: '房主換後一個出發點' })
    fromMore: Label = null!;
    @property({ type: Label, tooltip: '從哪一區出發' })
    area: Label = null!;
    @property(Label)
    areaLess: Label = null!;
    @property(Label)
    areaMore: Label = null!;
    @property({ type: Label, tooltip: '要不要自動滑行' })
    cruise: Label = null!;
    @property(Label)
    cruiseLess: Label = null!;
    @property(Label)
    cruiseMore: Label = null!;
    @property({ type: Label, tooltip: '準備；房主是開始' })
    ready: Label = null!;
    @property(Label)
    leave: Label = null!;
    @property(Label)
    roomNote: Label = null!;

    @property({ type: Label, tooltip: '單機：幾個人' })
    men: Label = null!;
    @property(Label)
    menLess: Label = null!;
    @property(Label)
    menMore: Label = null!;
    @property({ type: Label, tooltip: '單機：從哪一段出發' })
    stop: Label = null!;
    @property(Label)
    stopLess: Label = null!;
    @property(Label)
    stopMore: Label = null!;
    @property({ type: Label, tooltip: '單機：從哪一區出發' })
    zone: Label = null!;
    @property(Label)
    zoneLess: Label = null!;
    @property(Label)
    zoneMore: Label = null!;
    @property({ type: Label, tooltip: '單機：要不要自動滑行' })
    glide: Label = null!;
    @property(Label)
    glideLess: Label = null!;
    @property(Label)
    glideMore: Label = null!;
    @property({ type: Label, tooltip: '單機：第二位玩家用同一個鍵盤；用手指玩時不顯示' })
    second: Label = null!;
    @property(Label)
    begin: Label = null!;
    @property({ type: Label, tooltip: '從單機的設定回首頁' })
    cancel: Label = null!;

    @property(Label)
    title: Label = null!;
    @property(Label)
    text: Label = null!;
    @property({ type: Label, tooltip: '對話框的主要按鈕' })
    main: Label = null!;
    @property({ type: Label, tooltip: '對話框的次要按鈕' })
    side: Label = null!;
    @property({ type: Label, tooltip: '遊戲中打開選單；用滑鼠玩時，放開滑鼠才出現' })
    menu: Label = null!;
    @property({ type: Label, tooltip: '用手指玩時，同意隊友提議的重來' })
    agree: Label = null!;

    @property({ type: Label, tooltip: '選單裡的說明' })
    menuNote: Label = null!;
    @property({ type: [Label], tooltip: '單機的練習項目，順序和 net/Practice 的 DRILLS 相同' })
    drills: Label[] = [];
    @property(Label)
    again: Label = null!;
    @property({ type: Label, tooltip: '選單裡的全螢幕按鈕' })
    wide: Label = null!;
    @property(Label)
    resume: Label = null!;
    @property({ type: Label, tooltip: '離開房間，或從單機練習回主畫面' })
    quit: Label = null!;
    @property({ type: Label, tooltip: '選單裡換超載鍵；用手指玩時不顯示' })
    bind: Label = null!;

    link: RoomLink = null!;
    private waitingRoom: WaitingRoom | null = null;
    private readonly buttonInk = new Color(47, 41, 71);
    private page = Page.HOME;
    /** 正在單機練習；正在選單機練習的人數與出發點 */
    private alone = false;
    private setup = false;
    /** 遊戲中打開了選單；連線時遊戲不會停 */
    private open = false;
    /** 可以回去的座位 */
    private last: SeatKey | null = null;
    private hover: Button | null = null;
    private copied = 0;
    /** 正在等玩家按下新的超載鍵；剛按的鍵不能用，提示還要停幾秒 */
    private binding = false;
    private denied = 0;
    /** 單機走完全程的成績；還沒走完是 null */
    private done: Result | null = null;
    /** 冒險進度：上次走到第幾個存點，0 是沒有 */
    private reached = 0;
    private buttons: Button[] = [];
    /** 聲音的開關，照著全螢幕按鈕做：首頁一個、選單一個 */
    private hushes: Label[] = [];
    private readonly music = new MineMusic();
    private tunes: Label[] = [];

    start() {
        const { link } = this, seat = platform.lastSeat();
        this.nameBox.string = platform.name || `礦工${10 + Math.floor(Math.random() * 90)}`;
        this.codeBox.string = readCode(platform.invited);
        this.reached = this.match.practice.stop = lastTrip();
        if (platform.drill && !platform.invited && !seat?.reload) {
            const stop = TRIAL.stops.findIndex((q) => q.name === platform.drill);
            if (stop >= 0) {
                Object.assign(this.match.practice, { route: ROUTES.indexOf(TRIAL), stop });
                this.setup = true;
            }
        }
        this.sync();
        if (seat?.reload) link.back(seat.key, this.nameBox.string);
    }

    onLoad() {
        this.link = new RoomLink(platform.sdk, platform.server, platform);
        this.link.onChange = () => this.sync();
        platform.onExit(() => this.link.cut());
        platform.onOnline(() => this.link.hurry());
        const { link } = this, { practice } = this.match, idle = () => !link.joining, info = () => link.info!, me = () => link.info?.seats[link.me], host = () => link.info?.host === link.me;
        const add = (label: Label, page: Page, color: () => Color, act: () => void, on: () => boolean) => this.buttons.push({ label, page, color, act, on });
        add(this.create, Page.HOME, () => ORANGE, () => this.enter((name) => link.create(name)), idle);
        add(this.trip, Page.HOME, () => MINT, () => this.enter(async (name) => { const from = this.reached, done = await link.create(name); if (done) link.start(from); return done; }), idle);
        add(this.join, Page.HOME, () => ORANGE, () => this.enter((name) => link.join(this.codeBox.string, name)), () => idle() && this.codeBox.string.length === CODE);
        add(this.solo, Page.HOME, () => PLUM, () => { this.setup = true; link.trouble = ''; this.sync(); }, idle);
        add(this.back, Page.HOME, () => MINT, () => this.enter((name) => link.back(this.last!, name)), idle);
        add(this.copy, Page.ROOM, () => PLUM, () => this.share(), () => true);
        const go = () => link.ready(host() || !me()?.ready), can = () => !host() || !this.waiting(info());
        add(this.ready, Page.ROOM, () => (me()?.ready ? MINT : ORANGE), go, can);
        add(this.leave, Page.ROOM, () => PLUM, () => link.leave(), () => true);
        // 左右兩個箭頭換選項：現在是什麼、往前或往後會變成什麼（沒得換就回傳一樣的）、換成它
        const step = <T>(page: Page, less: Label, more: Label, now: () => T, next: (value: T, by: number) => T, set: (value: T) => void) => {
            for (const [label, by] of [[less, -1], [more, 1]] as const) add(label, page, () => PLUM, () => set(next(now(), by)), () => next(now(), by) !== now());
        };
        const nextCruise = (value: Cruise, by: number) => Math.max(Cruise.OFF, Math.min(Cruise.ALL, value + by)) as Cruise, nextMen = (value: number, by: number) => Math.max(LEAST, Math.min(SEATS, value + by));
        const there = () => placeOf(info().route, info().start), choose = (k: number) => link.start(PLACES[k].stop, PLACES[k].route), solo = () => placeOf(practice.route, practice.stop), plan = (k: number) => { Object.assign(practice, PLACES[k]); };
        step(Page.ROOM, this.areaLess, this.areaMore, there, nextArea, choose);
        step(Page.ROOM, this.fromLess, this.fromMore, there, nextStart, choose);
        step(Page.ROOM, this.cruiseLess, this.cruiseMore, () => info().cruise, nextCruise, (cruise) => link.cruise(cruise));
        add(this.main, Page.DIALOG, () => (me()?.ready ? MINT : ORANGE), () => (this.done ? this.replay() : info().phase === Phase.FINISHED ? go() : link.verdict(info().asking)), () => !!this.done || info().phase !== Phase.FINISHED || can());
        add(this.side, Page.DIALOG, () => CORAL, () => (this.done ? this.home() : this.judging() ? link.verdict(false) : link.leave()), () => true);
        step(Page.SOLO, this.menLess, this.menMore, () => practice.players, nextMen, (players) => { practice.players = players; });
        step(Page.SOLO, this.zoneLess, this.zoneMore, solo, nextArea, plan);
        step(Page.SOLO, this.stopLess, this.stopMore, solo, nextStart, plan);
        step(Page.SOLO, this.glideLess, this.glideMore, () => practice.cruise, nextCruise, (cruise) => { practice.cruise = cruise; });
        add(this.second, Page.SOLO, () => (practice.botOn ? PLUM : MINT), () => { practice.botOn = !practice.botOn; }, () => true);
        add(this.begin, Page.SOLO, () => ORANGE, () => { this.setup = false; this.alone = true; if (platform.touch) practice.botOn = true; this.match.open(practice, -1); this.sync(); }, () => true);
        add(this.cancel, Page.SOLO, () => PLUM, () => { this.setup = false; this.sync(); }, () => true);
        const always = () => true, full = () => { platform.fill(!platform.filled); }, retry = () => { this.show(false); this.match.press({ retry: true }); };
        add(this.expand, Page.HOME, () => PLUM, full, always);
        add(this.outside, Page.HOME, () => PLUM, () => platform.goHub(), always);
        const audioButtons = (name: string, off: () => boolean, act: () => void) => [this.expand, this.wide].map((like, i) => {
            const label = instantiate(like.node).getComponent(Label)!;
            label.node.setParent(like.node.parent);
            label.node.name = name;
            add(label, i ? Page.MENU : Page.HOME, () => (off() ? CORAL : PLUM), act, always);
            return label;
        });
        this.hushes = audioButtons('Sound', () => this.match.speaker.muted, () => {
            this.match.speaker.muted = platform.muted = !this.match.speaker.muted;
        });
        this.tunes = audioButtons('Music', () => this.music.off, () => this.music.cycle());
        for (const label of [this.expand, this.hushes[0], this.tunes[0]]) {
            label.node.getComponent(UITransform)!.setContentSize(124, 46);
        }
        [this.again, this.hushes[1], this.tunes[1], this.wide].forEach(({ node }, i) => {
            node.setPosition([-228, -54, 98, 250][i], node.position.y);
            node.getComponent(UITransform)!.setContentSize(i ? 140 : 184, 54);
        });
        add(this.menu, Page.PLAY, () => PLUM, () => this.show(true), always);
        add(this.agree, Page.PLAY, () => MINT, retry, always);
        this.drills.forEach((label, i) => add(label, Page.MENU, () => PLUM, () => { this.show(false); this.match.exercise(i); }, always));
        add(this.again, Page.MENU, () => PLUM, retry, always);
        add(this.wide, Page.MENU, () => PLUM, full, () => platform.canFill);
        add(this.resume, Page.MENU, () => ORANGE, () => this.show(false), always);
        add(this.quit, Page.MENU, () => CORAL, () => this.home(), always);
        add(this.bind, Page.MENU, () => (this.binding ? CORAL : PLUM), () => { this.binding = !this.binding; this.denied = 0; }, always);
        for (const b of this.buttons) {
            const { node } = b.label, off = () => { if (this.hover === b) this.point(null); };
            node.on(Node.EventType.MOUSE_ENTER, () => this.point(b));
            node.on(Node.EventType.MOUSE_LEAVE, off);
            node.on(Node.EventType.TOUCH_START, () => { if (platform.touch) this.point(b); }); // 手指沒有「滑過」，按住時才變亮
            node.on(Node.EventType.TOUCH_CANCEL, off);
            node.on(Node.EventType.TOUCH_END, () => { if (platform.touch) off(); this.press(b); });
        }
        this.codeBox.node.on(EditBox.EventType.TEXT_CHANGED, () => { this.codeBox.string = readCode(this.codeBox.string.split(/room=/i).pop()!); }); // 直接貼整條邀請連結也可以
        this.codeBox.node.on(EditBox.EventType.EDITING_RETURN, () => this.press(this.buttonOf(this.join)));
    }

    onEnable() {
        input.on(Input.EventType.KEY_DOWN, this.down, this);
        for (const type of ACTS) input.on(type, this.here, this);
        game.on(Game.EVENT_HIDE, this.hide, this);
        game.on(Game.EVENT_SHOW, this.wake, this);
    }

    onDisable() {
        this.music.stop();
        input.off(Input.EventType.KEY_DOWN, this.down, this);
        for (const type of ACTS) input.off(type, this.here, this);
        game.off(Game.EVENT_HIDE, this.hide, this);
        game.off(Game.EVENT_SHOW, this.wake, this);
    }

    private here() {
        this.link.here();
    }

    private hide() {
        this.music.hide(true);
        this.link.away(true);
    }

    private wake() {
        this.music.hide(false);
        this.link.away(false);
    }

    /** 離開房間或單機練習，回首頁。 */
    private home() {
        this.alone = false;
        this.done = null;
        this.link.leave();
        this.sync();
    }

    /** 單機走完之後從頭再玩一次。 */
    private replay() {
        const { practice } = this.match;
        this.done = null;
        practice.stop = 0;
        practice.start();
        this.sync();
    }

    /** 打開或收起遊戲中的選單。 */
    private show(open: boolean) {
        this.open = open;
        this.binding = false;
        this.sync();
    }

    private buttonOf(label: Label) {
        return this.buttons.find((b) => b.label === label)!;
    }

    private point(button: Button | null) {
        this.hover = button;
        platform.cursor(!!button);
    }

    private press(b: Button) {
        if (b.page === this.page && b.label.node.active && b.on()) b.act();
    }

    /** Enter 等於按下這一頁的主要按鈕；Esc 開關選單（滑鼠被鏡頭接管時，第一下 Esc 由瀏覽器拿去放開滑鼠）。 */
    private down(e: EventKeyboard) {
        if (this.binding) {
            if (e.keyCode === KeyCode.ESCAPE || platform.bindTurbo(e.keyCode)) this.binding = false;
            else this.denied = 1.6;
            return;
        }
        if (e.keyCode === KeyCode.ESCAPE && (this.page === Page.PLAY || this.page === Page.MENU)) this.show(this.page === Page.PLAY);
        else if (e.keyCode === KeyCode.ESCAPE && this.page === Page.SOLO) this.press(this.buttonOf(this.cancel));
        if (e.keyCode !== KeyCode.ENTER && e.keyCode !== KeyCode.NUM_ENTER) return;
        if (this.page === Page.HOME) this.press(this.buttonOf(this.codeBox.string.length === CODE ? this.join : this.create));
        else if (this.page === Page.ROOM) this.press(this.buttonOf(this.ready));
        else if (this.page === Page.DIALOG) this.press(this.buttonOf(this.main));
        else if (this.page === Page.SOLO) this.press(this.buttonOf(this.begin));
    }

    private enter(ask: (name: string) => Promise<boolean>) {
        const name = this.nameBox.string.trim();
        platform.name = name;
        ask(name);
    }

    private async share() {
        this.copied = await platform.copy(platform.invite(this.link.info!.code)) ? 2.5 : 0;
    }

    /** 斷線太久時由我決定要不要繼續等。 */
    private judging() {
        const { info, me, retrying } = this.link;
        return !!info?.asking && info.judge === me && !retrying;
    }

    /** 房主還要等什麼才能開始：朋友不夠、有人沒按準備或斷線；都好了是空字串。 */
    private waiting({ seats, host }: RoomInfo) {
        const others = seats.filter((s, i) => s && i !== host), slow = others.filter((s) => !s!.online || !s!.ready).length;
        return others.length + 1 < LEAST ? '等朋友加入' : slow ? `等 ${slow} 人準備` : '';
    }

    private pick(info: RoomInfo | null) {
        const play = this.open ? Page.MENU : Page.PLAY;
        if (!info) return this.alone ? this.done ? Page.DIALOG : play : this.setup ? Page.SOLO : Page.HOME;
        if (this.link.retrying) return Page.DIALOG;
        return info.phase === Phase.LOBBY ? Page.ROOM : info.phase === Phase.PLAYING ? play : Page.DIALOG;
    }

    // ---------- 更新 ----------

    /** 房間資料或連線狀態變了：換場、換頁、更新文字。 */
    private sync() {
        const { link, match } = this, { info, predictor, trouble } = link;
        if (predictor && match.session !== predictor) match.open(predictor, link.me);
        else if (!predictor && match.online) match.open(match.practice, -1);
        info?.seats.forEach((s, i) => { if (s) match.names[i] = s.name; }); // 離開的人還留著名字，才說得出是誰走了
        this.hud.link = info ? link : null;
        if (info) { this.alone = this.setup = false; this.done = null; }

        const page = this.pick(info);
        this.pages.forEach((p, i) => { p.active = i === page; });
        if (page !== this.page) { this.point(null); this.paint.node.setPosition(0, 0); }
        this.page = page;
        if (page === Page.ROOM && info) {
            this.waitingRoom ??= new WaitingRoom(this, this.pages[Page.ROOM]);
            this.waitingRoom.sync(info);
            match.stage.lineup = this.waitingRoom;
        } else if (match.stage.lineup) this.waitingRoom?.close();
        this.open &&= page === Page.MENU;
        this.hud.covered = page === Page.HOME || page === Page.ROOM || page === Page.SOLO;
        this.hud.idle = page === Page.DIALOG || page === Page.MENU;
        this.hud.asked = page === Page.MENU;
        match.setMenu(page !== Page.PLAY);
        if (page === Page.PLAY) platform.focusGame();

        setText(this.homeNote, link.joining ? '連線中……' : TROUBLE[trouble]);
        this.last = page === Page.HOME && !link.joining ? platform.lastSeat()?.key ?? null : null;
        this.back.node.active = !!this.last;
        this.trip.node.active = this.reached > 0; // 有上次的進度時，建房的按鈕讓一半給「繼續冒險」
        this.create.node.setPosition(this.reached ? -122 : 0, 50);
        this.create.getComponent(UITransform)!.setContentSize(this.reached ? 228 : 472, 58);
        if (this.reached) setText(this.trip, `繼續第 ${segmentOf({ route: 0, stop: this.reached }) + 1} 段`);
        this.homeNote.node.setPosition(0, this.back.node.active ? -246 : -184);
        if (this.last) setText(this.back, `回到房間 ${this.last.code}`);
        if (page === Page.ROOM && info) this.fill(info);
    }

    private fill(info: RoomInfo) {
        const { me } = this.link, host = info.host === me, count = info.seats.filter(Boolean).length;
        setText(this.roomCode, info.code);
        const place = placeOf(info.route, info.start);
        setText(this.area, areaName(place));
        setText(this.from, startName(place));
        setText(this.cruise, cruiseName(info.cruise));
        for (const label of [this.areaLess, this.areaMore, this.fromLess, this.fromMore, this.cruiseLess, this.cruiseMore]) label.node.active = host;
        const wait = host ? this.waiting(info) : '', ready = info.seats[me]?.ready;
        this.ready.color = wait ? CREAM : this.buttonInk;
        setText(this.ready, host ? wait || `開始（${count} 人）` : ready ? '取消準備' : '準備');
        const hint = count < LEAST ? '把房號或邀請連結傳給朋友，2 人就能出發'
            : host && !wait ? '全員到齊，出發吧！' : ready ? '等房主出發' : '左右拖曳自己的角色，轉一圈看看';
        setText(this.roomNote, info.gone ? `${info.gone} 離開了` : hint);
    }

    /** 對話框：斷線重連、等隊友回來、過關。文字含倒數，所以每一幀更新。 */
    private talk(info: RoomInfo | null) {
        const { link } = this;
        if (!info) { // 單機走完全程
            this.lay(true);
            this.tell('過關！', report(this.done!, this.match.practice.route).join('\n'), '從頭再玩一次', '回主畫面');
            return;
        }
        const clock = link.predictor?.clock, lost = info.seats.filter((s) => s && !s.online).map((s) => s!.name), out = lost.join('、') || '隊友', left = clock?.ready ? ` ${Math.max(0, Math.ceil((info.hold - clock.at(performance.now())) / 1000))} 秒` : '中', judging = this.judging(), over = info.phase === Phase.FINISHED && !link.retrying;
        const enough = info.seats.filter((s) => s?.online).length >= LEAST, host = info.host === link.me;
        const say = this.tell.bind(this);
        this.lay(over);
        if (link.retrying) say('連線中斷', '正在重新連線，座位會幫你保留……', '', '離開房間');
        else if (over) {
            const r = info.result!, again = info.seats.filter((s, i) => s?.ready && i !== link.me).map((s) => s!.name), wait = this.waiting(info);
            say('過關！', [...report(r, info.route), ...(again.length ? ['', `${again.join('、')} 想再來一次！`] : [])].join('\n'), host ? wait || '再來一次' : info.seats[link.me]?.ready ? '等房主開始……' : '再來一次', '離開房間');
        } else if (judging) say(`${out} 還沒回來`, '已經等了 30 秒，要繼續等嗎？', '繼續等', enough ? '不等了，先玩' : '讓他離開');
        else if (info.asking) say(`${out} 斷線了`, `等 ${info.seats[info.judge]?.name ?? '房主'} 決定要不要繼續等`, '', '離開房間');
        else say(`${out} 斷線了`, `遊戲先暫停，座位保留${left}${enough ? '\n先玩的話，他回來會跳到隊友頭上' : ''}`, enough && info.judge === link.me ? '不等了，先玩' : '', '離開房間');
    }

    /** 對話框的排法：過關的成績單比較高。 */
    private lay(over: boolean) {
        this.title.node.setPosition(0, over ? 222 : 138);
        this.text.node.setPosition(0, over ? 40 : 44);
        this.main.node.setPosition(0, over ? -156 : -78);
        this.side.node.setPosition(0, over ? -226 : -152);
    }

    private tell(title: string, text: string, main: string, side: string) {
        setText(this.title, title);
        setText(this.text, text);
        setText(this.main, main);
        setText(this.side, side);
        this.main.node.active = !!main;
    }

    /** 冒險進度：在完整路線上，全隊比出發的地方多走了一段就記下來，下次可以接著玩；走完全程就清掉。用練習項目跳過去的不算。單機走完時順便算成績。 */
    private follow() {
        const { match } = this, { rules, practice } = match, { info } = this.link, { shared, last, roster } = rules, from = info ? info.start : practice.stop;
        if (!roster.length || !(info ? info.phase === Phase.PLAYING || info.phase === Phase.FINISHED : this.alone && !practice.drilled)) return;
        const over = shared === last, stop = over ? 0 : STARTS.filter((k) => k <= shared).pop() ?? 0;
        if (rules.route === ROUTE && (over ? this.reached > 0 : stop > from && stop > this.reached)) {
            this.reached = stop;
            platform.trip = stop ? `${ROUTE.version}:${stop}` : '';
        }
        if (over && !info && !this.done) {
            this.done = tally(rules, match.names);
            this.sync();
        }
    }

    lateUpdate(dt: number) {
        this.link.tend(dt);
        this.follow();
        const { paint: g, page, link, hover } = this, { info } = link, t = this.getComponent(UITransform)!, chase = this.match.stage.chases[0];
        const won = page === Page.DIALOG && (!!this.done || info?.phase === Phase.FINISHED && !link.retrying);
        const driving = page === Page.PLAY || page === Page.MENU || (page === Page.DIALOG && !won && this.match.online);
        this.music.present(this.match.speaker, driving ? this.match.rules : null, won, driving && page !== Page.PLAY);
        g.clear();
        if (page === Page.PLAY) this.play(t.width, t.height);
        else if (page === Page.ROOM) this.waitingRoom!.paint(g, t);
        else paintCard(g, t.width, t.height, page === Page.MENU ? this.alone ? [0, -8, 760, 540] : [0, 98, 760, 330] : page === Page.DIALOG ? this.done || info?.phase === Phase.FINISHED && !link.retrying ? [0, -2, 740, 560] : [0, -8, 600, 400] : page === Page.SOLO ? [0, 6, 660, 580] : this.back.node.active ? [0, -58, 560, 470] : [0, -26, 560, 406]);
        if (page === Page.HOME) {
            // 平板的螢幕鍵盤會蓋住下半邊：打字時把整頁往上移。按鈕按到一半時不能動，不然手指放開就點不到
            const box = platform.touch ? [this.nameBox, this.codeBox].find((b) => b.isFocused()) : null, lift = box ? Math.max(0, t.height * 0.3 - box.node.position.y) : 0;
            if (!hover) for (const node of [this.pages[page], g.node]) node.setPosition(0, lift);
            this.expand.node.active = platform.canFill;
            const right = t.width / 2 - 82, top = t.height / 2 - 42, sound = right - (platform.canFill ? 136 : 0);
            this.expand.node.setPosition(right, top);
            this.hushes[0].node.setPosition(sound, top);
            this.tunes[0].node.setPosition(sound - 136, top);
            this.outside.node.active = platform.hosted;
            this.outside.node.setPosition(104 - t.width / 2, t.height / 2 - 42);
            setText(this.keys, platform.touch ? '左邊拖曳 踩球　右邊滑動 轉鏡頭　右下角 跳躍、煞車、超載、丟鉤子、敲頭與拉緊' : `WASD 踩球　Shift 煞車　${platform.turboName} 超載　空白鍵 跳躍／救人／拉緊　滑鼠左右鍵 按住丟鉤子／合體時按一下分開　滑鼠 轉鏡頭　Esc 放開滑鼠`);
        }
        if (page === Page.MENU) {
            for (const label of this.drills) label.node.active = this.alone;
            setText(this.menuNote, this.alone ? '下面挑一項，直接練習那個玩法' : '隊友還在開，遊戲不會停下來');
            setText(this.again, this.alone ? '回存點重來' : '提議回存點重來');
            setText(this.quit, this.alone ? '回主畫面' : '離開房間');
            this.denied = Math.max(0, this.denied - dt);
            this.bind.node.active = !platform.touch;
            this.quit.node.setPosition(platform.touch ? 0 : -164, -20);
            setText(this.bind, this.denied > 0 ? '這個鍵有別的用途' : this.binding ? '按下想用的鍵……' : `超載鍵　${platform.turboName}（按這裡更換）`);
        }
        for (const label of [this.expand, this.wide]) setText(label, platform.filled ? '離開全螢幕' : '全螢幕');
        for (const label of this.hushes) setText(label, this.match.speaker.muted ? '聲音：關' : '聲音：開');
        for (const label of this.tunes) setText(label, this.music.label);
        if (page === Page.HOME) for (const box of [this.nameBox, this.codeBox]) paintField(g, box.node, box.isFocused());
        if (page === Page.SOLO) this.plan();
        if (page === Page.DIALOG) this.talk(info);
        this.copied = Math.max(0, this.copied - dt);
        setText(this.copy, this.copied > 0 ? '已複製，貼給朋友吧！' : '複製邀請連結');
        for (const b of this.buttons) if (b.page === page && b.label.node.active) paintButton(g, b.label, b.color(), b === hover && b.on(), !b.on());
    }

    /** 單機練習的設定：幾個人、從哪一段出發、第二位玩家。 */
    private plan() {
        const { players, route, stop, botOn, cruise } = this.match.practice, place = placeOf(route, stop), { touch } = platform, own = touch || botOn ? 1 : 2;
        setText(this.men, `${players} 個人　${own === 1 ? '你' : '兩位玩家'}${players > own ? `＋${players - own} 位電腦隊友` : ''}`);
        setText(this.zone, areaName(place));
        setText(this.stop, startName(place));
        setText(this.glide, cruiseName(cruise));
        this.second.node.active = !touch;
        setText(this.second, `第二位玩家（同一個鍵盤）：${botOn ? '沒有' : '有'}`);
    }

    /** 遊戲中：選單按鈕，用手指玩時放右上角；隊友提議重來時多一個同意按鈕。 */
    private play(width: number, height: number) {
        const { match, hover } = this, { touch } = platform, chase = match.stage.chases[0], { carts } = match.rules;
        this.menu.node.active = touch || chase.mouseFree;
        this.menu.node.setPosition(width / 2 - 92, height / 2 - (touch ? 50 : 160));
        this.agree.node.active = touch && match.online && carts[match.me].retry <= 0 && carts.some((c) => c.retry > 0);
        this.agree.node.setPosition(0, height / 2 - 250);
        chase.hold = hover?.label === this.menu; // 滑鼠停在按鈕上時，點下去是開選單而不是接管滑鼠
    }
}
