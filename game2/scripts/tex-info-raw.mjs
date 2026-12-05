/**
 * 看原始 GLB 的贴图分辨率，判断能恢复到多清晰。
 *   node scripts/tex-info-raw.mjs
 */
import { readFileSync } from 'node:fs'

const FILES = [
  'C:/Users/Lenovo/Desktop/小屋3d模型.glb',
  'C:/Users/Lenovo/Desktop/森林小屋3d模型.glb',
  'C:/Users/Lenovo/Desktop/童话小屋3d模型.glb',
  'C:/Users/Lenovo/Desktop/乡村小屋3d模型.glb',
]

function dims(buf, mime) {
  if (mime.includes('png')) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
  let i = 2
  while (i < buf.length - 8) {
    if (buf[i] !== 0xff) {
      i += 1
      continue
    }
    const marker = buf[i + 1]
    const len = buf.readUInt16BE(i + 2)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) }
    }
    i += 2 + len
  }
  return { w: 0, h: 0 }
}

for (const path of FILES) {
  let buf
  try {
    buf = readFileSync(path)
  } catch {
    console.log('缺少', path)
    continue
  }
  const jsonLen = buf.readUInt32LE(12)
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'))
  const binStart = 20 + jsonLen + 8
  const bin = buf.slice(binStart)
  const tris = (json.meshes ?? [])
    .flatMap((m) => m.primitives)
    .reduce((s, p) => s + (json.accessors[p.indices]?.count ?? 0) / 3, 0)
  console.log(
    `\n${path.split('/').pop()}  ${(buf.length / 1024 / 1024).toFixed(1)}MB  三角面 ${Math.round(tris)}`,
  )
  for (const img of json.images ?? []) {
    const bv = json.bufferViews[img.bufferView]
    const data = bin.slice(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength)
    const { w, h } = dims(data, img.mimeType)
    console.log(`   ${img.mimeType} ${w}×${h} ${(bv.byteLength / 1024).toFixed(0)}KB`)
  }
}
