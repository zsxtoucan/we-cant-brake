import { Color, Graphics, Label, Node, UITransform } from 'cc';

/** 介面共用的色票與畫法：弧形速度表、文字底框、速度線。 */
export const PANEL = new Color(57, 41, 83, 200), EMPTY = new Color(57, 41, 83, 150), CORAL = new Color(250, 85, 79), WHITE = new Color(255, 255, 255), CREAM = new Color(255, 245, 205), MINT = new Color(101, 246, 181), YELLOW = new Color(255, 236, 110), ORANGE = new Color(255, 179, 52), PLUM = new Color(104, 82, 146), GREEN = new Color(38, 150, 104, 235), DIM = new Color(255, 245, 205, 70);
/** 每個座位的車色；名牌、進度與房間名單用同一組顏色認人 */
const list = (...codes: number[]) => codes.map((c) => new Color(c >> 16, c >> 8 & 255, c & 255));
export const CHIPS = list(0xff6f1f, 0x4c86ee, 0x58b947, 0x9b5de5, 0xff6fa3, 0xf3ead9);
/** 每個礦區的代表色，順序和路線的 areas 相同 */
export const AREAS = list(0xf0b24a, 0xc68bff, 0x9fe6ff, 0x5fd6a6, 0xb9c6e2, 0xff7a45, 0x7f92ff, 0xe88f7c);
const SEGMENTS = 11, INNER = 78, OUTER = 100, FROM = 205, TO = -5, paint = new Color();
/** 用手指操作時速度表同時是煞車鍵：中心離右下角的距離、包含刻度的半徑。畫的人（DuoHud）和按的人（TouchPad）要用同一組 */
export const DIAL_X = 126, DIAL_Y = 128, DIAL_R = 116;

export function paintBox(g: Graphics, label: Label, color = PANEL) {
    if (!label.string) return;
    const t = label.getComponent(UITransform)!, p = label.node.position;
    g.fillColor = color;
    g.roundRect(p.x - t.anchorX * t.width - 18, p.y - t.anchorY * t.height - 9, t.width + 36, t.height + 18, 16);
    g.fill();
}

/** 換字並立刻更新寬度，底框才不會慢一幀。 */
export function setText(label: Label, text: string) {
    if (text === label.string) return;
    label.string = text;
    label.updateRenderData(true);
}

/** 分割畫面較窄，字要跟著縮小。 */
export function setSize(label: Label, size: number) {
    if (label.fontSize === size) return;
    label.fontSize = size;
    label.lineHeight = Math.round(size * 1.4);
    label.updateRenderData(true);
}

/** 弧形速度表：由黃漸變到珊瑚紅；red 以上（超過平常的極速）底色先標紅。core 是中間圓盤的顏色。 */
export function paintDial(g: Graphics, cx: number, cy: number, ratio: number, red: number, core = PANEL) {
    g.fillColor = core;
    g.circle(cx, cy, INNER - 6);
    g.fill();
    for (let i = 0; i < SEGMENTS; i++) {
        const t = (i + 0.5) / SEGMENTS, on = ratio >= (i + 0.35) / SEGMENTS, hot = t >= red;
        paint.set(255, hot ? 85 : 205 - 95 * t, hot ? 79 : 70 - 20 * t, on ? 255 : hot ? 120 : 0);
        g.fillColor = on || hot ? paint : EMPTY;
        const a0 = (FROM + (TO - FROM) * (i + 0.07) / SEGMENTS) * Math.PI / 180, a1 = (FROM + (TO - FROM) * (i + 0.93) / SEGMENTS) * Math.PI / 180, out = OUTER + i * 1.6;
        for (let k = 0; k <= 4; k++) { const a = a0 + (a1 - a0) * k / 4, x = cx + Math.cos(a) * out, y = cy + Math.sin(a) * out; if (k) g.lineTo(x, y); else g.moveTo(x, y); }
        for (let k = 4; k >= 0; k--) { const a = a0 + (a1 - a0) * k / 4; g.lineTo(cx + Math.cos(a) * INNER, cy + Math.sin(a) * INNER); }
        g.close();
        g.fill();
    }
}

