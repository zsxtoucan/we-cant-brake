import { Look, Rail } from './Course';
import { Arm, Builder, Mark, Pass } from './Layout';
import { TUNE } from './Tuning';

// 第 1、2 區。每一段都是 300 公尺；at 從這一段的開頭算起，d 是離中心線往右幾公尺。

const { NONE, SOFT, LOW } = Rail;

/** 試車道：照設計稿 v0.7 的 300 公尺，把滑行、煞車、集合、衝刺各練一次。1 公里試玩路線也從這裡開始。 */
export function testTrack(b: Builder) {
    b.segment('試車道');
    b.wall(0.4, 15);
    b.run(40);
    b.stop(16, '起點');
    b.run(60, { turn: 42, rise: -1.5, wide: 22 });
    b.pillar(TUNE.startPost, 0, 1.5);
    b.barrier(66, -13, -1);
    b.barrier(82, 1, 12);
    b.sign(92, -9, Mark.SLOW);
    b.run(14, { rise: -2, wide: 13 });
    b.net(110, 152);
    b.run(18, { turn: -84, rise: -2.5, right: NONE }); // 短下坡接急彎，外側沒有護欄、底下有網子
    b.run(18, { rise: -1.5 });
    b.barrier(140, -7, 0.5);
    b.run(40, { wide: 16 });
    b.sign(168, 0, Mark.MERGE);
    b.hurdle(164, -4.6, 4.6); // 第一道矮欄：跳過去，或從兩邊繞
    b.crumble(2, 8.4, 3, 34);
    b.bridge(60, 9);
    b.pile(208, 3, 1);
    b.pile(224, -3, 1);
    b.pile(238, 2.6, 1);
    b.solid();
    b.wide = 14;
    b.run(50, { wide: 24 });
    b.depot(262, 8);
    b.pile(272, -7, 3);
    b.close();
}

