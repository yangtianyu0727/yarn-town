/**
 * 小镇走一遍的截图脚本（看看「第一眼」长什么样）。
 *
 * 跑法：`npm run dev` 后 `node scripts/shot.mjs`。
 * 流程：开场 → E 升上帝视角 → 连点五个候选坐标找一块能建的地 →
 *       点「买」建一个 → Esc 回地面 → Tab 进关卡，每步一张图。
 * 坐标是 1280×800 下硬编码的（663/676/405/932 这几处），**换了窗口尺寸会点空**；
 * 要稳定复现某个机位，用 `window.__town.debugPose(x, z, yaw, pitch)` 更可靠。
 * 产物：D:/缠毛线/_frames/shot_1_town / 3_god / 4_selected / 5_built / 6_back / 7_level.png
 * 注意：它只截图不做断言，问题要靠眼睛看；控制台报错汇总在 --- issues ---。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const URL = 'http://localhost:5199/'

const browser = await puppeteer.launch({
  executablePath: EXE,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--in-process-gpu',
    '--window-size=1280,800',
  ],
})

const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 })
const logs = []
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`)
})
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))

const shot = async (name) => {
  await page.screenshot({ path: `D:/缠毛线/_frames/shot_${name}.png` })
  console.log('shot', name)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const key = async (k) => {
  await page.evaluate((kk) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: kk, bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keyup', { key: kk, bubbles: true }))
  }, k)
}

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 })
await wait(2500)
await shot('1_town')

// E 进入上帝视角
await key('e')
await wait(1700)
await shot('3_god')

// 直接点入口区中间那块地（按页面实际分辨率换算，不是截图分辨率）
// 五个候选点从下往上、从左到右试，点到能建的地就停：
// 上帝视角下不同地皮的可建状态不同，硬编码单个坐标容易点空。
let picked = false
const candidates = [
  [676, 528],
  [676, 505],
  [405, 535],
  [932, 535],
  [640, 560],
]
for (const [x, y] of candidates) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.up()
  const state = await page.evaluate(() => {
    const b = document.querySelector('.card .buy')
    if (!b) return 'none'
    return b.hasAttribute('disabled') ? 'locked' : 'ok'
  })
  console.log('click', x, y, '->', state)
  if (state === 'ok') {
    picked = true
    break
  }
}
console.log('picked a plot:', picked)
if (picked) await shot('4_selected')

await page.evaluate(() => {
  const b = document.querySelector('.card .buy')
  if (b) b.click()
})
await wait(1500)
await shot('5_built')

// 回地面
await key('Escape')
await wait(1600)
await shot('6_back')

// 关卡
await key('Tab')
await wait(1200)
await shot('7_level')

console.log('--- issues ---')
console.log(logs.length ? logs.join('\n') : 'none')
await browser.close()
