import { director, Director } from 'cc';
import { DEBUG, EDITOR, NATIVE } from 'cc/env';

/**
 * 繞過 Cocos 3.8.5 新渲染管線在網頁上的四個問題，引擎修好之後整個檔案可以直接刪掉。
 *
 * 1. 只有除錯版會整理「這一幀用到哪些畫布」（web-pipeline.ts 的 compile），正式版的名單永遠是空的，
 *    於是每一幀都把陰影圖和整張畫面銷毀再重建，還逼 CPU 停下來等顯示卡。
 *    → 正式版也把名單列出來，沒列到的照原本的規則由引擎釋放。
 * 2. 繪製步驟是用大小當鑰匙記住的，換一次視窗大小就多一組，舊的從不清掉，還一直抓著舊畫布。
 *    → 這一幀沒用到的步驟就丟掉，並刪除它自己建立的畫布。
 * 3. 第二台攝影機看到同一盞燈時，拿到的是燈的編號，不是它在資料裡的位置（scene-culling.ts 的 addLight 漏乘大小），
 *    左右分割的右半邊會照錯燈。
 *    → 補上乘法。
 * 4. 同樣的東西合起來畫時（instancing），每一種網格在每個繪製佇列裡都會留一份緩衝，網格刪掉了也不清（instanced-buffer.ts 只歸零）。
 *    路是邊開邊搭的，每開一趟就多兩萬份，記憶體一直漲，每一幀也越來越慢。
 *    → 一陣子沒用到的就刪掉；之後又需要時，引擎會自己再建。
 *
 * 這幾處都沒有公開的介面，只能碰引擎內部物件，所以每一步都先確認東西存在；找不到就維持引擎原本的做法。
 */
let patched: any = null;
let lights: any = null;
let buffers: any = null;

/** 合起來畫的緩衝連續幾幀沒用到就刪掉 */
const UNUSED = 120;

/** 這一幀的繪製步驟；步驟上記著它畫到哪些畫布、讀哪些畫布 */
function rasterPasses(pipeline: any): any[] {
    const passes: any[] = [];
    for (const vertex of pipeline.renderGraph?.x ?? []) if (vertex.j?.rasterViews) passes.push(vertex.j);
    return passes;
}

function listCanvases(uses: string[], passes: any[]) {
    for (const pass of passes) {
        for (const name of pass.rasterViews.keys()) uses.push(name);
        for (const name of pass.computeViews?.keys() ?? []) uses.push(name);
    }
}

function dropOldPasses(known: Map<number, any>, passes: any[]) {
    const now = new Set(passes.map((pass) => pass.hashValue));
    // 視窗與攝影機貼圖的畫布是它們自己的，不能代為刪除
    const shared = new Set(director.root!.windows.map((window) => window.framebuffer));
    known.forEach((pass, hash) => {
        if (!pass.framebuffer || now.has(hash)) return;
        known.delete(hash);
        if (!shared.has(pass.framebuffer)) pass.framebuffer.destroy();
    });
}

function tidyEveryFrame(pipeline: any) {
    patched = pipeline;
    const { compile } = pipeline;
    if (typeof compile !== 'function') return;
    pipeline.compile = function () {
        compile.call(this);
        const passes = rasterPasses(this), known = this._executor?._context?.devicePasses;
        if (!passes.length) return;
        if (!DEBUG && this.resourceUses) listCanvases(this.resourceUses, passes);
        if (known) dropOldPasses(known, passes);
    };
}

function fixLightOffset(resource: any) {
    if (!resource || resource === lights) return;
    lights = resource;
    const { addLight } = resource;
    if (typeof addLight !== 'function' || !resource.lightIndex || !resource.elementSize) return;
    resource.addLight = function (light: unknown, ...rest: unknown[]) {
        const known = this.lightIndex.get(light);
        return known === undefined ? addLight.call(this, light, ...rest) : known * this.elementSize;
    };
}

function dropUnusedBuffers(queues: any) {
    const sample = queues?.data?.[0]?.opaqueInstancingQueue?.instanceBuffers?.[0], type = sample && Object.getPrototypeOf(sample);
    if (!type || type === buffers) return;
    buffers = type;
    const { clear } = type;
    if (typeof clear !== 'function') return;
    type.clear = function () { // 引擎每一幀開始時呼叫，這時 count 還是上一幀用了幾個
        const list = this.instances;
        let n = 0;
        for (const item of list) {
            item.unused = item.count ? 0 : (item.unused ?? 0) + 1;
            if (item.unused < UNUSED) { list[n++] = item; continue; }
            item.vb.destroy();
            item.ia.destroy();
        }
        list.length = n;
        clear.call(this);
    };
}

if (!EDITOR && !NATIVE) {
    director.on(Director.EVENT_BEFORE_DRAW, () => {
        const pipeline = director.root?.pipeline as any;
        if (!pipeline) return;
        if (pipeline !== patched) tidyEveryFrame(pipeline);
        fixLightOffset(pipeline._executor?._context?.lightResource);
        dropUnusedBuffers(pipeline._executor?._context?.culling?.cullingPools?.renderQueueRecycle);
    });
}