/** 1 廢棄礦場：點煞、慣性、路障、沒有護欄的木橋、採礦機。 */
export function oldMine(b: Builder) {
    b.area('廢棄礦場', 1);
    testTrack(b);
    b.roll = 1.6;

    b.segment('漏斗彎與慢車道');
    b.run(40, { rise: -2, wide: 20 });
    b.barrier(16, -11, 1);
    b.barrier(30, -1, 10.5);
    b.run(50, { rise: -5, wide: 19 });
    b.sweeper(52, 5.2, 0, undefined, { wide: 1.9, time: 3.8, look: Arm.BALL }); // 吊車擺錘
    b.pile(66, 6, 3);
    b.pile(74, -5);
    b.sign(66, -8, Mark.SLOW);
    b.sign(78, 8, Mark.RIGHT);
    // 內側快但越來越窄，兩邊都沒有護欄；外側是有軟護欄的慢車道，路上有路障
    b.lanes(20, { turn: -20, rise: -1.2 }, { from: [-9.5, -0.01], to: [-9.5, -2], right: NONE }, { from: [-0.01, 9.5], to: [2.5, 11], left: NONE });
    b.lanes(36, { turn: -50, rise: -1.8 }, { from: [-9.5, -2], to: [-9, -2.4], left: NONE, right: NONE }, { from: [2.5, 11], to: [2.5, 11], left: NONE });
    b.lanes(14, { turn: -14 }, { from: [-9, -2.4], to: [-10, 0.01], left: LOW, right: NONE }, { from: [2.5, 11], to: [-0.01, 10], left: NONE });
    b.pillar(112, 0.2, 0.9);
    b.pillar(124, 0.1, 1);
    b.pillar(137, 0.1, 0.9);
    b.pile(104, -7.6, 3);
    b.pile(121, -4, 1);
    b.pile(134, -7.4, 1);
    b.barrier(116, 2.5, 7.2);
    b.barrier(130, 6.4, 11);
    b.sign(152, -7, Mark.SLOW);
    b.wide = 20;
    b.run(16, { wide: 11 });
    b.rails(LOW);
    b.run(18, { turn: 82, rise: -1 }); // 兩個急彎，全速轉不過來
    b.run(16);
    b.run(17, { turn: -84, rise: -1, right: NONE });
    b.run(33, { wide: 22 });
    b.barrier(232, -11, 0);
    b.barrier(247, 0, 11);
    b.rails(SOFT);
    b.run(40, { wide: 24 });
    b.pillar(262, 0, 1.4);
    b.close();

    b.segment('短木橋');
    b.quiet(-100, 20); // 練習場擺在這裡和前一段的尾巴
    b.quiet(80, 138);
    b.run(30, { wide: 20 });
    b.pile(14, 4);
    b.pile(22, -4, 3);
    b.sign(24, 8, Mark.SLOW);
    b.run(15, { wide: 8 });
    b.bridge(14, 7.4, { turn: 16 });
    b.bridge(14, 7.4, { turn: -16 });
    b.pile(60, -2.4, 1);
    b.run(12, { wide: 19 });
    b.run(35, { turn: 35 });
    b.barrier(98, -9.5, 1.5);
    b.sign(106, -6, Mark.RIGHT);
    b.lanes(10, {}, { from: [2.6, 9.5], to: [2.6, 9.5], look: Look.BRIDGE, left: NONE, right: LOW }); // 左半邊斷掉，右邊是安全橋
    b.run(40, { turn: -20 });
    b.barrier(142, 0.5, 9.5); // 出了右邊的橋馬上要往左，再往右
    b.barrier(156, -9.5, 0);
    b.sign(166, -8, Mark.SLOW);
    b.run(15, { wide: 8 });
    b.bridge(30, 7.4, { sway: 0.08 });
    b.run(15, { wide: 20 });
    b.run(22, { turn: -30 });
    b.steps(2, 14, 1.2, { slope: 6, wide: 22 }); // 第一次要跳上去的台階，右邊有斜坡
    b.depot(266, 7);
    b.run(20, { wide: 24 });
    b.close();

    b.segment('斷橋雙絞盤');
    b.rails(LOW);
    b.run(30, { wide: 16 });
    b.barrier(18, -9, 1);
    b.steps(4, 10, -1, { left: NONE, right: NONE, wide: 13 }); // 一階一階飛下去
    b.pile(36, 3.5);
    b.pile(48, -3, 3);
    b.pile(60, 2.4);
    b.run(30, { wide: 12 });
    b.sign(84, -5, Mark.SLOW);
    b.run(24, { turn: -80, right: NONE });
    b.pile(112, -3.6);
    b.run(16);
    b.barrier(133, 0.3, 6);
    b.run(24, { turn: 45, left: NONE });
    b.pile(152, 3.4);
    b.sign(158, -5, Mark.SLOW);
    b.rails(SOFT);
    b.run(56, { rise: -5 }); // 下坡三道路障
    b.slalom(178, 3, 15, 6, 4.8);
    b.run(10, { wide: 26 });
    b.stop(236);
    b.winch('雙絞盤開橋', 34, 16, 9);
    b.wide = 22;
    b.run(20);
    b.close();

    b.segment('採礦機');
    b.rails(LOW);
    b.run(40, { turn: 30, wide: 26 });
    b.pile(20, 6);
    b.depot(30, -9);
    b.sign(42, -8, Mark.SLOW);
    b.run(14, { wide: 17 });
    b.run(116);
    const near = b.group(), far = b.group();
    for (const [i, at] of [62, 76, 90].entries()) b.sweeper(at, 5, i * 0.31, near, { wide: 2.9 });
    b.plate(102, 5.4, near);
    for (const [i, at] of [116, 130, 144].entries()) b.sweeper(at, 5, i * 0.38, far, { wide: 2.9, time: 3.9 });
    b.plate(156, -5.4, far);
    b.sign(166, 6, Mark.LEFT);
    b.lanes(16, { turn: 8 }, { from: [-8.5, -0.01], to: [-11, -3], right: NONE }, { from: [-0.01, 8.5], to: [1, 9], left: NONE });
    b.lanes(24, { turn: 12 }, { from: [-11, -3], to: [-11, -3], right: NONE }, { from: [1, 9], to: [1, 9], left: NONE });
    b.lanes(10, { turn: 5 }, { from: [-11, -3], to: [-10, 0.01], right: NONE }, { from: [1, 9], to: [-0.01, 10], left: NONE });
    b.pillar(192, -1, 1);
    b.pillar(204, -1, 1.1);
    b.barrier(188, 1, 5.2);
    b.barrier(201, 4.9, 9);
    b.pile(198, -8.6);
    b.wide = 20;
    b.run(20, { wide: 13 });
    b.run(24, { turn: -70 });
    b.pile(252, -3.8);
    b.barrier(268, -2, 8);
    b.run(16, { wide: 24 });
    b.run(20);
    b.close();

    b.segment('岩柱分岔');
    b.run(30, { wide: 22, hill: 0 });
    b.pile(14, -3, 3);
    b.sign(24, 0, Mark.MERGE);
    b.lanes(20, {}, { from: [-11, -0.01], to: [-15, -6], right: NONE }, { from: [-0.01, 11], to: [6, 15], left: NONE });
    b.lanes(50, { turn: 28 }, { from: [-15, -6], to: [-15, -6] }, { from: [6, 15], to: [6, 15] });
    b.lanes(20, { turn: -12 }, { from: [-15, -6], to: [-15, -6] }, { from: [6, 15], to: [6, 15] });
    // 左邊有跳台，要夠快；右邊的路障要左右閃，要夠慢
    b.lanes(7, { turn: -4 }, { from: [-15, -6], to: [-15, -6], h1: 1.5, look: Look.RAMP }, { from: [6, 15], to: [6, 15] });
    b.lanes(4.5, { turn: -3 }, { from: [6, 15], to: [6, 15] });
    b.lanes(18.5, { turn: -9 }, { from: [-15, -6], to: [-15, -6], h0: 0.4 }, { from: [6, 15], to: [6, 15] });
    b.lanes(50, { rise: -3 }, { from: [-15, -6], to: [-15, -6] }, { from: [6, 15], to: [6, 15] });
    b.sign(108, -14, Mark.JUMP);
    b.pile(72, -12.5, 3);
    b.pile(92, -8);
    for (const [i, at] of [68, 81, 94, 107, 120, 133].entries()) if (i % 2) b.barrier(at, 6, 11.2); else b.barrier(at, 9.8, 15);
    b.barrier(166, -15, -9.8);
    b.barrier(180, -11.2, -6);
    b.barrier(170, 6, 11.2);
    b.barrier(184, 9.8, 15);
    for (let at = 58; at < 200; at += 12) b.pillar(at, Math.sin(at) * 1.5, 2.2);
    b.sign(196, -7, Mark.MERGE);
    b.sign(196, 7, Mark.MERGE);
    b.lanes(30, {}, { from: [-15, -6], to: [-7, 0.01], right: NONE }, { from: [6, 15], to: [-0.01, 7], left: NONE });
    b.wide = 14;
    b.run(40, { wide: 20 });
    b.barrier(238, -8, 0.6);
    b.barrier(252, -0.6, 9);
    b.pillar(266, 0, 1.4);
    b.run(30, { wide: 24 });
    b.close();
}

