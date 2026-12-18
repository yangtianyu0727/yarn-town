/**
 * 看原始 GLB 的贴图分辨率，判断能恢复到多清晰。
 *   node scripts/tex-info-raw.mjs
 *
 * 验什么：桌面四份小屋源模型里，每张贴图的实际像素尺寸与字节数、
 *   以及三角面数，用来判断重新烘焙/放大的上限。
 * 怎么跑：直接 node，不依赖浏览器、不依赖 vite dev，只读本地 .glb。
 * 断言什么：无断言；缺文件打印「缺少 路径」并跳过，其余逐个报
 *   「大小 / 三角面 / mime 宽×高 KB」。
 * 依赖：C:/Users/Lenovo/Desktop/ 下四个 *.glb（换成别的机器要改 FILES）。
 * 产物：只有终端输出。
 */
import { readFileSync } from 'node:fs'

const FILES = [
  'C:/Users/Lenovo/Desktop/小屋3d模型.glb',
  'C:/Users/Lenovo/Desktop/森林小屋3d模型.glb',
  'C:/Users/Lenovo/Desktop/童话小屋3d模型.glb',
  'C:/Users/Lenovo/Desktop/乡村小屋3d模型.glb',
]

// 从二进制里读图片尺寸：PNG 的宽高固定在 IHDR（偏移 16/20）；
// JPEG 要扫 marker 段，找 SOF0–SOF15（排除 C4/C8/CC 三个非 SOF 段）再读高宽。
// 不走图像库，避免为了一个只读探针引入依赖。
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

// GLB 容器结构：12 字节头 + 4 字节 JSON 块长度 + 4 字节类型 'JSON'，
// 所以 JSON 从偏移 20 开始；JSON 块之后还有 8 字节的 BIN 块头。
// 图片的真实字节在 BIN 里，按 bufferView 的 byteOffset/byteLength 切出来。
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
