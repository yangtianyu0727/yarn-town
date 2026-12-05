/**
 * 开局主流程冒烟：走到地皮 → 按 E 出上帝视角卡片 → 点「建造」→ 退出卡片
 *
 * 验什么：新档开局那一串引导还能不能走通：.goal 目标文案、接近地皮时的 .eHint、
 *   购买卡片 .card 与 .buy 按钮是否可点、买房后宝石 .gems .num 是否扣减、
 *   Esc 退出后 .goal 是否推进。
 * 怎么跑：先起 vite dev（http://localhost:5199，不能用 127.0.0.1），
 *   再 node scripts/flow.mjs
 * 断言什么：无硬断言，阶段状态全靠终端打印；看「错误: none」与 .goal 前后变化判断。
 * 依赖：vite dev 5199 与 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/flow_built.png（买完）、flow_back.png（退出卡片后）。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'
const EXE = BROWSER
const browser = await puppeteer.launch({ executablePath: EXE, headless: 'new', args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--in-process-gpu','--window-size=1280,800'] })
const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 800 })
const logs = []
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()) })
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message))
await page.goto('http://localhost:5199/', { waitUntil: 'domcontentloaded' })
const wait = (ms) => new Promise(r => setTimeout(r, ms))
const press = async (k) => {
  await page.evaluate((kk) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: kk }))
    window.dispatchEvent(new KeyboardEvent('keyup', { key: kk }))
  }, k)
}
const hold = async (k, ms) => {
  await page.evaluate((kk) => window.dispatchEvent(new KeyboardEvent('keydown', { key: kk })), k)
  await wait(ms)
  await page.evaluate((kk) => window.dispatchEvent(new KeyboardEvent('keyup', { key: kk })), k)
}
const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.trim().replace(/\s+/g, ' ') ?? '', sel)

await wait(3000)
console.log('开局目标:', await text('.goal'))

// 一小步一小步往前走，直到脚下出现「按 E」提示
// 分步走：每次按键 420ms 抬脚再看 .eHint，最多 44 步（约 18s 游戏内位移）；
// 不能用定时长直走，无头下 dt 被 clamp，久了会冲过头或卡在障碍上。
for (let i = 0; i < 44; i++) {
  await hold('w', 420)
  const near = await text('.eHint')
  if (near) { console.log(`走了 ${i + 1} 步，${near}`); break }
}
await press('e')
await wait(4200)
console.log('上帝视角卡片:', await text('.card'))
// 卡片按钮走真实鼠标事件（move→down→60ms→up），而不是直接调用内部函数，
// 这样能顺带验证按钮的 disabled 状态与点击热区；dis=true 时跳过点击但照常截图。
const box = await page.evaluate(() => {
  const b = document.querySelector('.card .buy')
  if (!b) return null
  const r = b.getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, dis: b.disabled, txt: b.textContent.trim() }
})
console.log('建造按钮:', JSON.stringify(box))
if (box && !box.dis) {
  await page.mouse.move(box.x, box.y)
  await page.mouse.down()
  await wait(60)
  await page.mouse.up()
}
await wait(1800)
await page.screenshot({ path: 'D:/缠毛线/_frames/flow_built.png' })
console.log('宝石:', await text('.gems .num'))
await press('Escape')
await wait(3200)
await page.screenshot({ path: 'D:/缠毛线/_frames/flow_back.png' })
console.log('买完目标:', await text('.goal'))
console.log('错误:', logs.length ? logs.join(' | ') : 'none')
await browser.close()
