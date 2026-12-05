"""临时脚本：解析 GLB 顶点，量出拱门的实际朝向与门洞尺寸。

为什么要手写：@gltf-transform/core 没装在项目里，npx 的 CLI 只给统计不给几何。
GLB 格式很简单 —— 12 字节头 + JSON chunk + BIN chunk，accessor 直接按偏移读就行。
"""
import json
import struct
import sys

path = sys.argv[1]
raw = open(path, 'rb').read()
magic, ver, total = struct.unpack_from('<III', raw, 0)
assert magic == 0x46546C67, 'not a glb'
off = 12
chunks = {}
while off < total:
    clen, ctype = struct.unpack_from('<II', raw, off)
    body = raw[off + 8: off + 8 + clen]
    chunks[ctype] = body
    off += 8 + clen

gltf = json.loads(chunks[0x4E4F534A].decode('utf-8'))
buf = chunks.get(0x004E4942, b'')

COMP = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

pts = []
for mesh in gltf.get('meshes', []):
    for prim in mesh['primitives']:
        ai = prim['attributes'].get('POSITION')
        if ai is None:
            continue
        acc = gltf['accessors'][ai]
        assert acc['componentType'] == 5126 and acc['type'] == 'VEC3', 'expect float VEC3'
        bv = gltf['bufferViews'][acc['bufferView']]
        base = bv.get('byteOffset', 0) + acc.get('byteOffset', 0)
        stride = bv.get('byteStride') or 12
        for i in range(acc['count']):
            x, y, z = struct.unpack_from('<fff', buf, base + i * stride)
            pts.append((x, y, z))

minx, maxx = min(p[0] for p in pts), max(p[0] for p in pts)
miny, maxy = min(p[1] for p in pts), max(p[1] for p in pts)
minz, maxz = min(p[2] for p in pts), max(p[2] for p in pts)
H = maxy - miny
print(f'顶点 {len(pts)}')
print(f'X {minx:.3f}~{maxx:.3f}  ({maxx-minx:.3f})')
print(f'Y {miny:.3f}~{maxy:.3f}  ({H:.3f})')
print(f'Z {minz:.3f}~{maxz:.3f}  ({maxz-minz:.3f})')

print('\n按高度分层，看每一层的 X / Z 跨度（找出「腿」落在哪个方向）：')
for f in [0.0, 0.05, 0.12, 0.2, 0.3, 0.42, 0.55, 0.68, 0.8, 0.9, 0.97]:
    y0 = miny + H * f
    y1 = y0 + H * 0.06
    s = [p for p in pts if y0 <= p[1] <= y1]
    if not s:
        continue
    sx = (min(p[0] for p in s), max(p[0] for p in s))
    sz = (min(p[2] for p in s), max(p[2] for p in s))
    print(f'  y={f*100:5.1f}%  n={len(s):5d}  X {sx[0]:+.3f}~{sx[1]:+.3f} ({sx[1]-sx[0]:.3f})   Z {sz[0]:+.3f}~{sz[1]:+.3f} ({sz[1]-sz[0]:.3f})')

print('\n地面附近（y<5%）的顶点聚类，看看有几条腿、分别在哪：')
foot = [p for p in pts if p[1] < miny + H * 0.05]
clusters = []
for p in foot:
    for c in clusters:
        if abs(c['x'] - p[0]) < 0.05 and abs(c['z'] - p[2]) < 0.05:
            c['n'] += 1
            break
    else:
        clusters.append({'x': p[0], 'z': p[2], 'n': 1})
clusters.sort(key=lambda c: -c['n'])
for c in clusters[:12]:
    print(f"  脚 ({c['x']:+.3f}, {c['z']:+.3f})  {c['n']} 顶点")

print('\n=== 门洞通道内（|x|<0.23, |z|<0.45）的顶点分布 ===')
lane = [p for p in pts if abs(p[0]) < 0.23 and abs(p[2]) < 0.45]
print('通道内顶点', len(lane))
if lane:
    lo = min(p[1] for p in lane)
    print(f'通道内最低顶点 y={lo:.3f}（占高度 {lo/H*100:.1f}%）')
    import collections
    hist = collections.Counter(int(p[1] / H * 20) for p in lane)
    for k in sorted(hist):
        print(f'  y {k*5:2d}-{k*5+5:2d}%  {"#" * min(60, hist[k]//20)} {hist[k]}')

print('\n=== 通道内 |x|<0.15（更窄，只算正中间） ===')
mid = [p for p in pts if abs(p[0]) < 0.15 and abs(p[2]) < 0.45]
if mid:
    lo = min(p[1] for p in mid)
    print(f'最低顶点 y={lo:.3f}（{lo/H*100:.1f}% 高度）')

print('\n=== 沿 Z 切片：每一层里 |x|<0.23 的最低 y（找出门洞到底哪儿挂着东西）===')
import collections
step = 0.0477
for i in range(20):
    z0 = -0.477 + i * step
    z1 = z0 + step
    seg = [p for p in pts if z0 <= p[2] < z1 and abs(p[0]) < 0.23]
    if not seg:
        print(f'  z {z0:+.3f}~{z1:+.3f}  —')
        continue
    lo = min(p[1] for p in seg)
    print(f'  z {z0:+.3f}~{z1:+.3f}  n={len(seg):4d}  最低 y={lo:.3f} ({lo/H*100:5.1f}%)')

print('\n=== 门洞净宽：y 0.15~0.42（人体高度带）里，X 方向的跨度分布 ===')
import collections
band = [p for p in pts if 0.15 <= p[1] <= 0.42 and abs(p[2]) < 0.20]
hx = collections.Counter(round(p[0] / 0.02) * 0.02 for p in band)
print('x 直方图（每 2cm 一格，只列有顶点的格）:')
xs = sorted(hx)
for x in xs:
    print(f'  x={x:+.2f}  {"#" * min(40, hx[x] // 6)} {hx[x]}')
