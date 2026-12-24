/** 一步之內發生的事。規則不靠它，只給畫面播特效、顯示文字。 */
export enum Fx {
    /** a 揮拳：b 目標（沒有是 -1）、p 方向、q 朝向 */
    SWING,
    /** a 揮空／a 撥中 b：p 方向、q 側向速度 */
    MISS, HIT,
    /** a 已經合車，不能撥 */
    COUPLED,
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
    /** a 的車掉下去摔壞／安全繩把手滑的 a 送上 b 的車／安全繩把徒步的 a 送上 b 的車 */
    DROP, SLIP, ROPED,
    /** a 抓上 b 的車／a 讓 b 上車／a 跳車／a 幫 b 助推 */
    BOARD, SCOOP, JUMP, PUSH,
    /** a 翻車解體：q 起煞速度／a 站穩落地／a 領到新車：p 是不是在存點圈 */
    WRECK, LAND, SPARE,
    /** a 離崖邊太遠，拉不到 */
    FAR,
    /** 大家都沒有車了／全隊回存點：p 原因（RESET_*） */
    STRANDED, RESET,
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
