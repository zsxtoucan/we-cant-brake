import { _decorator, Camera, Component, DirectionalLight, Light, rendering } from 'cc';
import { platform } from './Platform';
const { ccclass, property } = _decorator;

/**
 * 每一級：3D 畫面的解析度、陰影分幾層、開不開補光燈。第 0 級是原本的畫質。
 * 燈會把附近的東西重畫一次，關掉很省又不明顯，所以最先關；最後一級連陰影都不畫，只留車底的接觸陰影。
 */
const LEVELS: [number, number, boolean][] = [[1, 4, true], [0.8, 3, false], [0.65, 2, false], [0.5, 2, false], [0.4, 0, false]];
/** 平均一幀超過幾毫秒算卡 */
const SLOW = 21;
/** 每次量多久；剛開始、剛換級時先等多久再量 ms */
const SPAN = 1500, SETTLE = 800;
/** 連續幾次都卡才開始降，偶爾頓一下不算 */
const STRIKES = 3;

/**
 * 跑不順時一級一級降低 3D 畫面的細緻度，介面文字維持清楚。用手指玩的裝置螢幕小、點又密，從第 1 級開始。
 * 降到底還是沒有變快，代表是別的原因（例如省電模式限制每秒 30 幀），就恢復原來的畫質，不再嘗試。
 */
@ccclass('AutoQuality')
export class AutoQuality extends Component {
    @property([Camera])
    cameras: Camera[] = [];
    @property(DirectionalLight)
    sun: DirectionalLight = null!;
    @property({ type: [Light], tooltip: '補光燈，跑不順時最先關掉' })
    lamps: Light[] = [];

    private level = 0;
    private last = 0;
    private clock = 0;
    private frames: number[] = [];
    private strikes = 0;
    /** 開始降級之前的幀時間與等級 */
    private base = 0;
    private from = 0;

    /** 3D 畫面的解析度，1 是原本的。 */
    get scale() {
        return LEVELS[this.level][0];
    }

    onLoad() {
        if (!platform.touch) return;
        this.sun.shadowPcf = 2; // 換柔邊方式要重新編譯所有材質，所以只在開始時決定
        this.set(1);
    }

    private set(level: number) {
        const [scale, layers, lamps] = LEVELS[this.level = level];
        for (const camera of this.cameras) Object.assign(camera.getComponent('BuiltinPipelineSettings')!, { shadingScaleEnable: scale < 1, shadingScale: scale });
        this.sun.shadowEnabled = layers > 0;
        if (layers) this.sun.csmLevel = layers;
        for (const lamp of this.lamps) lamp.enabled = lamps;
        rendering.forceResizeAllWindows(); // 讓管線照新的解析度重建貼圖
        this.rest();
    }

    private rest() {
        this.clock = 0;
        this.frames = [];
    }

    update() {
        const now = performance.now(), ms = now - this.last;
        this.last = now;
        if (ms > 1000) this.rest(); // 切到別的分頁再回來
        else if ((this.clock += ms) > SETTLE) this.frames.push(ms);
        if (this.clock < SETTLE + SPAN) return;
        const calm = this.frames.sort((a, b) => a - b).slice(0, Math.ceil(this.frames.length * 0.9)), mean = calm.reduce((a, b) => a + b, 0) / calm.length;
        this.rest();
        this.judge(mean);
    }

    private judge(mean: number) {
        const slow = mean > SLOW;
        if (!slow) this.strikes = 0;
        else if (this.base || ++this.strikes >= STRIKES) {
            if (!this.base) { this.base = mean; this.from = this.level; }
            if (this.level < LEVELS.length - 1) { this.set(this.level + 1); return; }
        }
        if (!this.base) return;
        if (mean > this.base * 0.9) { this.set(this.from); this.enabled = false; }
        this.base = this.strikes = 0;
    }
}
