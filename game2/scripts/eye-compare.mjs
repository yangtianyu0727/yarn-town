/**
 * 眼高对照：同一个机位，只改 player.eyeHeight，拍一组。
 *   node scripts/eye-compare.mjs
 */
import puppeteer from 'puppeteer-core'

const EXE =
  'C:/Users/Lenovo/AppData/Local/Temp/pptr-browsers/chromium/win64-1726590/chrome-win/chrome.exe'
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
