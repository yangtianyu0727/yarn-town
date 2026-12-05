/**
 * 查存档预置的家具到底有没有摆进房间。
 *   node scripts/diag-furni.mjs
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
      owned: ['tableSet', 'cupboard', 'rugStripe', 'floorLamp'],
      decor: {},
    }),
  )
})
await page.reload({ waitUntil: 'load' })
await wait(7500)

const info = await page.evaluate(() => {
  const storeEl = window.__town
  const w = storeEl.world
  const r = w.rooms.get('h1')
  const g = r.group
  const slots = {}
  for (const key of ['main', 'wall', 'floor', 'corner']) {
    const h = g.getObjectByName(`slot-h1-${key}`)
    slots[key] = h ? { kids: h.children.length, names: h.children.map((c) => c.name || c.type) } : 'no-holder'
  }
  return {
    store: localStorage.getItem('yarn-town-save-v1'),
    furniMap: [...r.furni.entries()],
    boxes: [...r.furniBoxes.keys()],
    slots,
    groupVisible: g.visible,
  }
})
console.log(JSON.stringify(info, null, 2))
await browser.close()
