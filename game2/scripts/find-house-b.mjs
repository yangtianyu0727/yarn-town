/**
 * 给回收站里那 4 个 glb 做指纹，看看有没有 house-b（w≈1.076 / d≈1.084）。
 *   node scripts/find-house-b.mjs
 *   只读，不动回收站里的任何文件。
 */
import { readFileSync, readdirSync } from 'node:fs'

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
  return {
    w: +(size[0] / size[1]).toFixed(3),
    d: +(size[2] / size[1]).toFixed(3),
    tris: Math.round(tris),
    mb: +(buf.length / 1048576).toFixed(1),
    tex: (j.images ?? [])
      .map((i) => (j.bufferViews[i.bufferView].byteLength / 1024) | 0)
      .join('/'),
  }
}

const dir =
  'D:/$RECYCLE.BIN/S-1-5-21-348988500-1097502098-628979677-1001'
for (const f of readdirSync(dir).filter((n) => n.toLowerCase().endsWith('.glb'))) {
  try {
    console.log(f, JSON.stringify(fingerprint(`${dir}/${f}`)))
  } catch (e) {
    console.log(f, '读不了', String(e).slice(0, 60))
  }
}
