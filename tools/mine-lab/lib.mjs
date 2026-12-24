import { createHash } from 'node:crypto';
/** 由名稱推得固定 UUID，重跑產生器時場景與材質的引用不會斷。 */
export const uuidOf = (key) => {
    const h = createHash('md5').update('no-brakes/' + key).digest('hex');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
