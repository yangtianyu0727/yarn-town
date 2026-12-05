/**
 * 四个家具位逐个取景：相机正对每件家具拍一张，确保都落地、朝向对、没穿墙。
 *   node scripts/shot-slots.mjs
 *
 * 验什么：h1 的 main/wall/floor/corner 四格各摆一件后，从房间中心朝每件退 2m 拍，
 *   看家具是否贴地、背对墙面、没有一半陷进墙里。
 * 怎么跑：node scripts/shot-slots.mjs，file 协议直开根目录 毛线小镇.html?debug。
 * 断言什么：无断言，打印四个机位 JSON 供排查，图人工看。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/slot_main|wall|floor|corner.png。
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
await page.setViewport({ width: 900, height: 640 })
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
      furni: {
        'h1:main': 'tableSet',
        'h1:wall': 'cupboard',
        'h1:floor': 'rugStripe',
        'h1:corner': 'floorLamp',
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
  (a) => window.__town.debugPose(a.x + a.fx * 1.4, a.z + a.fz * 1.4, Math.atan2(a.fx, a.fz), 0),
  door,
)
await wait(700)
await press(' ')
await wait(1800)

// 每个家具位：从房间中心一侧退 2m 正对它，算好世界坐标与朝向
// 机位算法：取家具挂点在房间局部坐标里的平面位置，朝原点方向退 2m 作相机位，
// 再夹到房间可用范围内（x ±1.85、z -0.3…2.1），避免相机穿到墙外；
// 朝向按 forward=(-sin yaw,-cos yaw) 反解，最后加上房间组的 rotation.y。
const cams = await page.evaluate(() => {
  const room = window.__town.world.rooms.get('h1')
  const g = room.group
  const out = {}
  for (const key of ['main', 'wall', 'floor', 'corner']) {
    const h = g.getObjectByName(`slot-h1-${key}`)
    if (!h) continue
    const lp = h.position.clone()
    lp.y = 0
    const len = lp.length() || 1
    const cam = lp.clone().sub(lp.clone().multiplyScalar(2.0 / len))
    cam.x = Math.max(-1.85, Math.min(1.85, cam.x))
    cam.z = Math.max(-0.3, Math.min(2.1, cam.z))
    const w = g.localToWorld(cam.clone())
    // 相机朝 -Z 看：forward = (-sin yaw, -cos yaw)，所以取反
    const localYaw = Math.atan2(-(lp.x - cam.x), -(lp.z - cam.z))
    out[key] = { x: w.x, z: w.z, yaw: localYaw + g.rotation.y, pitch: key === 'floor' ? -0.42 : -0.2 }
  }
  return out
})
console.log('机位:', JSON.stringify(cams))

for (const key of ['main', 'wall', 'floor', 'corner']) {
  const c = cams[key]
  if (!c) continue
  await page.evaluate((p) => window.__town.debugPose(p.x, p.z, p.yaw, p.pitch), c)
  await wait(800)
  await page.screenshot({ path: `D:/缠毛线/_frames/slot_${key}.png` })
  console.log('拍完', key)
}

await browser.close()
