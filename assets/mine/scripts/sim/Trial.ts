import { Rail } from './Course';
import { Arm, Builder, Mark } from './Layout';
import { testTrack } from './Mines1';
import { TUNE } from './Tuning';

// 1 公里試玩路線：照「100 公里路線提案」，先用一公里驗證整款遊戲。每一段的 at 從這一段的開頭算起，d 是離中心線往右幾公尺。
// 自由路段讓大家追趕、互撞；兩座綁著短繩的彎橋底下都有護網；最後全員一起開橋。

const { NONE } = Rail;

/** 沒有護欄的彎橋，寬 WIDE；底下整段是護網，掉下去等一下就彈回來 */
const WIDE = 7.4;

export function trial(b: Builder) {
    b.area('廢棄礦場', 1);
    testTrack(b);

    b.segment('漏斗彎與第一條短繩');
    b.run(44, { turn: 42, rise: -2.5, wide: 17 }); // 漏斗彎：軟護欄把散開的車隊收回來，還留著超車的空間
    b.barrier(20, -11.5, -2);
    b.barrier(38, 1.5, 9);
    b.run(36, { turn: -36, rise: -2, wide: 13 });
    b.pile(58, -4.5, 3);
    b.sign(70, -7, Mark.SLOW);
    b.stop(76);
    b.leash('第一條短繩', 20, () => {
        b.net(100, 160, TUNE.netBack);
        b.bridge(8, WIDE);
        b.bridge(22, WIDE, { turn: 46, rise: -0.5 });
        b.bridge(22, WIDE, { turn: -46, rise: -0.5 });
        b.bridge(8, WIDE);
    });
    b.wide = 9;
    b.run(14, { wide: 26 });
    b.run(46, { turn: -22 }); // 卸貨場：解開繩子，寬到可以超車、撥人、把朋友推去撞木箱
    b.pile(186, -7, 3);
    b.pile(192, 5, 3);
    b.pile(203, -1, 3);
    b.pile(212, 8, 2);
    b.pile(214, -9, 2);
    b.run(52, { rise: -4, wide: 15 }); // 尾流直線
    b.run(28, { wide: 13 });
    b.sign(286, -7, Mark.SLOW);
    b.close();

    b.segment('擺錘彎橋與雙礦道');
    b.leash('擺錘彎橋', 20, () => {
        b.net(20, 112, TUNE.netBack);
        b.bridge(14, WIDE);
        b.bridge(26, WIDE, { turn: -54, rise: -0.5 });
        b.bridge(20, 9); // 擺錘那一段寬一點，閃得過去
        b.bridge(24, WIDE, { turn: 50, rise: -0.5 });
        b.bridge(8, WIDE);
    });
    b.sweeper(70, 5.6, 0, undefined, { wide: 1.8, time: 4.4, look: Arm.BALL });
    b.wide = 9;
    b.run(12, { wide: 20 });
    b.area('水晶礦洞', 2);
    // 兩條礦道：前半段隔著岩柱看不到對方，合流前沒有東西擋著
    b.lanes(16, {}, { from: [-10, -0.01], to: [-11, -3.4], right: NONE }, { from: [-0.01, 10], to: [3.4, 11.4], left: NONE });
    b.lanes(44, { turn: 38, rise: -2 }, { from: [-11, -3.4], to: [-12, -4.4] }, { from: [3.4, 11.4], to: [4.4, 12.4] });
    b.lanes(40, { turn: -38, rise: -2 }, { from: [-12, -4.4], to: [-9, -1.4] }, { from: [4.4, 12.4], to: [1.4, 9.4] });
    b.lanes(16, {}, { from: [-9, -1.4], to: [-9, 0.01], right: NONE }, { from: [1.4, 9.4], to: [-0.01, 9], left: NONE });
    for (const at of [140, 150, 160, 170, 180]) b.pillar(at, 0, 2.2);
    b.barrier(152, -11.4, -7.4);
    b.barrier(166, -8.6, -3.8);
    b.barrier(180, -12, -7.4);
    b.springs(8, [150, 9.6], [162, 5.8], [175, 10.6]);
    b.sign(214, 0, Mark.MERGE);
    b.wide = 18;
    b.run(40, { turn: 20, wide: 22 });
    b.pile(256, -5, 3);
    b.pile(266, 5, 3);
    b.run(20, { wide: 26 });
    b.close();

    b.segment('全員開橋');
    b.winch('全員開橋', 34, 14, 9);
    b.wide = 20;
    b.run(66);
    b.depot(62, 7);
    b.stop(100, '終點');
}
