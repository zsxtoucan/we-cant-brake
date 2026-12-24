// 把 Colyseus 用戶端打包給遊戲用：node tools/net/export-sdk.mjs（要先在 server 資料夾執行過 npm install）
// 版本取自 server/package-lock.json，遊戲與伺服器才會是同一版；升級套件之後要重跑一次。
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { uuidOf } from '../mine-lab/lib.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url)), server = join(root, 'server'), { build } = createRequire(join(server, 'package.json'))('esbuild');
const out = await build({
    stdin: { contents: `import { Client } from '@colyseus/sdk'; globalThis.Colyseus = { Client };`, resolveDir: server },
    absWorkingDir: server,
    bundle: true,
    write: false,
    metafile: true,
    minify: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2018',
    legalComments: 'none',
    logLevel: 'warning',
});

// 打包進來的每個套件都要附上授權聲明
const used = [...new Set(Object.keys(out.metafile.inputs).map((f) => f.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1]).filter(Boolean))].sort();
const notes = used.map((name) => {
    const folder = join(server, 'node_modules', name), { version, license } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')), file = readdirSync(folder).find((f) => /^licen[cs]e/i.test(f));
    return `${name} ${version}（${license}）\n${'-'.repeat(60)}\n${file ? readFileSync(join(folder, file), 'utf8').trim() : '套件沒有附授權檔，條款見上面括號。'}\n`;
});
const lib = join(root, 'assets/mine/lib'), meta = join(lib, 'colyseus.js.meta');
mkdirSync(lib, { recursive: true });
// 外掛腳本：在遊戲腳本之前載入，不經過模組系統；編輯器裡用不到
if (!existsSync(meta)) writeFileSync(meta, JSON.stringify({ ver: '2.0.1', importer: 'javascript', imported: true, uuid: uuidOf('lib/colyseus.js'), files: ['.js'], subMetas: {}, userData: { isPlugin: true, loadPluginInEditor: false, loadPluginInWeb: true, loadPluginInNative: true, loadPluginInMiniGame: false } }, null, 2));
writeFileSync(join(lib, 'colyseus.js'), `/* 由 tools/net/export-sdk.mjs 產生，不要手改。內含 ${used.join('、')}；授權聲明在 licenses.txt。 */\n${out.outputFiles[0].text}`);
writeFileSync(join(root, 'build-templates/web-desktop/licenses.txt'), `這個網頁版使用了下列開放原始碼套件：\n\n${notes.join('\n')}`);
console.log(`完成：${(out.outputFiles[0].text.length / 1024).toFixed(0)} KB，${used.join('、')}`);
