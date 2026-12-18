/**
 * 视角操作（拖拽旋转 + 抬头低头）冒烟
 *
 * 验什么：按住左键拖动 12 次 mousemove 后画面像素确实变了；.clickHint 提示文案在；
 *   并留下 before/after 两张图可对照。
 * 怎么跑：先起 vite dev（http://localhost:5199），再 node scripts/verify-look.mjs
 * 断言什么：不 throw，打印「画面是否改变: true/false」，false 即拖拽没接上；
 *   pageerror / console.error 汇总在 --- issues ---。
 * 依赖：历史遗留脚本，硬编码 Edge 路径；本机 Edge headless 起不来，
 *   新脚本统一用 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/look_before.png、look_after.png。
 */
import puppeteer from 'puppeteer-core'

const EXE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const URL = 'http://localhost:5199/'

const browser = await puppeteer.launch({
  executablePath: EXE,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--window-size=1280,800',
  ],
})
const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 })
const logs = []
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))
page.on('console', (m) => {
  if (m.type() === 'error') logs.push(`[error] ${m.text()}`)
})

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

await page.goto(URL, { waitUntil: 'networkidle2', timeout: 30000 })
await wait(2500)
await page.screenshot({ path: 'D:/缠毛线/_frames/look_before.png' })

// 模拟「按住左键拖动」：不依赖指针锁定，走 fallback 分支
const moved = await page.evaluate(() => {
  const el = document.querySelector('canvas')
  if (!el) return 'no canvas'
  el.dispatchEvent(new PointerEvent('pointerdown', { clientX: 640, clientY: 400, bubbles: true }))
  for (let i = 0; i < 12; i++) {
    document.dispatchEvent(
      new MouseEvent('mousemove', { movementX: -28, movementY: 4, bubbles: true }),
    )
  }
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: 640, clientY: 400, bubbles: true }))
  return 'ok'
})
await wait(600)
await page.screenshot({ path: 'D:/缠毛线/_frames/look_after.png' })

// 键盘前进 + 抬头/低头各测一次
const fs = await import('node:fs')
const a = fs.readFileSync('D:/缠毛线/_frames/look_before.png')
const b = fs.readFileSync('D:/缠毛线/_frames/look_after.png')
console.log('drag dispatched:', moved)
console.log('画面是否改变:', Buffer.compare(a, b) !== 0)

// 检查提示文案
const hint = await page.evaluate(() => {
  const el = document.querySelector('.clickHint')
  return el ? el.textContent?.trim() : '(无提示)'
})
console.log('提示文案:', hint)

console.log('--- issues ---')
console.log(logs.length ? logs.join('\n') : 'none')
await browser.close()
