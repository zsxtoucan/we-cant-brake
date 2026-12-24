import { EventTarget, game, Game, sys } from 'cc';

const EVENT = 'focus-lost';
const bus = new EventTarget();
const emit = () => bus.emit(EVENT);
let hooked = false;

/**
 * 切換分頁、切到別的視窗或最小化時通知。
 * 之後放開按鍵的事件收不到，按著的鍵要在這時清掉，否則回來時車會自己一直往前衝。
 * 引擎在瀏覽器裡只回報「分頁被藏起來」，切到旁邊的視窗要另外聽 blur；平台差異集中在這裡，遊戲規則不碰瀏覽器物件。
 */
export function onFocusLost(callback: () => void, target: object) {
    if (!hooked) {
        hooked = true;
        game.on(Game.EVENT_HIDE, emit);
        if (sys.isBrowser) window.addEventListener('blur', emit);
    }
    bus.on(EVENT, callback, target);
}

export function offFocusLost(callback: () => void, target: object) {
    bus.off(EVENT, callback, target);
}
