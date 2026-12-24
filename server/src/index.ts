import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { open } from './server';

// 煞不住啦！連線伺服器：npm start（只有這台電腦連得到）或 npm run lan（同一個網路的電腦也連得到）
const args = process.argv.slice(2), option = (name: string, fallback: string) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const port = Number(option('port', process.env.PORT ?? '2567')), lan = args.includes('--lan'), web = resolve(option('web', fileURLToPath(new URL('../../build/web-desktop', import.meta.url))));

try {
    await open(port, lan ? '0.0.0.0' : '127.0.0.1', web);
} catch (e) {
    console.error((e as NodeJS.ErrnoException).code === 'EADDRINUSE' ? `連接埠 ${port} 已經有人在用，請加上 --port 換一個。` : e);
    process.exit(1);
}
console.log(`煞不住啦！連線伺服器已啟動\n這台電腦：http://localhost:${port}/`);
if (lan) {
    const list = Object.values(networkInterfaces()).flat().filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => `http://${n!.address}:${port}/`);
    console.log(`同一個網路的其他電腦：\n${list.map((u) => `  ${u}`).join('\n')}\n連不上時，請在 Windows 防火牆允許 Node.js 使用私人網路。`);
} else console.log('要讓同一個網路的其他電腦連進來，請改用 npm run lan');
console.log('按 Ctrl+C 結束');
