import type { Match } from './sim/Match';
import { TRIAL } from './sim/Route';

/** 每一段的一句提醒，走到那一段時顯示。名稱和路線裡的相同。 */
export const TIPS: Record<string, string> = {
    試車道: '轉彎之前先點一下煞車：點放比一直踩著更快停下來',
    漏斗彎與慢車道: '先躲大鐵球；內側越來越窄，擠不下就走外側',
    短木橋與護網: '掉下去會掛在網邊，隊友快開過去拉',
    斷橋雙絞盤: '每個人開進自己的光圈，一起按住，橋才會下來',
    採礦機: '有人停在踏板上，採礦機就會停；過去之後換你幫後面的人',
    岩柱分岔: '左邊跳台要夠快，右邊路障要夠慢，選好就別猶豫',
    搖晃配重橋: '橋會左右晃，看準中間再上；水晶會把你彈開',
    配重渡台: '全員停上台子：一半的人拉繩，一半的人推配重',
    加速地板與缺口: '踩著加速地板才跳得過缺口；動力門要兩個人一前一後衝',
    雙線下坡與窄橋: '後面的人停在踏板上，窄橋才會升起護欄',
    長下坡連續收窄: '下坡會越滑越快，看到路變窄之前就要點煞',
    反彈板與升降機: '一組按住擋板，另一組過去，再換手',
    冰封坡道: '冰上煞不住！木板的地方才抓得住地',
    止滑帶: '彎道外側沒有護欄，在木板上先把速度降下來',
    冰柱長廊: '地上的圈圈越來越大，就是冰柱要掉下來了',
    冰橋拉人: '橋上會打滑，先過的人停在木板上準備拉人',
    漂浮冰塊: '冰塊會左右漂，看準了再開上去',
    撞破冰牆: '好幾個人在幾秒內一起全速撞，冰牆才會垮',
    橫流淺灘: '水會把車往旁邊沖，提早往反方向打',
    浮橋: '左右兩排各漂各的，靠過來的時候再換過去',
    水閘接力: '一組按住水閘，另一組趁水停衝過去，再換手',
    漩渦廣場: '順著漩渦轉的方向繞出去比較快',
    急流下坡: '水推著車跑，煞車要比平常早很多',
    水上渡台: '先躲過水車，再全員停上台子',
    輸送帶: '一邊往前送、一邊往回送，看箭頭換車道',
    壓碎機長廊: '壓碎機升起來再過；被壓到車子就沒了',
    齒輪大廳: '踩上齒輪會被轉到旁邊；磁力區會把兩台車吸在一起',
    報路壓碎機: '一組看燈號圖報路，另一組照著走，再交換',
    反向輸送帶: '橋面一直往回跑，停下來就會被送回去',
    工廠大門: '躲過機器，全員一起把大門拉開',
    噴發口: '地上發紅就是要噴了，有一處只能停下來等',
    限時石橋: '有人停在踏板上，左邊的寬橋才會伸出來',
    冷卻閥: '一組按住冷卻閥，岩漿停了另一組就衝',
    熔岩河彎道: '急彎的外側就是岩漿，先減速再轉',
    岩漿跳島: '太慢跳不過去，太快會撞上岩柱',
    熔岩渡台: '全員停上台子，拉繩和配重互相配合',
    懸空棧道: '兩邊都是空的，別在這裡撞隊友',
    連續斷層: '左右輪流斷掉，提早換邊',
    天秤橋: '大家擠在同一邊，橋就會往那邊翻：分站左右兩邊',
    生命繩: '全隊扣在一條繩子上，前後別拉太開',
    搖晃吊橋群: '每座橋晃的節奏都不一樣，一座一座看準',
    深淵絞盤: '後面的路會崩過來，先衝到廣場',
    崩塌開始: '後面的路一直在崩，不要停！',
    落石坡: '看地上的圈圈，石頭要砸下來了',
    供電門: '前車撞開閘門，後車趁門開著衝過去',
    崩塌追逐: '巨型礦車追上來了！有人踩住踏板，它就會變慢',
    最後的吊橋: '橋一上去就開始崩；最後一道牆要一起撞',
    全員撤離: '最後一趟升降機，一個都不能少',
    // 1 公里試玩路線
    漏斗彎與第一條短繩: '開進停車區，前後兩台會自動扣在一起；他轉彎，你也會被扯',
    擺錘彎橋與雙礦道: '鐵球盪過來的時候，前車要等後車一起過',
    全員開橋: '每個人開進自己的光圈，一起按住，橋才會下來',
};

