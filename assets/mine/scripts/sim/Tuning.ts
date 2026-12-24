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
    /** 比附近的路面低這麼多就回存點 */
    killHeight: -9,
    /** 下坡時滑行阻力變小、極速變高：坡度每 1（45 度）少幾 m/s²、多幾 m/s；超過極速的部分另外有風阻，每 m/s 多幾 m/s² */
    slopeRoll: 46,
    slopeSpeed: 26,
    airDrag: 1.2,
    /** 落後最前面的人超過幾公尺開始有追趕加速、幾公尺時加滿、最多快幾成 */
    chaseFrom: 15,
    chaseFull: 45,
    chaseBoost: 0.18,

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
    /** 被採礦機掃到時往旁邊、往前後、往上飛的速度 m/s */
    sweepSide: 8.5,
    sweepBack: 4,
    sweepUp: 6.5,
    /** 採礦機來回一次的秒數；踏板放開後再停幾秒 */
    sweepTime: 4.6,
    haltTime: 2.5,
    /** 踏板的半徑 m */
    plateRadius: 1.9,

    // ---------- 救援與搭便車 ----------
    /** 求救可以撐幾秒：掛在崖邊，或車解體後徒步 */
    hangTime: 4,
    /** 有護網的橋可以撐久一點，讓大家練習拉人 */
    netTime: 10,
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
    /** 助推最多讓車子比極速快這麼多 m/s；好幾個人一起推也一樣 */
    pushLimit: 5,
    /** 落後隊友超過這個距離、附近又沒有人，可以叫安全繩帶自己過去 m */
    callRange: 60,

    // ---------- 全員合作的機關 ----------
    /** 開進自己的工作位多近算到位 m；到位後自動停妥 */
    postRadius: 2.6,
    /** 按住多久鋼索才繃緊、放開多久才鬆掉 s */
    tenseTime: 0.35,
    looseTime: 0.7,
    /** 所有鋼索要一起繃緊多久、橋放下來要多久 s */
    winchHold: 2,
    winchDrop: 0.9,
    /** 全員停在渡台上多久就出發、滑到自己的位置要多久 s */
    boardTime: 0.8,
    settleTime: 1.2,
    /** 配重：推的加速度、阻力、平台晃動的力道（配重的範圍是 -1～1） */
    weightPush: 4.2,
    weightDrag: 3,
    weightDrift: 0.5,
    /** 亮框的中心、半寬；連敗 easeAfter 次之後放寬成 frameEasy */
    frameAt: 0.55,
    frameHalf: 0.2,
    frameEasy: 0.34,
    easeAfter: 3,
    /** 進了新的亮框要穩住多久才繼續開、失衡多久會退回去、換邊前幾秒預告 */
    steadyTime: 1,
    slideTime: 3,
    warnTime: 2,
};
