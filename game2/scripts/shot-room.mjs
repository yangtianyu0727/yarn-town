/**
 * 屋里四个位置各摆一件，从两个角度拍，确认地毯 / 书架 / 屋角都在位。
 *   node scripts/shot-room.mjs
 *
 * 验什么：预置存档把 h1 的 main/wall/floor/corner 四格摆满后，进屋看
 *   全景（room_a）与地面/屋角（room_b）两角度里家具是否落地、朝向对不对。
 * 怎么跑：node scripts/shot-room.mjs，file 协议直开根目录 毛线小镇.html?debug。
 * 断言什么：无断言，纯截图；进屋靠 setDoorNeed(0) 解锁后按空格，失败时 room_a 会是门外景。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/room_a.png、room_b.png。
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
await page.setViewport({ width: 1280, height: 800 })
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
      gems: 3000,
      built: {},
      level: 11,
      best: {},
      // 六间房全摆满，款式挑不同的
      furni: {
        'h1:main': 'longSet',
        'h1:wall': 'cupboard',
        'h1:floor': 'rugStripe',
        'h1:corner': 'stools',
      },
      owned: ['tableSet', 'longSet', 'shelf', 'cupboard', 'planter', 'rugPlain', 'rugStripe', 'floorLamp', 'stools', 'basket'],
      decor: {},
    }),
  )
})
await page.reload({ waitUntil: 'load' })
await wait(7500)

await page.evaluate(() => window.__town.setDoorNeed(() => 0))
const door = await page.evaluate(() => {
  const r = window.__town.world.rooms.get('h1')
  return { x: r.door.x, z: r.door.z, fx: r.door.fx, fz: r.door.fz }
})
await page.evaluate(
  (a) => window.__town.debugPose(a.x + a.fx * 1.4, a.z + a.fz * 1.4, Math.atan2(a.fx, a.fz), -0.02),
  door,
)
await wait(700)
await press(' ')
await wait(1800)

// 站在门口往里看全景
await page.evaluate(
  (a) => window.__town.debugPose(a.x, a.z, Math.atan2(a.fx, a.fz), 0.02),
  door,
)
await wait(900)
await page.screenshot({ path: 'D:/缠毛线/_frames/room_a.png' })

// 屋里转身看地面 / 屋角
// 屋里第二张用 inside 落点的 yaw-1.85（约转身 106°）、俯角 -0.26 看地面，
// 这样地毯纹理和屋角书架都在一帧里，不用再单独摆机位。
const ins = await page.evaluate(() => {
  const r = window.__town.world.rooms.get('h1')
  return { x: r.inside.x, z: r.inside.z, yaw: r.inside.yaw }
})
await page.evaluate((a) => {
  window.__town.debugPose(a.x, a.z, a.yaw - 1.85, -0.26)
}, ins)
await wait(900)
await page.screenshot({ path: 'D:/缠毛线/_frames/room_b.png' })

await browser.close()
