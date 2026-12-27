import { gfx, instantiate, Material, Mesh, MeshRenderer, Node, Quat, Vec3 } from 'cc';
import { Brush, Carpenter, Coat } from './Carpenter';

const { Attribute, AttributeName, Format, PrimitiveMode } = gfx;
/** 一個頂點：位置、法線、貼圖座標、顏色 */
const LAYOUT = [new Attribute(AttributeName.ATTR_POSITION, Format.RGB32F), new Attribute(AttributeName.ATTR_NORMAL, Format.RGB32F), new Attribute(AttributeName.ATTR_TEX_COORD, Format.RG32F), new Attribute(AttributeName.ATTR_COLOR, Format.RGBA8, true)];
const FLOATS = 9, STRIDE = FLOATS * 4;

/** 把頂點資料排成顯示卡要的格式。引擎內建的 createMesh 一個一個數字寫，邊玩邊搭路會卡，所以自己排。 */
export function toMesh({ positions: p, normals: n, uvs, colors, indices }: Brush) {
    const count = p.length / 3, size = count * STRIDE, data = new Uint8Array(size + indices.length * 2), f = new Float32Array(data.buffer, 0, count * FLOATS), low = new Vec3(Infinity, Infinity, Infinity), high = new Vec3(-Infinity, -Infinity, -Infinity);
    for (let i = 0, o = 0, a = 0; i < count; i++, o += FLOATS, a += 3) {
        const x = f[o] = p[a], y = f[o + 1] = p[a + 1], z = f[o + 2] = p[a + 2], c = i * 4, b = i * STRIDE + 32;
        f[o + 3] = n[a];
        f[o + 4] = n[a + 1];
        f[o + 5] = n[a + 2];
        f[o + 6] = uvs[i * 2];
        f[o + 7] = uvs[i * 2 + 1];
        for (let k = 0; k < 4; k++) data[b + k] = Math.min(255, colors[c + k] * 255 + 0.5);
        if (x < low.x) low.x = x;
        if (y < low.y) low.y = y;
        if (z < low.z) low.z = z;
        if (x > high.x) high.x = x;
        if (y > high.y) high.y = y;
        if (z > high.z) high.z = z;
    }
    new Uint16Array(data.buffer, size).set(indices);
    const mesh = new Mesh();
    mesh.reset({
        struct: {
            vertexBundles: [{ view: { offset: 0, length: size, count, stride: STRIDE }, attributes: LAYOUT }],
            primitives: [{ primitiveMode: PrimitiveMode.TRIANGLE_LIST, vertexBundelIndices: [0], indexView: { offset: size, length: indices.length * 2, count: indices.length, stride: 2 } }],
            minPosition: low, maxPosition: high,
        },
        data,
    });
    return mesh;
}

/** 現成模型的樣板，以及拆下來還能再用的複本。 */
export class Stock {
    private readonly spare = new Map<string, Node[]>();

    constructor(private readonly templates: Node) {}

    take(name: string, parent: Node | null = null, x = 0, y = 0, z = 0) {
        let node = this.spare.get(name)?.pop();
        if (node) {
            node.active = true;
            node.setRotation(Quat.IDENTITY);
            node.setScale(1, 1, 1);
        } else {
            const template = this.templates.getChildByName(name);
            if (!template) throw new Error(`Templates 底下沒有「${name}」`);
            node = instantiate(template);
        }
        if (!parent) return node;
        node.setParent(parent);
        node.setPosition(x, y, z);
        return node;
    }

    give(node: Node) {
        node.removeFromParent();
        const list = this.spare.get(node.name) ?? [];
        list.push(node);
        this.spare.set(node.name, list);
    }
}

/**
 * 把木工搭好的東西放進場景，掛在 parent 底下；materials 的順序和 Coat 相同。
 * 每放一塊就交還一次，可以分好幾幀做完。用到的網格加進 meshes，不要時由呼叫的人清掉。
 */
export function* erect(parent: Node, work: Carpenter, materials: Material[], meshes: Mesh[]): Generator<void> {
    for (const palette of [work.floor, work.frame]) for (let coat = 0; coat < palette.brushes.length; coat++) {
        const brush = palette.brushes[coat], flows = coat >= Coat.WATER;
        if (!brush?.indices.length) continue;
        const node = new Node(), view = node.addComponent(MeshRenderer), mesh = toMesh(brush);
        meshes.push(mesh);
        node.layer = parent.layer;
        view.mesh = mesh;
        view.setSharedMaterial(materials[coat], 0);
        view.shadowCastingMode = palette === work.frame ? MeshRenderer.ShadowCastingMode.ON : MeshRenderer.ShadowCastingMode.OFF; // 路面的影子落在看不到的地方
        view.receiveShadow = flows ? MeshRenderer.ShadowReceivingMode.OFF : MeshRenderer.ShadowReceivingMode.ON;
        node.setParent(parent);
        yield;
    }
}
