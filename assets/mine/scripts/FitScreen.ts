import { _decorator, Component, ResolutionPolicy, screen, view } from 'cc';
const { ccclass } = _decorator;

/** 介面依 1280×720 排版：畫面比 16:9 寬時固定高度、比較窄時固定寬度，任何形狀的螢幕都看得到完整的介面。 */
@ccclass('FitScreen')
export class FitScreen extends Component {
    onEnable() {
        screen.on('window-resize', this.fit, this);
        this.fit();
    }

    onDisable() {
        screen.off('window-resize', this.fit, this);
    }

    private fit() {
        const { width, height } = screen.windowSize, design = view.getDesignResolutionSize();
        view.setResolutionPolicy(width * design.height > height * design.width ? ResolutionPolicy.FIXED_HEIGHT : ResolutionPolicy.FIXED_WIDTH);
    }
}
