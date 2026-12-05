/**
 * 十件家具摆一遍，每间屋拍两张（门口全景 + 转身看地面/屋角）。
 *   node scripts/shot-catalog.mjs
 *
 * 验什么：十件家具（桌/长桌/书架/柜/花架/素毯/条纹毯/落地灯/凳/筐）各就位后，
 *   h1/h2/h3 三间屋的门口全景与屋角近景，看有没有穿墙、悬空、比例失调。
 * 怎么跑：node scripts/shot-catalog.mjs，file 协议直开根目录 毛线小镇.html?debug。
 * 断言什么：无断言；每间打印「进屋 ok / 进屋失败」，失败说明空格没触发转入。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/cat_<h1|h2|h3>_a.png、_b.png。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const URL = 'file:///D:/%E7%BC%A0%E6%AF%9B%E7%BA%BF/%E6%AF%9B%E7%BA%BF%E5%B0%8F%E9%95%87.html?debug'

const ALL = [
  'tableSet',
  'longSet',
  'shelf',
  'cupboard',
  'planter',
  'rugPlain',
  'rugStripe',
  'floorLamp',
  'stools',
  'basket',
]

const PLAN = {
  h1: { main: 'longSet', wall: 'planter', floor: 'rugPlain', corner: 'basket' },
  h2: { main: 'tableSet', wall: 'shelf', corner: 'stools' },
  h3: { main: 'longSet', wall: 'cupboard', floor: 'rugStripe', corner: 'floorLamp' },
}

const furni = {}
for (const [hid, slots] of Object.entries(PLAN))
  for (const [slot, id] of Object.entries(slots)) furni[`${hid}:${slot}`] = id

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
await page.setViewport({ width: 1080, height: 700 })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const press = async (k) =>
  page.evaluate((kk) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: kk }))
    window.dispatchEvent(new KeyboardEvent('keyup', { key: kk }))
  }, k)

await page.goto(URL, { waitUntil: 'load' })
await wait(2000)
await page.evaluate(
  (data) => {
    localStorage.setItem('yarn-town-save-v1', JSON.stringify(data))
  },
  { gems: 3000, built: {}, level: 11, best: {}, furni, owned: ALL, decor: {} },
)
await page.reload({ waitUntil: 'load' })
await wait(7500)
await page.evaluate(() => window.__town.setDoorNeed(() => 0))

for (const hid of Object.keys(PLAN)) {
  // 每间屋都重走一遍「门口→空格进屋→摆机位→拍→空格出门」，
  // 进屋后直接用 inside 落点摆位，不再靠键盘走；iyaw-1.9 约转身 109° 看地面。
  const d = await page.evaluate((h) => {
    const r = window.__town.world.rooms.get(h)
    if (!r) return null
    return { x: r.door.x, z: r.door.z, fx: r.door.fx, fz: r.door.fz, ix: r.inside.x, iz: r.inside.z, iyaw: r.inside.yaw }
  }, hid)
  if (!d) {
    console.log(hid, '没有这间屋')
    continue
  }
  // 走到门口朝里，空格进屋
  await page.evaluate(
    (a) => window.__town.debugPose(a.x + a.fx * 1.3, a.z + a.fz * 1.3, Math.atan2(-a.fx, -a.fz), 0),
    d,
  )
  await wait(500)
  await press(' ')
  await wait(1400)
  const inside = await page.evaluate(() => window.__town.isInside())
  await page.evaluate((a) => window.__town.debugPose(a.ix, a.iz, a.iyaw, 0.02), d)
  await wait(800)
  await page.screenshot({ path: `D:/缠毛线/_frames/cat_${hid}_a.png` })
  await page.evaluate((a) => window.__town.debugPose(a.ix, a.iz, a.iyaw - 1.9, -0.3), d)
  await wait(800)
  await page.screenshot({ path: `D:/缠毛线/_frames/cat_${hid}_b.png` })
  console.log(hid, inside ? '进屋 ok' : '进屋失败')
  await press(' ')
  await wait(1200)
}

await browser.close()
