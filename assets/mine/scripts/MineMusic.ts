import { areaAt } from './Lookout';
import { platform } from './Platform';
import type { Match } from './sim/Match';
import type { Speaker } from './Speaker';

type Cue = 'station' | 'run' | 'deep' | 'rush' | 'win';
interface Voice { cue: Cue; source: AudioBufferSourceNode; level: AudioParam }

// 依照 Route 的八區順序。試玩路線和完整路線共用頭兩區。
const MINES: Cue[] = ['run', 'deep', 'run', 'deep', 'run', 'rush', 'deep', 'rush'];
const LEVELS = [0, 0.11, 0.22, 0.4];
const LABELS = ['關', '小', '中', '大'];

/** 跟全隊存點換曲。掉下去、掛在隊友頭上、開選單都不重播。 */
export class MineMusic {
    private volume = platform.music;
    private playing: Voice | null = null;
    private loading: AbortController | null = null;
    private wanted: Cue | null = null;
    private retryAt = 0;
    private finished = false;
    private mix: GainNode | null = null;
    private target = 0;
    private hidden = false;

    get label() { return '配樂：' + LABELS[this.volume]; }
    get off() { return !this.volume; }

    cycle() {
        this.volume = (this.volume + 1) % LEVELS.length;
        platform.music = this.volume;
    }

    hide(value: boolean) {
        this.hidden = value;
        if (value) this.gain(0);
    }

    present(speaker: Speaker, match: Match | null, won: boolean, menu: boolean) {
        if (!won) this.finished = false;
        const audio = speaker.live;
        if (!audio || this.hidden) return;
        if (this.off) {
            this.gain(0);
            if (this.wanted) this.stop();
            return;
        }
        let cue: Cue = 'station';
        if (won && !this.finished) cue = 'win';
        else if (match) cue = MINES[areaAt(match, match.route.stops[match.shared].s)] ?? 'run';

        if (!this.mix) {
            this.mix = audio.createGain();
            this.mix.gain.value = 0;
            this.mix.connect(speaker.spot(1, 0).input);
        }
        // 給快斷繩的尖聲留位置。警報結束後音樂慢慢恢復。
        const alarm = match?.grapple.lines.some((l) => l.on && !l.lock && l.over > 0);
        const weight = menu ? 0.42 : alarm ? 0.5 : match ? 1 : 1.3;
        this.gain(LEVELS[this.volume] * weight);
        if (cue !== this.wanted) {
            this.loading?.abort();
            this.loading = null;
            this.wanted = cue;
            this.retryAt = 0;
        }
        if (cue === this.playing?.cue || this.loading || audio.currentTime < this.retryAt) return;
        this.loading = new AbortController();
        void this.load(audio, cue, this.loading.signal);
    }

    private gain(value: number) {
        if (!this.mix || value === this.target) return;
        const time = this.mix.context.currentTime;
        this.mix.gain.setTargetAtTime(value, time, value === 0 ? 0.012 : value < this.target ? 0.05 : 0.22);
        this.target = value;
    }

    /** 一次只解碼要播的曲子。慢到的舊要求不可以蓋過目前的場景。 */
    private async load(audio: AudioContext, cue: Cue, signal: AbortSignal) {
        try {
            const response = await fetch(platform.musicUrl(cue), { signal });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const clip = await audio.decodeAudioData(await response.arrayBuffer());
            if (signal.aborted || audio.state === 'closed') return;
            const source = audio.createBufferSource(), level = audio.createGain(), now = audio.currentTime;
            source.buffer = clip;
            source.loop = cue !== 'win';
            source.connect(level).connect(this.mix!);
            const fade = cue === 'win' ? 0.14 : 1.1;
            this.fadeOut(fade);
            level.gain.setValueAtTime(cue === 'win' ? 1 : 0, now);
            level.gain.linearRampToValueAtTime(1, now + fade);
            source.onended = () => {
                source.disconnect();
                level.disconnect();
                if (this.playing?.source !== source) return;
                this.playing = null;
                if (cue === 'win') this.finished = true;
            };
            source.start();
            this.playing = { cue, source, level: level.gain };
        } catch (error) {
            if (signal.aborted) return;
            this.retryAt = audio.currentTime + 20;
            console.warn('配樂暫時無法播放', cue, error);
        } finally {
            if (!signal.aborted) this.loading = null;
        }
    }

    private fadeOut(seconds: number) {
        if (!this.playing) return;
        const { source, level } = this.playing, now = source.context.currentTime, from = level.value;
        level.cancelScheduledValues(now);
        level.setValueAtTime(from, now);
        level.linearRampToValueAtTime(0, now + seconds);
        source.stop(now + seconds);
        this.playing = null;
    }

    stop() {
        this.loading?.abort();
        this.loading = null;
        this.wanted = null;
        this.fadeOut(0.06);
    }
}