/** 兩側低一階是緩衝帶，滑下去還能開回來；right 是 false 就只有左邊有。 */
function tilting(b: Builder, len: number, wide: number, rise: number, sway: number, both: boolean) {
    const inner = wide / 2, deck = { from: [-inner, inner] as [number, number], to: [-inner, inner] as [number, number], look: Look.BRIDGE, left: NONE, right: NONE };
    const left = { h0: -1.6, left: SOFT, right: NONE }, right = { h0: -1.6, left: NONE, right: SOFT };
    b.lanes(len - 12, { rise: rise * (len - 12) / len }, { ...deck, sway }, { from: [-inner - 7, -inner - 0.6], to: [-inner - 7, -inner - 0.6], h1: -1.6, ...left }, ...both ? [{ from: [inner + 0.6, inner + 7] as [number, number], to: [inner + 0.6, inner + 7] as [number, number], h1: -1.6, ...right }] : []);
    b.lanes(12, { rise: rise * 12 / len }, deck, { from: [-inner - 7, -inner], to: [-inner - 5, -inner], ...left, look: Look.RAMP }, ...both ? [{ from: [inner, inner + 7] as [number, number], to: [inner, inner + 5] as [number, number], ...right, look: Look.RAMP }] : []);
}

/** 2 水晶礦洞：會把車彈開的水晶、加速地板、搖晃的橋、渡台。 */
export function crystalCave(b: Builder) {
    b.area('水晶礦洞', 2);
    b.roll = 1.8;

    b.segment('搖晃配重橋');
    b.run(40, { turn: -25, wide: 20 });
    b.springs(8, [16, -5], [16, 5], [27, 0]);
    b.sign(34, 8, Mark.SLOW);
    b.pile(56, -2.2, 1);
    b.pile(72, 2.2, 1);
    tilting(b, 50, 9, 2, 0.08, true);
    b.run(40, { turn: 30 });
    b.springs(9, [98, -6.5], [98, 0], [98, 6.5], [109, -3.3], [109, 3.3], [120, -6.5], [120, 0], [120, 6.5]);
    tilting(b, 60, 8, 3, 0.1, false);
    b.steps(2, 20, 1.2, { turn: -20, slope: 6, side: -1 });
    b.pile(150, 1.9, 1);
    b.pile(168, -1.9, 1);
    b.springs(9, [204, -8], [222, -5.4]); // 斜坡上有水晶：想省事就跳上去
    b.barrier(244, -1, 11);
    b.depot(238, -8);
    b.run(40, { wide: 24 });
    b.run(30);
    b.close();

    b.segment('配重渡台');
    b.run(50, { rise: -3, wide: 17 });
    b.springs(9, [20, -4], [20, 4], [32, 0]);
    b.sign(40, -7, Mark.SLOW);
    b.bridge(40, 8, { sway: 0.07 });
    b.springs(6, [62, -3], [78, 3]);
    b.wide = 18;
    b.run(30, { turn: 40, wide: 22 });
    b.barrier(106, -10, 1);
    b.barrier(120, 0, 11);
    b.run(40, { turn: -20 });
    b.pile(136, -4, 3);
    b.rails(SOFT);
    b.stop(168);
    b.wide = 24;
    b.ferry('配重渡台', 36, 14, 14, 36, [{ share: 1 / 3, time: 4 }, { share: 1 / 3, time: 4 }, { share: 1 / 3, time: 4 }]);
    b.wide = 14;
    b.run(40, { wide: 22 });
    b.close();

    b.segment('加速地板與缺口');
    b.rails(LOW);
    b.run(30, { wide: 18 });
    b.sign(20, -8, Mark.SLOW);
    b.run(56, { rise: -7, wide: 14 });
    b.boost(40, 12, -6, 0, 18);
    b.boost(66, 12, 0, 6.5, 18);
    b.pile(60, -3, 3);
    b.springs(9, [78, -4]);
    b.run(30, { turn: -55, rise: -1 });
    b.pile(101, -4.4);
    b.run(16);
    b.barrier(120, -7, 0.4);
    b.springs(8, [130, 3.4]);
    b.run(26, { turn: 50, rise: -1, left: NONE, wide: 18 });
    b.boost(152, 12, -8, 2, 17);
    b.sign(150, -8, Mark.JUMP);
    b.sign(150, 9, Mark.RIGHT);
    b.run(12);
    // 左邊要有速度才跳得過去，右邊是窄橋，也是拉人的好位置
    b.lanes(8, {}, { from: [-9, 3], to: [-9, 3], h1: 1.6, look: Look.RAMP, right: NONE }, { from: [3, 9], to: [4, 9], left: NONE });
    b.lanes(6.5, {}, { from: [4, 9], to: [4, 9], look: Look.BRIDGE, left: NONE, right: LOW });
    b.lanes(15.5, {}, { from: [-9, 3], to: [-9, 3], h0: -0.6, right: NONE }, { from: [4, 9], to: [3, 9], left: NONE });
    b.run(66, { wide: 16 });
    b.springs(9, [208, 0]);
    b.sign(214, 0, Mark.MERGE);
    b.duo(232, 27, 8); // 雙人動力門：兩個人要一前一後衝過感應帶
    b.run(24, { turn: 30, wide: 24 });
    b.depot(280, 9);
    b.run(10);
    b.close();

    b.segment('雙線下坡與窄橋');
    b.run(30);
    b.sign(24, 0, Mark.SLOW);
    b.lanes(20, { rise: -1 }, { from: [-12, -0.01], to: [-12, -2.5], right: NONE }, { from: [-0.01, 12], to: [2.5, 12], left: NONE });
    b.lanes(50, { turn: 20, rise: -6 }, { from: [-12, -2.5], to: [-12, -3], right: NONE }, { from: [2.5, 12], to: [3, 12], left: NONE });
    b.lanes(20, { rise: -1 }, { from: [-12, -3], to: [-9, 0.01], right: NONE }, { from: [3, 12], to: [-0.01, 9], left: NONE });
    for (const at of [58, 72, 88, 100]) b.pillar(at, 0, 1.3);
    b.springs(8, [60, -9.5], [71, -5], [82, -9.5], [93, -5]);
    b.barrier(58, 2.8, 7.6);
    b.barrier(72, 7.4, 12);
    b.barrier(86, 2.8, 7.6);
    b.barrier(100, 7.4, 12);
    b.wide = 18;
    b.rails(SOFT);
    b.run(20, { wide: 7.4 });
    b.bridge(45, 6.4, { guard: b.guard(204, 5) });
    b.pile(156, 1.9, 1);
    b.pile(171, -1.9, 1);
    b.rails(LOW);
    b.run(15, { wide: 20 });
    b.barrier(212, -10, 3);
    b.run(30, { turn: -55, wide: 14 });
    b.springs(8, [222, 0]);
    b.run(20, { wide: 24 });
    b.depot(246, -8);
    b.run(50);
    b.close();

    b.segment('長下坡連續收窄');
    b.run(25, { wide: 20 });
    b.sign(14, -8, Mark.SLOW);
    b.run(45, { rise: -5.4, wide: 14 });
    b.barrier(40, -9, 1.5);
    b.barrier(56, -1.5, 9);
    b.run(30, { rise: -3.6, wide: 8, left: NONE, right: NONE });
    b.pile(84, 2.4, 1);
    b.run(40, { wide: 22, hill: 0 });
    b.hurdle(114, -6.4, 6.4);
    b.hurdle(133, -9.6, 9.6);
    b.sign(138, 8, Mark.SLOW);
    b.run(45, { rise: -5.4, turn: 21, wide: 14 });
    b.boost(144, 10, -8, 0, 18);
    b.barrier(166, -9, 1);
    b.springs(8, [178, -3.5]);
    b.run(30, { rise: -3.6, turn: 24, wide: 7.6, left: NONE, right: NONE });
    b.run(45, { wide: 24 }); // 一路加速下來，最後要連閃三道
    b.barrier(230, -7, 0.6);
    b.barrier(244, -0.6, 10);
    b.barrier(258, -12, 1);
    b.depot(272, 8);
    b.run(40);
    b.close();

    b.segment('反彈板與升降機');
    b.run(30, { turn: -30, wide: 18 });
    b.springs(8, [16, -4], [16, 4]);
    b.run(36);
    const shaft = b.group();
    b.sweeper(42, 5.6, 0, shaft, { wide: 3 });
    b.sweeper(56, 5.6, 0.4, shaft, { wide: 3 });
    b.plate(64, -5.6, shaft);
    b.rails(SOFT);
    b.run(14, { wide: 24 });
    b.stop(78);
    b.relay('反彈板接力', Pass.SPRING, 30, 24, 9, 26);
    b.run(16, { wide: 14 });
    b.stop(168);
    b.ferry('水晶升降機', 0, 14, 14, 40, [{ share: 0, time: 2.5 }, { share: 0, time: 2.5 }, { share: 1, time: 9 }], { lift: 18, swap: true });
    b.wide = 14;
    b.run(36, { wide: 24 });
    b.run(20);
    b.close();
}
