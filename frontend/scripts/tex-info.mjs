/**
 * 扒开 GLB 看贴图：尺寸、格式、字节数。
 *   node scripts/tex-info.mjs
 *
 * 验什么：house-a…f 六个 GLB 里每张贴图的像素尺寸/字节数/名字，以及
 *   samplers 与 materials 的 PBR 参数，用来判断是不是被过度压缩。
 * 怎么跑：直接 node，不依赖浏览器与 dev server。
 * 断言什么：无断言，纯体检报告；顺手把贴图原样导出到 _frames/tex 供肉眼比清晰度。
 * 依赖：game2/src/assets/houses/house-{a..f}.glb。
 * 产物：D:/缠毛线/_frames/tex/house-<字母>-<序号>.png|jpg。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const FILES = ['a', 'b', 'c', 'd', 'e', 'f']
const OUT = 'D:/缠毛线/_frames/tex'
mkdirSync(OUT, { recursive: true })

/** 从 PNG / JPEG 头里读宽高 */
function dims(buf, mime) {
  if (mime.includes('png')) {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
  }
  // JPEG: 扫 SOFn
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

for (const f of FILES) {
  // 六个模型结构一致：先解析 JSON 块拿 images/bufferViews，再从 BIN 块按偏移切出
  // 每张贴图的原始字节，直接写文件；GLB 里贴图往往是原图，没有二次压缩。
  const path = `${import.meta.dirname}/../src/assets/houses/house-${f}.glb`
  const buf = readFileSync(path)
  const jsonLen = buf.readUInt32LE(12)
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'))
  const binStart = 20 + jsonLen + 8
  const bin = buf.slice(binStart)

  console.log(`\n=== house-${f}.glb  ${(buf.length / 1024).toFixed(0)}KB  贴图 ${json.images?.length ?? 0} 张 ===`)
  for (const [i, img] of (json.images ?? []).entries()) {
    const bv = json.bufferViews[img.bufferView]
    const data = bin.slice(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength)
    const { w, h } = dims(data, img.mimeType)
    console.log(`  #${i} ${img.mimeType} ${w}×${h} ${(bv.byteLength / 1024).toFixed(1)}KB ${img.name ?? ''}`)
    const ext = img.mimeType.includes('png') ? 'png' : 'jpg'
    writeFileSync(`${OUT}/house-${f}-${i}.${ext}`, data)
  }
  const samplers = json.samplers ?? []
  console.log('  samplers:', JSON.stringify(samplers))
  const mats = (json.materials ?? []).map((m) => ({
    name: m.name,
    mag: m.pbrMetallicRoughness?.baseColorTexture,
    tex: m.pbrMetallicRoughness?.baseColorTexture?.index,
    emissive: m.emissiveFactor,
    rough: m.pbrMetallicRoughness?.roughnessFactor,
    metal: m.pbrMetallicRoughness?.metallicFactor,
  }))
  console.log('  materials:', JSON.stringify(mats))
}
