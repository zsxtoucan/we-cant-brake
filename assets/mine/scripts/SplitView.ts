import { _decorator, Camera, Component, Layers, Node, RenderTexture, screen, Sprite, SpriteFrame, UITransform } from 'cc';
const { ccclass, property } = _decorator;

/**
 * 畫面切換：0 左右分割、1 只看 P1、2 只看 P2。
 * 內建管線的後製會處理整個視窗，兩個鏡頭不能直接各畫半邊，所以分割時各自畫到貼圖再並排貼上。
 */
@ccclass('SplitView')
export class SplitView extends Component {
    @property({ type: [Camera], tooltip: 'P1、P2 的鏡頭' })
    cameras: Camera[] = [];

    @property({ type: Node, tooltip: '放分割畫面的節點；要排在介面內容之前，才不會蓋住介面' })
    layer: Node | null = null;

    mode = 1;
    private readonly sprites: Sprite[] = [];
    private readonly textures: RenderTexture[] = [];
    private width = 0;
    private height = 0;

    start() {
        this.show(this.mode);
    }

    show(mode: number) {
        this.mode = mode;
        this.layer!.active = mode === 0;
        if (mode === 0) this.fit();
        this.cameras.forEach((c, i) => {
            c.targetTexture = mode === 0 ? this.textures[i] : null;
            c.node.active = c.enabled = mode === 0 || mode === i + 1; // 沒在用的鏡頭整個關掉，不用每一幀跟著車子
        });
    }

    lateUpdate() {
        if (this.mode === 0) this.fit();
    }

    /** 視窗大小變了就換新貼圖：沿用舊貼圖改尺寸的話，精靈會繼續綁著已釋放的那張而變黑。 */
    private fit() {
        const size = screen.windowSize, canvas = this.getComponent(UITransform)!;
        if (size.width === this.width && size.height === this.height) return;
        this.width = size.width;
        this.height = size.height;
        const old = this.textures.splice(0);
        this.cameras.forEach((c, i) => {
            const texture = new RenderTexture(), frame = new SpriteFrame(), sprite = this.sprites[i] ??= this.pane(i);
            texture.reset({ width: Math.max(2, Math.floor(size.width / 2)), height: Math.max(2, size.height) });
            this.textures.push(texture);
            frame.packable = false;
            frame.texture = texture;
            sprite.spriteFrame?.destroy();
            sprite.spriteFrame = frame;
            sprite.getComponent(UITransform)!.setContentSize(canvas.width / 2, canvas.height);
            sprite.node.setPosition((i - 0.5) * canvas.width / 2, 0, 0);
            if (c.targetTexture) c.targetTexture = texture;
        });
        for (const t of old) t.destroy();
    }

    private pane(i: number) {
        const node = new Node('Pane' + (i + 1));
        node.layer = Layers.Enum.UI_2D;
        node.setParent(this.layer);
        const sprite = node.addComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        return sprite;
    }

    onDestroy() {
        for (const t of this.textures) t.destroy();
    }
}
