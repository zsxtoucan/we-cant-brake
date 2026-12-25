/** 記住幾次對時 */
const KEEP = 24;
/** 每毫秒最多修正幾毫秒；差太多就直接跳過去 */
const SLEW = 0.02, JUMP = 80;
/** 兩次對時的結果最多可以差多少毫秒（來回時間造成的誤差另外算） */
const DOUBT = 250;

type Sample = { rtt: number; offset: number; ahead: number };
const clash = (a: Sample, b: Sample) => Math.abs(a.offset - b.offset) > (a.rtt + b.rtt) / 2 + DOUBT;

/**
 * 推算伺服器現在的時間：量來回時間，假設去程與回程各佔一半。
 * 水豚大廳（Cloudflare）收到訊息時不會更新時鐘，回報的是上一次計時器的時間，會晚 0～18 毫秒；回程塞車也只會讓它看起來更晚。
 * 所以取最近幾次裡伺服器領先最多的那一次。只挑來回最短的一次，每台電腦挑到的誤差不同，畫面會錯開一兩格。
 */
export class ServerClock {
    /** 最近幾次裡最短的來回時間，毫秒 */
    rtt = 0;
    private readonly samples: Sample[] = [];
    /** 和之前兜不攏的那一次，等下一次來證實 */
    private odd: Sample | null = null;
    private offset = 0;
    private target = 0;

    get ready() {
        return this.samples.length > 0;
    }

    /**
     * sent、received 是這台電腦的時間，server 是伺服器收到時的時間。和之前量的兜不攏時回傳 false，要馬上再量一次。
     * 平板鎖螢幕、電腦睡眠時瀏覽器的時鐘會停住，醒來後每次都差一大截，舊的就全部不要；伺服器剛好卡住時只有一次不準，不能相信它。
     */
    add(sent: number, server: number, received: number) {
        const sample = { rtt: received - sent, offset: server - (sent + received) / 2, ahead: server - received };
        if (this.samples.some((s) => clash(s, sample))) {
            const { odd } = this;
            if (!odd || clash(odd, sample)) {
                this.odd = sample;
                return false;
            }
            this.forget();
            this.samples.push(odd);
        }
        this.odd = null;
        this.samples.push(sample);
        if (this.samples.length > KEEP) this.samples.shift();
        this.rtt = Math.min(...this.samples.map((s) => s.rtt));
        this.target = Math.max(...this.samples.map((s) => s.ahead)) + this.rtt / 2;
        if (this.samples.length < 4 || Math.abs(this.target - this.offset) > JUMP) this.offset = this.target;
        return true;
    }

    /** 每幀呼叫一次，讓修正平均分散。 */
    settle(ms: number) {
        const d = this.target - this.offset, most = ms * SLEW;
        this.offset += Math.max(-most, Math.min(most, d));
    }

    at(local: number) {
        return local + this.offset;
    }

    forget() {
        this.samples.length = 0;
        this.odd = null;
    }
}
