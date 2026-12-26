import { game, KeyCode, native, sys } from 'cc';
import { HubSdk } from './net/HubSdk';
import type { RoomSdk, SeatKey } from './net/RoomLink';

const NAME = 'no-brakes.name', SEAT = 'no-brakes.seat', TURBO = 'no-brakes.turbo', TRIP = 'no-brakes.trip', MUTE = 'no-brakes.mute';
/** 超載可以換成的按鍵：沒有別的用途的英文字母，和這幾個標點 */
const MARKS: Record<number, string> = { [KeyCode.COMMA]: ',', [KeyCode.PERIOD]: '.', [KeyCode.SEMICOLON]: ';', [KeyCode.QUOTE]: "'" };
const keyName = (k: number) => MARKS[k] ?? (k >= KeyCode.KEY_A && k <= KeyCode.KEY_Z && 'WASDRHCQFZX'.indexOf(String.fromCharCode(k)) < 0 ? String.fromCharCode(k) : '');
/** 全螢幕在 Safari 還是舊名字 */
interface OldRoot { webkitRequestFullscreen?: () => void }
interface OldDocument { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void }

/** 放在水豚大廳時，大廳的 index.html 會寫好大廳首頁和房間服務的位置（tools/hub/sync.mjs 加的） */
const hub = sys.isBrowser ? document.querySelector<HTMLMetaElement>('meta[name=hub]') : null;
/** 編輯器預覽的連接埠；預覽時房間伺服器在另一個連接埠 */
const PREVIEW_PORT = '7456', LOCAL_SERVER = 'http://localhost:2567';

const query = (key: string) => (sys.isBrowser ? new URLSearchParams(location.search).get(key) ?? '' : '');

/** 瀏覽器可能關掉儲存功能；記不住沒關係，不能因此不能玩。 */
function store(pick: () => Storage, key: string, value?: string | null) {
    try {
        if (value === undefined) return pick().getItem(key) ?? '';
        if (value) pick().setItem(key, value);
        else pick().removeItem(key);
    } catch { /* 沒有儲存空間 */ }
    return '';
}
/** 留在這台電腦；關掉網頁再開還在 */
const device = (key: string, value?: string | null) => store(() => sys.localStorage, key, value);
/** 只屬於這個分頁；重新整理還在，關掉就沒了 */
const tab = (key: string, value?: string | null) => (sys.isBrowser ? store(() => sessionStorage, key, value) : '');

function parse(text: string): SeatKey | null {
    try {
        const key = JSON.parse(text);
        return typeof key.code === 'string' && typeof key.pass === 'string' ? key : null;
    } catch { return null; }
}

/** 現在是不是用手指操作。先看裝置猜一個，之後以玩家真的用了什麼為準：平板接上鍵盤滑鼠、筆電有觸控螢幕都能隨時換。 */
let touch = false;
if (sys.isBrowser) {
    touch = navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;
    // 這兩個通知都比引擎的觸控與按鍵事件早到，同一下操作就已經是正確的模式
    addEventListener('pointerdown', (e) => { touch = e.pointerType !== 'mouse'; }, true);
    addEventListener('keydown', (e) => { if (e.target === game.canvas) touch = false; }, true);
}

let turbo = Number(device(TURBO));
if (!keyName(turbo)) turbo = KeyCode.KEY_E;

/**
 * 平台介面：觸控與全螢幕、暱稱、按鍵、冒險進度與座位憑證的儲存、伺服器與大廳的位址、邀請連結、剪貼簿。
 * 規則與連線都不直接碰瀏覽器；之後做 Windows 與 Steam 版只需要改這個檔案。
 */
