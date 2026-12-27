// 把網頁版和房間程式放進「水豚遊戲大廳」專案：node tools/hub/sync.mjs <大廳的 web-deploy 資料夾>
//   build/web-desktop       → static/no-brakes（已經組好的 build/cloudflare 也一起更新）
//   房間程式與共用的規則     → src/no-brakes
//   大廳的卡片每次都換成最新的文字；房間列表、網址、傳輸與 Durable Object 設定只在第一次加上，重複執行不會再改
// 只改檔案，不會上線。要先執行 node tools/web/build.mjs。
import { access, cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../../', import.meta.url)), target = process.argv[2], exists = (path) => access(path).then(() => true, () => false);
if (!target) throw new Error('請指定大廳的 web-deploy 資料夾：node tools/hub/sync.mjs <大廳的 web-deploy 資料夾>');
const hub = resolve(target), web = join(project, 'build/web-desktop');
for (const file of ['wrangler.toml', 'src/worker.mjs', 'static/index.html', 'static/lobby/rooms.js']) if (!await exists(join(hub, file))) throw new Error(`這裡不是大廳專案，找不到 ${file}：${hub}`);
if (!await exists(join(web, 'index.html'))) throw new Error('還沒有網頁版，請先執行 node tools/web/build.mjs');

/** 改一個檔案；check 已經在裡面就跳過，對不上原本的內容就停下來，不亂改。start 是還沒有這個檔案時的內容。 */
async function patch(file, check, change, start) {
    const path = join(hub, file), text = start === undefined || await exists(path) ? await readFile(path, 'utf8') : start;
    if (text.includes(check)) return;
    const next = change(text);
    if (next === text) throw new Error(`${file} 和預期的不一樣，沒有修改，請手動加入「${check}」`);
    await writeFile(path, next);
    console.log(`已修改 ${file}`);
}

/** Cloudflare 不壓縮 .bin（模型），換成它會壓縮的類型，第一次打開才不用多下載 7 MB。不要在這裡設長時間快取：更新的那幾秒可能拿到 404，瀏覽器會連 404 一起記住 */
const HEADERS = `# 煞不住啦！（由煞不住啦！專案的 tools/hub/sync.mjs 加上）
/no-brakes/*.bin
  Content-Type: application/x-protobuf
`;

/** 大廳首頁上的卡片，n 是第幾張（決定進場動畫的先後） */
const CARD = (n) => `      <article class="card" style="--i:${n}" data-kicker="合作踩球" data-line="球煞不住了…" data-sub="前面是斷橋。抓緊隊友，別把他撞下去。">
        <div class="cover">
          <img src="/lobby/cover-nobrakes.webp" width="960" height="640" alt="三隻戴礦工帽的絨毛動物踩著彩色大球，從礦坑的台階上一起飛下來" loading="lazy">
          <div class="cover-top"><span class="genre">2～6 人合作競速</span></div>
          <div class="cover-bottom"><strong>煞不住啦！</strong><span>No Brakes!</span></div>
        </div>
        <div class="card-body">
          <h2 class="sr-only">煞不住啦！</h2>
          <p class="desc">2～6 個人各踩一顆煞不太住的球。兩人合體踩大球，左邊管左轉、右邊管右轉。拉隊友上來，再一起開橋、搭渡台，闖過八個礦區、14.4 公里，衝到終點。另外有一條 2.4 公里的高低礦坑，一路跳上跳下。走到一半可以下次再接著玩，電腦和平板都能玩。</p>
          <div class="card-foot"><a class="play" href="/no-brakes/">開始遊戲 <span class="arrow" aria-hidden="true">→</span></a></div>
        </div>
      </article>
`;

/** 加上卡片；已經有了就換成現在的文字，位置不動。 */
async function card(file) {
    const path = join(hub, file), text = await readFile(path, 'utf8'), old = text.split(/(?=^      <article class="card")/m).find((part) => part.includes('href="/no-brakes/"'));
    const end = '</article>\n', mine = old?.slice(0, old.indexOf(end) + end.length), n = mine ? /--i:(\d+)/.exec(mine)[1] : text.split('class="card"').length - 1;
    const next = mine ? text.replace(mine, () => CARD(n)) : text.replace(/(<\/article>\n)(    <\/section>\n)/, (_, close, rest) => close + CARD(n) + rest);
    if (!next.includes('href="/no-brakes/"')) throw new Error(`${file} 和預期的不一樣，沒有修改，請手動加入卡片`);
    if (next === text) return;
    await writeFile(path, next);
    console.log(`已修改 ${file}`);
}

// ---------- 遊戲網頁 ----------
const sites = ['static', ...(await exists(join(hub, 'build/cloudflare/index.html')) ? ['build/cloudflare'] : [])];
for (const site of sites) {
    const to = join(hub, site, 'no-brakes');
    await rm(to, { recursive: true, force: true });
    await cp(web, to, { recursive: true });
    const page = await readFile(join(to, 'index.html'), 'utf8');
    await writeFile(join(to, 'index.html'), page.replace('</title>', '</title>\n    <meta name="hub" content="/" data-rooms="/api/no-brakes">')); // 遊戲看到這一行，就知道要用大廳的房間
    await cp(join(project, 'tools/hub/cover.webp'), join(hub, site, 'lobby/cover-nobrakes.webp'));
    await patch(`${site}/_headers`, '/no-brakes/', (t) => [t.trimEnd(), HEADERS].filter(Boolean).join('\n\n'), '');
    await patch(`${site}/lobby/rooms.js`, "key: 'noBrakes'", (t) => t.replace('\n];', "\n  { key: 'noBrakes', name: '煞不住啦！', api: '/api/no-brakes/rooms', path: '/no-brakes/', link: true, tint: '#ff8a4c' },\n];"));
    await card(`${site}/index.html`);
}

// ---------- 房間程式 ----------
const src = join(hub, 'src/no-brakes'), rules = 'assets/mine/scripts/sim';
const files = ['server/src/hub.ts', 'server/src/RoomCore.ts', 'server/src/Authority.ts', 'assets/mine/scripts/net/Protocol.ts', ...(await readdir(join(project, rules))).filter((f) => f.endsWith('.ts')).map((f) => `${rules}/${f}`)];
await rm(src, { recursive: true, force: true });
for (const file of files) {
    await mkdir(join(src, file, '..'), { recursive: true });
    await cp(join(project, file), join(src, file));
}
await writeFile(join(src, 'README.md'), '這個資料夾由「煞不住啦！」專案的 `tools/hub/sync.mjs` 產生。請在那邊修改再同步，不要直接改這裡。\n');

// ---------- 接上大廳 ----------
await patch('src/worker.mjs', './no-brakes/server/src/hub.ts', (t) => t
    .replace("import { isVideo, serveVideo }", "import { noBrakesRoute, NO_BRAKES_PREFIX } from './no-brakes/server/src/hub.ts';\nexport { NoBrakesRoom } from './no-brakes/server/src/hub.ts';\nimport { isVideo, serveVideo }")
    .replace("            if (pathname.startsWith('/api/reverse-island/')) {", "            if (pathname.startsWith(NO_BRAKES_PREFIX)) return await noBrakesRoute(request, env, { listRooms, registerRoom });\n            if (pathname.startsWith('/api/reverse-island/')) {"));
await patch('wrangler.toml', 'NoBrakesRoom', (t) => `${t.trimEnd()}

# 煞不住啦！的房間（程式在 src/no-brakes，由煞不住啦！專案的 tools/hub/sync.mjs 同步過來）。
[[durable_objects.bindings]]
name = "NO_BRAKES_ROOMS"
class_name = "NoBrakesRoom"

[[migrations]]
tag = "v${Math.max(0, ...[...t.matchAll(/^tag = "v(\d+)"/gm)].map((m) => Number(m[1]))) + 1}"
new_sqlite_classes = ["NoBrakesRoom"]
`);
console.log(`完成：${hub}\n網頁 ${sites.map((s) => `${s}/no-brakes`).join('、')}，房間程式 ${files.length} 個檔案。還沒有上線。`);
