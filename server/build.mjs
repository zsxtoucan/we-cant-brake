// 把伺服器與測試各打包成一個檔案，和遊戲共用 assets/mine/scripts 裡的規則：node build.mjs [index|rules|sync|room|track]
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const ENTRIES = { index: 'src/index.ts', rules: 'test/rules.ts', sync: 'test/sync.ts', room: 'test/room.ts', track: 'test/track.ts' }, only = process.argv[2];
await build({
    absWorkingDir: fileURLToPath(new URL('.', import.meta.url)),
    entryPoints: Object.fromEntries(Object.entries(ENTRIES).filter(([name]) => !only || name === only)),
    outdir: 'build',
    outExtension: { '.js': '.mjs' },
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    packages: 'external',
    sourcemap: true,
    logLevel: 'warning',
    tsconfigRaw: {},
});
