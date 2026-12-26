import { math, Node, Vec3 } from 'cc';
import type { DuoMatch } from './DuoMatch';
import { home } from './Home';
import { Role } from './sim/Cart';
import { Fx, GameEvent } from './sim/Events';
import { Pull } from './sim/Grapple';
import { TUNE } from './sim/Tuning';
import type { Speaker } from './Speaker';
const { clamp01, lerp } = math;

/** 自己的、別人的繩子多大聲；離幾公尺剩一半；最多偏到左右耳的幾成 */
const MINE = 1.3, OTHERS = 0.65, HALF = 14, WIDE = 0.65;
/** 吱嘎聲重複一輪幾秒；繩身響起來是哪幾個音：Hz、多大聲、幾秒消失 */
const LOOP = 3.4, BODY = [[340, 0.7, 0.012], [790, 1, 0.007], [1510, 0.55, 0.004]];
/** 鐵鉤敲到鐵環的音：Hz、多大聲、響幾秒 */
const IRON = [[1870, 0.07, 0.16], [2930, 0.05, 0.11], [4310, 0.035, 0.07], [6120, 0.02, 0.04]];
/** 縮回幾公尺以上才算鬆過；拉直的那一刻，至少多快才聽得到「繃」一聲 m/s */
const LOOSE = 0.5, JERK = 1.2;
/** 音量幾秒跟上；畫面停住（切到別的分頁）幾秒後自己安靜 */
const FOLLOW = 0.04, STALL = 0.25;
/** 快斷的警報從幾 Hz 開始，斷掉那一刻高幾倍 */
const ALARM = 210, RISE = 3;

/** 會響一聲的事 */
const HEARD = [Fx.THROW, Fx.HOOK, Fx.MISS, Fx.UNHOOK, Fx.SNAPPED, Fx.CLASPED, Fx.YANK];

/** 一條鉤著人的繩子一直在響的部分，和它上一次多長 */
interface Strand {
    level: AudioParam; pan: AudioParam;
    creak: AudioBufferSourceNode; creaks: AudioParam; bright: AudioParam;
    whine: OscillatorNode; whines: AudioParam;
    far: number; rate: number; loose: boolean;
}

/**
 * 連接繩的聲音，不用看也知道繩子怎麼了：鬆的不出聲，拉直時「繃」一下，越繃越緊就吱嘎作響，
 * 快斷時多一個越來越高的警報，縮回安全長度馬上停。吊著人的生命繩拉不斷，只有收放時的低沉吱嘎聲，沒有警報。
 * 一直在響的照規則現在的狀態算，不跟著事件，連線校正之後才不會對不起來；丟出、鉤住、鬆開、斷掉各響一次。
 */
export class RopeSound {
    private readonly strands: (Strand | null)[] = [];
    private grain: AudioBuffer | null = null;
    private readonly way = new Vec3();

    constructor(private readonly speaker: Speaker) {}

    /** 每一幀在連接繩擺好之後呼叫。 */
    present(game: DuoMatch, dt: number) {
        const audio = this.speaker.live;
        if (!audio) return;
        const { grapple, carts } = game.rules, quiet = game.menuOn;
        this.grain ??= creaking(audio);
        game.shots.forEach((_, i) => {
            const l = grapple.lines[i], end = l.on && !quiet ? grapple.length(i) : null;
            if (!end) return this.stop(i, audio);
            const strand = this.strands[i] ??= this.start(audio, this.grain!), t = audio.currentTime, { loud, side } = this.hear(game, i, l.to - 1);
            const diver = !l.lock ? -1 : carts[i].role === Role.DIP ? i : carts[l.to - 1].role === Role.DIP ? l.to - 1 : -1, far = diver < 0 ? end.far : -carts[diver].y;
            if (strand.far < Infinity && dt > 0) strand.rate = lerp(strand.rate, math.clamp((far - strand.far) / dt, -12, 12), clamp01(dt * 10));
            strand.far = far;
            follow(strand.pan, side, t);
            follow(strand.level, loud, t, true);
            if (l.lock) { // 生命繩：繞過井口的滾筒，放下、拉起的時候才響
                const busy = diver < 0 ? 0 : clamp01(Math.abs(strand.rate) / 1.6);
                follow(strand.creaks, busy && 0.05 + 0.2 * busy, t);
                follow(strand.creak.playbackRate, 0.55 + 0.2 * busy, t);
                follow(strand.bright, 900, t);
                follow(strand.whines, 0, t);
                return;
            }
            const tight = clamp01((far - TUNE.lineLength) / (TUNE.lineLimit - TUNE.lineLength)), heat = clamp01(l.over / TUNE.lineTime), limit = grapple.pull(i) === Pull.LIMIT;
            if (far < TUNE.lineLength - LOOSE) strand.loose = true;
            else if (strand.loose && far > TUNE.lineLength) {
                strand.loose = false;
                if (strand.rate > JERK) this.jerk(loud, side, clamp01(strand.rate / 9));
            }
            follow(strand.creaks, tight && 0.24 * tight * tight + 0.07 * clamp01(Math.abs(strand.rate) / 5), t);
            follow(strand.creak.playbackRate, 0.8 + 0.6 * tight + 0.3 * heat, t);
            follow(strand.bright, 900 + 2400 * tight * tight, t);
            follow(strand.whines, limit ? 0.07 + 0.11 * heat : 0, t);
            follow(strand.whine.frequency, ALARM * RISE ** heat, t);
        });
    }

