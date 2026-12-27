/** 規則每秒推進 60 步。伺服器與每台電腦用同一個步長，算出來的結果才會一樣。 */
export const RATE = 60, DT = 1 / RATE;

/**
 * 所有會影響勝負的數值。伺服器與每台電腦共用這一份，所以不放在場景的元件上；
 * 改了要重新建置網頁版並重開伺服器，兩邊才會一致。
 */
export const TUNE = {
    // ---------- 駕駛 ----------
    /** 自己一個人在平地上能開到的極速 m/s（16.7 約 60 km/h）。下坡、尾流、追趕、加速地板都會再往上加，所以每台車的速度一直在變 */
    maxSpeed: 16.7,
    /** 加速度、反向施力的加速度 m/s² */
    acceleration: 16.8,
    /** 順著路往前踩到底時，再多給的加速度 m/s²：一踩就衝出去，不到一秒就快到極速。越接近當下的極速給得越少；機關的工作區裡沒有 */
    dash: 14,
    reverseAcceleration: 18,
    /** 開到極速的幾成之前都是全力加速；之後力氣越來越小，到極速時只剩幾成。撞到、急煞、急轉之後要再衝回來 */
    quick: 0.6,
    lastGas: 0.08,
    /** 鬆手時慢慢滑行的減速度 m/s²；超過極速的部分（尾流、超載、下坡剩下的）用 overDeceleration 掉回極速，踩不踩油門都一樣 */
    coastDeceleration: 3.2,
    overDeceleration: 5.6,
    /** 煞車剛踩下的 tapTime 秒內抓得住，之後輪子鎖死、變成拖滑 m/s²。點放煞車比一直踩著短得多 */
    tapTime: 0.2,
    tapBrake: 11.5,
    slideBrake: 6.8,
    /** 側滑收斂速度，越大越快抓地 */
    sideGrip: 2.65,
    /** 方向盤：車頭每秒最多轉幾弧度；踩著油門時，車速 m/s 到 wheelEasy 才轉得到最快，剛起步剩 wheelStart 成；車子跟上車頭的快慢；車頭最多超前幾弧度，再多就甩不動了。
     *  按下去多靈敏：側向抓地力是 cornering 的幾倍；高速時車頭可以比車身多轉幾倍；車頭多快轉到這個速度 */
    wheelTurn: 2.4,
    wheelEasy: 3,
    wheelStart: 0.45,
    wheelGrip: 9,
    wheelSlip: 0.9,
    wheelForce: 1.15,
    wheelLead: 1.25,
    wheelQuick: 20,
    /** 合車時車身轉向前進方向的快慢 */
    twinYaw: 9,
    /** 倒車最快幾 m/s */
    backSpeed: 8,
    /** 沒有打方向時車頭自己慢慢擺正：偏離路的方向 guideWide 弧度以內，每秒擺回幾成；被撞歪、被繩子拉著走時，車頭轉向真正前進方向的快慢（踩著油門、滑行） */
    guide: 0.8,
    guideWide: 0.45,
    wheelTrail: 1.2,
    wheelRoll: 5,
    /** 輪子最多能給多少側向力 m/s²。全速時轉不進急彎、閃不過連續的路障，要先減速；越慢轉得越小 */
    cornering: 14.5,
    /** 高速轉向最多磨掉多少速度 m/s²：斜斜往前轉時只有 steerLoss，方向打得越偏越多，快要往回拉時和拖滑的煞車一樣。真的要減速只能踩煞車。
     *  車速 m/s 低於 nimble 時照樣聽話，想往哪邊就往哪邊；到 heavy 就完全是這種煞不住的手感 */
    steerLoss: 2,
    nimble: 5.5,
    heavy: 8.5,
    /** 騰空時的操控比例 */
    airControl: 0.16,
    /** 側翻要三件事同時發生：車速超過 flipSpeed m/s、轉向的側向加速度超過 flipTurn m/s²（取 turnSmooth 秒的平均）、煞車踩著超過 tapTime 秒。
     *  每秒累積 1，累積到 flipWarn 內側輪抬起來、flipRisk 翻過去；少了任何一件就每秒退 flipEase */
    flipSpeed: 14.3,
    flipTurn: 7,
    turnSmooth: 0.1,
    flipWarn: 0.1,
    flipRisk: 0.35,
    flipEase: 2,
    /** 煞車時轉向的反應快慢 */
    brakeTurn: 6,
    /** 翻滾秒數與翻滾時的減速度 m/s² */
    flipTime: 0.77,
    flipDeceleration: 10.9,
    /** 沒有車時的跑步速度 m/s */
    footSpeed: 6.8,
    /** 重力 m/s²，與 demo 相同 */
    gravity: 20,
    /** 踩球跳躍的垂直初速 m/s。空白鍵一直按著，平路約跳高 2 m、滯空 0.9 秒，加上翻得上去的 0.6 m，2.6 m 以內的落差都上得去 */
    jumpSpeed: 9,
    /** 按下空白鍵先蹲幾秒才離地：很短，但夠讓隊友的電腦同時看到你起跳 */
    jumpWind: 3 / RATE,
    /** 上升途中放開空白鍵，重力變成幾倍：輕點一下只跳約 1 m */
    jumpCut: 2.4,
    /** 起跳之後最多幾秒算是在跳（搆得到台階的邊就翻上去）；著地之後幾秒才能再跳 */
    jumpCooldown: 1.4,
    jumpRest: 0.2,
    /** 掉到比附近的路面低這麼多還沒有人處理，就由安全繩帶回來 */
    killHeight: -24,
    /** 下坡時滑行阻力變小、極速變高：坡度每 1（45 度）少幾 m/s²、多幾 m/s；超過極速的部分另外有風阻，每 m/s 多幾 m/s² */
    slopeRoll: 46,
    slopeSpeed: 30,
    airDrag: 1.2,
    /** 落後最前面的人超過幾公尺開始有追趕加速、幾公尺時加滿、最多快幾成 */
    chaseFrom: 8,
    chaseFull: 45,
    chaseBoost: 0.2,
    /** 尾流：前面幾公尺內、左右差不到幾公尺有車在跑就會被吸過去；幾秒吸滿、離開後幾秒消失、吸滿時極速快幾成 */
    draftNear: 2.4,
    draftFar: 15,
    draftSide: 4.2,
    draftTime: 0.5,
    draftFade: 0.9,
    draftBoost: 0.34,
    /** 超載（按住 E）：極速快幾成、轉向剩幾成；連續幾秒會滿熱、放開後幾秒完全散熱 */
    turboBoost: 0.46,
    turboTurn: 0.6,
    heatTime: 2,
    coolTime: 2.6,
    /** 滿熱：先暴衝幾秒、極速快幾成，再幾秒沒有動力；還是可以煞車和轉向 */
    surgeTime: 0.5,
    surgeBoost: 0.68,
    stallTime: 1,
    /** 追趕、尾流、超載、下坡全部加起來，靠自己的動力最快也只能到這裡 m/s（29.2 約 105 km/h）；被撞飛、彈射不受限 */
    powerLimit: 29.2,
    /** 擦著護欄、岩壁跑會磨掉速度：撞進去的速度有幾成會變成煞車 */
    scrape: 0.45,
    /** 正面撞上路障超過這個速度會被彈回來、彈回幾成；快到 smashSpeed 整台車就解體 m/s */
    bonkSpeed: 6,
    bonkBack: 0.42,
    smashSpeed: 13,

    // ---------- 前搖 ----------
    /**
     * 按下左右鍵或空白鍵到真的生效的秒數，這段時間鉤子先飛出去、人先舉手或蹲低。連線時剛好用來把消息送到對方電腦，兩邊才會同時看到鉤到。
     * 平常是 windup；房間裡有人延遲大時，伺服器會加長，最多到 windupMax
     */
    windup: 5 / RATE,
    windupMax: 9 / RATE,

    // ---------- 連接繩 ----------
    /** 丟得到多遠（自己的車頭到隊友的車尾）m、鉤子飛多快 m/s；放開、撲空、被解開或拉斷之後，左右鍵一起休息幾秒 */
    throwRange: 12,
    throwSpeed: 90,
    throwRest: 1,
    /** 以鏡頭的方向為準：每個鍵最想鉤偏多少弧度的人、最多偏到多少；正前方左右各幾公尺以內，兩個鍵都鉤得到 */
    throwAim: 0.3,
    throwWide: 1.3,
    throwDead: 1,
    /** 繩子幾公尺以內是鬆的，兩台車各開各的；到 lineTight 開始繃緊，到 lineLimit 是極限，連續超過 lineTime 秒才會斷，中間縮回來就重新計時 */
    lineLength: 5,
    lineTight: 10,
    lineLimit: 14,
    lineTime: 1.5,
    /** 拉長每公尺多用力、兩頭互相遠離時每 m/s 多用力（靠近時少用力，繩子才不會一直彈）、一條繩子最多多用力、同一台車被好幾條繩子拉時合起來最多 m/s² */
    linePull: 2.2,
    lineDamp: 1.5,
    lineMost: 20,
    lineSum: 24,
    /** 拉斷時兩頭往外彈多快 m/s；同一台車最多幾個人鉤著 */
    lineSnap: 2,
    lineMany: 2,
    /** 雙鑼的拉環：離拉環多遠才算拉緊 m；兩邊要一起拉緊幾秒 */
    ringTaut: 8,
    ringTime: 0.35,

    // ---------- 橋下開閘 ----------
    /** 吊著下井的繩子多長 m；拉桿、護網在井口下面幾公尺；拉桿上下多少以內搆得到、手往旁邊伸得到多遠 */
    wellRope: 12,
    wellDepth: 5.5,
    wellNet: 9.5,
    wellBand: 1,
    wellReach: 0.7,
    /** 左右擺時按著方向鍵的力道 m/s²、每秒消掉多少擺動 */
    wellPush: 3.6,
    wellDamp: 0.3,
    /** 橋上的人被拖向井口的力道 m/s²；往外拉、往下放最快 m/s */
    wellLoad: 6,
    wellHoist: 2.6,
    wellLower: 2.4,
    /** 掉進護網的人，回到井口前面幾公尺 */
    wellBack: 17,

    // ---------- 碰撞、合車 ----------
    /** 沿接觸方向的靠近速度 m/s：超過 crashSpeed 就撞飛；不到 scrapeSpeed 只是擦到，滑開就好；在兩者之間，或迎頭互撞，才會合車 */
    crashSpeed: 4.3,
    scrapeSpeed: 2,
    /** 擦到之後以多快的速度互相離開 m/s */
    scrapePush: 0.9,
    /** 撞飛時交換速度的比例；被撞的那一邊再乘上 crashThrow，會比撞人的更快飛出去，兩側沒有護欄的地方很容易就飛下去 */
    crashImpulse: 0.93,
    crashThrow: 1.4,
    /** 反向拉扯幾秒後彈開；兩個人的方向鍵各往外推超過幾成就算在拉，所以邊踩油門邊往外拉也算 */
    tugTime: 0.72,
    tugWish: 0.5,
    /** 沒有人動手的話，合車幾秒後自動鬆開；平順鬆開時每台往外輕推多快 m/s、多遠之內要有路才推 m；之後幾秒內同一對車不會又黏上 */
    holdTime: 2.5,
    partPush: 3,
    partRoom: 1.7,
    partRest: 1.25,
    /** 被採礦機掃到時往旁邊、往前後、往上飛的速度 m/s */
    sweepSide: 8.5,
    sweepBack: 4,
    sweepUp: 6.5,
    /** 採礦機來回一次的秒數；踏板放開後再停幾秒 */
    sweepTime: 4.6,
    haltTime: 2.5,
    /** 踏板的半徑 m */
    plateRadius: 1.9,

    // ---------- 自動滑行 ----------
    /** 放開油門時維持的速度、踩著煞車或往回拉時最低的速度 m/s；太慢時沿著路慢慢推多大力、太快時慢慢降多快 m/s² */
    cruiseSpeed: 8,
    cruiseLeast: 5,
    cruisePush: 3,
    cruiseEase: 2.4,
    /** 撞牆、翻車、騰空、熄火之後，恢復控制幾秒後才繼續推；開不動超過幾秒算卡住，讓人倒車 */
    cruiseRest: 1.5,
    cruiseJam: 0.6,

    // ---------- 冰面、加速地板、定時的危險 ----------
    /** 全冰的路面上，油門、側向抓地、煞車、鬆手滑行各剩幾成 */
    iceGas: 0.62,
    iceGrip: 0.3,
    iceBrake: 0.5,
    iceCoast: 0.22,
    /** 加速地板每秒加多少 m/s */
    boostPush: 34,
    /** 岩漿、壓碎機這類危險發作前幾秒開始預告 */
    blastWarn: 1.1,
    /** 被打中時往上、往回、往旁邊飛的速度 m/s */
    blastUp: 8,
    blastBack: 5.5,
    blastSide: 4,
    /** 天秤橋：大家都停在最邊邊時歪多少（弧度）、多快跟上 */
    leanMost: 0.3,
    leanRate: 1.4,

    // ---------- 救援與搭便車 ----------
    /** 沒有繩子連著的人掉下去，往下掉幾秒之後才由安全繩送到隊友頭上；這段時間大家都看得到他掉下去 */
    plungeTime: 0.85,
    /** 求救可以撐幾秒：被繩子拉住掛在崖邊，或車解體後徒步 */
    hangTime: 4,
    /** 有護網的橋可以撐久一點，讓大家練習拉人；時間到了網子把車彈回路上。沒有人能來拉的時候只等幾秒 */
    netTime: 10,
    netBack: 1.8,
    /** 多近可以丟繩子拉人 m */
    rescueRange: 7,
    /** 開車拉人要幾秒；徒步時多一半 */
    pullTime: 0.9,
    /** 拉人時被往崖邊拖的加速度 m/s²；踩煞車或往反方向開可以抵住。設上限才不會一個人失誤就把隊友也拖下去 */
    pullDrag: 3,
    dragSpeed: 1.8,
    /** 多近可以抓上隊友的車 m */
    hitchRange: 3.4,
    /** 沒有車的人走到存點圈、維修站幾公尺內，可以直接領新車 */
    ringRadius: 2.8,
    /** 翻過去的那一刻超過這個速度就會解體 m/s */
    wreckSpeed: 17.4,
    /** 頭上的人蹬腿助推加多少速度 m/s，可以暫時超過極速；好幾個人一起推時各出一份，加起來一樣 */
    pushSpeed: 3.6,
    pushCooldown: 2.4,
    /** 助推最多讓車子比極速快這麼多 m/s */
    pushLimit: 5,
    /** 駕駛煞車或滑行時，頭上的人往後仰幫忙減速多少 m/s² */
    leanBrake: 2.5,
    /** 落後隊友超過這個距離、附近又沒有人，可以叫安全繩帶自己過去 m */
    callRange: 60,

    // ---------- 頭頂復活 ----------
    /** 確認救不回來之後，幾秒回到自己的車（可以試 5、8、10）；其中最後幾秒是空車追上來、最後幾秒是人跳進去。徒步的人也是這麼久補一台 */
    reviveTime: 8,
    reviveShow: 2,
    reviveJump: 0.85,
    /** 好幾個人同時到期時，前後隔幾秒；剛落座的幾秒內不會被撞、被鉤，也不會被硬甩開 */
    reviveGap: 0.4,
    reviveSafe: 1.5,
    /** 空車停在車隊最後一台後面幾公尺（中心到中心） */
    trainGap: 4,
    /** 疊在頭上：最底下的人比駕駛的車高幾公尺、每往上一層再高幾公尺 */
    stackBase: 1.6,
    stackStep: 1.5,
    /** 頭上有幾個人時，側向抓地剩幾成；有人上下車時最慢幾秒變完。冰面上不再打折 */
    stackGrip: [1, 1, 0.97, 0.94, 0.9, 0.85],
    stackEase: 0.4,
    /** 敲頭、原地跳各要幾秒 */
    knockRest: 0.4,
    hopTime: 0.5,
    /** 被連續敲第幾下：腫包停留幾秒、再花幾秒慢慢消掉 */
    lumpStay: [2, 3, 4, 5, 6],
    lumpFade: [1, 1, 2, 2, 3],

    // ---------- 車鉤 ----------
    /** 繩子多長 m、拉長每公尺多用力、最多多用力 m/s²、拉長幾公尺就斷 */
    hookLength: 4.5,
    hookPull: 7,
    hookMost: 13,
    hookStretch: 3.4,
    /** 後面每多拖一台，車鉤就強幾成，一整列才帶得動；被拖著又沒踩油門的車，滾動的阻力只剩多少 m/s² */
    hookMore: 0.4,
    hookRoll: 0.6,
    /** 解開或斷掉之後幾秒內不能再鉤；繃緊時從後面解開會被往前帶多少 m/s */
    hookRest: 1.2,
    hookFling: 5,
    /** 把後車甩出去：往旁邊、往後的速度 m/s；之後幾秒內不能再甩 */
    flingSide: 7,
    flingBack: 3,
    flingRest: 3,

    // ---------- 地圖上的機關 ----------
    /** 減速滾輪：踩到沒亮燈的車道，會被拖慢到多少 m/s、每秒慢多少 */
    rollerSpeed: 6,
    rollerDrag: 26,
    /** 磁力合車區：幾公尺內的兩台車會互相吸 m、吸力 m/s²；開出這一區就自動分開 */
    magnetRange: 7,
    magnetPull: 11,
    /** 失控的巨型礦車：半寬、半長 m；追上的人被往前撞飛多快 m/s；踩著踏板時剩幾成速度 */
    giantWide: 3.4,
    giantLong: 2.8,
    giantPush: 15,
    giantSlow: 0.3,
    /** 崩落橋：全員到齊後倒數幾秒；有人被撞飛就暫停，他落地後至少還有 dashLand 秒；掉下去的人回到橋頭前幾公尺；連敗 easeAfter 次之後崩的速度剩幾成 */
    dashCount: 3,
    dashLand: 1.2,
    dashBack: 9,
    dashEase: 0.75,
    /** 雙人動力門：感應帶多長 m、通過要多快 m/s、第二個人要在幾秒內跟上 */
    duoLong: 1.5,
    duoSpeed: 9,
    duoTime: 2,
    /** 合力撞牆：多快才算一下 m/s；第一下之後幾秒內要湊滿人數，連敗之後放寬成幾秒 */
    ramSpeed: 5,
    ramTime: 6,
    ramEasy: 10,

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
    /** 接力機關：按住後幾秒通道全開、放手後幾秒全關；連敗之後關得比較慢 */
    passOpen: 0.7,
    passShut: 1.1,
    passEasy: 2.4,
    /** 共用安全繩：前後兩台車最遠多少 m、超過之後每公尺用多大的力拉、最多多大 m/s² */
    tieLength: 8.5,
    tiePull: 9,
    tieMost: 26,
    /** 隊友飛出去、繩子拉直的那一刻：他遠離的速度有幾成會變成我被扯過去的速度、最多多少 m/s。兩邊都有人時各分一半 */
    tieJolt: 0.35,
    tieJoltMost: 5,
    /** 接著被往橋邊拖的加速度 m/s²、速度上限 m/s；人越拉上來就越輕。拉上來要幾秒 */
    tieDrag: 6,
    tieSpeed: 3.5,
    tieTime: 1.2,
    /** 踩著煞車能抵消幾成 */
    tieBrake: 0.75,
    /** 試車道起點繩。柱子中心、鉤尖離柱心幾公尺、解扣線、繩長、最久勾住幾秒。 */
    startPost: 52,
    hookOffset: 2.2,
    startFree: 96,
    startLine: 5.2,
    snagTime: 0.85,
    /** 兩人短繩：前後兩台最遠多少 m；開進停車區幾秒後扣上；等不到隊友，幾秒後可以自己先走 */
    leashLength: 6.5,
    leashSettle: 0.3,
    leashWait: 8,
};

/** 畫面的速度感用的：haste 從慢慢開（5 m/s）到自己的極速是 0～1；rush 從極速再往上，到動力上限是 0～1。 */
export const haste = (speed: number) => Math.min(1, Math.max(0, (speed - 5) / (TUNE.maxSpeed - 5)));
export const rush = (speed: number) => Math.min(1, Math.max(0, (speed - TUNE.maxSpeed) / (TUNE.powerLimit - TUNE.maxSpeed)));
