/**
 * 抓四张花坛缩略图，生成 `src/components/flowerThumbs.ts`。
 *
 * 页面在 /flowerthumbs.html 里渲染（同一个机位、同一盏灯），
 * 这里只负责取 dataURL、落盘看图、拼成一个 ts 模块内联进包。
 * 单文件版必须内联 —— 外面没有静态资源可加载。
 *
 * 验什么：四款花坛缩略图是否都渲染出来（__thumbs_done）、单张体积是否合理；
 *   顺带确认四张图风格统一、能一眼区分。
 * 怎么跑：先起 vite dev（http://localhost:5199），再 node scripts/make-flower-thumbs.mjs
 * 断言什么：200×300ms 内未 done 或页面报 err 则打印后 exit(1)；
 *   正常时打印每张 KB 与合计。
 * 依赖：vite dev 5199 的 /flowerthumbs.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：_frames/thumb_<style>.webp，并把 base64 写进 src/components/flowerThumbs.ts（会覆盖）。
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const URL = 'http://localhost:5199/flowerthumbs.html'
const OUT_TS = `${import.meta.dirname}/../src/components/flowerThumbs.ts`
const FRAMES = 'D:/缠毛线/_frames'

const browser = await puppeteer.launch({
  executablePath: EXE,
  headless: true,
  args: [
    '--no-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--in-process-gpu',
  ],
})
const page = await browser.newPage()
await page.setViewport({ width: 320, height: 320 })
const issues = []
page.on('pageerror', (e) => issues.push('pageerror: ' + e.message.slice(0, 200)))
page.on('console', (m) => {
  if (m.type() === 'error') issues.push(m.text().slice(0, 200))
})

await page.goto(URL, { waitUntil: 'domcontentloaded' })
// vite 第一次编译这个入口时会触发一次 full reload，等它稳住再开始问
await new Promise((r) => setTimeout(r, 2500))

let done = false
// 页面渲染四张缩略图是异步的，轮询最多 200×300ms≈60s；evaluate 期间页面可能
// 正在 full reload，会抛「执行上下文被销毁」，所以 catch 里只等 400ms 再来，不立即判失败。
for (let i = 0; i < 200; i += 1) {
  let st
  try {
    st = await page.evaluate(() => ({
      done: window.__thumbs_done === true,
      err: window.__thumbs_error ?? null,
    }))
  } catch {
    await new Promise((r) => setTimeout(r, 400))
    continue
  }
  if (st.err) {
    console.log('ERR', st.err)
    break
  }
  if (st.done) {
    done = true
    break
  }
  await new Promise((r) => setTimeout(r, 300))
}

if (!done) {
  console.log('没渲染出来, issues:', issues.join(' | ') || 'none')
  await browser.close()
  process.exit(1)
}

const thumbs = await page.evaluate(() => window.__thumbs)
await browser.close()

mkdirSync(FRAMES, { recursive: true })
let total = 0
for (const [style, url] of Object.entries(thumbs)) {
  const b64 = url.slice(url.indexOf(',') + 1)
  const buf = Buffer.from(b64, 'base64')
  total += buf.length
  writeFileSync(`${FRAMES}/thumb_${style}.webp`, buf)
  console.log(`${style.padEnd(7)} ${(buf.length / 1024).toFixed(1)}KB  ${url.slice(0, 22)}`)
}

const lines = [
  '/**',
  ' * 购买面板上并排的四张小图（webp，256×256，base64 内联）。',
  ' *',
  ' * 由 `scripts/make-flower-thumbs.mjs` 从 /flowerthumbs.html 渲染生成，别手改。',
  ' * 四个模型同一机位、同一盏灯拍，所以看起来是「同一套的四款」。',
  ' */',
  "import type { FlowerStyle } from '@/game/design'",
  '',
  'export const FLOWER_THUMBS: Record<FlowerStyle, string> = {',
]
for (const [style, url] of Object.entries(thumbs)) {
  lines.push(`  ${style}: '${url}',`)
}
lines.push('}', '')
writeFileSync(OUT_TS, lines.join('\n'), 'utf8')

console.log(`合计 ${(total / 1024).toFixed(0)}KB → ${OUT_TS}`)
console.log('issues:', issues.join(' | ') || 'none')
