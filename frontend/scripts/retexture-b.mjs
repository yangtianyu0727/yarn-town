/**
 * house-b（绿顶小屋）的原始模型被删了，只剩 512 贴图。
 * 这里把它放大到 1024 + 轻度锐化，换回模型，让它跟另外五栋同一个规格。
 *
 *   node scripts/retexture-b.mjs
 *
 * 分三步，**不能一步到位**：
 *   1) 用 gltf-transform copy 把 meshopt 压缩的旧模型解成「素」GLB
 *      —— 压缩版的 bufferView 上挂着 EXT_meshopt_compression 的
 *      byteOffset/byteLength 覆盖值，手工搬数据块必挂（上一版就是
 *      「Malformed buffer data」）。
 *   2) 在素 GLB 里把新贴图**追加到 BIN 末尾**、给 image 新建一个
 *      bufferView。不动任何老 bufferView，所以 accessor 全都不受影响。
 *   3) 再 optimize 压回 meshopt（关闭 simplify，几何已经简化过了）。
 *
 * 产物：_rebuild/house-b.glb
 *
 * 怎么跑：node scripts/retexture-b.mjs（依赖 npx 缓存里的 sharp 与 @gltf-transform/cli，
 *   两条绝对路径都硬编码，换机器/清缓存后要改；本机 node 也写死了 22.22.2-6）。
 * 断言什么：无断言；打印新贴图尺寸与前后 KB，最终写出 house-b.glb。
 * 依赖：OLD=_rebuild/old-512/house-b.glb 必须存在；不走浏览器、不走 dev server。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(
  'C:/Users/Lenovo/AppData/Local/npm-cache/_npx/425967af1abfabd4/node_modules/',
)
const sharp = require('sharp')

const CLI =
  'C:/Users/Lenovo/AppData/Local/npm-cache/_npx/425967af1abfabd4/node_modules/@gltf-transform/cli/bin/cli.js'

const ROOT = `${import.meta.dirname}/..`
const OLD = `${ROOT}/_rebuild/old-512/house-b.glb`
const PLAIN = `${ROOT}/_rebuild/b-plain.glb`
const BIGTEX = `${ROOT}/_rebuild/b-bigtex.glb`
const OUT = `${ROOT}/_rebuild/house-b.glb`

/* ---------- 1) 解压成素 GLB ---------- */
execFileSync(
  'C:/Users/Lenovo/.workbuddy/binaries/node/versions/22.22.2-6/node.exe',
  [CLI, 'copy', OLD, PLAIN],
  { stdio: 'inherit', cwd: ROOT },
)

/* ---------- 2) 放大贴图并追加到 BIN 末尾 ---------- */
const glb = readFileSync(PLAIN)
const jsonLen = glb.readUInt32LE(12)
const json = JSON.parse(glb.slice(20, 20 + jsonLen).toString('utf8'))
const binStart = 20 + jsonLen + 8
const binLen = glb.readUInt32LE(20 + jsonLen)
const bin = glb.slice(binStart, binStart + binLen)

const imgDef = json.images[0]
const view = json.bufferViews[imgDef.bufferView]
const oldJpeg = bin.slice(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)

const newJpeg = await sharp(oldJpeg)
  .resize(1024, 1024, { kernel: 'lanczos3' })
  .sharpen({ sigma: 1.0, m1: 1.1, m2: 0.35 })
  .jpeg({ quality: 86, mozjpeg: true })
  .toBuffer()

const meta = await sharp(newJpeg).metadata()
console.log(
  `贴图 ${meta.width}×${meta.height} ${(newJpeg.length / 1024).toFixed(0)}KB` +
    `（原 512² ${(oldJpeg.length / 1024).toFixed(0)}KB）`,
)

// 4 字节对齐是 glTF 的硬要求；新贴图追加在 BIN 末尾后要补头尾 padding，
// 再同步改 buffers[0].byteLength，否则解析器会报 buffer 长度不符。
// 追加到末尾，4 字节对齐
const padStart = (4 - (bin.length % 4)) % 4
const offset = bin.length + padStart
const newBin = Buffer.concat([bin, Buffer.alloc(padStart), newJpeg])
const padEnd = (4 - (newBin.length % 4)) % 4
const finalBin = padEnd ? Buffer.concat([newBin, Buffer.alloc(padEnd)]) : newBin

json.bufferViews.push({
  buffer: 0,
  byteOffset: offset,
  byteLength: newJpeg.length,
})
imgDef.bufferView = json.bufferViews.length - 1
imgDef.mimeType = 'image/jpeg'
json.buffers[0].byteLength = finalBin.length

let jsonText = JSON.stringify(json)
while (jsonText.length % 4 !== 0) jsonText += ' '
const jsonBuf = Buffer.from(jsonText, 'utf8')

const header = Buffer.alloc(12)
header.write('glTF', 0)
header.writeUInt32LE(2, 4)
header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + finalBin.length, 8)

const jsonHead = Buffer.alloc(8)
jsonHead.writeUInt32LE(jsonBuf.length, 0)
jsonHead.write('JSON', 4)

const binHead = Buffer.alloc(8)
binHead.writeUInt32LE(finalBin.length, 0)
binHead.writeUInt32LE(0x004e4942, 4)

writeFileSync(BIGTEX, Buffer.concat([header, jsonHead, jsonBuf, binHead, finalBin]))
console.log(`素 GLB ${(readFileSync(BIGTEX).length / 1024).toFixed(0)}KB`)

/* ---------- 3) 压回 meshopt ---------- */
execFileSync(
  'C:/Users/Lenovo/.workbuddy/binaries/node/versions/22.22.2-6/node.exe',
  [
    CLI,
    'optimize',
    BIGTEX,
    OUT,
    '--simplify',
    'false',
    '--compress',
    'meshopt',
    '--texture-size',
    '1024',
  ],
  { stdio: 'inherit', cwd: ROOT },
)
console.log(`写出 ${OUT} ${(readFileSync(OUT).length / 1024).toFixed(0)}KB`)
