import { Fx } from './Events';
import type { GongGate } from './Layout';
import type { Match } from './Match';
import { wipe } from './State';
import { TUNE } from './Tuning';

/** 拉環在門前幾公尺、離地幾公尺 */
const AHEAD = 1.4, HEIGHT = 1.45;

class Lights {
    /** 左、右的拉環從什麼時候開始被拉緊，供畫面播搖擺；沒有人拉是 0，早就開過的是 -1 */
    left = 0;
    right = 0;
    /** 兩邊一起拉緊幾秒了 */
    both = 0;
    open = false;
}

/** 雙鑼門：兩位不同的玩家，各用連接繩鉤住一側的拉環，同時拉緊才會開。每個人只有一條繩子，一個人輪流拉兩邊開不了。 */
export class GongGame {
    readonly lights = new Lights();
    /** 左、右拉環的位置 */
    readonly rings: { x: number; y: number; z: number }[];

    constructor(readonly gate: GongGate, private readonly match: Match) {
        const { path } = match.course;
        this.rings = [-1, 1].map((dir) => { const { x, y, z } = path.place(gate.s - AHEAD, dir * (gate.half + gate.side) / 2, 0); return { x, y: y + HEIGHT, z }; });
    }

    reset(at: number) {
        const { gate, match, lights } = this, gang = match.gangs[gate.group];
        wipe(lights);
        wipe(gang);
        if (at > gate.s) {
            lights.left = lights.right = -1;
            lights.open = true;
            gang.halt = match.route.groups[gate.group];
            gang.stop = 1;
        }
    }

    /** 門還沒開，里程 s 在拉鑼的場地裡：左右鍵只拉拉環，也不會合車。 */
    near(s: number) {
        const { gate } = this;
        return !this.lights.open && s >= gate.s - gate.long - 14 && s < gate.s;
    }

    /** 誰把 side 那一側（0 左、1 右）的拉環拉緊了；沒有是 -1。拉緊之後稍微鬆一點還算，不會閃來閃去。 */
    puller(side: number) {
        const { lights, match: { grapple, gongs, roster } } = this, post = gongs.indexOf(this) * 2 + side + 1, need = TUNE.ringTaut - ((side ? lights.right : lights.left) ? 1 : 0);
        return roster.find((i) => grapple.lines[i].on && grapple.lines[i].post === post && grapple.length(i)!.far >= need) ?? -1;
    }

    step(dt: number) {
        const { gate, lights, match, rings } = this, { team, gangs } = match;
        if (lights.open) return;
        const pull = [this.puller(0), this.puller(1)];
        pull.forEach((i, side) => {
            const key = side ? 'right' : 'left', { x, y, z } = rings[side];
            if (i >= 0 && !lights[key]) match.fx(Fx.GONG, i, -1, side ? 1 : -1, 0, x, y + 1.2, z, 0.35);
            lights[key] = i < 0 ? 0 : lights[key] || team.time;
        });
        lights.both = pull[0] >= 0 && pull[1] >= 0 ? lights.both + dt : 0;
        if (lights.both < TUNE.ringTime) return;
        lights.open = true; // 繩子在下一步自己收掉
        gangs[gate.group].halt = match.route.groups[gate.group];
        match.fx(Fx.GONG, pull[0], pull[1], 0, 1);
    }
}
