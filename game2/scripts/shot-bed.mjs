/**
 * 种一处花坛再拍近景，顺便看空地和成品挨着时的对比。
 *   node scripts/shot-bed.mjs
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
await page.setViewport({ width: 1000, height: 660 })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

await page.goto(URL, { waitUntil: 'load' })
await wait(2000)
await page.evaluate(() => {
  localStorage.setItem(
    'yarn-town-save-v1',
    JSON.stringify({ gems: 900, built: {}, level: 11, best: {}, furni: {}, owned: [], decor: { d3: 'flowerbed', d4: 'lamp' } }),
  )
})
await page.reload({ waitUntil: 'load' })
await wait(7800)

const spots = await page.evaluate(() =>
  [...window.__town.world.decorSpots.values()].map((v) => ({
    id: v.def.id,
    x: v.def.x,
    z: v.def.z,
    rot: v.def.rot,
    kind: v.kind,
  })),
)
const target = spots.find((s) => s.id === 'd3')
console.log('目标:', JSON.stringify(target), '| 场上装饰:', spots.filter((s) => s.kind).map((s) => s.id + '=' + s.kind).join(' '))

// 站在花坛外侧斜前方看
await page.evaluate((a) => {
  const bx = a.x + Math.sin(a.rot) * 2.0
  const bz = a.z + Math.cos(a.rot) * 2.0
  window.__town.debugPose(bx, bz, Math.atan2(-(a.x - bx), -(a.z - bz)), -0.14)
}, target)
await wait(900)
await page.screenshot({ path: 'D:/缠毛线/_frames/bed_close.png' })

// 稍微退远，把花坛和路灯一起收进来
await page.evaluate((a) => {
  const bx = a.x + Math.sin(a.rot) * 4.2 + Math.cos(a.rot) * 2.2
  const bz = a.z + Math.cos(a.rot) * 4.2 - Math.sin(a.rot) * 2.2
  window.__town.debugPose(bx, bz, Math.atan2(-(a.x - bx), -(a.z - bz)), -0.06)
}, target)
await wait(900)
await page.screenshot({ path: 'D:/缠毛线/_frames/bed_wide.png' })

await browser.close()
