/**
 * 单文件产物的核心玩法冒烟（缠毛线一局开局）
 *
 * 验什么：file 协议直开 game2/毛线小镇.html，点「缠毛线」按钮进关后，
 *   canvas 在、.pile 球堆数、.artCell 图案剩余格、.pct 进度、.footnote 文案是否正常；
 *   再连点前 8 堆各一次，看 .slot.filled 是否进位、图案有没有被三连拆掉。
 * 怎么跑：node scripts/verify-file.mjs，不需要 vite dev。
 * 断言什么：无硬断言，靠「开局/点 8 次后」两组 JSON 对比；
 *   只等 220ms 是粗略观察，正式验收要用 waitStable 的那批 check-*.mjs。
 * 依赖：game2/毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/single_file.png；错误汇总在 --- issues ---。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const URL = 'file:///D:/%E7%BC%A0%E6%AF%9B%E7%BA%BF/game2/%E6%AF%9B%E7%BA%BF%E5%B0%8F%E9%95%87.html'

const browser = await puppeteer.launch({
  executablePath: EXE,
  headless: true,
  args: [
    '--no-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--allow-file-access-from-files',
  ],
})
const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 800 })
const logs = []
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))
page.on('console', (m) => {
  if (m.type() === 'error') logs.push(`[console.error] ${m.text()}`)
})

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

await page.goto(URL, { waitUntil: 'load' })
await wait(3500)

await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) =>
    (b.textContent ?? '').includes('缠毛线'),
  )
  btn?.click()
})
await wait(1400)

const start = await page.evaluate(() => ({
  canvas: Boolean(document.querySelector('canvas')),
  piles: document.querySelectorAll('.pile').length,
  blocks: document.querySelectorAll('.artCell:not(.dying)').length,
  pct: document.querySelector('.pct')?.textContent ?? '',
  footnote: document.querySelector('.footnote')?.textContent ?? '',
}))
console.log('开局:', JSON.stringify(start))

// 连点前 8 堆各一次，确认球进槽、三连会把图案拆掉
// 连点前 8 堆各一次，每次只等 220ms（球滑进槽的时长）；这里只是冒烟，
// 不等稳定就快照，避免被「三颗同色自动消除」的中间态误读，正式脚本才用 waitStable。
for (let i = 0; i < 8; i++) {
  await page.evaluate((n) => {
    const pile = document.querySelectorAll('.pile')[n]
    const top = pile?.querySelector('.ball.top')
    if (top instanceof HTMLElement) top.click()
  }, i)
  await wait(220)
}

const after = await page.evaluate(() => ({
  tray: document.querySelectorAll('.slot.filled').length,
  blocks: document.querySelectorAll('.artCell:not(.dying)').length,
  pct: document.querySelector('.pct')?.textContent ?? '',
}))
console.log('点 8 次后:', JSON.stringify(after))

await page.screenshot({ path: 'D:/缠毛线/_frames/single_file.png' })
console.log('--- issues ---')
console.log(logs.length ? logs.join('\n') : 'none')
await browser.close()
