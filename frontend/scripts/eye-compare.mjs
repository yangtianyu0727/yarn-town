/**
 * 眼高对照：同一个机位，只改 player.eyeHeight，拍一组。
 *   node scripts/eye-compare.mjs
 *
 * 验什么：1.62 / 1.42 / 1.28 / 1.12 四个眼高下，h1 门口的透视与压迫感，
 *   用来定「孩子视角」到底多高合适；同一机位保证只有眼高一个变量。
 * 怎么跑：node scripts/eye-compare.mjs，file 协议直开根目录 毛线小镇.html?debug。
 * 断言什么：无断言，四张图并排比；控制台只打机位与门口提示原文。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/eye_1_62.png、eye_1_42.png、eye_1_28.png、eye_1_12.png。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const URL = 'file:///D:/%E7%BC%A0%E6%AF%9B%E7%BA%BF/%E6%AF%9B%E7%BA%BF%E5%B0%8F%E9%95%87.html?debug'

const HEIGHTS = [1.62, 1.42, 1.28, 1.12]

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
await page.setViewport({ width: 1000, height: 640 })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

await page.goto(URL, { waitUntil: 'load' })
await wait(2000)
await page.evaluate(() => {
  localStorage.setItem(
    'yarn-town-save-v1',
    JSON.stringify({ gems: 600, built: {}, level: 11, best: {}, furni: {}, owned: [], decor: {} }),
  )
})
await page.reload({ waitUntil: 'load' })
await wait(7800)

// 机位：h1 门口外 3.1m，正对大门，pitch 0 平视
const pose = await page.evaluate(() => {
  const r = window.__town.world.rooms.get('h1')
  const d = r.door
  const dist = 2.0
  return {
    x: d.x + d.fx * dist,
    z: d.z + d.fz * dist,
    // 相机看 -Z：forward = (-sin yaw, -cos yaw)，要朝 -法线 看 → yaw = atan2(fx, fz)
    yaw: Math.atan2(d.fx, d.fz),
  }
})
console.log('机位:', JSON.stringify(pose))
await page.evaluate((a) => window.__town.debugPose(a.x, a.z, a.yaw, 0), pose)
await wait(900)
console.log(
  '门口提示:',
  await page.evaluate(
    () => document.querySelector('.eHint')?.textContent?.replace(/\s+/g, ' ').trim() ?? 'NONE',
  ),
)

for (const h of HEIGHTS) {
  // 每轮都重设 eyeHeight 再重新 debugPose：只改字段相机不会立刻跟，
  // 借 debugPose 触发一次同步，保证拍到的就是该眼高的成像。
  await page.evaluate(
    (a) => {
      window.__town.player.eyeHeight = a.h
      window.__town.debugPose(a.x, a.z, a.yaw, 0)
    },
    { ...pose, h },
  )
  await wait(700)
  const tag = String(h).replace('.', '_')
  await page.screenshot({ path: `D:/缠毛线/_frames/eye_${tag}.png` })
  console.log('拍完', h)
}

await browser.close()
