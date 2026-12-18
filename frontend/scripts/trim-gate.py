"""把花园拱门门洞正中那帘垂藤剪掉。

为什么要在几何层面动手：
  这个模型是「长满藤蔓的花园拱门」，前榀拱顶垂下来的藤一直垂到 1.1m 高，
  正好横在门洞中间。玩家从门下走过时，眼睛（1.6m）会整个埋进这丛藤里 ——
  实测截图是一片全绿的贴图，像掉进灌木丛，不是「穿过花门」。

  抬高拱门能解决，但那就变成一个架在矮墙上的门框了，不像门。
  所以直接剪掉：只删「门洞正中 1.1m 宽、离地 0.26m 以上」那一片三角形，
  两侧柱子上的藤、拱顶的藤、地面的铺装全部保留。
  视觉上就是「藤蔓在门洞两侧和顶上长，正中留出一条路」，完全自然。

做法：
  GLB = 12 字节头 + JSON chunk + BIN chunk。这里只改某个 primitive 的
  index accessor（三角形列表）—— 把落在禁区里的三角形剔掉，
  再把 accessor.count 改小。顶点不动（孤儿顶点留着无所谓，后面 optimize 会 prune）。
"""
import json
import struct
import sys

SRC = sys.argv[1]
DST = sys.argv[2]

# 禁区（模型本地坐标，Y 向上、门洞沿 Z 穿过）
#   |x| < 0.135       → 门洞正中约 1.1m 宽（世界尺度，3.4m 高时）
#   y 0.06 ~ 0.42     → 离地 0.26m 到 1.86m 之间
#
# 上限是必须的：第一版没设上限，把三角顶（绿色屋顶）正中那一块也删了，
# 屋顶直接露出一个大豁口。屋顶在 y>0.5，避开就行。
# 设 0.42 而不是 0.5，是因为玩家眼高 1.6m —— 0.42 本地 ≈ 1.86m，
# 剩下的藤最低也在眼睛上方，不会糊脸。
KEEP_HALF_X = 0.135
KEEP_MIN_Y = 0.06
KEEP_MAX_Y = 0.42

raw = open(SRC, 'rb').read()
magic, ver, total = struct.unpack_from('<III', raw, 0)
assert magic == 0x46546C67

off = 12
chunks = []
while off < total:
    clen, ctype = struct.unpack_from('<II', raw, off)
    chunks.append((ctype, raw[off + 8: off + 8 + clen]))
    off += 8 + clen

gltf = json.loads(chunks[0][1].decode('utf-8'))
bin_blob = bytearray(chunks[1][1])

COMP_SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
COMP_FMT = {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def read_accessor(idx):
    acc = gltf['accessors'][idx]
    bv = gltf['bufferViews'][acc['bufferView']]
    ct = acc['componentType']
    size = COMP_SIZE[ct]
    n = NCOMP[acc['type']]
    base = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
    stride = bv.get('byteStride') or size * n
    fmt = '<' + COMP_FMT[ct] * n
    out = []
    for i in range(acc['count']):
        out.append(struct.unpack_from(fmt, bin_blob, base + i * stride))
    return out


removed_total = 0
kept_total = 0

for mesh in gltf.get('meshes', []):
    for prim in mesh['primitives']:
        if 'indices' not in prim:
            continue
        pos_idx = prim['attributes']['POSITION']
        pos = read_accessor(pos_idx)
        idx_acc = gltf['accessors'][prim['indices']]
        indices = [v[0] for v in read_accessor(prim['indices'])]

        kept = []
        for t in range(0, len(indices), 3):
            tri = indices[t:t + 3]
            if len(tri) < 3:
                continue
            # 三个顶点全在禁区里才删 —— 只在边缘擦到的不动，避免把拱结构切出口子
            inside = True
            for vi in tri:
                x, y, _z = pos[vi]
                if not (abs(x) < KEEP_HALF_X and KEEP_MIN_Y < y < KEEP_MAX_Y):
                    inside = False
                    break
            if inside:
                removed_total += 1
                continue
            kept.extend(tri)
            kept_total += 1

        # 原地写回 index buffer（只删不增，长度一定不会超过原容量）
        bv = gltf['bufferViews'][idx_acc['bufferView']]
        base = bv.get('byteOffset', 0) + idx_acc.get('byteOffset', 0)
        fmt = '<' + COMP_FMT[idx_acc['componentType']] * len(kept)
        struct.pack_into(fmt, bin_blob, base, *kept)

        # 未用到的尾部落个 0，避免残留索引看起来像有效数据
        tail_start = base + len(kept) * COMP_SIZE[idx_acc['componentType']]
        tail_end = base + len(indices) * COMP_SIZE[idx_acc['componentType']]
        bin_blob[tail_start:tail_end] = b'\x00' * (tail_end - tail_start)

        idx_acc['count'] = len(kept)

        # 删完三角形后包围盒没变（顶点都还在），min/max 不用动

print(f'删掉 {removed_total} 个三角形，保留 {kept_total} 个')

# ---- 重新封装 GLB ----
json_bytes = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
while len(json_bytes) % 4:
    json_bytes += b' '
bin_bytes = bytes(bin_blob)
while len(bin_bytes) % 4:
    bin_bytes += b'\x00'

out = bytearray()
out += struct.pack('<III', 0x46546C67, 2, 12 + 8 * 2 + len(json_bytes) + len(bin_bytes))
out += struct.pack('<II', len(json_bytes), 0x4E4F534A) + json_bytes
out += struct.pack('<II', len(bin_bytes), 0x004E4942) + bin_bytes
open(DST, 'wb').write(out)
print(f'{SRC} → {DST}  ({len(raw)/1024/1024:.2f}MB → {len(out)/1024/1024:.2f}MB)')
