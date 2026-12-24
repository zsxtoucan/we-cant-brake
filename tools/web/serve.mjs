// 在本機開啟網頁版（只能單機練習；要連線請用 server/）：node tools/web/serve.mjs [--port 8080] [--dir build/web-desktop] [--open]
// 只提供建置資料夾裡的檔案，而且只有這台電腦連得到。
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { site } from './site.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const root = resolve(option('dir', fileURLToPath(new URL('../../build/web-desktop', import.meta.url))));
const port = Number(option('port', 8080));

if (!existsSync(join(root, 'index.html'))) {
    console.error(`找不到網頁版：${root}\n請先執行 node tools/web/build.mjs`);
    process.exit(1);
}

const server = createServer(site(root));
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `連接埠 ${port} 已經有人在用，請加上 --port 換一個。` : e.message); process.exit(1); });
server.listen(port, '127.0.0.1', () => {
    const url = `http://localhost:${port}/`;
    console.log(`煞不住啦！網頁版：${url}\n按 Ctrl+C 結束`);
    if (args.includes('--open')) spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore' });
});
