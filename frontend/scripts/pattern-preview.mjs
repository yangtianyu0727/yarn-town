/**
 * 图案目检：把 patterns.ts 里的每一幅画成缩略图，顺带校验行宽 / 色数 / 块数
 *
 * 用法：node scripts/pattern-preview.mjs [out.png]
 * 图案是手写的字符画，最容易出的错是某行少打一个字 —— 那会让整列错位，
 * 所以这里先用 node 校验，再截图用眼睛看「像不像那个东西」。
 *
 * 验什么：(1) 每行长度必须等于 PATTERN_SIZE（14）；(2) 每个非 '.' 字符都要在
 *   CHAR_TO_COLOR 里；(3) 顺带按「3 块=1 整球」统计每幅要几颗球。
 * 怎么跑：node scripts/pattern-preview.mjs [输出 png] [只画 id1,id2]；
 *   脚本用 vite 的 createServer（middleware 模式）直接 ssrLoadModule 读 ts，
 *   不需要预先起 dev server。
 * 断言什么：bad 计数为 0 时打印「行宽全部正确」；有错逐条打印 ✗ 但不中断，最后汇总。
 * 依赖：src/game/level/patterns.ts、src/game/design.ts；浏览器取 ./chrome-path.mjs。
 * 产物：默认 D:/缠毛线/game2/.tmp/patterns.png（整页截图，2 倍像素密度）。
 */
import { createServer } from 'vite'
import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const CHROME = BROWSER
const OUT = process.argv[2] ?? `${import.meta.dirname}/../.tmp/patterns.png`
/** 只画指定的几幅（逗号分隔 id），不传就全画 */
const ONLY = (process.argv[3] ?? '').split(',').filter(Boolean)

const server = await createServer({ server: { middlewareMode: true }, logLevel: 'error' })
const { PATTERNS, PATTERN_SIZE, CHAR_TO_COLOR } = await server.ssrLoadModule(
  '/src/game/level/patterns.ts',
)
const { YARN_COLORS } = await server.ssrLoadModule('/src/game/design.ts')

let bad = 0
const cards = []

for (const pat of PATTERNS) {
  if (ONLY.length && !ONLY.includes(pat.id)) continue
  const used = new Set()
  let blocks = 0
  pat.rows.forEach((row, r) => {
    if (row.length !== PATTERN_SIZE) {
      bad++
      console.log(`✗ ${pat.id} 第 ${r} 行长度 ${row.length}（应为 ${PATTERN_SIZE}）：${row}`)
    }
    for (const ch of row) {
      if (ch === '.') continue
      if (CHAR_TO_COLOR[ch] === undefined) {
        bad++
        console.log(`✗ ${pat.id} 第 ${r} 行有未知字符「${ch}」`)
        continue
      }
      used.add(ch)
      blocks++
    }
  })

  const cells = []
  pat.rows.forEach((row, r) => {
    ;[...row].forEach((ch, c) => {
      if (ch === '.') return
      const idx = CHAR_TO_COLOR[ch]
      const yarn = YARN_COLORS[idx]
      cells.push(
        `<i style="--r:${r};--c:${c};background:${hex(yarn.body)};box-shadow:inset 0 0 0 1px ${hex(
          yarn.dark,
        )}55"></i>`,
      )
    })
  })

  const [full, rest] = [Math.floor(blocks / 3), blocks % 3]
  // 卡片同时写两套：HTML 里用绝对定位 + CSS 变量 --r/--c 摆格子，
  // 终端里再打一行「色数 / 块数 / 球数」；两处数据同源，避免图与数字对不上。
  cards.push(`<div class="card">
  <div class="art">${cells.join('')}</div>
  <div class="meta"><b>${pat.name}</b> <span>${pat.id}</span>
  <em>${used.size} 色 · ${blocks} 块 · ${full} 球${rest ? ` + 1 小球(${rest})` : ''}</em></div>
</div>`)
  console.log(
    `✓ ${pat.id.padEnd(9)} ${pat.name.padEnd(4)} ${used.size} 色, ${blocks} 块, ${full} 整球${
      rest ? ` + ${rest} 点小球` : ''
    }`,
  )
}

function hex(n) {
  return '#' + n.toString(16).padStart(6, '0')
}

const html = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;padding:18px;background:#efe6d3;font-family:"PingFang SC","Microsoft YaHei",sans-serif}
.grid{display:grid;grid-template-columns:repeat(5,1fr);gap:16px}
.card{background:#fffaf0;border-radius:12px;padding:8px}
.art{position:relative;width:100%;aspect-ratio:1;background:#cbb99b;border-radius:6px}
.art i{position:absolute;width:calc(100% / 14);height:calc(100% / 14);left:calc(100% / 14 * var(--c));top:calc(100% / 14 * var(--r))}
.meta{margin-top:6px;font-size:11px;color:#6b5a44;display:flex;flex-wrap:wrap;gap:4px}
.meta b{font-size:13px}
.meta em{font-style:normal;color:#a4937a;width:100%}
</style><div class="grid">${cards.join('')}</div>`

await mkdir(path.dirname(OUT), { recursive: true })
const tmp = path.join(path.dirname(OUT), 'patterns.html')
await writeFile(tmp, html, 'utf8')

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage()
await page.setViewport({ width: 1100, height: 620, deviceScaleFactor: 2 })
await page.goto('file:///' + tmp.replace(/\\/g, '/'))
await page.screenshot({ path: OUT, fullPage: true })
await browser.close()
await server.close()

console.log(bad ? `\n有 ${bad} 处行宽/字符错误` : '\n行宽全部正确')
console.log('截图：' + OUT)