export const platform = {
    get touch() { return touch; },

    /** 這個瀏覽器能不能讓網頁全螢幕；iPhone 不行。 */
    get canFill() {
        if (!sys.isBrowser) return false;
        const root = document.documentElement as HTMLElement & OldRoot;
        return !!(root.requestFullscreen || root.webkitRequestFullscreen);
    },

    /** 玩家在系統裡設定了「減少動態效果」：鏡頭不做額外的推拉。 */
    get steady() {
        return sys.isBrowser && matchMedia('(prefers-reduced-motion: reduce)').matches;
    },

    get filled() {
        return sys.isBrowser && !!(document.fullscreenElement || (document as OldDocument).webkitFullscreenElement);
    },

    /** 進入或離開全螢幕。瀏覽器只接受玩家剛按下按鈕時的要求。 */
    async fill(on: boolean) {
        const root = document.documentElement as HTMLElement & OldRoot, page = document as Document & OldDocument;
        try {
            if (!on) await (page.exitFullscreen ? page.exitFullscreen() : page.webkitExitFullscreen?.());
            else {
                await (root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen?.());
                await (screen.orientation as unknown as { lock?(to: string): Promise<void> })?.lock?.('landscape'); // Android 平板順便固定成橫的，其他裝置會拒絕
            }
        } catch { /* 瀏覽器不允許就維持原樣 */ }
    },

    get name() { return device(NAME); },
    set name(value: string) { device(NAME, value); },

    /** 超載用哪一個鍵，以及它叫什麼。 */
    get turboKey(): KeyCode { return turbo; },
    get turboName() { return keyName(turbo); },
    /** 換超載鍵；這個鍵有別的用途時不換，回傳 false。 */
    bindTurbo(key: KeyCode) {
        if (!keyName(key)) return false;
        turbo = key;
        device(TURBO, `${key}`);
        return true;
    },

    /** 玩家關掉聲音；下次打開還是關著。 */
    get muted() { return !!device(MUTE); },
    set muted(on: boolean) { device(MUTE, on ? '1' : null); },

    /** 配樂 0 關、1 小、2 中、3 大，保留上次的選擇。 */
    get music() {
        const saved = device('no-brakes.music');
        return /^[0-3]$/.test(saved) ? Number(saved) : 2;
    },
    set music(level: number) { device('no-brakes.music', String(level)); },

    /** 網頁版和水豚大廳都用遊戲自己的相對網址。Creator 預覽改從本機房間伺服器讀。 */
    musicUrl(cue: string) {
        const path = 'music/' + cue + '.mp3';
        return sys.isBrowser && location.port === PREVIEW_PORT ? LOCAL_SERVER + '/' + path : path;
    },

    /** 冒險走到哪裡，下次可以接著玩；內容由 Lobby 決定。 */
    get trip() { return device(TRIP); },
    set trip(value: string) { device(TRIP, value); },

    /** 房間伺服器和遊戲在同一個網址；從編輯器預覽或用安裝版時連到本機。本機測試可以用 ?server= 指定別台。 */
    get server() {
        if (!sys.isBrowser) return LOCAL_SERVER;
        const { hostname, origin, port } = location;
        return (/^(localhost|127\.0\.0\.1)$/.test(hostname) && query('server') || (port === PREVIEW_PORT ? LOCAL_SERVER : origin)) + (hub?.dataset.rooms ?? '');
    },

    /** 連線用的套件：自己開的伺服器是 Colyseus，水豚大廳是一般的 WebSocket。 */
    get sdk(): RoomSdk {
        return hub ? HubSdk : (globalThis as unknown as { Colyseus: RoomSdk }).Colyseus;
    },

    /** 遊戲是不是放在水豚大廳裡。 */
    hosted: !!hub,

    goHub() {
        if (hub) location.href = hub.content;
    },

    /** 邀請連結裡的房號，沒有就是空字串 */
    invited: query('room'),
    /** 練習捷徑：直接選好這一站 */
    drill: ({ gong: '雙鑼開門', well: '橋下開閘' } as Record<string, string>)[query('practice')] ?? '',

    /** 給朋友的內容：網頁版是可以直接點開的連結，安裝版是房號。 */
    invite(code: string) {
        if (!sys.isBrowser) return code;
        const url = new URL(location.href);
        url.searchParams.set('room', code);
        return url.href;
    },

    /** 放進剪貼簿，回傳有沒有成功。 */
    async copy(text: string) {
        if (!sys.isBrowser) { native.copyTextToClipboard(text); return true; }
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch { // 不是 HTTPS 時（例如區域網路測試）瀏覽器不給用新的剪貼簿介面
            const box = document.createElement('textarea');
            box.value = text;
            document.body.append(box);
            box.select();
            const done = document.execCommand('copy');
            box.remove();
            return done;
        }
    },

    /** 別人猜不到的隨機字串。 */
    secret() {
        const bytes = new Uint8Array(16), { crypto } = globalThis;
        if (crypto?.getRandomValues) crypto.getRandomValues(bytes);
        else bytes.forEach((_, i) => { bytes[i] = Math.floor(Math.random() * 256); }); // 安裝版可能沒有加密用的亂數
        return Array.from(bytes, (b) => (b + 256).toString(16).slice(1)).join('');
    },

    /** 記住（或忘掉）目前的座位。 */
    keepSeat(key: SeatKey | null) {
        const text = key && JSON.stringify(key);
        tab(SEAT, text);
        device(SEAT, text);
    },

    /** 上次的座位。reload 是這個分頁剛重新整理，可以直接回去；否則只能問玩家，免得把還開著的另一個分頁擠掉。 */
    lastSeat() {
        const mine = parse(tab(SEAT)), key = mine ?? parse(device(SEAT)), entry = sys.isBrowser ? performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined : undefined;
        return key && { key, reload: !!mine && entry?.type === 'reload' };
    },

    /** 玩家要離開這個網頁時呼叫。 */
    onExit(work: () => void) {
        if (sys.isBrowser) addEventListener('pagehide', work);
    },

    /** 玩家每次按鍵、點或碰到畫面時呼叫，回傳取消的方法；瀏覽器這時才准網頁出聲。點在按鈕上時引擎不會通知別人，所以直接聽瀏覽器的。 */
    onGesture(work: () => void) {
        if (!sys.isBrowser) return () => {};
        const types = ['pointerdown', 'pointerup', 'touchend', 'keydown'];
        for (const type of types) addEventListener(type, work, true);
        return () => { for (const type of types) removeEventListener(type, work, true); };
    },

    /** 網路恢復時呼叫。 */
    onOnline(work: () => void) {
        if (sys.isBrowser) addEventListener('online', work);
    },

    /** 讓鍵盤操作回到遊戲畫面；剛在輸入框打過字時需要。 */
    focusGame() {
        if (sys.isBrowser) game.canvas!.focus();
    },

    cursor(hand: boolean) {
        if (sys.isBrowser) game.canvas!.style.cursor = hand ? 'pointer' : '';
    },
};
