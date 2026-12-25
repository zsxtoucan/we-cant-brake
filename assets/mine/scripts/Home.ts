/** 每 200 公尺一格：水面與岩漿的花紋跟著座標鋪，搬整格才不會跳一下 */
const GRID = 200;
/** 玩家離畫面的原點超過幾公尺就搬 */
const FAR = 260;

/**
 * 畫面的原點在規則座標的哪裡（公尺）。路線有好幾公里長，離原點太遠時顯示卡的小數不夠用，貼在一起的面會互相穿插、閃爍；
 * 所以原點跟著玩家搬，規則的座標不變。節點的世界位置 = 規則的座標 − home，只有 DuoMatch 會搬它。
 */
export const home = { x: 0, z: 0 };

/** 玩家在規則座標的 (x, z)。太遠了就搬到附近並回傳 true。 */
export function follow(x: number, z: number) {
    if (Math.abs(x - home.x) < FAR && Math.abs(z - home.z) < FAR) return false;
    home.x = Math.round(x / GRID) * GRID;
    home.z = Math.round(z / GRID) * GRID;
    return true;
}
