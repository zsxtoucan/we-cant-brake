import { AuthContext, Client, CloseCode, ErrorCode, Room, ServerError } from '@colyseus/core';
import { JoinOptions, Wire } from '../../assets/mine/scripts/net/Protocol';
import { fits, newCode, RoomCore } from './RoomCore';

/** 多久檢查一次有沒有該推進的步數 ms */
const LOOP = 5;

const codes = new Set<string>();

/** 自己開的伺服器用 Colyseus 管理連線；房間的規則全部在 RoomCore。 */
export class MineRoom extends Room {
    patchRate = null;
    /** 全部斷線時也先留著，由 RoomCore 決定什麼時候關 */
    autoDispose = false;
    seatReservationTimeout = 10;
    /** 每步一筆操作再加上對時，正常不到 100；塞車後會一次湧進來，所以抓寬一點 */
    maxMessagesPerSecond = 600;
    core!: RoomCore;

    static async onAuth(_token: string, options: unknown, _context: AuthContext) {
        if (!fits(options)) throw new ServerError(ErrorCode.AUTH_FAILED, 'VERSION');
        return true;
    }

    onCreate() {
        do this.roomId = newCode(); while (codes.has(this.roomId));
        codes.add(this.roomId);
        this.core = new RoomCore(this.roomId, () => { this.disconnect(); });
        for (const type of [Wire.INPUT, Wire.PING]) this.onMessageBytes(type, (client: Client, data: Uint8Array) => this.core.bytes(client, type, data));
        for (const type of ['ready', 'start', 'cruise', 'verdict', 'away', 'here']) this.onMessage(type, (client: Client, message: unknown) => this.core.message(client, type, message));
        this.setTimestep(() => this.core.loop(), LOOP);
    }

    onDispose() {
        codes.delete(this.roomId);
    }

    /** 一間房出錯不能拖垮整台伺服器。滿房這類正常的拒絕不算出錯。 */
    onUncaughtException(error: Error, method: string) {
        if (!(error.cause instanceof ServerError)) console.error(`[${this.roomId}] ${method}`, error);
    }

    onJoin(client: Client, options: JoinOptions) {
        const no = this.core.refuse(options);
        if (no) throw new ServerError(ErrorCode.MATCHMAKE_EXPIRED, no);
        this.core.join(client, options);
    }

    onLeave(client: Client, code: number) {
        this.core.leave(client, code === CloseCode.CONSENTED);
    }
}
