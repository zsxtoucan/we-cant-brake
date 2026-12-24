import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { site } from '../../tools/web/site.mjs';
import { MineRoom } from './MineRoom';

export const ROOM = 'mine';

/** web 是網頁版的資料夾；同一個網址既能開遊戲也能連線，不必另外設定。 */
export async function open(port: number, host: string, web: string) {
    const http = createServer(), pages = site(web);
    const server = new Server({
        greet: false,
        // 每 2 秒確認一次連線還活著，連續兩次沒回應就當斷線，才不會讓隊友對著不動的車等太久
        transport: new WebSocketTransport({ server: http, pingInterval: 2000, pingMaxRetries: 2, maxPayload: 1024 }),
        express: (app: { disable(name: string): void; use(handler: (req: any, res: any) => void): void }) => {
            app.disable('x-powered-by');
            app.use((req, res) => {
                if (existsSync(join(web, 'index.html'))) return pages(req, res);
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('伺服器已啟動，但還沒有網頁版。請先在專案資料夾執行 node tools/web/build.mjs');
            });
        },
    });
    server.define(ROOM, MineRoom);
    await server.listen(port, host);
    return { server, http, port: (http.address() as { port: number }).port };
}
