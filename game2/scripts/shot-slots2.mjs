/**
 * 按房间把四个家具位分别取景（相机退到房间中心一侧，正对每件家具）。
 *   node scripts/shot-slots2.mjs
 *
 * 验什么：h1/h2/h3 三间屋全部摆满后，对每个「真有家具」的 slot 各拍一张，
 *   一次覆盖整套家具在不同屋型/角落里的落地与朝向。
 * 怎么跑：node scripts/shot-slots2.mjs，file 协议直开根目录 毛线小镇.html?debug。
 * 断言什么：无断言；某间屋打印「进屋失败」会跳过该屋，属可容忍的机位问题；
 *   空 slot（holder.children 为 0）直接跳过，不会拍空镜。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/s_<h1|h2|h3>_<main|wall|floor|corner>.png。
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
await page.setViewport({ width: 900, height: 640 })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const press = async (k) =>
  page.evaluate((kk) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: kk }))
    window.dispatchEvent(new KeyboardEvent('keyup', { key: kk }))
  }, k)

await page.goto(URL, { waitUntil: 'load' })
await wait(2000)
await page.evaluate(
  (data) => localStorage.setItem('yarn-town-save-v1', JSON.stringify(data)),
  { gems: 3000, built: {}, level: 11, best: {}, furni, owned: ALL, decor: {} },
)
await page.reload({ waitUntil: 'load' })
await wait(7500)
await page.evaluate(() => window.__town.setDoorNeed(() => 0))

for (const hid of Object.keys(PLAN)) {
  const d = await page.evaluate((h) => {
    const r = window.__town.world.rooms.get(h)
    if (!r) return null
    return { x: r.door.x, z: r.door.z, fx: r.door.fx, fz: r.door.fz, ix: r.inside.x, iz: r.inside.z }
  }, hid)
  if (!d) {
    console.log(hid, '没有这间屋')
    continue
  }
  await page.evaluate(
    (a) => window.__town.debugPose(a.x + a.fx * 1.3, a.z + a.fz * 1.3, Math.atan2(-a.fx, -a.fz), 0),
    d,
  )
  await wait(500)
  await press(' ')
  await wait(1300)
  if (!(await page.evaluate(() => window.__town.isInside()))) {
    console.log(hid, '进屋失败')
    continue
  }

  const cams = await page.evaluate((h) => {
    // 和 shot-slots.mjs 同一套退 2m + 夹取算法；区别是这里先过滤掉
    // holder.children.length === 0 的空槽，h2 没有 floor 也不会拍到空墙。
    const room = window.__town.world.rooms.get(h)
    const g = room.group
    const out = {}
    for (const key of ['main', 'wall', 'floor', 'corner']) {
      const holder = g.getObjectByName(`slot-${h}-${key}`)
      if (!holder || holder.children.length === 0) continue
      const lp = holder.position.clone()
      lp.y = 0
      const len = lp.length() || 1
      const cam = lp.clone().sub(lp.clone().multiplyScalar(2.0 / len))
      cam.x = Math.max(-1.85, Math.min(1.85, cam.x))
      cam.z = Math.max(-0.3, Math.min(2.1, cam.z))
      const w = g.localToWorld(cam.clone())
      // 相机看 -Z：forward = (-sin yaw, -cos yaw)
      const localYaw = Math.atan2(-(lp.x - cam.x), -(lp.z - cam.z))
      out[key] = { x: w.x, z: w.z, yaw: localYaw + g.rotation.y, pitch: key === 'floor' ? -0.42 : -0.2 }
    }
    return out
  }, hid)

  for (const [key, c] of Object.entries(cams)) {
    await page.evaluate((p) => window.__town.debugPose(p.x, p.z, p.yaw, p.pitch), c)
    await wait(700)
    await page.screenshot({ path: `D:/缠毛线/_frames/s_${hid}_${key}.png` })
    console.log('拍完', hid, key)
  }
  await press(' ')
  await wait(1000)
}

await browser.close()
