import { AddressInfo, connect, createServer, Socket } from 'node:net';

/** 中繼站：平常原樣轉送；hang 打開時兩邊都還連著，但什麼都過不去，跟網路線被拔掉一樣沒有人會收到通知。 */
export async function relay(port: number) {
    const all = new Set<Socket>(), held: (() => void)[] = [];
    let hung = false;
    const later = (work: () => void) => { if (hung) held.push(work); else work(); };
    const server = createServer((from) => {
        const to = connect(port, '127.0.0.1');
        for (const [a, b] of [[from, to], [to, from]]) {
            all.add(a);
            a.setNoDelay(true);
            a.on('data', (data) => later(() => { if (!b.destroyed) b.write(data); }));
            a.on('error', () => undefined);
            a.on('close', () => { all.delete(a); later(() => b.destroy()); });
        }
    });
    await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
    return {
        port: (server.address() as AddressInfo).port,
        hang(on: boolean) {
            hung = on;
            if (!on) for (const work of held.splice(0)) work();
        },
        close() {
            server.close();
            for (const s of all) s.destroy();
        },
    };
}
