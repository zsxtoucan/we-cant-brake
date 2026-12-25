import { Camera, Color, EventTouch, Graphics, Label, Node, UITransform } from 'cc';
import { NICKS } from './DuoMatch';
import { home } from './Home';
import { CHIPS, CORAL, CREAM, MINT, ORANGE, setSize, setText, WHITE } from './HudPaint';
import type { Lobby } from './Lobby';
import type { RoomInfo } from './net/Protocol';
import { SEATS } from './sim/Match';

const INK = new Color(39, 31, 62, 239), TRAY = new Color(37, 29, 57, 218);
const SLOT = new Color(83, 66, 113, 219), FAINT = new Color(200, 189, 225);
const DEG = 180 / Math.PI;
// 斜對礦壁取景，避開試車道中央的岩柱與起點光圈。
const YAW = -60, SIN = Math.sin(YAW / DEG), COS = Math.cos(YAW / DEG);

function box(g: Graphics, x: number, y: number, w: number, h: number, r: number, color: Color) {
    g.fillColor = color;
    g.roundRect(x - w / 2, y - h / 2, w, h, r);
    g.fill();
}

function fit(label: Label, max: number) {
    const k = Math.min(1, max / Math.max(1, label.getComponent(UITransform)!.width));
    if (label.node.scale.x !== k) label.node.setScale(k, k, 1);
}

/** 同一批車與座位，房間裡暫時在起點排隊拍照。版面用畫布座標，鏡頭按名牌位置反推每台車的橫向距離。 */
export class WaitingRoom {
    readonly at = 26;
    private readonly title: Label;
    private readonly you: Label;
    private readonly codeHead: Node;
    private readonly turnArea: UITransform;
    private dragging: number | null = null;
    private turn = 0;
    private hold = 0;
    private readonly slots = Array.from({ length: SEATS }, () => ({ x: 0, hop: 0, ready: false, here: false }));
    private time = 0;
    private count = 0;
    private readonly focal = 900;
    private distance = 10;
    private pitch = 0;
    private readonly height = 3.6;

