// 提供一個資料夾裡的網頁檔案。tools/web/serve.mjs（只看畫面）和 server/（連線）共用。
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const TYPES = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
    '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
    '.mp3': 'audio/mpeg',
};
/** 圖片和配樂本來就壓過，其他的先壓縮再傳 */
const PLAIN = new Set(['.png', '.jpg', '.webp', '.mp3']);
/** 檔名帶雜湊（application.412f5.js、_virtual_cc-5FQKzuKR.js）：內容一變檔名就變，可以一直沿用 */
const HASHED = /\.[0-9a-f]{5}\.\w+$|[\\/]cocos-js[\\/].+-[\w-]{8}\.\w+$/;

export function site(folder) {
    const root = resolve(folder), cache = new Map();

    async function load(file) {
        const { mtimeMs } = await stat(file), hit = cache.get(file);
        if (hit?.mtimeMs === mtimeMs) return hit;
        const body = await readFile(file), ext = extname(file).toLowerCase();
        const entry = { mtimeMs, body, tag: `W/"${body.length.toString(36)}-${Math.round(mtimeMs).toString(36)}"`, type: TYPES[ext] ?? 'application/octet-stream', packed: PLAIN.has(ext) ? null : gzipSync(body, { level: 9 }) };
        cache.set(file, entry);
        return entry;
    }

    return async (req, res) => {
        try {
            if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
            const path = normalize(decodeURIComponent(new URL(req.url, 'http://localhost').pathname)), file = join(root, path.endsWith(sep) ? join(path, 'index.html') : path);
            if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
            const { body, packed, tag, type } = await load(file);
            // 只供這台電腦的 Creator 預覽頁載入音樂。
            if (type === 'audio/mpeg' && ['http://localhost:7456', 'http://127.0.0.1:7456'].includes(req.headers.origin)) {
                res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
                res.setHeader('Vary', 'Origin');
            }
            // 其他檔案每次都要重新確認，更新後才不會看到舊版；沒變就回 304，不重傳內容
            const fresh = { ETag: tag, 'Cache-Control': HASHED.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache' };
            if (req.headers['if-none-match'] === tag) { res.writeHead(304, fresh).end(); return; }
            const zip = packed && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
            res.writeHead(200, {
                ...fresh,
                'Content-Type': type,
                'Content-Length': (zip ? packed : body).length,
                ...(zip ? { 'Content-Encoding': 'gzip' } : {}),
            });
            res.end(req.method === 'HEAD' ? undefined : zip ? packed : body);
        } catch (e) {
            res.writeHead(e.code === 'ENOENT' || e.code === 'EISDIR' ? 404 : e instanceof URIError || e.code === 'ERR_INVALID_URL' || e.code === 'ERR_INVALID_ARG_VALUE' ? 400 : 500).end();
        }
    };
}
