import { Rail } from './Course';
import { Arm, Builder, Lane, Mark } from './Layout';
import { TUNE } from './Tuning';

// 高低礦坑：2.4 公里，專門拿來跳。每一段都是 300 公尺；at 從這一段的開頭算起，d 是離中心線往右幾公尺。
// 往下的台階直接衝出去就會飛；往上的要跳，旁邊都留一條斜坡，慢，但是一定上得去。

const { NONE, SOFT, LOW } = Rail;
/** 上層棧道比下層高幾公尺：掉下來剛好落在下層的路上，從下層也跳得回去 */
const UPPER = 2.4;

export function highs(b: Builder) {
    b.area('丘陵礦場', 1, 0);

    b.segment('起伏丘陵');
    b.wall(0.4, 15);
    b.rails(SOFT);
    b.run(40, { hill: 0 });
    b.stop(16, '起點');
    b.rails(LOW);
    b.run(34, { wide: 18, hill: 2 });
    b.sign(72, -8, Mark.JUMP);
    b.sign(72, 8, Mark.JUMP);
    b.run(24);
    b.hurdle(88, -8.8, 8.8);
    b.steps(3, 12, -1, { wide: 16 });
    b.run(30, { turn: 40, hill: 1.8 });
    b.run(16);
    b.steps(2, 14, 1.2, { slope: 5 });
    b.run(14, { wide: 20 });
    b.run(28, { turn: -30, hill: -2 });
    b.run(50, { wide: 24 });
    b.depot(262, 8);
    b.close();

    b.segment('梯田');
    b.run(20, { wide: 18 });
    b.steps(5, 13, -1.3, { turn: 62 });
    b.pile(39, -5, 3);
    b.pile(53, 4.5);
    b.barrier(79, -9, 0.5);
    b.run(22, { wide: 16 });
    b.steps(4, 13, -1.3, { turn: -70, wide: 14 });
    b.barrier(128, -7.6, 0.4);
    b.barrier(154, -0.4, 7);
    b.run(20);
    b.steps(3, 13, 1.2, { slope: 5, side: -1, wide: 17 });
    b.run(32, { turn: 30, hill: 2 });
    b.run(50, { wide: 24 });
    b.depot(264, -8);
    b.close();

    b.area('上下礦道', 2, 1);

    b.segment('上下兩層');
    const upper: Lane = { from: [-12, -4], to: [-12, -4], h0: UPPER, h1: UPPER, left: NONE, right: NONE }, lower: Lane = { from: [-3.9, 10], to: [-3.9, 10], left: NONE };
    /** 上層斷開一截，下層照走。 */
    const broken = (len: number) => { b.hop(len, -12, -4); b.lanes(len, {}, lower); };
    b.run(24, { wide: 20 });
    b.sign(16, -9, Mark.JUMP);
    b.sign(16, 9, Mark.SLOW);
    b.lanes(26, {}, { ...upper, from: [-10, -0.01], h0: 0 }, { ...lower, from: [-0.01, 10] }); // 左邊爬上高架棧道：又快又窄，要連跳兩個斷口；右邊的下層寬，路障多
    b.lanes(30, { turn: 25 }, upper, lower);
    b.boost(60, 10, -12, -4, 19);
    broken(6.5);
    b.lanes(24, { turn: -20 }, upper, lower);
    b.boost(94, 8, -12, -4, 18);
    broken(6.5);
    b.lanes(28, {}, { ...upper, to: [-10, -3] }, { ...lower, to: [-2.9, 10] });
    b.barrier(60, -3.9, 3.4);
    b.barrier(75, 3, 10);
    b.springs(8, [92, 0.5], [92, 7]);
    b.barrier(108, -3.9, 3);
    b.barrier(124, 3.4, 10);
    b.pile(137, 1.5, 3);
    b.wide = 20;
    b.run(25); // 上層走到底，直接跳下來和大家會合
    b.run(40, { turn: 40, hill: 2 });
    b.steps(2, 14, 1.2, { slope: 5 });
    b.run(12, { wide: 22 });
    b.run(50, { wide: 24 });
    b.depot(262, 8);
    b.close();

    b.segment('跳欄與升降機');
    b.run(30, { turn: -30, hill: 2 });
    b.run(40, { wide: 18 });
    b.hurdle(42, -10, 10);
    b.hurdle(62, -9, 9);
    b.run(20, { hill: -1.6, wide: 22 });
    b.rails(SOFT);
    b.stop(94);
    b.ferry('高台升降機', 36, 14, 14, 40, [{ share: 0, time: 2.5 }, { share: 0, time: 2.5 }, { share: 1, time: 9 }], { lift: 20, swap: true });
    b.wide = 14;
    b.rails(LOW);
    b.run(28, { wide: 18 });
    b.steps(2, 14, -1.4);
    b.run(50, { wide: 24 });
    b.depot(262, -8);
    b.close();

    b.area('斷崖高台', 4, 6);

    b.segment('高低跳石');
    b.rails(NONE);
    b.run(26, { wide: 12 });
    b.sign(14, -5.5, Mark.JUMP);
    for (const [gap, h] of [[5.5, -0.8], [4.5, 0.3], [6, -1], [4.5, 0.2], [5.5, 0]]) { // 一塊高一塊低
        b.trench(gap);
        b.run(14, { h0: h, h1: h });
    }
    b.rails(LOW);
    b.run(14, { wide: 16 });
    b.stop(130);
    b.run(24, { turn: 50 });
    b.steps(3, 12, 1.2, { slope: 5, side: -1 });
    b.run(26, { turn: -40, wide: 18 });
    b.sweeper(210, 5.6, 0, undefined, { wide: 1.8, time: 4.4, look: Arm.BALL });
    b.run(28, { hill: 1.8 });
    b.run(50, { wide: 24 });
    b.depot(262, 8);
    b.close();

    b.segment('綁著一起跳');
    b.run(40, { turn: 30, wide: 13, hill: 2 });
    b.run(16);
    b.stop(46);
    b.leash('綁著一起跳', 20, () => { // 兩個人綁著短繩一起跳，底下有護網
        b.net(74, 142, TUNE.netBack);
        b.wide = 8.4;
        b.bridge(16, 8.4);
        b.trench(4.5);
        b.bridge(20, 8.4, { turn: 24 });
        b.trench(4.5);
        b.bridge(20, 8.4, { turn: -24 });
    });
    b.run(14, { wide: 20 });
    b.run(40, { turn: -30, hill: 2.2 });
    b.run(55);
    b.hurdle(212, -9.8, 9.8);
    b.barrier(234, -10, 0);
    b.hurdle(234, 0, 9.8);
    b.run(50, { wide: 24 });
    b.depot(262, -8);
    b.close();

    b.segment('搶高台');
    b.run(24, { wide: 20 });
    b.steps(5, 15, 1.2, { slope: 6 });
    b.barrier(47, 4, 7);
    b.barrier(74, 7, 10);
    b.run(24);
    b.sweeper(112, 6, 0.3, undefined, { wide: 1.8, time: 4, look: Arm.BALL });
    b.steps(4, 16, -1.5, { slope: 6, side: -1, turn: 40 });
    b.run(16, { wide: 16 });
    b.trench(6.5);
    b.run(40.5, { h0: -0.4 });
    b.barrier(232, -8, 0.4);
    b.run(50, { wide: 24 });
    b.depot(262, 8);
    b.close();

    b.area('大俯衝', 5, 5);

    b.segment('大俯衝');
    b.run(20, { wide: 18 });
    b.run(50, { rise: -9 });
    b.boost(30, 12, -9, 9, 20);
    b.sign(62, -8, Mark.JUMP);
    b.sign(62, 8, Mark.JUMP);
    b.leap(7, 25);
    b.steps(4, 13, -1.5);
    b.barrier(148, -9, 0);
    b.run(24, { turn: 45 });
    b.trench(6.5);
    b.run(27.5);
    b.barrier(206, -9, 0.6);
    b.steps(2, 15, 1.2, { slope: 5 });
    b.run(50, { wide: 24 });
    b.close();
}