/** 每個礦區的一句話。 */
export const AREA_LINES: Record<string, string> = { 廢棄礦場: '先學會煞車，再學會救人', 水晶礦洞: '會彈、會晃、還會加速', 地下冰窟: '冰上沒有煞車這回事', 地下水道: '水推著你走', 巨型工廠: '每一樣東西都在動', 熔岩礦坑: '地上發紅就快跑', 深淵礦坑: '掉下去只能靠隊友', 礦坑崩塌: '後面的路不等人' };

/** 走過整公里時說一句話；沒有寫的就不說。 */
export const MILES: Record<number, string> = { 1: '第一公里！煞車還好嗎？', 3: '三公里了，還沒有人被丟下吧？', 5: '五公里！帽子還在頭上嗎？', 9: '九公里，手有沒有開始痠？', 11: '十一公里，誰翻最多次？', 13: '剩下最後一點五公里！' };
export const HALF = '竟然才一半！你們還是朋友嗎？';

/** 難度 1～7。 */
export const stars = (level: number) => '★★★★★★★☆☆☆☆☆☆☆'.slice(7 - level, 14 - level);

export const km = (metres: number, digits = 2) => (metres / 1000).toFixed(digits);

/** 一張大字卡：標題、底下的說明、顏色跟著哪一個礦區（-1 是里程碑）、停幾秒；只在 from～to 這段里程有用，離開就不必再說。 */
export interface Card { title: string; text: string; area: number; stay: number; from: number; to: number }
/** 礦區與里程碑的卡片，過了幾公尺就不必再顯示 */
const LATE = 260;

/** 決定什麼時候出現哪一張大字卡：進到新的礦區、新的一段、走過整公里與一半。往回走或掉回存點不會重播。 */
export class Cards {
    /** 現在這一張、還剩幾秒 */
    now: Card | null = null;
    left = 0;
    private match: Match | null = null;
    private time = 0;
    private area = -1;
    private segment = -1;
    private mile = 0;
    private readonly queue: Card[] = [];

    /** s 是自己的里程；busy 是現在有更急的東西要看，先不要出來。 */
    step(match: Match, s: number, dt: number, busy: boolean) {
        const { route: { areas, segments, stops }, team } = match, half = stops[stops.length - 1].s / 2;
        if (match !== this.match || team.time < this.time) { // 換了一場，或從頭來過
            this.match = match;
            this.area = this.segment = -1;
            this.mile = s;
            this.now = null;
            this.queue.length = 0;
        }
        this.time = team.time;
        const at = (list: readonly { s: number }[]) => { let k = 0; while (k < list.length - 1 && list[k + 1].s <= s + 1) k++; return k; }, area = at(areas), segment = at(segments);
        if (s > this.mile) {
            const k = Math.floor(s / 1000), passed = Math.floor(this.mile / 1000);
            if (this.mile < half && s >= half) this.queue.push({ title: HALF, text: `${km(half, 1)} 公里，後面還有一半`, area: -1, stay: 4, from: half, to: half + LATE });
            else if (k > passed && MILES[k]) this.queue.push({ title: `${k} 公里`, text: MILES[k], area: -1, stay: 3, from: k * 1000, to: k * 1000 + LATE });
            this.mile = s;
        }
        if (area > this.area) {
            this.area = area;
            const { name, level } = areas[area], short = match.route === TRIAL;
            this.queue.push({ title: !short ? `第 ${area + 1} 區　${name}` : area ? name : `${match.route.name}　${km(stops[stops.length - 1].s, 0)} 公里`, text: `${stars(level)}　${AREA_LINES[name]}`, area, stay: 3.4, from: areas[area].s, to: areas[area].s + LATE });
        }
        if (segment > this.segment) {
            this.segment = segment;
            const { name, s: from } = segments[segment];
            this.queue.push({ title: `${segment + 1}　${name}`, text: TIPS[name] ?? '', area, stay: 5, from, to: segments[segment + 1]?.s ?? Infinity });
        }
        const stale = (c: Card) => s < c.from - 8 || s > c.to;
        while (this.queue.length && stale(this.queue[0])) this.queue.shift();
        if (this.now) {
            this.left -= dt;
            if (this.left <= 0 || busy || stale(this.now)) {
                if (busy && this.left > 1.5 && !stale(this.now)) this.queue.unshift({ ...this.now, stay: this.left }); // 被打斷的等一下再接著顯示
                this.now = null;
            }
        }
        if (!this.now && !busy && this.queue.length) {
            this.now = this.queue.shift()!;
            this.left = this.now.stay;
        }
        return this.now;
    }
}
