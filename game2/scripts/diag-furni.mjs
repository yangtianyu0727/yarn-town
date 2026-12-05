/**
 * 查存档预置的家具到底有没有摆进房间。
 *   node scripts/diag-furni.mjs
 *
 * 验什么：注入带 4 件家具（桌、柜、地毯、落地灯）的存档后重载，
 *   房间 h1 的 furni 映射、碰撞盒 keys、以及四个 slot 节点的子节点数是否对得上；
 *   子节点 0 或 'no-holder' 说明家具没生成。
 * 怎么跑：node scripts/diag-furni.mjs，file 协议直开根目录 毛线小镇.html?debug。
 * 断言什么：无断言，输出整份 JSON 人工看；groupVisible=false 会导致「有家具但看不见」。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：只有终端 JSON。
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
  // 直接读房间运行时状态：存档写的 key（h1:main 等）→ 家具 id 的映射，
  // 再核对场景里 slot-h1-<key> 挂载点下真正挂了几个子节点；两者不一致就是摆放失败。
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
