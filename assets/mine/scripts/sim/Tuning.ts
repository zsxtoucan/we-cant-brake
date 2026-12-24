/** 規則每秒推進 60 步。伺服器與每台電腦用同一個步長，算出來的結果才會一樣。 */
export const RATE = 60, DT = 1 / RATE;

/**
 * 所有會影響勝負的數值。伺服器與每台電腦共用這一份，所以不放在場景的元件上；
 * 改了要重新建置網頁版並重開伺服器，兩邊才會一致。
 */
export const TUNE = {
    // ---------- 駕駛 ----------
    /** 最高驅動速度 m/s（12.9 約 46.4 km/h） */
    maxSpeed: 12.9,
    /** 加速度、反向施力的加速度 m/s² */
    acceleration: 16.8,
    reverseAcceleration: 18,
    /** 鬆手、煞車的減速度 m/s² */
    coastDeceleration: 5.6,
    brakeDeceleration: 17.5,
    /** 側滑收斂速度，越大越快抓地 */
    sideGrip: 2.65,
    /** 騰空時的操控比例 */
    airControl: 0.16,
    /** 起煞超過這個速度會進入翻車判定 m/s；紅區持續煞車超過 flipHold 秒就翻車 */
    flipSpeed: 11.35,
    flipHold: 0.15,
    /** 翻滾秒數與翻滾時的減速度 m/s² */
    flipTime: 0.77,
    flipDeceleration: 10.9,
    /** 沒有車時的跑步速度 m/s */
    footSpeed: 6.8,
    /** 重力 m/s²，與 demo 相同 */
    gravity: 20,
    /** 掉到這個高度以下就回存點 */
    killHeight: -9,
    /** 道路前進方向（弧度，0 = -Z）；雙人車大致面向這裡 */
    roadYaw: 0,

    // ---------- 前搖 ----------
    /**
     * 按下撥人或空白鍵到真的生效的秒數，這段時間先收拳、蹲低或丟出繩子。連線時剛好用來把消息送到對方電腦，兩邊才會同時看到打中。
     * 平常是 windup；房間裡有人延遲大時，伺服器會加長，最多到 windupMax
     */
    windup: 5 / RATE,
    windupMax: 9 / RATE,

    // ---------- 撥人、碰撞、合車 ----------
    /** 撥人最遠距離、左右寬度的一半 m */
    punchRange: 4.9,
    punchWidth: 2.35,
    punchCooldown: 1.1,
    /** 側向撥開的基本速度 m/s */
    punchForce: 7.4,
    /** 沿接觸方向的靠近速度超過這個值就彈開，低於就合車 m/s */
    crashSpeed: 4.3,
    /** 追撞時交換速度的比例 */
    crashImpulse: 0.93,
    /** 反向拉扯幾秒後彈開 */
    tugTime: 0.72,

    // ---------- 救援與搭便車 ----------
    /** 求救可以撐幾秒：掛在崖邊，或車解體後徒步 */
    hangTime: 4,
    /** 多近可以丟繩子拉人 m */
    rescueRange: 7,
    /** 開車拉人要幾秒；徒步時多一半 */
    pullTime: 0.9,
    /** 拉人時被往崖邊拖的加速度 m/s²；踩煞車或往反方向開可以抵住。設上限才不會一個人失誤就把隊友也拖下去 */
    pullDrag: 3,
    dragSpeed: 1.8,
    /** 多近可以抓上隊友的車 m */
    hitchRange: 3.4,
    /** 沒有車之後幾秒自動補車；離存點圈 ringRadius 公尺內可以直接領 */
    newCartTime: 15,
    ringRadius: 2.8,
    /** 起煞超過這個速度的翻車會解體 m/s */
    wreckSpeed: 12.3,
    /** 乘客蹬地助推加多少速度 m/s，可以暫時超過極速 */
    pushSpeed: 3.6,
    pushCooldown: 2.4,
};