/** 超載的熱度 0～1：補在速度表下方的缺口，由左往右燒過去。 */
export function paintHeat(g: Graphics, cx: number, cy: number, heat: number, color: Color) {
    const from = 218 * Math.PI / 180, to = 322 * Math.PI / 180, r = (INNER + OUTER) / 2;
    const arc = (a: number, b: number, c: Color) => { g.strokeColor = c; g.arc(cx, cy, r, a, b, true); g.stroke(); };
    g.lineWidth = 16;
    arc(from, to, EMPTY);
    if (heat > 0.02) arc(from, from + (to - from) * Math.min(1, heat), color);
}

/** 畫面底部的紅光：有東西從後面追上來。k 是多近 0～1。 */
export function paintDread(g: Graphics, x0: number, x1: number, height: number, k: number) {
    for (let i = 0; i < 9; i++) {
        paint.set(235, 50, 60, 230 * Math.sqrt(k) * (1 - i / 9) ** 1.6);
        g.fillColor = paint;
        g.rect(x0, -height / 2 + i * 15, x1 - x0, 15);
        g.fill();
    }
}

/** 開到極速、尤其是跑得比自己的引擎快（下坡、尾流、超載）時，白色流線從前方往畫面邊緣飛過去，越快越多、越長、越亮。x0～x1 是這個視角的左右邊界，k 是強度 0～1。 */
export function paintSpeedLines(g: Graphics, x0: number, x1: number, height: number, k: number) {
    if (k <= 0) return;
    k = Math.min(1, k);
    const w = (x1 - x0) / 2, h = height / 2, cx = (x0 + x1) / 2, cy = h * 0.12, clock = performance.now() / 280, wide = 2 + 2.5 * k;
    paint.set(255, 255, 255, 70 + 110 * k);
    g.fillColor = paint;
    for (let i = 0, n = 9 + 17 * k; i < n; i++) {
        const c = clock + i * 0.618, turn = Math.floor(c), u = c - turn, a = (Math.sin(turn * 12.99 + i * 78.23) * 43758.5 % 1) * Math.PI * 2; // 每條飛出去之後換一個方向再來
        const out = 0.62 + 0.75 * u * u, back = out - (0.05 + 0.3 * u) * (0.45 + 0.55 * k), x = Math.cos(a), y = Math.sin(a), l = Math.hypot(x * h, y * w), sx = y * w / l * wide, sy = x * h / l * wide;
        g.moveTo(cx + x * w * out - sx, cy + y * h * out + sy);
        g.lineTo(cx + x * w * back, cy + y * h * back);
        g.lineTo(cx + x * w * out + sx, cy + y * h * out - sy);
        g.close();
    }
    g.fill();
}

const SHADE = new Color(18, 40, 56, 150), CARD = new Color(47, 36, 72, 242), FIELD = new Color(28, 21, 46, 255), LIP = new Color(0, 0, 0, 90), mix = new Color();

/** 選單的底：整個畫面變暗，中間一張圓角卡片。card 是中心 x、y 與寬高。 */
export function paintCard(g: Graphics, width: number, height: number, [x, y, w, h]: number[]) {
    g.fillColor = SHADE;
    g.rect(-width / 2, -height, width, height * 2); // 上下多畫一些，整頁往上移時不會露出沒變暗的地方
    g.fill();
    g.fillColor = CARD;
    g.roundRect(x - w / 2, y - h / 2, w, h, 28);
    g.fill();
}

/** 輸入框或一列資料的底；chip 是左邊的色塊。 */
export function paintField(g: Graphics, node: Node, focus: boolean, chip?: Color) {
    const { width: w, height: h } = node.getComponent(UITransform)!, p = node.position, x = p.x - w / 2 - 16, y = p.y - h / 2 - 8;
    if (focus) {
        g.fillColor = ORANGE;
        g.roundRect(x - 3, y - 3, w + 38, h + 22, 17);
        g.fill();
    }
    g.fillColor = FIELD;
    g.roundRect(x, y, w + 32, h + 16, 14);
    g.fill();
    if (!chip) return;
    g.fillColor = chip;
    g.roundRect(x + 10, p.y - 11, 22, 22, 7);
    g.fill();
}

