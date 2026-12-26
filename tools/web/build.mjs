// 建置網頁版：node tools/web/build.mjs
// 在專案副本上建置，編輯器開著也不會互相干擾；完成後放到 build/web-desktop（不進 git）。
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../../', import.meta.url)), copy = join(tmpdir(), 'no-brakes-web-build');
const creator = process.env.COCOS_CREATOR ?? 'C:/ProgramData/cocos/editors/Creator/3.8.5/CocosCreator.exe';
const config = fileURLToPath(new URL('./web-desktop.json', import.meta.url)), log = join(copy, 'build.log');
/** Cocos 用結束碼 36 表示建置成功 */
const SUCCESS = 36;

if (!existsSync(creator)) throw new Error(`找不到 Cocos Creator：${creator}（可用環境變數 COCOS_CREATOR 指定）`);
mkdirSync(copy, { recursive: true });
for (const name of ['assets', 'settings', 'build-templates', 'package.json', 'tsconfig.json']) {
    rmSync(join(copy, name), { recursive: true, force: true });
    cpSync(join(project, name), join(copy, name), { recursive: true });
}
// 匯入結果與引擎快取留在副本裡，第二次之後會快很多
for (const name of ['library', 'temp', 'profiles']) if (!existsSync(join(copy, name))) cpSync(join(project, name), join(copy, name), { recursive: true });
rmSync(join(copy, 'build'), { recursive: true, force: true });

console.log('建置中，第一次約需幾分鐘……');
const began = Date.now(), run = spawnSync(creator, ['--project', copy, '--build', `configPath=${config}`], { encoding: 'utf8', maxBuffer: 1 << 28 });
writeFileSync(log, `${run.stdout ?? ''}\n${run.stderr ?? ''}`);
const built = join(copy, 'build', 'web-desktop');
if (run.status !== SUCCESS || !existsSync(join(built, 'index.html'))) {
    console.error(`建置失敗（結束碼 ${run.status}），紀錄在 ${log}`);
    process.exit(1);
}
const out = join(project, 'build', 'web-desktop');
rmSync(out, { recursive: true, force: true });
cpSync(built, out, { recursive: true });
// 和 index.html 一起上傳。曲目由 Web Audio 按場景載入。
cpSync(join(project, 'music'), join(out, 'music'), { recursive: true });

const files = readdirSync(out, { recursive: true }).map((f) => join(out, f)).filter((f) => statSync(f).isFile());
console.log(`完成：${out}\n${files.length} 個檔案，${(files.reduce((n, f) => n + statSync(f).size, 0) / 1048576).toFixed(1)} MB，花了 ${Math.round((Date.now() - began) / 1000)} 秒\n開啟：node tools/web/serve.mjs --open`);
