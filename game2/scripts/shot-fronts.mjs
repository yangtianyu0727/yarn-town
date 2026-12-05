/**
 * 六栋房正面观感 —— 站在村道上正对大门，看 1.25m 眼高下门、栅栏、屋顶的构图。
 * 只读，不改状态。
 *
 * 验什么：六栋房各拍两个距离（墙面外 1.8m / 3.4m）的正面图，
 *   检查门楣高度、栅栏与屋顶在同一眼高下是否协调。
 * 怎么跑：node scripts/shot-fronts.mjs，file 协议直开根目录 毛线小镇.html?debug，
 *   不需要 vite dev。
 * 断言什么：无断言，先打印实际 eyeHeight 供核对，再靠 12 张图人工比较。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/front_<房id>_1.8.png、front_<房id>_3.4.png。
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
const page = await browser.newPage()
await page.setViewport({ width: 1000, height: 620 })
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)))

await page.goto(URL, { waitUntil: 'load' })
await page.waitForFunction(() => !!window.__town?.scene, { timeout: 30000 })
await new Promise((r) => setTimeout(r, 2500))

const houses = await page.evaluate(async () => {
  // housesReady 是加载完成的 Promise：六栋 GLB 都进了场景才 resolve，
  // 比固定等 6s 稳；拿到的 halfX 用来算「墙面」而不是房子中心。
  const list = await window.__town.world.housesReady
  return list.map((h) => ({
    id: h.def.id,
    x: h.def.x,
    z: h.def.z,
    halfX: h.halfX,
  }))
})
console.log('眼高:', await page.evaluate(() => window.__town.player.eyeHeight))

for (const h of houses) {
  // 从「墙面」量退让距离，不是从房子中心 —— 房子 halfX 有 2.3m，
  // 按中心退 3m 会正好贴在墙根上，拍出来全是木桶特写。
  for (const back of [1.8, 3.4]) {
    const sign = Math.sign(h.x)
    const camX = h.x - sign * (h.halfX + back)
    // 相机看 -Z：forward = (-sin yaw, -cos yaw)，要指向 (h.x - camX, 0)
    const yaw = Math.atan2(-(h.x - camX), 0)
    await page.evaluate(
      (a) => window.__town.debugPose(a.x, a.z, a.yaw, -0.02),
      { x: camX, z: h.z, yaw },
    )
    await new Promise((r) => setTimeout(r, 700))
    await page.screenshot({ path: `D:/缠毛线/_frames/front_${h.id}_${back}.png` })
  }
  console.log('拍完', h.id)
}

await browser.close()
