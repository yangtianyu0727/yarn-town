/**
 * 屋里四个位置各摆一件，从两个角度拍，确认地毯 / 书架 / 屋角都在位。
 *   node scripts/shot-room.mjs
 */
import puppeteer from 'puppeteer-core'

const EXE =
  'C:/Users/Lenovo/AppData/Local/Temp/pptr-browsers/chromium/win64-1726590/chrome-win/chrome.exe'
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