    constructor(private readonly ui: Lobby, page: Node) {
        const label = (name: string, size: number, color: Color) => {
            const node = new Node(name);
            node.layer = page.layer;
            page.addChild(node);
            const l = node.addComponent(Label);
            l.fontFamily = ui.roomCode.fontFamily;
            l.isBold = true;
            l.color = color;
            setSize(l, size);
            return l;
        };
        this.title = label('CrewCount', 28, WHITE);
        this.you = label('MyCart', 21, INK);
        setText(this.you, '‹  你  ›');
        this.codeHead = page.getChildByName('CodeHead')!;
        setSize(ui.roomCode, 38);
        setSize(ui.roomNote, 20);
        ui.seatNames.forEach((name, i) => {
            const state = ui.seatStates[i];
            for (const l of [name, state]) l.getComponent(UITransform)!.setAnchorPoint(0.5, 0.5);
            name.node.setPosition(0, 13);
            state.node.setPosition(0, -14);
            setSize(name, 22);
            setSize(state, 17);
        });

        // 只在自己的車上接手勢，拖曳不送到伺服器，也不搶其他人的鏡頭。
        const turn = new Node('InspectMyCart');
        turn.layer = page.layer;
        page.addChild(turn);
        this.turnArea = turn.addComponent(UITransform);
        turn.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
            if (this.dragging === null) this.dragging = e.getID();
        });
        turn.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
            if (this.dragging !== e.getID()) return;
            this.turn += e.getUIDelta().x * 240 / this.turnArea.width;
        });
        const end = (e: EventTouch) => {
            if (this.dragging !== e.getID()) return;
            this.dragging = null;
            this.turn -= 360 * Math.round(this.turn / 360);
            this.hold = 1.2;
        };
        turn.on(Node.EventType.TOUCH_END, end);
        turn.on(Node.EventType.TOUCH_CANCEL, end);
    }

    occupied(i: number) { return this.slots[i].here; }

    sync(info: RoomInfo) {
        const { ui } = this;
        this.count = info.seats.filter(Boolean).length;
        setText(this.title, `候車大廳   ${this.count} / ${SEATS}`);
        this.slots.forEach((slot, i) => {
            const s = info.seats[i], name = ui.seatNames[i], state = ui.seatStates[i];
            name.node.parent!.active = !!s;
            if (s && (!slot.here || s.ready && !slot.ready)) slot.hop = 1;
            slot.here = !!s;
            slot.ready = !!s?.ready;
            if (!s) return;
            setText(name, s.name);
            const status = !s.online ? '斷線' : s.away ? '暫離' : i === info.host ? '房主' : s.ready ? '已準備' : '未準備';
            setText(state, NICKS[i] + '  ·  ' + status);
            name.color = s.online ? WHITE : FAINT;
            state.color = !s.online ? CORAL : s.away ? CREAM : i === info.host ? ORANGE : s.ready ? MINT : FAINT;
        });
    }

    close() {
        for (const slot of this.slots) slot.here = false;
        this.dragging = null;
        this.turn = this.hold = 0;
        const { match } = this.ui;
        match.stage.lineup = null;
        match.stage.chases[0].follow(match.carts[match.who(0)]);
    }

    paint(g: Graphics, t: UITransform) {
        const { ui } = this, top = t.height / 2 - 64, bottom = -t.height / 2 + 65;
        box(g, -445, top, 344, 76, 25, INK);
        this.title.node.setPosition(-498, top);
        this.slots.forEach((slot, i) => {
            g.fillColor = slot.here ? CHIPS[i] : SLOT;
            g.circle(-378 + i * 17, top, 6);
            g.fill();
        });
        box(g, 362, top, 510, 76, 25, INK);
        this.codeHead.setPosition(132, top);
        ui.roomCode.node.setPosition(281, top);
        ui.copy.node.setPosition(493, top);

        const step = Math.min(312, (t.width - 60) / Math.max(this.count, 1));
        const ppm = Math.min(94, step / 3.06), center = 85;
        this.distance = this.focal / ppm;
        this.pitch = Math.atan((this.height - 1.55) / this.distance) + Math.atan(center / this.focal);
        const tagWidth = Math.min(260, step - 13), tagY = center - 1.73 * ppm - 46;
        let n = 0;
        this.slots.forEach((slot, i) => {
            if (!slot.here) return;
            const x = slot.x = (n++ - (this.count - 1) / 2) * step, mine = i === ui.link.me;
            const name = ui.seatNames[i], state = ui.seatStates[i];
            name.node.parent!.setPosition(x, tagY);
            fit(name, tagWidth - 38);
            fit(state, tagWidth - 18);
            if (mine) {
                box(g, x, tagY, tagWidth + 6, 76, 21, ORANGE);
                const y = Math.min(top - 68, center + 1.22 * ppm + 46) + 3 * Math.sin(this.time * 3);
                this.turnArea.node.setPosition(x, (y + tagY) / 2);
                this.turnArea.setContentSize(Math.min(step, 3 * ppm), y - tagY + 48);
                this.you.node.setPosition(x, y);
                box(g, x, y, 84, 35, 15, ORANGE);
                g.moveTo(x - 10, y - 14);
                g.lineTo(x, y - 27);
                g.lineTo(x + 10, y - 14);
                g.close();
                g.fill();
            }
            box(g, x, tagY, tagWidth, 70, 18, INK);
            box(g, x - tagWidth / 2 + 13, tagY, 7, 38, 3, CHIPS[i]);
        });

        box(g, 0, bottom + 39, 1234, 162, 27, TRAY);
        const option = (x: number, label: Label, less: Label, more: Label) => {
            const y = bottom + 81;
            box(g, x, y, 390, 57, 17, INK);
            label.node.setPosition(x, y);
            fit(label, less.node.active ? 246 : 365);
            less.node.setPosition(x - 160, y);
            more.node.setPosition(x + 160, y);
        };
        option(-404, ui.area, ui.areaLess, ui.areaMore);
        option(0, ui.from, ui.fromLess, ui.fromMore);
        option(404, ui.cruise, ui.cruiseLess, ui.cruiseMore);
        ui.leave.node.setPosition(-486, bottom);
        ui.roomNote.node.setPosition(-82, bottom);
        fit(ui.roomNote, 540);
        ui.ready.node.setPosition(404, bottom);
    }

    present(dt: number) {
        const { match } = this.ui, { stage } = match, eye = stage.chases[0].node;
        const point = match.rules.course.path.place(this.at, 0, 0);
        const x0 = point.x - home.x, z0 = point.z - home.z;
        eye.getComponent(Camera)!.fov = 2 * DEG * Math.atan(this.ui.getComponent(UITransform)!.height / (2 * this.focal));
        eye.setWorldPosition(x0 + SIN * this.distance, point.y + this.height, z0 + COS * this.distance);
        eye.setRotationFromEuler(-this.pitch * DEG, YAW, 0);
        const depth = this.distance * Math.cos(this.pitch) + (this.height - 1.55) * Math.sin(this.pitch);
        this.time += dt;
        this.hold -= dt;
        if (this.dragging === null && this.hold <= 0) this.turn *= Math.exp(-7 * dt);
        this.slots.forEach((slot, i) => {
            if (!slot.here) return;
            const cart = match.carts[i].node, v = stage.visuals[i], shadow = stage.shadows[i];
            const x = slot.x * depth / this.focal, wave = this.time * 1.8 + 2.2 * i;
            const hop = Math.sin(slot.hop * Math.PI);
            if (slot.hop > 0) {
                slot.hop = Math.max(0, slot.hop - dt / 0.46);
                if (!slot.hop) v.settle();
            }
            cart.setScale(1, 1, 1);
            cart.setWorldPosition(x0 + x * COS, point.y + hop * 0.25, z0 - x * SIN);
            const turn = i === this.ui.link.me ? this.turn : 0;
            v.node.setRotationFromEuler(0, YAW + 180 - Math.atan2(x, this.distance) * DEG * 0.7 + turn, 0);
            v.head.setRotationFromEuler(-4 + Math.sin(wave) * 3, Math.cos(wave * 0.65) * 8, Math.sin(wave) * 4 + hop * 9);
            shadow.target = v.node;
            shadow.near = this.at;
            shadow.node.active = true;
        });
    }
}