/** 按鈕：下緣有一道厚度，滑過變亮，不能按時變暗。節點大小就是按鈕大小。 */
export function paintButton(g: Graphics, label: Label, color: Color, hover: boolean, off: boolean) {
    const { width: w, height: h } = label.getComponent(UITransform)!, p = label.node.position, x = p.x - w / 2, y = p.y - h / 2;
    Color.lerp(mix, color, off ? FIELD : WHITE, off ? 0.62 : hover ? 0.22 : 0);
    mix.a = 255;
    g.fillColor = mix;
    g.roundRect(x, y - 5, w, h + 5, 16);
    g.fill();
    g.fillColor = LIP;
    g.roundRect(x, y - 5, w, 16, 16);
    g.fill();
    g.fillColor = mix;
    g.roundRect(x, y, w, h, 16);
    g.fill();
}

const BASE = new Color(57, 41, 83, 120), RIM = new Color(255, 245, 205, 130), KNOB = new Color(255, 245, 205, 235), FAINT = new Color(255, 245, 205, 110);

/** 搖桿：底座與搖桿頭；沒人碰時淡一點，只當作提示。 */
export function paintStick(g: Graphics, x: number, y: number, reach: number, dx: number, dy: number, held: boolean) {
    g.fillColor = BASE;
    g.circle(x, y, reach);
    g.fill();
    g.lineWidth = 4;
    g.strokeColor = held ? RIM : FAINT;
    g.circle(x, y, reach);
    g.stroke();
    g.fillColor = held ? KNOB : FAINT;
    g.circle(x + dx, y + dy, reach * 0.42);
    g.fill();
}

/** 圓形觸控按鈕：下緣有一道厚度，按住時往下沉並變亮。 */
export function paintRound(g: Graphics, x: number, y: number, r: number, color: Color, down: boolean) {
    Color.lerp(mix, color, WHITE, down ? 0.25 : 0);
    mix.a = 235;
    if (!down) {
        g.fillColor = LIP;
        g.circle(x, y - 6, r);
        g.fill();
    }
    g.fillColor = mix;
    g.circle(x, y - (down ? 4 : 0), r);
    g.fill();
}

/** 按鈕外圈的進度 0～1，從正上方順時針轉。 */
export function paintRing(g: Graphics, x: number, y: number, r: number, t: number, color: Color) {
    g.lineWidth = 5;
    g.strokeColor = color;
    g.arc(x, y, r, Math.PI / 2, Math.PI / 2 - Math.PI * 2 * Math.max(0.02, Math.min(0.999, t)), false);
    g.stroke();
}

/** 一對車鉤：open 是張開、兩邊分得開；不是就扣在一起。 */
export function paintHook(g: Graphics, x: number, y: number, size: number, color: Color, open: boolean) {
    const r = size * 0.42, gap = open ? size * 0.62 : size * 0.2;
    g.lineWidth = Math.max(4, size * 0.24);
    g.strokeColor = color;
    for (const side of [-1, 1]) { // 左邊的開口朝右、右邊的開口朝左，各帶一截車鉤桿
        const cx = x + side * gap, tilt = open ? 0.5 : 0, from = side < 0 ? Math.PI * 0.35 + tilt : Math.PI * 1.35 + tilt, turn = Math.PI * 1.3;
        g.arc(cx, y, r, from, from + turn, true);
        g.moveTo(cx + side * r, y);
        g.lineTo(cx + side * (r + size * 0.5), y);
    }
    g.stroke();
}

/** 一個鉤子：往左上（side -1）或右上（side 1）甩出去，後面拖著一截繩子。 */
export function paintClaw(g: Graphics, x: number, y: number, size: number, side: number, color: Color) {
    const at = (u: number, v: number): [number, number] => { const p = (u * side - v * side) * 0.707, q = (u + v) * 0.707; return [x + p * size, y + q * size]; }; // u 往前、v 往旁邊
    g.lineWidth = Math.max(4, size * 0.2);
    g.strokeColor = color;
    g.moveTo(...at(-1.15, 0));
    g.lineTo(...at(0.75, 0));
    for (const v of [-1, 1]) {
        g.moveTo(...at(0.75, 0));
        g.quadraticCurveTo(...at(0.75, v * 0.75), ...at(0.1, v * 0.62));
    }
    g.stroke();
    g.fillColor = color;
    g.circle(...at(-1.15, 0), size * 0.17);
    g.fill();
}

