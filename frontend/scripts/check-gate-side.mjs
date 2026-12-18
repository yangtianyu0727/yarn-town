/**
 * 斜着进门：从偏离中线 0.5 / 0.8 / 1.3m 处直走，看会不会卡在门柱上。
 * 门洞净宽 1.55m、玩家半径 0.42m，理论上 |x| ≤ 0.43 能过。
 *
 * 怎么跑：node scripts/check-gate-side.mjs，file 协议直开根目录的
 *   D:/缠毛线/毛线小镇.html?debug，不需要 dev server。
 * 断言什么：不抛错，逐行打印「过去了 / 被挡住」，判据是终点 z < 17.5 算过门。
 * 依赖：根目录那份毛线小镇.html（注意不是 game2 下的）；浏览器取 ./chrome-path.mjs。
 * 产物：无截图，结论只在终端。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const URL = 'file:///D:/%E7%BC%A0%E6%AF%9B%E7%BA%BF/%E6%AF%9B%E7%BA%BF%E5%B0%8F%E9%95%87.html?debug'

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
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const page = await browser.newPage()
await page.setViewport({ width: 800, height: 500 })
await page.goto(URL, { waitUntil: 'load' })
await page.waitForFunction(() => !!window.__town?.scene, { timeout: 40000 })
await wait(3000)

// 五个横向偏移逐个测：先 debugPose 摆到 z=21、yaw=0 正对门，按 w 直走 6s，
// 再读终点坐标。无头下 dt 被 clamp，实际速度比真机慢，这里只作「过/不过」的定性判断。
for (const x0 of [0.3, 0.5, 0.8, 1.1, 1.4]) {
  await page.evaluate((x) => window.__town.debugPose(x, 21, 0, 0), x0)
  await wait(300)
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' })))
  await wait(6000)
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' })))
  const p = await page.evaluate(() => ({
    x: +window.__town.player.position.x.toFixed(2),
    z: +window.__town.player.position.z.toFixed(2),
  }))
  console.log(`从 x=${x0} 直走 → 终点 ${JSON.stringify(p)}  ${p.z < 17.5 ? '过去了' : '被挡住'}`)
}

await browser.close()
