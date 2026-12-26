/** 一個聲音從 from Hz 滑到 to Hz、多大聲、響幾秒、晚幾秒才開始 */
export interface Note { from: number; to: number; loud: number; length: number; wait?: number }

/** 聲音從零爬到最大要幾秒；太快會有爆音 */
const ATTACK = 0.003, SILENT = 0.0001;
/** 好幾個聲音疊在一起，超過 CALM 就慢慢壓住，最大不到 1，不會破音；最多應付疊到 PILE 倍 */
const CALM = 0.6, PILE = 4;

/**
 * 遊戲聲音的出口。配樂按場景載入，繩子等音效現場合成。
 * 瀏覽器要等玩家第一次按鍵或點畫面才准出聲，在那之前 live 是 null，什麼都不播。
 */
export class Speaker {
    private audio: AudioContext | null = null;
    /** 總出口，和一秒的雜訊 */
    private bus: GainNode = null!;
    private noise: AudioBuffer = null!;
    private hushed = false;

    /** 玩家按了鍵、點了畫面。平板切出去再回來也可能被關掉，所以每次都看一下。 */
    wake() {
        if (typeof AudioContext === 'undefined' || this.hushed || this.live) return;
        try {
            const audio = this.audio ??= this.build();
            audio.resume().catch(() => {});
        } catch { /* 瀏覽器不給用聲音，畫面上仍然看得到一樣的事 */ }
    }

    private build() {
        const audio = new AudioContext(), { sampleRate } = audio, soft = audio.createWaveShaper();
        this.bus = audio.createGain();
        this.bus.gain.value = 1 / PILE;
        soft.curve = Float32Array.from({ length: 4097 }, (_, i) => {
            const v = (i / 2048 - 1) * PILE, over = Math.abs(v) - CALM;
            return over <= 0 ? v : Math.sign(v) * (CALM + (1 - CALM) * Math.tanh(over / (1 - CALM)));
        });
        this.bus.connect(soft).connect(audio.destination);
        this.noise = audio.createBuffer(1, sampleRate, sampleRate);
        const data = this.noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        return audio;
    }

    /** 現在出得了聲的話，就是它。 */
    get live() {
        return !this.hushed && this.audio?.state === 'running' ? this.audio : null;
    }

    /** 靜音。玩家按按鈕打開時，剛好就是瀏覽器准出聲的時候。 */
    get muted() {
        return this.hushed;
    }
    set muted(on: boolean) {
        if (on === this.hushed) return;
        this.hushed = on;
        if (on) this.audio?.suspend().catch(() => {});
        else this.wake();
    }

    close() {
        this.audio?.close().catch(() => {});
        this.audio = null;
    }

    /** 一個聲音的位置：多大聲、偏左（-1）還是偏右（1）。只有 live 的時候可以用，以下都是。 */
    spot(loud: number, side: number) {
        const audio = this.audio!, level = audio.createGain(), pan = audio.createStereoPanner();
        level.gain.value = loud;
        pan.pan.value = side;
        level.connect(pan).connect(this.bus);
        return { level: level.gain, pan: pan.pan, input: level };
    }

    /** 有音高的一聲。 */
    tone(out: AudioNode, wave: OscillatorType, note: Note) {
        const { from, to, length, wait = 0 } = note, audio = this.audio!, t = audio.currentTime + wait, source = audio.createOscillator();
        source.type = wave;
        source.frequency.setValueAtTime(from, t);
        source.frequency.exponentialRampToValueAtTime(to, t + length);
        source.connect(this.swell(note, t)).connect(out);
        source.start(t);
        source.stop(t + length);
    }

    /** 沙沙的一聲：雜訊只留下 from 滑到 to 附近的部分，sharp 越大越尖細。 */
    hiss(out: AudioNode, sharp: number, note: Note) {
        const { from, to, length, wait = 0 } = note, audio = this.audio!, t = audio.currentTime + wait, source = audio.createBufferSource(), band = audio.createBiquadFilter();
        source.buffer = this.noise;
        source.loop = true;
        band.type = 'bandpass';
        band.Q.value = sharp;
        band.frequency.setValueAtTime(from, t);
        band.frequency.exponentialRampToValueAtTime(to, t + length);
        source.connect(band).connect(this.swell(note, t)).connect(out);
        source.start(t, Math.random());
        source.stop(t + length);
    }

    /** 一下子變大聲，再慢慢小下去。 */
    private swell({ loud, length }: Note, t: number) {
        const level = this.audio!.createGain(), { gain } = level;
        gain.setValueAtTime(0, t);
        gain.linearRampToValueAtTime(loud, t + ATTACK);
        gain.exponentialRampToValueAtTime(SILENT, t + length);
        return level;
    }
}