/** 小滑鼠：亮著的那一半就是要按的鍵；mouse 是 false（第二位玩家、觸控）就只畫往那一側的鉤子。 */
export function paintClick(g: Graphics, x: number, y: number, left: boolean, right: boolean, clock: number) {
    const w = 30, h = 42, on = clock * 1.7 % 1 > 0.35;
    g.fillColor = PANEL;
    g.roundRect(x - w / 2 - 5, y - h / 2 - 5, w + 10, h + 10, 20);
    g.fill();
    g.fillColor = CREAM;
    g.roundRect(x - w / 2, y - h / 2, w, h, w / 2);
    g.fill();
    for (const [side, hit] of [[-1, left], [1, right]] as const) if (hit) {
        g.fillColor = on ? MINT : ORANGE;
        g.moveTo(x + side * 1.5, y + 3);
        g.lineTo(x + side * 1.5, y + h / 2 - 2);
        g.quadraticCurveTo(x + side * (w / 2 - 2), y + h / 2 - 2, x + side * (w / 2 - 2), y + h / 2 - w / 2);
        g.lineTo(x + side * (w / 2 - 2), y + 3);
        g.close();
        g.fill();
    }
    g.lineWidth = 2.5;
    g.strokeColor = INK;
    strokes(g, x, y, 1, [0, h / 2, 0, 2], [-w / 2, 2, w / 2, 2]);
}

/** 往左上（side -1）或右上（side 1）的箭頭。用畫的，因為有些平板會把箭頭文字換成彩色圖示。 */
export function paintArrow(g: Graphics, x: number, y: number, size: number, side: number) {
    g.lineWidth = Math.max(5, size * 0.3);
    g.strokeColor = WHITE;
    g.moveTo(x - side * size * 0.7, y - size * 0.7);
    g.lineTo(x + side * size * 0.6, y + size * 0.6);
    g.moveTo(x - side * size * 0.25, y + size * 0.7);
    g.lineTo(x + side * size * 0.7, y + size * 0.7);
    g.lineTo(x + side * size * 0.7, y - size * 0.25);
    g.stroke();
}

/** 求救：一顆驚嘆號，外圈是還撐得住多久 0～1。 */
export function paintAlarm(g: Graphics, x: number, y: number, r: number, left: number, color: Color) {
    g.fillColor = color;
    g.circle(x, y, r);
    g.fill();
    g.fillColor = WHITE;
    g.roundRect(x - r * 0.13, y - r * 0.18, r * 0.26, r * 0.76, r * 0.12);
    g.circle(x, y - r * 0.45, r * 0.16);
    g.fill();
    paintRing(g, x, y, r + 6, left, CREAM);
}

const KEY_LIP = new Color(150, 130, 120), INK = new Color(57, 41, 83);

/** 一個鍵帽，按下去時往下沉、變成薄荷綠。回傳鍵面的中心高度。 */
function keycap(g: Graphics, x: number, y: number, w: number, h: number, down: boolean) {
    g.fillColor = PANEL; // 深色外框，雪地和岩漿上都看得清楚
    g.roundRect(x - w / 2 - 5, y - h / 2 - 12, w + 10, h + 17, 14);
    g.fill();
    g.fillColor = KEY_LIP;
    g.roundRect(x - w / 2, y - h / 2 - 7, w, h, 10);
    g.fill();
    if (down) y -= 5;
    g.fillColor = down ? MINT : CREAM;
    g.roundRect(x - w / 2, y - h / 2, w, h, 10);
    g.fill();
    g.lineWidth = 4;
    g.strokeColor = INK;
    return y;
}

