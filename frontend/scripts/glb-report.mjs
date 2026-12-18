/**
 * 逐个 GLB 报：包围盒、三角面数、每张贴图的像素尺寸与字节数。
 * 用法：node scripts/glb-report.mjs [目录或文件...]
 *
 * 验什么：资产体检——尺寸是否合理（单位/朝向）、面数是否超预算、
 *   贴图是不是被压成了低分辨率。
 * 怎么跑：不传参默认扫 D:/缠毛线/game2/src/assets/houses；
 *   也可 node scripts/glb-report.mjs 某目录 或 某个.glb。
 * 断言什么：无断言，纯报告；文件不存在会由 statSync/readFileSync 直接抛错。
 * 依赖：仅 node:fs，不依赖浏览器与 dev server。
 * 产物：只有终端输出，一行一个 GLB。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'

function jpegSize(d) {
  let i = 2
  while (i < d.length - 8) {
    if (d[i] !== 0xff) {
      i++
      continue
    }
    const m = d[i + 1]
    const len = d.readUInt16BE(i + 2)
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { h: d.readUInt16BE(i + 5), w: d.readUInt16BE(i + 7) }
    }
    i += 2 + len
  }
  return { w: 0, h: 0 }
}

function pngSize(d) {
  return { w: d.readUInt32BE(16), h: d.readUInt32BE(20) }
}

export function report(p) {
  // 直接按 GLB 二进制布局取 JSON 块（12 字节头 + 长度 + 'JSON'），
  // 不引 three/gltf 解析器：这个脚本只读元数据，快且不会被 5MB 模型拖慢。
  const buf = readFileSync(p)
  const jl = buf.readUInt32LE(12)
  const j = JSON.parse(buf.slice(20, 20 + jl).toString('utf8'))
  const binStart = 20 + jl + 8

  // 包围盒由每个 primitive 的 POSITION accessor.min/max 并起来得到；
  // 面数用 indices.count/3 估算（没索引的模型这里会算成 0，属已知局限）。
  let mn = [1e9, 1e9, 1e9]
  let mx = [-1e9, -1e9, -1e9]
  let tris = 0
  for (const m of j.meshes || []) {
    for (const pr of m.primitives) {
      const a = j.accessors[pr.attributes.POSITION]
      if (a?.min) for (let i = 0; i < 3; i++) {
        mn[i] = Math.min(mn[i], a.min[i])
        mx[i] = Math.max(mx[i], a.max[i])
      }
      tris += (j.accessors[pr.indices]?.count ?? 0) / 3
    }
  }

  const imgs = (j.images || []).map((img) => {
    const bv = j.bufferViews[img.bufferView]
    const d = buf.slice(binStart + (bv.byteOffset ?? 0), binStart + (bv.byteOffset ?? 0) + bv.byteLength)
    const s = img.mimeType === 'image/png' ? pngSize(d) : jpegSize(d)
    return `${img.mimeType.replace('image/', '')} ${s.w}×${s.h} ${(bv.byteLength / 1024) | 0}KB`
  })

  const size = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]].map((v) => v.toFixed(3))
  return `${p.split('/').pop().padEnd(14)} ${(buf.length / 1024).toFixed(0).padStart(4)}KB  ` +
    `box ${size.join(' × ')}  tris ${Math.round(tris).toLocaleString()}  | ${imgs.join(', ')}`
}

const args = process.argv.slice(2)
const files = []
for (const a of args.length ? args : [`${import.meta.dirname}/../src/assets/houses`]) {
  if (statSync(a).isDirectory()) {
    for (const f of readdirSync(a)) if (f.endsWith('.glb')) files.push(`${a}/${f}`)
  } else files.push(a)
}
for (const f of files.sort()) console.log(report(f))