    /** 剛發生的事，各響一聲。 */
    play(game: DuoMatch, { type, a, b, p }: GameEvent) {
        const { speaker } = this;
        if (HEARD.indexOf(type) < 0 || !speaker.live || game.menuOn) return;
        const { loud, side } = this.hear(game, a, b);
        if (loud < 0.02) return;
        const out = () => speaker.spot(loud * (0.9 + 0.2 * Math.random()), side).input;
        if (type === Fx.THROW) { // 彈簧把鉤子射出去，咻一聲
            const to = out();
            speaker.tone(to, 'triangle', { from: 260, to: 95, loud: 0.2, length: 0.09 });
            speaker.hiss(to, 1.4, { from: 750, to: 2900, loud: 0.34, length: 0.2 });
        } else if (type === Fx.HOOK) this.clasp(out(), 1, 1);
        else if (type === Fx.CLASPED) { // 扣成生命繩：比較低、比較重
            this.clasp(out(), 0.62, 1.5);
            this.jerk(loud, side, 0.8);
        } else if (type === Fx.MISS) { // 掉在地上，再捲回來
            const to = out();
            this.clank(to, 0.55, 0.9, 0);
            this.reel(to, 0.06);
        } else if (type === Fx.UNHOOK) {
            const to = out();
            this.clank(to, 1.25, 0.9, 0);
            this.reel(to, 0.05);
        } else if (type === Fx.SNAPPED) { // 啪一聲斷掉，兩頭彈回去
            const to = out();
            speaker.hiss(to, 0.5, { from: 3800, to: 1300, loud: 0.72, length: 0.13 });
            speaker.tone(to, 'sawtooth', { from: 640, to: 90, loud: 0.17, length: 0.42 });
            speaker.tone(to, 'triangle', { from: 300, to: 60, loud: 0.34, length: 0.3 });
            speaker.hiss(to, 1.6, { from: 2600, to: 520, loud: 0.3, length: 0.3, wait: 0.07 });
        } else if (type === Fx.YANK) this.jerk(loud, side, clamp01(p / 6)); // 全隊的安全繩：有人掉下去，把旁邊的人扯了一下
    }

    // ---------- 一聲一聲的 ----------

    /** 鉤爪扣上：先碰到，再卡緊。 */
    private clasp(out: AudioNode, pitch: number, loud: number) {
        this.clank(out, pitch * 0.86, loud * 0.5, 0);
        this.clank(out, pitch, loud, 0.045);
        this.speaker.tone(out, 'triangle', { from: 330 * pitch, to: 140 * pitch, loud: 0.2 * loud, length: 0.12, wait: 0.045 });
    }

    private clank(out: AudioNode, pitch: number, loud: number, wait: number) {
        for (const [hz, level, length] of IRON) this.speaker.tone(out, 'sine', { from: hz * pitch * 1.03, to: hz * pitch, loud: level * loud, length, wait });
    }

    /** 捲回來：棘輪越轉越快。 */
    private reel(out: AudioNode, wait: number) {
        for (let k = 0, t = wait; k < 7; k++, t += 0.042 - k * 0.003) this.speaker.hiss(out, 5, { from: 2300 + k * 160, to: 1900 + k * 160, loud: 0.42, length: 0.022, wait: t });
    }

    /** 鬆鬆的繩子一下子拉直：悶悶的一聲「繃」，加上繩子擠在一起的吱嘎。 */
    private jerk(loud: number, side: number, hard: number) {
        const { speaker } = this, audio = speaker.live!, out = speaker.spot(loud * lerp(0.35, 1, hard), side).input, t = audio.currentTime, creak = audio.createBufferSource();
        speaker.tone(out, 'triangle', { from: 235, to: 105, loud: 0.34, length: 0.2 });
        speaker.tone(out, 'triangle', { from: 470, to: 330, loud: 0.1, length: 0.11 });
        creak.buffer = this.grain ??= creaking(audio);
        creak.playbackRate.value = 1.25;
        creak.connect(speaker.spot(loud * 0.3 * hard, side).input);
        creak.start(t, Math.random() * (LOOP - 0.4), 0.16);
    }

    // ---------- 一直在響的 ----------