/** 折線；points 是 x、y 交錯。 */
function strokes(g: Graphics, x: number, y: number, size: number, ...lines: number[][]) {
    for (const points of lines) for (let k = 0; k < points.length; k += 2) {
        if (k) g.lineTo(x + points[k] * size, y + points[k + 1] * size);
        else g.moveTo(x + points[k] * size, y + points[k + 1] * size);
    }
    g.stroke();
}

/** 互動鍵：空白鍵是長條，第二位玩家的 Enter 是折回來的箭頭。hold 是要一直按著。 */
export function paintAct(g: Graphics, x: number, y: number, enter: boolean, hold: boolean, clock: number) {
    const down = clock * 1.25 % 1 > (hold ? 0.3 : 0.62);
    if (enter) strokes(g, x, keycap(g, x, y, 58, 42, down), 9, [1.3, 0.9, 1.3, -0.3, -1.3, -0.3], [-0.5, 0.5, -1.3, -0.3, -0.5, -1.1]);
    else strokes(g, x, keycap(g, x, y, 156, 40, down), 9, [-2.6, 0.5, -2.6, -0.5, 2.6, -0.5, 2.6, 0.5]);
}

const WASD: [number, number, number[][]][] = [
    [0, 52, [[-1, 1, -0.5, -1, 0, 0.5, 0.5, -1, 1, 1]]],
    [-54, 0, [[-0.85, -1, 0, 1, 0.85, -1], [-0.5, -0.3, 0.5, -0.3]]],
    [0, 0, [[0.75, 0.65, 0.35, 1, -0.35, 1, -0.75, 0.6, -0.55, 0.15, 0.55, -0.15, 0.75, -0.6, 0.35, -1, -0.35, -1, -0.75, -0.65]]],
    [54, 0, [[-0.65, -1, -0.65, 1, 0.05, 1, 0.75, 0.45, 0.75, -0.45, 0.05, -1, -0.65, -1]]],
];

/** 開車的四個鍵：一動也不動的新玩家才看得到，往前那個一直在按。 */
export function paintDrive(g: Graphics, x: number, y: number, clock: number) {
    for (const [dx, dy, letter] of WASD) strokes(g, x + dx, keycap(g, x + dx, y + dy, 46, 42, dy > 0 && clock * 1.1 % 1 > 0.4), 9, ...letter);
}

/** 滑鼠：左鍵一閃一閃，點一下就能轉鏡頭。 */
export function paintMouse(g: Graphics, x: number, y: number, clock: number) {
    const w = 38, h = 56, on = clock * 1.4 % 1 > 0.5;
    g.fillColor = PANEL;
    g.roundRect(x - w / 2 - 12, y - h / 2 - 10, w + 24, h + 20, 24);
    g.fill();
    g.fillColor = CREAM;
    g.roundRect(x - w / 2, y - h / 2, w, h, w / 2);
    g.fill();
    if (on) {
        g.fillColor = ORANGE;
        g.arc(x - 1.5, y + h / 2 - w / 2, w / 2 - 2, Math.PI / 2, Math.PI, true);
        g.lineTo(x - w / 2 + 2, y + 4);
        g.lineTo(x - 1.5, y + 4);
        g.close();
        g.fill();
    }
    g.lineWidth = 3;
    g.strokeColor = INK;
    strokes(g, x, y, 1, [0, h / 2, 0, 3], [-w / 2, 3, w / 2, 3]);
}

/** 有東西從後面追上來：畫面底部幾個往下的箭頭，越近越大、閃得越急。k 是多近 0～1。 */
export function paintChase(g: Graphics, x: number, y: number, k: number, clock: number) {
    const size = 14 + 14 * k, beat = Math.max(0, Math.sin(clock * (6 + 10 * k)));
    for (const [wide, color] of [[14 + 6 * k, PANEL], [6 + 5 * k, beat > 0.5 ? WHITE : CREAM]] as const) for (const side of [-1, 0, 1]) {
        g.lineWidth = wide;
        g.strokeColor = color;
        strokes(g, x + side * size * 3, y - 6 * beat, size, [-1, 0.5, 0, -0.5, 1, 0.5]);
    }
}
