/**
 * 眼高改成 1.42 之后的实际观感：出生点、门口、屋内各一张。
 *   node scripts/eye-verify.mjs
 *
 * 验什么：1.42m 眼高在四个典型位置（门外远看、村道、森林小屋门口、屋内）
 *   的透视是否舒服，家具/门框有没有被压得过低。
 * 怎么跑：node scripts/eye-verify.mjs，file 协议直开根目录 毛线小镇.html?debug。
 * 断言什么：无断言；先打印实际 eyeHeight（应等于 1.42），再靠四张图人工判断；
 *   注意这里不验眼高是否正确，只验观感。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/eye_v_spawn|lane|door|room.png。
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
await page.setViewport({ width: 1000, height: 640 })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const press = async (k) =>
  page.evaluate((kk) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: kk }))
    window.dispatchEvent(new KeyboardEvent('keyup', { key: kk }))
  }, k)

await page.goto(URL, { waitUntil: 'load' })
await wait(2000)
await page.evaluate(() => {
  localStorage.setItem(
    'yarn-town-save-v1',
    JSON.stringify({
      gems: 600,
      built: {},
      level: 11,
      best: {},
      furni: { 'h1:main': 'tableSet', 'h1:wall': 'shelf', 'h1:floor': 'rugPlain', 'h1:corner': 'floorLamp' },
      owned: ['tableSet', 'shelf', 'rugPlain', 'floorLamp'],
      decor: { d1: 'lamp', d2: 'flowerbed' },
    }),
  )
})
await page.reload({ waitUntil: 'load' })
await wait(7800)

console.log('眼高:', await page.evaluate(() => window.__town.player.eyeHeight))

// 1. 出生点：站门外土路看镇子
await page.evaluate(() => window.__town.debugPose(0, 24.4, 0, 0))
await wait(800)
await page.screenshot({ path: 'D:/缠毛线/_frames/eye_v_spawn.png' })

// 2. 村道上（中段），看街和房子
await page.evaluate(() => window.__town.debugPose(0.3, 6.4, 0.08, 0))
await wait(800)
await page.screenshot({ path: 'D:/缠毛线/_frames/eye_v_lane.png' })

// 门口先解锁再摆位：存档是 level 11 新档，按规则 h1 还锁着，
// setDoorNeed(()=>0) 只在本次会话生效，不影响存档；进屋后按空格判定。
// 3. 森林小屋门口 2m 平视
await page.evaluate(() => window.__town.setDoorNeed(() => 0))
const door = await page.evaluate(() => {
  const d = window.__town.world.rooms.get('h1').door
  return { x: d.x + d.fx * 2.0, z: d.z + d.fz * 2.0, yaw: Math.atan2(d.fx, d.fz) }
})
await page.evaluate((a) => window.__town.debugPose(a.x, a.z, a.yaw, 0), door)
await wait(800)
await page.screenshot({ path: 'D:/缠毛线/_frames/eye_v_door.png' })

// 4. 进屋（落点俯角 -0.10）
await page.evaluate((a) => window.__town.debugPose(a.x, a.z, a.yaw, 0), door)
await wait(400)
await press(' ')
await wait(1600)
console.log('进屋:', await page.evaluate(() => window.__town.isInside()))
await page.screenshot({ path: 'D:/缠毛线/_frames/eye_v_room.png' })

await browser.close()
