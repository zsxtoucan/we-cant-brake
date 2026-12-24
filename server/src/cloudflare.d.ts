// hub.ts 用到的 Cloudflare 型別，只給這個專案檢查型別用；大廳專案有完整的 @cloudflare/workers-types，不會用到這個檔案。
declare module 'cloudflare:workers' {
    export class DurableObject {
        protected readonly ctx: { storage: { setAlarm(at: number): Promise<void>; deleteAll(): Promise<void> } };
        constructor(ctx: unknown, env: unknown);
    }
}
interface DurableObjectNamespace {
    idFromName(name: string): object;
    get(id: object): { fetch(request: Request | string, init?: RequestInit): Promise<Response> };
}
interface CloudflareSocket extends WebSocket { accept(): void }
declare const WebSocketPair: new () => { 0: CloudflareSocket; 1: CloudflareSocket };
