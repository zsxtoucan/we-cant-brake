import { Look, Rail } from './Course';
import { Builder, Harm, Mark, Pass } from './Layout';

// 第 3、5、6 區。每一段都是 300 公尺；at 從這一段的開頭算起，d 是離中心線往右幾公尺。

const { NONE, SOFT, LOW } = Rail;

/** 3 地下冰窟：煞不住的冰面、止滑帶、會掉下來的冰柱、漂浮的冰塊。 */
export function iceCave(b: Builder) {
    /** 一段冰面。 */
    const ice = (len: number, w = {}) => b.run(len, { ice: 1, ...w });
    b.area('地下冰窟', 3);
    b.roll = 1.5;
    b.rails(SOFT);

    b.segment('冰封坡道');
    b.run(30, { wide: 20 });
    b.sign(24, -8, Mark.SLOW);
    b.sign(24, 8, Mark.SLOW);
    ice(40, { rise: -2, wide: 18 });
    b.pile(46, 3, 3);
    b.pile(60, -4);
    b.run(12); // 止滑帶：只有這裡煞得住
    ice(50, { turn: 25, rise: -4 });
    b.barrier(98, -9, 0.5);
    b.barrier(122, -0.5, 9);
    b.run(14);
    ice(50, { turn: -32, rise: -3, wide: 14 });
    b.pillar(166, 0, 1.4);
    b.barrier(186, -7, 0.5);
    b.run(14);
    b.steps(5, 10, -0.8, { ice: 1, wide: 20 }); // 結冰的梯田：每一階都滑出去
    b.barrier(225, -0.5, 10);
    b.barrier(246, -10, 0.5);
    b.run(40, { turn: 20, wide: 24 });
    b.close();

    b.segment('止滑帶');
    b.run(20, { wide: 16 });
    b.sign(14, 7, Mark.SLOW);
    b.rails(LOW);
    ice(50, { rise: -6, turn: 24, wide: 13, right: NONE }); // 外側沒有護欄，還沒進彎就要先慢下來
    b.pile(40, 3.4);
    b.pile(58, -3.6, 3);
    b.run(12, { right: NONE });
    ice(40, { rise: -5, turn: -38, left: NONE });
    b.pile(104, -2.5);
    b.run(16);
    b.sign(126, -6, Mark.JUMP);
    b.leap(5.5, 30);
    b.pillar(170, 0, 1.4);
    b.rails(SOFT);
    ice(48.5, { turn: 42, rise: -3, wide: 18 });
    b.barrier(200, -9, 1);
    b.barrier(222, 0, 9);
    b.run(20, { wide: 22 });
    b.depot(238, 8);
    b.pile(262, -6, 3);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('冰柱長廊');
    b.run(30, { turn: -20, wide: 17 });
    b.sign(22, 0, Mark.SLOW);
    ice(100);
    b.wave(Harm.ICICLE, 44, 6, 14, 8.5, 0.21, { period: 2.6, long: 1.7 });
    b.run(20, { turn: 30, wide: 14 });
    b.run(70, { turn: 20 });
    b.slalom(162, 4, 14, 7, 6);
    for (const [i, at] of [155, 169, 183, 197, 211].entries()) b.blast(Harm.ICICLE, at, i % 2 ? 3.6 : -3.6, 2.6, 2, i * 0.45, { period: 2.2 });
    b.run(30, { turn: -58, wide: 20 });
    b.depot(258, -8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('冰橋拉人');
    b.run(25, { wide: 12 });
    b.sign(16, -5, Mark.SLOW);
    b.bridge(50, 7.6, { ice: 1, sway: 0.05 });
    b.wide = 14;
    b.run(16); // 橋和橋中間是不滑的平台，先過的人可以停在這裡拉人
    b.bridge(40, 7.2, { ice: 1, turn: 22 });
    b.pile(112, 2.2, 1);
    b.run(16);
    b.bridge(40, 7.2, { ice: 1, turn: -24, sway: 0.06 });
    b.run(20, { wide: 18 });
    b.run(43, { turn: 48, wide: 16 });
    b.slalom(214, 3, 13, 9, 7);
    b.depot(262, 8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('漂浮冰塊');
    b.run(30, { wide: 14, hill: 0 });
    b.sign(20, 6, Mark.SLOW);
    b.floes(6, 12, 9.8, 3, 5.6, { ice: 0.6 });
    b.run(19.9);
    b.stop(107);
    b.pillar(115, 0, 1.3);
    b.floes(5, 12, 9, 3.4, 5.2, { ice: 0.6 });
    b.run(24.25, { wide: 18 });
    ice(40, { turn: -55, wide: 16 });
    b.barrier(222, -9, 0.5);
    b.barrier(242, -0.5, 9);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('撞破冰牆');
    b.run(30, { turn: 25, wide: 16 });
    b.sign(24, 0, Mark.MERGE);
    b.run(60); // 接力加速門：前車撞開，後車趁門開著衝過去
    b.flap(38, 8);
    b.barrier(60, -8, 1.5);
    b.flap(74, 8);
    b.barrier(98, -1.5, 9);
    b.run(40, { turn: -40, wide: 22 });
    b.pile(112, -4, 3);
    b.stop(136);
    b.ram('撞破冰牆', 60);
    ice(40, { turn: 30, rise: -4, wide: 18 });
    b.wave(Harm.ICICLE, 204, 2, 14, 9, 0.35, { period: 2.6, long: 1.7 });
    b.run(20);
    b.run(50, { wide: 24 });
    b.close();
}

/** 6 熔岩礦坑：定時噴發的岩漿、踏板伸出來的橋、沒有護欄的彎、一座座跳島。 */
export function lavaPit(b: Builder) {
    b.area('熔岩礦坑', 5);
    b.roll = 1.8;
    b.rails(LOW);

    b.segment('噴發口');
    b.run(30, { turn: 20, wide: 18 });
    b.sign(24, -7, Mark.SLOW);
    b.sign(24, 7, Mark.SLOW);
    b.run(80);
    b.wave(Harm.LAVA, 44, 2, 14, 9, 0.4, { live: 1.4, period: 4.2 });
    b.blast(Harm.LAVA, 74, 0, 9, 1.6, 0.2, { live: 1.5, period: 3.6 }); // 整條路一起噴，只能等
    b.wave(Harm.LAVA, 90, 2, 14, 9, 0.55, { live: 1.4, period: 4.2 });
    b.run(40, { turn: -55, wide: 13, right: NONE });
    b.pile(126, 3);
    b.run(60, { rise: -3 });
    b.slalom(160, 3, 16, 6.5, 5.4);
    for (const [i, at] of [168, 184, 200].entries()) b.blast(Harm.LAVA, at, i % 2 ? 3 : -3, 3.2, 1.6, i * 0.41, { live: 1.3, period: 3.6 });
    b.run(40, { turn: 38, wide: 20 });
    b.pillar(228, 0, 1.4);
    b.depot(256, 8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('限時石橋');
    b.run(40, { turn: -25, wide: 20 });
    b.pile(16, 4);
    b.pile(28, -4, 3);
    b.run(20);
    const first = b.group(3.4), second = b.group(3);
    b.plate(52, 7.5, first);
    b.sign(54, -7, Mark.LEFT);
    // 有人踩著踏板，左邊的寬橋才在；右邊的窄路隨時能走，但是會噴岩漿
    b.lanes(40, {}, { from: [-9.5, 1.5], to: [-9.5, 1.5], power: first, look: Look.BRIDGE, left: NONE, right: NONE }, { from: [5, 9.4], to: [5, 9.4], left: NONE, right: NONE });
    b.blast(Harm.LAVA, 72, 7.2, 2.4, 1.6, 0, { live: 1.4, period: 3.2 });
    b.blast(Harm.LAVA, 88, 7.2, 2.4, 1.6, 0.5, { live: 1.4, period: 3.2 });
    b.run(20);
    b.stop(112);
    b.plate(108, -7.5, first);
    b.run(40, { turn: 42, wide: 15 });
    b.barrier(132, -8, 1);
    b.barrier(147, 0, 8);
    b.run(16);
    b.plate(169, -5.4, second);
    b.lanes(36, {}, { from: [-1.5, 7.4], to: [-1.5, 7.4], power: second, look: Look.BRIDGE, left: NONE, right: NONE }, { from: [-7.6, -3.2], to: [-7.6, -3.2], left: NONE, right: NONE });
    b.pile(196, -7.1, 1);
    b.run(18);
    b.plate(219, 5.4, second);
    b.run(20, { wide: 20 });
    b.depot(258, -8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('冷卻閥');
    b.run(40, { turn: 32, wide: 16 });
    b.wave(Harm.LAVA, 20, 2, 13, 8, 0.45, { live: 1.3, period: 3.9 });
    b.run(40, { rise: -2, wide: 24 });
    b.barrier(52, -9, 2);
    b.barrier(66, -1, 11);
    b.rails(SOFT);
    b.stop(82);
    b.relay('冷卻閥', Pass.LAVA, 30, 26, 9, 26);
    b.rails(LOW);
    b.run(38, { turn: -65, wide: 13, right: NONE });
    b.pile(180, 2.6);
    b.run(50, { turn: 30, wide: 18 });
    b.wave(Harm.LAVA, 212, 3, 13, 8, 0.6, { live: 1.4, period: 3.9 });
    b.run(50, { wide: 24 });
    b.close();

    b.segment('熔岩河彎道');
    b.run(25, { wide: 10.8 });
    b.sign(12, -4.2, Mark.SLOW);
    b.rails(NONE);
    b.run(17, { turn: 100 }); // 連續急彎，兩邊都是岩漿：不減速就會滑出去；彎道內側都有木箱，不能切過去
    b.pile(34, 3.2);
    b.run(16);
    b.run(17, { turn: -104 });
    b.pile(66, -3.2);
    b.run(14);
    b.pile(82, 2.6);
    b.run(17, { turn: -98 });
    b.pile(98, -3.2);
    b.run(16);
    b.blast(Harm.LAVA, 114, 0, 5, 1.6, 0.3, { live: 1.3, period: 3.4 });
    b.run(17, { turn: 102 });
    b.pile(131, 3.2);
    b.run(11);
    b.rails(LOW);
    b.run(20, { wide: 16 });
    b.sign(156, 6, Mark.SLOW);
    b.run(40, { turn: 25, rise: -6, wide: 12, right: NONE });
    b.barrier(182, -7, 1.2);
    b.barrier(198, -1.2, 6.5);
    b.run(15, { turn: -66, left: NONE, right: NONE });
    b.run(25, { wide: 20 });
    b.depot(258, 8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('岩漿跳島');
    b.run(30, { turn: -20, wide: 14 });
    b.sign(24, -6, Mark.JUMP);
    b.leap(4.5, 26, { left: NONE, right: NONE });
    b.pile(58, 3);
    b.leap(5, 28, { left: NONE, right: NONE }); // 太慢過不去，太快會衝過頭撞上岩柱
    b.pillar(103, 0, 1.6);
    b.run(18, { turn: 55, left: NONE, right: NONE });
    b.run(12.5);
    b.leap(5.5, 28, { left: NONE, right: NONE });
    b.blast(Harm.LAVA, 164, 0, 6.6, 1.6, 0, { live: 1.4, period: 3.4 });
    b.run(18, { turn: -60, left: NONE, right: NONE });
    b.run(50.5, { wide: 18 });
    b.wave(Harm.LAVA, 212, 2, 24, 9, 0.5, { live: 1.4, period: 3.9 });
    b.barrier(224, -9, 1);
    b.depot(258, -8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('熔岩渡台');
    b.run(50, { turn: 28, rise: -3, wide: 16 });
    b.wave(Harm.LAVA, 20, 3, 13, 8, 0.4, { live: 1.4, period: 3.9 });
    b.run(40, { turn: -30, wide: 14 });
    b.barrier(60, -7.5, 1);
    b.barrier(74, -1, 7.5);
    b.rails(SOFT);
    b.stop(94);
    b.wide = 14;
    b.ferry('熔岩渡台', 36, 14, 14, 44, [{ share: 1 / 4, time: 3.6 }, { share: 1 / 4, time: 3.6 }, { share: 1 / 4, time: 3.2 }, { share: 1 / 4, time: 3.2 }]);
    b.wide = 14;
    b.rails(LOW);
    b.run(26, { wide: 18, hill: 0 });
    b.blast(Harm.LAVA, 210, 0, 8, 1.6, 0.3, { live: 1.5, period: 3.6 });
    b.trench(6); // 等岩漿停了再衝，跳過斷口
    b.run(20);
    b.barrier(243, -9, 1.5);
    b.run(50, { wide: 24 });
    b.close();
}

/** 5 巨型工廠：輸送帶、壓碎機、大齒輪、要有人報路的壓碎機長廊。 */
export function factory(b: Builder) {
    b.area('巨型工廠', 4);
    b.roll = 1.2;
    b.rails(LOW);

    b.segment('輸送帶');
    b.run(30, { turn: 20, wide: 18 });
    b.sign(24, 6, Mark.RIGHT);
    b.run(60);
    for (const [i, at] of [30, 50, 70].entries()) { // 一邊往回送、一邊往前送，每 20 公尺對調；往前送的那條有木箱
        const good = i % 2 ? -1 : 1;
        b.belt(at, 20, good > 0 ? -9 : 0.3, good > 0 ? -0.3 : 9, -8);
        b.belt(at, 20, good > 0 ? 0.3 : -9, good > 0 ? 9 : -0.3, 5);
        b.pile(at + 7, good * 3, 3);
        b.pile(at + 15, good * 6.6);
    }
    b.run(20);
    b.sign(104, 0, Mark.MERGE);
    b.run(40, { hill: 0 });
    b.shuffle(112, 36, 9);
    b.run(26, { turn: -66, wide: 13 });
    b.rails(NONE);
    b.run(54);
    b.belt(180, 16, -6.5, 6.5, 0, 5);
    b.pile(190, 3.4);
    b.belt(202, 16, -6.5, 6.5, 0, -5.5);
    b.pile(212, -3.4);
    b.rails(LOW);
    b.run(20, { wide: 20 });
    b.depot(256, 8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('壓碎機長廊');
    b.run(30, { turn: -22, wide: 17 });
    b.sign(20, 0, Mark.SLOW);
    b.run(110);
    const press = b.group(5);
    b.plate(38, 6.4, press);
    b.wave(Harm.CRUSHER, 50, 5, 16, 8.5, 0.37, { live: 1.9, period: 3.8, group: press });
    b.plate(130, -6.4, press);
    b.run(24, { turn: 72, wide: 13 });
    b.run(66, { turn: -30 });
    b.slalom(178, 4, 14, 6.5, 5.6);
    for (const [i, at] of [185, 199, 213].entries()) b.blast(Harm.CRUSHER, at, i % 2 ? 3.2 : -3.2, 3, 1.4, i * 0.4, { live: 1.3, period: 2.8 });
    b.run(20, { wide: 20 });
    b.depot(258, -8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('齒輪大廳');
    b.run(30, { wide: 20 });
    b.run(26, { wide: 27 });
    b.run(124, { hill: 0 });
    for (const [i, turn] of [0.62, -0.72, 0.8, -0.9].entries()) { // 會轉的地板把人往旁邊帶，中間是軸心
        const at = 70 + i * 28;
        b.spin(at, 0, 12.5, turn);
        b.pillar(at, 0, 2.2);
        b.springs(8, [at + 14, i % 2 ? 6 : -6]);
        b.barrier(at + 14, i % 2 ? -13 : -2, i % 2 ? 2 : 13);
    }
    b.run(24, { turn: 68, wide: 14 });
    b.run(46, { wide: 20 });
    b.magnet(206, 34, 9); // 磁力區：鄰近的兩台車會被吸在一起，得一起閃路障
    b.barrier(222, -2.5, 2.5);
    b.barrier(238, -9.5, -2);
    b.depot(258, 8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('報路壓碎機');
    b.run(40, { turn: 30, wide: 16 });
    b.belt(14, 24, -8, 8, -5);
    b.barrier(18, -8, 1);
    b.barrier(32, -1, 8);
    b.run(30, { turn: -30, wide: 24 });
    b.rails(SOFT);
    b.stop(72);
    b.scout('報路壓碎機', 30, 4, 26);
    b.rails(LOW);
    b.run(25, { turn: -70, wide: 14 });
    b.run(30, { wide: 20 });
    b.wave(Harm.CRUSHER, 236, 1, 14, 9, 0, { live: 1.6, period: 3.4 });
    b.run(50, { wide: 24 });
    b.close();

    b.segment('反向輸送帶');
    b.run(30, { turn: 25, wide: 12 });
    b.sign(24, -5, Mark.SLOW);
    b.bridge(40, 8.4); // 橋面往回送：停下來就會被送回去
    b.belt(30, 40, -4.2, 4.2, -6);
    b.pile(44, -2.6, 1);
    b.pile(58, 2.6, 1);
    b.wide = 14;
    b.run(20);
    b.bridge(50, 8.4, { turn: -30 });
    b.belt(94, 14, -4.2, 4.2, 0, 3.6);
    b.belt(110, 14, -4.2, 4.2, 0, -3.8);
    b.belt(126, 12, -4.2, 4.2, 0, 4);
    b.run(20, { wide: 18 });
    b.sign(154, 0, Mark.MERGE);
    b.run(60, { hill: 0 });
    b.shuffle(166, 46, 9, 2.4, Harm.STEAM); // 沒亮燈的車道會噴蒸氣
    b.run(30, { turn: 66, wide: 20 });
    b.depot(258, -8);
    b.run(50, { wide: 24 });
    b.close();

    b.segment('工廠大門');
    b.run(30, { wide: 17 });
    b.run(90);
    const line = b.group(3);
    b.sweeper(44, 5.4, 0, line, { wide: 2.8, time: 3.6 });
    b.wave(Harm.CRUSHER, 58, 1, 14, 8.5, 0, { live: 1.7, period: 3.6, group: line });
    b.sweeper(72, 5.4, 0.35, line, { wide: 2.8, time: 3.4 });
    b.wave(Harm.CRUSHER, 86, 1, 14, 8.5, 0.5, { live: 1.7, period: 3.6, group: line });
    b.sweeper(100, 5.4, 0.7, line, { wide: 2.8, time: 3.2 });
    b.plate(112, 6.2, line);
    b.run(30, { turn: -42, wide: 24 });
    b.rails(SOFT);
    b.stop(154);
    b.winch('工廠大門', 36, 18, 10);
    b.wide = 20;
    b.rails(LOW);
    b.run(46, { turn: 30, hill: 0 });
    b.cross(208, 3, 9);
    b.hurdle(238, -9.6, 9.6);
    b.run(50, { wide: 24 });
    b.close();
}
