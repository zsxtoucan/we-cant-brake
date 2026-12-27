import { Look, Rail } from './Course';
import { Arm, Builder, Harm, Mark, Pass } from './Layout';

// 第 4、7、8 區。每一段都是 300 公尺；at 從這一段的開頭算起，d 是離中心線往右幾公尺。

const { NONE, SOFT, LOW } = Rail;

/** 4 地下水道：會把車沖走的水流、浮橋、漩渦、水閘。 */
export function waterway(b: Builder) {
    b.area('地下水道', 3);
    b.roll = 1.5;
    b.rails(LOW);

    b.segment('橫流淺灘');
    b.run(30, { turn: -25, wide: 18 });
    b.sign(24, 7, Mark.LEFT);
    b.run(90, { right: NONE }); // 水往右沖，右邊沒有護欄
    b.stream(34, 24, -9, 9, 0, 6);
    b.pillar(48, 5, 1.6);
    b.pile(56, -5);
    b.stream(62, 24, -9, 9, 0, -7);
    b.pillar(76, -3, 1.6);
    b.stream(90, 26, -9, 9, 0, 7.5);
    b.barrier(98, -9, -1);
    b.pillar(110, 4, 1.6);
    b.run(18, { turn: 72, wide: 13 });
    b.run(82, { turn: -25, rise: -2 });
    b.stream(142, 72, -6.5, 6.5, 5, 0);
    b.slalom(156, 4, 16, 6.5, 5.6);
    b.run(30, { wide: 20 });
    b.depot(258, 8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('浮橋');
    b.run(30, { wide: 14 });
    b.sign(22, -5, Mark.SLOW);
    b.floes(7, 13, 9.8, 2.8, 5, { sway: 0.05 });
    b.run(16.55);
    b.stop(125);
    b.pillar(133, 0, 1.4);
    for (let i = 0; i < 4; i++) { // 左右兩排各漂各的
        const phase = i * 0.31 % 1, floe = { look: Look.FLOE, left: NONE, right: NONE, reach: 1.4, time: 4.4 };
        b.lanes(14, {}, { from: [-9, -1.5], to: [-9, -1.5], phase, ...floe }, { from: [1.5, 9], to: [1.5, 9], phase: (phase + 0.5) % 1, ...floe });
        b.gap(0.35);
    }
    b.pile(162, 5, 1);
    b.pile(176, -5, 1);
    b.wide = 17;
    b.run(22.6);
    b.run(30, { turn: 62, wide: 15, right: NONE });
    b.stream(222, 26, -7.5, 7.5, 0, 5);
    b.depot(258, -8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('水閘接力');
    b.run(40, { turn: 35, wide: 17 });
    b.stream(8, 30, -8.5, 8.5, 0, -6);
    b.barrier(16, -9, 0);
    b.barrier(30, 0, 8.5);
    b.run(40, { turn: -35, wide: 24 });
    b.springs(8, [54, -5], [54, 5], [66, 0]);
    b.rails(SOFT);
    b.stop(82);
    b.relay('水閘接力', Pass.WATER, 30, 30, 8.5, 26);
    b.rails(LOW);
    b.run(20, { turn: -82, wide: 13, right: NONE });
    b.run(64, { wide: 18 });
    b.stream(194, 48, -9, 9, -5.5, 0); // 逆流：停下來就會被沖回去
    b.slalom(204, 3, 16, 9, 7);
    b.depot(258, 8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('漩渦廣場');
    b.run(30, { turn: 20, wide: 22 });
    b.run(20, { wide: 28 });
    b.run(110, { hill: 0 });
    b.spin(68, 0, 13.5, 0.78);
    b.pillar(68, 0, 2.4);
    b.springs(8, [83, -5], [83, 5]);
    b.spin(98, -7.4, 6.4, -1.5);
    b.spin(98, 7.4, 6.4, 1.5);
    b.pillar(98, 0, 1.6);
    b.springs(8, [111, -10], [111, 0], [111, 10]);
    b.spin(127, 0, 13.5, -0.95);
    b.pillar(127, 0, 2.4);
    b.barrier(143, -14, 2);
    b.run(20, { turn: -78, wide: 13 });
    b.run(40, { rise: -2, right: NONE });
    b.stream(184, 34, -6.5, 6.5, 3, 5);
    b.barrier(194, -6.5, -0.5);
    b.pillar(208, 2.5, 1.4);
    b.steps(2, 15, 1.2, { turn: 45, slope: 5, wide: 20 });
    b.depot(258, -8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('急流下坡');
    b.run(30, { turn: 20, wide: 16 });
    b.sign(24, -6, Mark.SLOW);
    b.sign(24, 6, Mark.SLOW);
    b.run(110, { rise: -13 });
    b.stream(34, 104, -8, 8, 5.5, 0); // 水推著車往前，煞車要提早踩
    b.slalom(52, 5, 20, 8, 6.4);
    b.pile(62, 4.6, 1);
    b.pile(102, 4.6, 1);
    b.run(18, { turn: -80, wide: 13 });
    b.run(62, { turn: 20, rise: -6, right: NONE });
    b.stream(162, 54, -6.5, 6.5, 5, 3);
    b.pillar(176, 0, 1.5);
    b.pillar(191, 3.4, 1.5);
    b.pillar(206, -2, 1.5);
    b.run(30, { wide: 20 });
    b.depot(258, 8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('水上渡台');
    b.run(42, { turn: -30, wide: 17 });
    const wheel = b.group(3);
    b.sweeper(16, 5.4, 0, wheel, { wide: 2.8, time: 3.4, look: Arm.WHEEL });
    b.sweeper(30, 5.4, 0.45, wheel, { wide: 2.8, time: 3.4, look: Arm.WHEEL });
    b.plate(37, -5.6, wheel);
    b.run(48, { turn: 45, wide: 14 });
    b.stream(48, 34, -7.5, 7.5, 0, 5);
    b.barrier(58, 0, 8);
    b.barrier(74, -8, 0);
    b.rails(SOFT);
    b.stop(94);
    b.ferry('水上渡台', 36, 14, 14, 46, [{ share: 1 / 4, time: 3.4 }, { share: 1 / 4, time: 3 }, { share: 1 / 4, time: 3 }, { share: 1 / 4, time: 2.8 }], { swap: true });
    b.wide = 14;
    b.rails(LOW);
    b.run(50, { wide: 18 });
    b.stream(208, 18, -8, 8, 0, 6);
    b.stream(230, 18, -9, 9, 0, -6);
    b.barrier(218, 1, 9);
    b.barrier(240, -9, -1);
    b.run(50, { wide: 24 });
    b.close();
}

/** 7 深淵礦坑：幾乎沒有護欄；連續斷層、會傾斜的橋、全隊串在同一條繩子上。 */
export function abyss(b: Builder) {
    b.area('深淵礦坑', 6);
    b.roll = 1.6;

    b.segment('懸空棧道');
    b.rails(NONE);
    b.run(24, { wide: 9 });
    b.sign(14, -3.6, Mark.SLOW);
    b.bridge(24, 6.6, { turn: 48 });
    b.bridge(14, 6.6);
    b.pile(56, -2.2, 1);
    b.bridge(20, 6.6, { turn: -72 });
    b.wide = 13;
    b.run(12);
    b.stop(87);
    b.bridge(26, 6.2, { turn: 34 });
    b.pile(108, 2, 1);
    b.bridge(20, 6.2, { turn: -78 });
    b.run(12, { wide: 17 });
    b.lanes(48, {}, { from: [-8.4, -1.6], to: [-8.4, -1.6], look: Look.BRIDGE }, { from: [1.6, 8.4], to: [1.6, 8.4], look: Look.BRIDGE });
    b.barrier(166, -8.6, -5.2);
    b.barrier(182, -4.8, -1.4);
    b.barrier(172, 1.4, 4.8);
    b.barrier(188, 5.2, 8.6);
    b.rails(LOW);
    b.run(20, { wide: 19 });
    b.run(30, { turn: 44 });
    b.pillar(236, 0, 1.5);
    b.depot(258, 8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('連續斷層');
    b.run(30, { turn: -25, wide: 15 });
    b.sign(24, 0, Mark.JUMP);
    b.rails(NONE);
    b.leap(5, 22);
    b.run(8); // 第二道沒有跳台，要自己跳
    b.trench(6.5);
    b.run(21);
    b.run(19.5, { turn: 46 });
    b.sign(114, -5, Mark.RIGHT);
    // 左、右輪流斷掉半邊
    b.lanes(10, {}, { from: [1.2, 7.5], to: [1.2, 7.5] });
    b.run(14);
    b.lanes(10, {}, { from: [-7.5, -1.2], to: [-7.5, -1.2] });
    b.run(14);
    b.lanes(10, {}, { from: [1.2, 7.5], to: [1.2, 7.5] });
    b.run(22, { turn: -62 });
    b.leap(6, 26);
    b.rails(LOW);
    b.run(10, { wide: 20 });
    b.depot(258, -8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('天秤橋');
    b.run(30, { wide: 16 });
    b.sign(20, 0, Mark.MERGE);
    b.bridge(60, 10, { lean: b.scales++ }); // 大家擠在同一邊，橋就往那邊翻：要有人走左、有人走右
    b.pillar(48, 0, 1.1);
    b.pillar(72, 0, 1.1);
    b.run(20);
    b.barrier(100, -8, 1);
    b.bridge(60, 9.4, { turn: 24, lean: b.scales++ });
    b.barrier(126, -4.7, -0.2);
    b.barrier(142, 0.2, 4.7);
    b.barrier(157, -4.7, -0.2);
    b.run(20, { turn: -74, wide: 13 });
    b.run(18, { wide: 20 });
    b.steps(3, 14, 1.2, { slope: 6, side: -1 });
    b.depot(258, 8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('生命繩');
    b.run(30, { turn: 25, wide: 18 });
    b.barrier(9, -9, 0.6);
    b.barrier(20, -0.6, 9);
    b.rails(SOFT);
    b.stop(26);
    b.rope('生命繩', 24, () => {
        b.rails(NONE);
        b.bridge(34, 6.8, { turn: 34 });
        b.pile(76, -2.2, 1);
        b.wide = 11;
        b.run(14);
        b.bridge(36, 6.4, { turn: -46, sway: 0.05 });
        b.run(14);
        b.lanes(10, {}, { from: [0.4, 5.5], to: [0.4, 5.5] });
        b.run(14);
        b.bridge(38, 6.4, { turn: 38 });
        b.pile(196, 2.2, 1);
    });
    b.rails(LOW);
    b.run(36, { wide: 20 });
    b.barrier(234, -4, 4);
    b.depot(258, -8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('搖晃吊橋群');
    b.rails(NONE);
    b.run(24, { wide: 17 });
    b.lanes(50, {}, { from: [-8.4, -1.8], to: [-8.4, -1.8], look: Look.BRIDGE, sway: 0.1 }, { from: [1.8, 8.4], to: [1.8, 8.4], look: Look.BRIDGE, sway: -0.1 });
    b.pile(40, -3.2, 1);
    b.pile(56, 3.2, 1);
    b.pile(62, -6.8, 1);
    b.wide = 14;
    b.run(14);
    b.bridge(44, 7, { turn: 22, sway: 0.11 });
    b.pile(104, 2.4, 1);
    b.pile(118, -2.4, 1);
    b.run(14, { wide: 17 });
    b.stop(138);
    b.lanes(50, { turn: -26 }, { from: [-8.4, -1.8], to: [-8.4, -1.8], look: Look.BRIDGE, sway: -0.11 }, { from: [1.8, 8.4], to: [1.8, 8.4], look: Look.BRIDGE, sway: 0.11 });
    b.pile(164, 6.8, 1);
    b.pile(172, -3.4, 1);
    b.pile(182, 3.4, 1);
    b.rails(LOW);
    b.wide = 15;
    b.run(22, { turn: 72, wide: 13 });
    b.run(32, { wide: 20 });
    b.barrier(236, -10, 1);
    b.depot(258, 8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('深淵絞盤');
    b.run(30, { turn: -30, wide: 14 });
    b.sign(20, 5, Mark.JUMP);
    b.rails(NONE);
    b.crumble(4, 9);
    b.run(40, { turn: 42, wide: 10 });
    b.pile(44, -3, 1);
    b.pile(58, 2.8);
    b.run(40, { turn: -58 });
    b.pile(75, 2.8, 1);
    b.pile(92, -2.8);
    b.pile(105, 2.6);
    b.solid();
    b.rails(SOFT);
    b.run(30, { wide: 24 });
    b.stop(144);
    b.winch('深淵絞盤', 38, 22, 8.4);
    b.wide = 16;
    b.rails(LOW);
    b.run(50);
    b.slalom(212, 3, 14, 8, 6.2);
    b.run(50, { wide: 24 });
    b.close();
}

/** 8 礦坑崩塌：路會從後面垮掉、落石、失控的巨型礦車，最後一起搭升降機離開。 */
export function collapse(b: Builder) {
    b.area('礦坑崩塌', 7);
    b.roll = 1.8;

    b.segment('崩塌開始');
    b.run(30, { wide: 18 });
    b.sign(20, -7, Mark.JUMP);
    b.sign(20, 7, Mark.JUMP);
    b.crumble(4, 8.8);
    b.run(36, { turn: 34, wide: 14 });
    b.barrier(46, -8, 0.5);
    b.barrier(60, -0.5, 8);
    b.run(36, { turn: -62, rise: -2 });
    b.pile(84, 3, 3);
    b.run(28);
    b.barrier(108, -7, 1);
    b.barrier(121, -1, 7);
    b.run(20, { turn: 66, wide: 12 });
    b.solid();
    b.run(20, { wide: 18 });
    b.pillar(160, 0, 1.5);
    b.crumble(4, 9.4);
    b.steps(5, 10, -0.8, { right: NONE }); // 邊崩邊一階一階往下飛
    b.slalom(180, 3, 15, 9, 7);
    b.solid();
    b.run(30, { wide: 20 });
    b.depot(258, 8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('落石坡');
    b.run(30, { turn: -25, wide: 17 });
    b.sign(22, 0, Mark.SLOW);
    b.run(90, { rise: -10 });
    b.wave(Harm.ROCK, 42, 6, 13, 8.5, 0.29, { period: 2.3, long: 1.8 });
    b.barrier(62, -8.5, 0);
    b.barrier(88, 0, 8.5);
    b.run(18, { turn: 82, wide: 13 });
    b.run(62, { rise: -6, right: NONE });
    b.slalom(152, 3, 18, 6.5, 5.5);
    for (const [i, at] of [143, 161, 179, 193].entries()) b.blast(Harm.ROCK, at, i % 2 ? 3 : -3, 2.8, 1.8, i * 0.43, { period: 2 });
    b.run(20, { turn: -80 });
    b.run(30, { wide: 20 });
    b.depot(258, -8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('供電門');
    b.run(36, { turn: 30, wide: 17 });
    const spark = b.group(3);
    b.sweeper(16, 5.4, 0, spark, { wide: 2.8, time: 3 });
    b.sweeper(29, 5.4, 0.5, spark, { wide: 2.8, time: 3 });
    b.run(40, { turn: -30, wide: 24 });
    b.plate(40, 6, spark);
    b.wave(Harm.ROCK, 56, 1, 14, 11, 0, { period: 2.4, long: 1.8 });
    b.rails(SOFT);
    b.stop(78);
    b.relay('供電門', Pass.POWER, 30, 32, 8, 26);
    b.rails(LOW);
    b.run(56, { wide: 16 });
    b.flap(178, 8);
    b.barrier(198, -8, 1.5);
    b.flap(210, 8);
    b.run(30, { turn: -62, wide: 20 });
    b.depot(258, 8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('崩塌追逐');
    const brake = b.group(2.5);
    b.run(20, { wide: 18 });
    b.sign(14, 0, Mark.JUMP);
    b.run(40, { turn: 28, wide: 15 });
    b.run(40, { turn: -54 });
    b.run(40, { turn: 52 });
    b.run(40, { turn: -38 });
    b.giant(4, 196, 11.7, brake); // 後面追來一台巨型礦車，踩踏板能讓它慢下來
    b.barrier(50, -8, 0);
    b.barrier(66, 0, 8);
    b.plate(74, -5.4, brake);
    b.barrier(88, -8, 0);
    b.barrier(104, 0, 8);
    b.plate(116, -5.4, brake);
    b.springs(8, [128, 0]);
    b.barrier(142, -8, 0);
    b.plate(150, 5.4, brake);
    b.barrier(160, 0, 8);
    b.pile(174, -4, 3);
    b.run(70, { wide: 20 });
    b.wave(Harm.ROCK, 214, 2, 14, 9, 0.35, { period: 2.4, long: 1.8 });
    b.depot(258, -8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('最後的吊橋');
    b.run(24, { turn: 20, wide: 13 });
    b.barrier(8, -8, 0.4);
    b.barrier(19, -0.4, 7);
    b.rails(NONE);
    b.crumble(5, 8.4);
    b.bridge(56, 7, { sway: 0.08 });
    b.pile(40, 2.2, 1);
    b.pile(54, -2.2, 1);
    b.pile(68, 2.2, 1);
    b.solid();
    b.rails(SOFT);
    b.wide = 16;
    b.run(16);
    b.stop(94);
    b.ram('撞開出口', 54);
    b.rails(NONE);
    b.run(16, { wide: 12 });
    b.crumble(5, 8.4);
    b.bridge(44, 6.6, { turn: -30, sway: 0.08 });
    b.pile(188, 2.2, 1);
    b.solid();
    b.rails(LOW);
    b.run(40, { turn: 44, wide: 20 });
    b.pillar(232, 0, 1.5);
    b.depot(258, 8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('全員撤離');
    b.run(50, { turn: -32, wide: 16 });
    b.wave(Harm.ROCK, 18, 3, 12, 8, 0.4, { period: 2.3, long: 1.8 });
    b.run(40, { wide: 14 });
    b.barrier(60, -7.5, 1);
    b.barrier(74, -1, 7.5);
    b.rails(SOFT);
    b.stop(94);
    b.ferry('全員撤離', 36, 14, 14, 50, [{ share: 0, time: 2.4 }, { share: 0.2, time: 3 }, { share: 0.2, time: 3 }, { share: 0.2, time: 2.8 }, { share: 0.4, time: 5 }], { lift: 22, swap: true });
    b.wide = 14;
    b.run(40, { wide: 24 });
    b.run(56);
    b.close();
}
