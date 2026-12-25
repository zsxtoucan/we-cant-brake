import type { Match } from './sim/Match';

/** 難度 1～7。 */
export const stars = (level: number) => '★★★★★★★☆☆☆☆☆☆☆'.slice(7 - level, 14 - level);

export const km = (metres: number, digits = 2) => (metres / 1000).toFixed(digits);

/** 礦區名稱停留幾秒；過了入口幾公尺就不必再顯示 */
const STAY = 3.4, LATE = 260;

/** 進到新的礦區時浮出它的名字，像電影的片名；往回走或掉回存點不會重播。路上的東西一律不解釋，讓玩家自己發現。 */
export class Titles {
    /** 正在顯示哪一區；沒有就是 -1 */
    area = -1;
    /** 顯示了幾秒、多清楚 0～1 */
    age = 0;
    private match: Match | null = null;
    private time = 0;
    private seen = -1;

    /** s 是自己的里程；busy 是現在有更急的東西要看，先不要出來。回傳要顯示的字。 */
    step(match: Match, s: number, dt: number, busy: boolean) {
        const { route: { areas }, team } = match;
        if (match !== this.match || team.time < this.time) { // 換了一場，或從頭來過
            this.match = match;
            this.seen = -1;
        }
        this.time = team.time;
        let k = 0;
        while (k < areas.length - 1 && areas[k + 1].s <= s + 1) k++;
        if (k > this.seen) { this.seen = k; this.age = 0; }
        const { s: from, name } = areas[this.seen];
        this.area = busy || this.age >= STAY || s < from - 8 || s > from + LATE ? -1 : this.seen;
        if (this.area < 0) return '';
        this.age += dt;
        return name;
    }

    /** 淡入淡出 0～1。 */
    get shown() {
        return this.area < 0 ? 0 : Math.max(0, Math.min(1, this.age / 0.5, (STAY - this.age) / 0.9));
    }
}
