/**
 * 快照：把一組只含數字與布林的物件排成一串數字，以及還原。
 * 欄位取自物件本身、依宣告順序，新增欄位會自動納入，不會漏存。
 */
const shapes = new Map<unknown, string[]>();

function keysOf(o: object) {
    let keys = shapes.get(o.constructor);
    if (!keys) shapes.set(o.constructor, keys = Object.keys(o));
    return keys;
}

export function sizeOf(parts: readonly object[]) {
    return parts.reduce((n, p) => n + keysOf(p).length, 0);
}

/** 清成全部是 0：沒有人的座位不佔傳輸量。 */
export function wipe(part: object) {
    const p = part as Record<string, number | boolean>;
    for (const k of keysOf(p)) p[k] = typeof p[k] === 'boolean' ? false : 0;
}

export function save(parts: readonly object[], out: Float32Array | Float64Array) {
    let n = 0;
    for (const p of parts as Record<string, number>[]) for (const k of keysOf(p)) out[n++] = +p[k];
    return out;
}

export function load(parts: readonly object[], from: ArrayLike<number>) {
    let n = 0;
    for (const p of parts as Record<string, number | boolean>[]) for (const k of keysOf(p)) {
        const v = from[n++];
        p[k] = typeof p[k] === 'boolean' ? v !== 0 : v;
    }
}
