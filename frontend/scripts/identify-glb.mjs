/**
 * 用包围盒比例 + 三角面数给模型做指纹，判断 1.glb 是哪一栋。
 *   node scripts/identify-glb.mjs
 *
 * 验什么：把桌面来的 5 个原始模型和 game2 里已压缩的 house-a…f 放在一起比指纹，
 *   找出 1.glb 对应哪一栋，方便替换掉被压坏的版本。
 * 怎么跑：直接 node，不依赖浏览器与 dev server。
 * 断言什么：无断言，两段清单逐行打印，靠宽/高、深/高、面数、KB 人工比对。
 * 依赖：game2/src/assets/houses 与 C:/Users/Lenovo/Desktop 下的源模型。
 * 产物：只有终端输出。
 */
import { readFileSync } from 'node:fs'

function fingerprint(path) {
  const buf = readFileSync(path)
  const jl = buf.readUInt32LE(12)
  const j = JSON.parse(buf.slice(20, 20 + jl).toString('utf8'))
  let min = [Infinity, Infinity, Infinity]
  let max = [-Infinity, -Infinity, -Infinity]
  let tris = 0
  for (const mesh of j.meshes ?? []) {
    for (const p of mesh.primitives) {
      const acc = j.accessors[p.attributes.POSITION]
      if (acc?.min && acc?.max) {
        for (let i = 0; i < 3; i += 1) {
          min[i] = Math.min(min[i], acc.min[i])
          max[i] = Math.max(max[i], acc.max[i])
        }
      }
      tris += (j.accessors[p.indices]?.count ?? 0) / 3
    }
  }
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]]
  const h = size[1]
  return {
    w: +(size[0] / h).toFixed(3),
    d: +(size[2] / h).toFixed(3),
    tris: Math.round(tris),
    kb: Math.round(buf.length / 1024),
  }
}

const targets = ['a', 'b', 'c', 'd', 'e', 'f'].map((f) => ({
  name: `house-${f}`,
  fp: fingerprint(`${import.meta.dirname}/../src/assets/houses/house-${f}.glb`),
}))
const raw = {
  '1.glb': fingerprint('C:/Users/Lenovo/Desktop/1.glb'),
  '小屋3d模型': fingerprint('C:/Users/Lenovo/Desktop/小屋3d模型.glb'),
  '森林小屋': fingerprint('C:/Users/Lenovo/Desktop/森林小屋3d模型.glb'),
  '童话小屋': fingerprint('C:/Users/Lenovo/Desktop/童话小屋3d模型.glb'),
  '乡村小屋': fingerprint('C:/Users/Lenovo/Desktop/乡村小屋3d模型.glb'),
}

console.log('--- 现有（已压缩）---')
for (const t of targets) console.log(t.name, JSON.stringify(t.fp))
console.log('--- 原始 ---')
for (const [k, v] of Object.entries(raw)) console.log(k, JSON.stringify(v))