    private start(audio: AudioContext, grain: AudioBuffer): Strand {
        const { level, pan, input } = this.speaker.spot(0, 0), creak = audio.createBufferSource(), soft = audio.createBiquadFilter(), creaks = audio.createGain(), whine = audio.createOscillator(), body = audio.createBiquadFilter(), whines = audio.createGain(), shake = audio.createOscillator(), depth = audio.createGain(), beat = audio.createGain();
        creak.buffer = grain;
        creak.loop = true;
        soft.type = 'lowpass';
        creaks.gain.value = whines.gain.value = 0;
        creak.connect(soft).connect(creaks).connect(input);
        whine.type = 'sawtooth'; // 繩子繃到發出聲音，一直抖
        body.type = 'bandpass';
        body.frequency.value = 1100;
        body.Q.value = 0.8;
        shake.frequency.value = 17;
        depth.gain.value = 0.35;
        beat.gain.value = 0.65;
        shake.connect(depth).connect(beat.gain);
        whine.connect(body).connect(beat).connect(whines).connect(input);
        creak.start(0, Math.random() * LOOP); // 兩條繩子不會同時響一樣的
        whine.start();
        shake.start();
        creak.onended = () => { whine.stop(); shake.stop(); };
        return { level, pan, creak, creaks: creaks.gain, bright: soft.frequency, whine, whines: whines.gain, far: Infinity, rate: 0, loose: true };
    }

    private stop(i: number, audio: AudioContext) {
        const strand = this.strands[i], t = audio.currentTime;
        if (!strand) return;
        this.strands[i] = null;
        follow(strand.level, 0, t);
        strand.creak.stop(t + FOLLOW * 6);
    }

    /** 自己的繩子最清楚，偏向另一頭的隊友那一邊；別人的越遠越小聲。太遠、沒有顯示的車聽不到。 */
    private hear({ carts, stage, screens, mine, rules: { grapple } }: DuoMatch, a: number, b: number) {
        const own = mine.indexOf(a) >= 0 || mine.indexOf(b) >= 0, at = (i: number): Node | null => (carts[i]?.node.active ? carts[i].node : null), eye = stage.chases[0].node, me = carts[mine[0]].node.worldPosition, { way } = this;
        const from = at(a), to = at(b), far = mine.indexOf(a) >= 0 ? to : from, { post } = grapple.lines[a];
        if (own && far) way.set(far.worldPosition);
        else if (own && post) { // 鉤著鑼上的拉環
            const { x, y, z } = grapple.ring(post);
            way.set(x - home.x, y, z - home.z);
        } else if (own || !from && !to) return { loud: own ? MINE : 0, side: 0 };
        else Vec3.lerp(way, (from ?? to)!.worldPosition, (to ?? from)!.worldPosition, 0.5);
        const away = Vec3.distance(way, me);
        way.subtract(eye.worldPosition);
        return { loud: own ? MINE : OTHERS / (1 + (away / HALF) ** 2), side: screens.mode === 0 ? 0 : WIDE * Vec3.dot(way, eye.right) / (way.length() || 1) };
    }
}

/** 平順地變成 value；fade 是畫面停住時自己安靜下來。 */
function follow(param: AudioParam, value: number, t: number, fade = false) {
    param.cancelScheduledValues(t);
    param.setTargetAtTime(value, t, FOLLOW);
    if (fade) param.setTargetAtTime(0, t + STALL, FOLLOW);
}

/** 麻繩的吱嘎聲：一股一股地滑，每一串越滑越快，中間停一下。頭尾接得起來，可以一直重複。 */
function creaking(audio: AudioContext) {
    const { sampleRate } = audio, size = Math.floor(LOOP * sampleRate), buffer = audio.createBuffer(1, size, sampleRate), out = buffer.getChannelData(0);
    let peak = 0;
    for (let t = 0; t < LOOP;) {
        const count = 4 + Math.floor(Math.random() ** 2 * 18), slow = 0.016 + Math.random() * 0.014, tune = 0.86 + Math.random() * 0.28, big = 0.45 + 0.55 * Math.random();
        for (let k = 0; k < count; k++) {
            const hit = Math.sin(Math.PI * (k + 0.7) / (count + 0.4)) * (0.6 + 0.4 * Math.random()) * big, first = Math.floor(t * sampleRate);
            for (const [hz, loud, fade] of BODY) {
                const turn = 2 * Math.PI * hz * tune / sampleRate, die = 1 / (fade * sampleRate), long = fade * 6 * sampleRate;
                for (let n = 0; n < long; n++) out[(first + n) % size] += Math.sin(turn * n) * Math.exp(-n * die) * loud * hit;
            }
            t += slow * (1 - 0.5 * k / count) * (0.88 + 0.24 * Math.random());
        }
        t += 0.02 + Math.random() ** 2 * 0.2;
    }
    for (let i = 0; i < size; i++) peak = Math.max(peak, Math.abs(out[i]));
    for (let i = 0; i < size; i++) out[i] /= peak;
    return buffer;
}
