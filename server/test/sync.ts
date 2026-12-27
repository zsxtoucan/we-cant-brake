import { ServerClock } from '../../assets/mine/scripts/net/ServerClock';
import { hooks, quantile, recover, report, revive, tug, wells } from './measure';
import { dice, Line, LINES } from './world';

// 每台電腦的畫面同步測試，全部在虛擬時間裡跑：node build/sync.mjs [每場秒數] [場數] [只跑名稱含這個字的] [亂數起點]
const [seconds, games, only, seed] = [Number(process.argv[2] ?? 60), Number(process.argv[3] ?? 8), process.argv[4] ?? '', Number(process.argv[5] ?? 100)];
let failed = 0;
const run = (name: string, work: () => void) => { if (name.includes(only)) work(); }, all = (n: number, line: Line) => Array<Line>(n).fill(line);

const judge = (r: ReturnType<typeof report>, most = 5) => {
    if (r.p95 > most || r.hit95 > 35 || r.alone > 0.01) { failed++; console.log(`   ✗ 超過標準：95% 的時間位置差 ${most} cm 以內、撞擊時間差 35 ms 以內、只有一邊看到的事不超過 1%`); }
};

for (const [name, line] of Object.entries(LINES)) run(name, () => {
    const r = report(name, all(4, line), seconds, games, seed);
    if (line.delay <= 12) judge(r);
    if (name === '大廳順暢時') judge(r, 7);
});
run('兩人', () => judge(report('兩人，台灣一般網路', all(2, LINES.台灣一般網路), seconds, games, seed)));
run('六人', () => judge(report('六人，台灣一般網路', all(6, LINES.台灣一般網路), seconds, games, seed)));
run('一人在國外', () => report('一人在國外、三人在台灣', [LINES.台灣一般網路, LINES.跨國連線, LINES.台灣一般網路, LINES.無線網路不穩], seconds, games, seed));
run('不同幀率', () => report('不同幀率：30、144、60', all(3, LINES.台灣一般網路), seconds, games, seed, [30, 144, 60]));
// 1 公里試玩路線：兩人短繩、護網、分成兩條的礦道
run('試玩路線四人', () => judge(report('試玩路線四人，台灣一般網路', all(4, LINES.台灣一般網路), seconds, games, seed, undefined, 1)));
run('試玩路線滿房', () => judge(report('試玩路線滿房，大廳順暢時', all(6, LINES.大廳順暢時), seconds, games, seed, undefined, 1), 7));
// 高低礦坑：台階、矮欄、斷口與上下兩層，一直在跳
run('高低礦坑四人', () => judge(report('高低礦坑四人，台灣一般網路', all(4, LINES.台灣一般網路), seconds, games, seed, undefined, 2)));
run('生命繩', () => {
    for (const [line, most] of [['台灣一般網路', 0.01], ['水豚大廳', 0.05]] as const) if (tug(line, LINES[line], games, seed) > most) { failed++; console.log(`   ✗ 超過標準：最多 ${most * 100}%`); }
});
run('復活', () => {
    for (const [line, most] of [['台灣一般網路', 5], ['大廳順暢時', 8], ['水豚大廳', 20]] as const) {
        const r = revive(line, LINES[line], games, seed);
        if (r.p95 > most || r.swing95 > most || r.hit95 > 35 || r.alone > 0.02 || r.kinds < 5) { failed++; console.log(`   ✗ 超過標準：95% 的時間位置差、頭上的人晃動差都在 ${most} cm 以內、時間差 35 ms 以內、只有一邊看到的不超過 2%，而且敲頭、扣上、跳回、甩開、解開都要出現過`); }
    }
});
run('橋下開閘', () => {
    for (const [line, players, most, odd] of [['台灣一般網路', 2, 5, 0.01], ['台灣一般網路', 4, 5, 0.01], ['大廳順暢時', 4, 8, 0.02], ['水豚大廳', 6, 20, 0.05]] as const) {
        const r = wells(line, LINES[line], players, games, seed);
        if (r.p95 > most || r.low > most || r.late > 35 || r.alone > odd || !r.levers || !r.nets) { failed++; console.log(`   ✗ 超過標準：95% 的時間位置差 ${most} cm 以內、時間差 35 ms 以內、只有一邊看到的不超過 ${odd * 100}%，而且門要開過、護網要接過人`); }
    }
});
run('鬆鉤', () => {
    for (const [line, most] of [['台灣一般網路', 0.01], ['大廳順暢時', 0.02], ['水豚大廳', 0.05]] as const) {
        const r = hooks(line, LINES[line], games, seed);
        if (r.all < 60 || r.alone > most || r.late > 35 || r.kinds < 3) { failed++; console.log(`   ✗ 超過標準：時間差 35 ms 以內、只有一邊看到的不超過 ${most * 100}%`); }
    }
});
run('斷訊', () => recover('網路斷 2 秒', LINES.台灣一般網路, (w, end) => { w.cut[1] = end; }, 2000));
run('切分頁', () => recover('切分頁 5 秒', LINES.台灣一般網路, (w, end) => { w.clients[1].release(); w.frozen[1] = end; }, 5000));
run('鎖螢幕', () => {
    if (recover('鎖螢幕 5 秒（時鐘也停住）', LINES.台灣一般網路, (w, end) => { w.clients[1].release(); w.sleep(1, end); }, 5000) > 1500) { failed++; console.log('   ✗ 醒來 1.5 秒內要恢復'); }
});
run('對時', () => { // 伺服器剛好卡住時會量出一次離譜的結果，不能相信；連續兩次都兜不攏，才是這台電腦的時鐘停過
    const clock = new ServerClock(); let t = 0;
    const ask = (shift: number) => { t += 500; clock.add(t, t + 20 + 5000 + shift, t + 40); return Math.round(clock.at(0) - 5000); };
    const seen = [0, 0, 0, 0, 0, -760, 0, 0, 3000, 3000, 3000].map(ask), ok = seen.join() === '0,0,0,0,0,0,0,0,0,3000,3000';
    console.log(`對時：伺服器卡住 760 ms 時誤差 ${seen[5]} ms，這台電腦睡了 3 秒後第 ${seen.indexOf(3000) - 7} 次量就對回來`);
    if (!ok) { failed++; console.log(`   ✗ 每次量完的誤差 ${seen}`); }
    const cloud = new ServerClock(), roll = dice(7), off: number[] = []; // 大廳的伺服器收到訊息時不會更新時鐘，回報的時刻會晚 0～17 ms
    for (let n = 0; n < 200; n++) { cloud.add(n * 500, n * 500 + 33 + 5000 - roll() * 17, n * 500 + 66); cloud.settle(500); if (n > 24) off.push(Math.abs(cloud.at(0) - 5000)); }
    console.log(`對時：伺服器的時鐘忽快忽慢 17 ms 時，推算的誤差 95% ${quantile(off, 0.95).toFixed(1)} ms、最大 ${Math.max(...off).toFixed(1)} ms`);
    if (quantile(off, 0.95) > 3) { failed++; console.log('   ✗ 要在 3 ms 以內'); }
});
if (failed) process.exitCode = 1;
