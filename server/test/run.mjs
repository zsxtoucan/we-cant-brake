// npm test：先單獨跑房間測試（用真的時間，不能和別人搶 CPU），再同時跑各種網路的畫面同步測試
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const run = (name, ...args) => new Promise((done) => {
    const p = spawn(process.execPath, ['--enable-source-maps', fileURLToPath(new URL(`../build/${name}.mjs`, import.meta.url)), ...args]);
    let text = '';
    p.stdout.on('data', (d) => { text += d; });
    p.stderr.on('data', (d) => { text += d; });
    p.on('close', (code) => done({ code, text }));
});
const LINES = ['同一台電腦', '同一個網路', '台灣一般網路', '無線網路不穩', '水豚大廳', '跨國連線', '一人跨國', '不同幀率', '斷訊', '切分頁', '鎖螢幕', '對時'];
const room = await run('room');
console.log(room.text);
const sync = await Promise.all(LINES.map((line) => run('sync', '60', '8', line)));
console.log(`畫面同步（虛擬網路，每種各玩 8 場、每場 60 秒）\n${sync.map((s) => s.text).join('')}`);
const bad = [room, ...sync].filter((r) => r.code).length;
console.log(bad ? `有 ${bad} 組沒過` : '全部通過');
process.exit(bad ? 1 : 0);
