/**
 * 四个家具位逐个取景：相机正对每件家具拍一张，确保都落地、朝向对、没穿墙。
 *   node scripts/shot-slots.mjs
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
