/** 一步之內發生的事。規則不靠它，只給畫面播特效、顯示文字。 */
export enum Fx {
    /** a 丟出連接繩：b 瞄準誰（沒有是 -1）、p 哪一邊、q 第幾個拉環（沒有是 0） */
    THROW,
    /** a 的鉤子撲空 */
    MISS,
    /** a 被磁力吸著合車，鬆不開／a 在機關的工作區，不能丟 */
    COUPLED, PEACE,
    /** a 從後面／從旁邊撞上 b：p 靠近速度、q 被撞的車的速度 */
    CRASH, SWIPE,
    /** b 的車撞到徒步的 a */
    BOWL,
    /** 合車：p 是不是迎頭、q 靠近速度／反向拉開 */
    JOIN, SNAP,
    /** a 掛在崖邊／a 丟繩拉住 b／繩子脫手 */
    HANG, GRAB, SLACK,
    /** a 拉起 b：q 剩幾秒／a 把沒有車的 b 撈上自己的車 */
    SAVED, FISHED,
    /** a 的車掉下去摔壞／安全繩把手滑的 a 送到 b 的頭上（-1 是送回崖上徒步）／徒步的、或原本那台車沒了的 a 換到 b 的頭上 */
    DROP, SLIP, ROPED,
    /** a 抓上 b 的車／a 讓 b 上車／a 跳車／a 幫 b 助推 */
    BOARD, SCOOP, JUMP, PUSH,
    /** a 翻車解體：b 彈到誰的頭上（-1 是飛出去徒步）、q 起煞速度／a 站穩落地／徒步的 a 領到新車：p 是不是在存點圈 */
    WRECK, LAND, SPARE,
    /** a 離崖邊太遠，拉不到 */
    FAR,
    /** 大家都沒有車了／全隊回存點：p 原因（RESET_*） */
    STRANDED, RESET,
    /** a 被採礦機掃飛：p 方向／a 踩踏板讓採礦機停下來／a 踩踏板升起護欄：p 第幾座橋 */
    SWEPT, HALT, RAILS,
    /** a 叫安全繩去搭 b 的車 */
    CALL,
    /** 鋼索全部繃緊／a 放手了／橋扣住：p 第幾道機關 */
    TIGHT, LOOSE, BRIDGE,
    /** 全員到齊，渡台出發／亮框換邊：p 新的方向／失衡退回去／靠岸：p 第幾道機關 */
    SAIL, SHIFT, SLIDE, DOCK,
    /** a 中途加入／a 離開 */
    ENTER, LEAVE,
    /** a 撞上彈射水晶／a 正面撞上路障：q 速度／a 被岩漿、壓碎機、冰柱這類定時的危險打中：p 哪一種（Harm） */
    SPRING, BONK, BLAST,
    /** 接力換手／全員通過：p 第幾道機關 */
    RELAY, CROSSED,
    /** 通道關上了，a 被送回去／a 走錯車道被壓飛：p 第幾排 */
    SHUT, WRONG,
    /** 全隊扣上安全繩／前面的路開始崩落：p 第幾段 */
    TIED, CRUMBLE,
    /** a 滿熱暴衝 */
    SURGE,
    /** a 鉤住前面的 b（-1 是拉環）：p 哪一邊／a 解開和 b 之間的繩子：p 用張力甩出去多少／繩子繃斷 */
    HOOK, UNHOOK, SNAPPED,
    /** a 撞開閘門：p 第幾組線路／a 撞裂牆：p 已經幾個人撞過、q 需要幾個人／牆垮了 */
    FLAP, CRACK, BREAK,
    /** 巨型礦車衝出來：p 第幾台／a 被它撞飛 */
    GIANT, ROLLED,
    /** 崩落橋前全員到齊，開始倒數：p 第幾段／a 跟著橋掉下去，送回橋頭 */
    READY, SUNK,
    /** 雙人動力門：a 先通過感應帶，等第二個人／a 跟上了，門打開：b 是先通過的人、p 第幾座 */
    FIRST, OPENED,
    /** 串著共用安全繩，a 掉下去的衝力把 b 扯過去：p 扯多快 m/s、q 踩煞車之後剩幾成 */
    YANK,
    /** a 敲了正下方 b 的頭：p 哪一隻手、q 腫到第幾階 */
    KNOCK,
    /** a 的空車追上來，跟在 b 後面（-1 是停在路邊）／a 跳進自己的車：b 落在誰後面（-1 是旁邊沒有人） */
    CLASP, REJOIN,
    /** a 把緊跟在後面的 b 甩出去：p 哪一邊／現在不能甩：p 為什麼（Refuse） */
    FLUNG, NOFLING,
    /** 開進停車區，最前面的 a 到最後面的 b 扣上短繩：p 一組幾個人、q 第幾段／過了終點，a 到 b 的短繩解開：p 是中間那一位加一，沒有是 0 */
    LEASH, FREED,
    /** 護網把 a 彈回路上，車還在 */
    NET,
    /** 雙人車平順分開，a 在左、b 在右：p 是哪一位按的，從 1 算起；時間到自己鬆開是 0 */
    PART,
    /** a 拉緊了 p 那一側的拉環，鑼響了；兩邊一起拉緊、門打開時 p 是 0，b 是另一位 */
    GONG,
    /** 橋下開閘：a 滑下井口，被 b 吊住／a 拉下拉桿，門打開（b 是吊著他的人） */
    CLASPED, LEVER,
    /** a 沒有繩子連著，掉進深谷：沒有人拉得到，等一下由安全繩送到隊友頭上 */
    PLUNGE,
}

export const RESET_ASKED = 0, RESET_PAIR = 1, RESET_FELL = 2, RESET_ALL = 3;

/** 同一下碰撞，一台電腦可能先當成撞開、另一台當成合車；同一次上車，可能一邊當抓上去、一邊當被載。這些都算同一件事。 */
const KIN = new Map([[Fx.CRASH, Fx.JOIN], [Fx.SWIPE, Fx.JOIN], [Fx.JOIN, Fx.JOIN], [Fx.SCOOP, Fx.BOARD], [Fx.BOARD, Fx.BOARD]]);

/** 代碼相同、時間又接近，就是同一件事。 */
export function idOf({ type, a, b }: GameEvent) {
    const kin = KIN.get(type);
    return kin === undefined ? `${type}:${a}:${b}` : `${kin}:${Math.min(a, b)}:${Math.max(a, b)}`;
}

export interface GameEvent {
    type: Fx;
    /** 主角與對象是第幾位玩家；沒有是 -1 */
    a: number; b: number;
    /** 撞擊特效的位置與力道 0～1；力道是負的代表沒有特效 */
    x: number; y: number; z: number; power: number;
    p: number; q: number;
}
