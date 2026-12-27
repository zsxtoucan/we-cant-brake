// npm test：先單獨跑房間測試（用真的時間，不能和別人搶 CPU），再同時跑 2～6 人的規則測試與各種網路的畫面同步測試
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

const run = (name, ...args) => new Promise((done) => {
    const p = spawn(process.execPath, ['--enable-source-maps', fileURLToPath(new URL(`../build/${name}.mjs`, import.meta.url)), ...args]);
    let text = '';
    p.stdout.on('data', (d) => { text += d; });
    p.stderr.on('data', (d) => { text += d; });
    p.on('close', (code) => done({ code, text }));
});
/** 每種線路各玩 8 場，輪流從不同的段落出發 */
const LINES = ['六人', '生命繩', '復活', '鬆鉤', '橋下開閘', '跨國連線', '一人在國外', '水豚大廳', '大廳順暢時', '無線網路不穩', '台灣一般網路', '同一台電腦', '同一個網路', '不同幀率', '兩人', '試玩路線四人', '試玩路線滿房', '高低礦坑四人', '斷訊', '切分頁', '鎖螢幕', '對時'];
const RULES = ['2 人走完', '3 人走完', '4 人走完', '5 人走完', '6 人走完', '亂開加上隨機進出（1）', '亂開加上隨機進出（2）', '亂開加上隨機進出（3）', '試玩路線亂開', '高低礦坑', '介面文字', '!走完,亂開,介面文字,高低礦坑'];

const room = await run('room');
console.log(room.text);
const jobs = [...RULES.map((part) => () => run('rules', part)), ...LINES.map((line) => () => run('sync', '30', '8', line))], results = [];
let next = 0;
await Promise.all(Array.from({ length: Math.min(jobs.length, availableParallelism()) }, async () => { while (next < jobs.length) { const i = next++; results[i] = await jobs[i](); } }));
console.log(results.slice(0, RULES.length).map((r) => r.text).join(''));
console.log(`畫面同步（虛擬網路，每種各玩 8 場、每場 30 秒）\n${results.slice(RULES.length).map((s) => s.text).join('')}`);
const bad = [room, ...results].filter((r) => r.code).length;
console.log(bad ? `有 ${bad} 組沒過` : '全部通過');
process.exit(bad ? 1 : 0);
