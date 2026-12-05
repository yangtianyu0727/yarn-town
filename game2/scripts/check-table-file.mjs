/**
 * 桌子专项验收（单文件版 · file://）
 *
 * dev 版验的是逻辑，这里验的是**打好的那个 html**：
 * 四个桌子 GLB 是不是真的 base64 内联进去了、双击打开能不能摆、款式能不能记住。
 * 用 `?debug` 打开才有 `window.__town`。
 *
 * 怎么跑：node scripts/check-table-file.mjs，file 协议直开根目录 毛线小镇.html?debug。
 * 断言什么：无自动断言；重点看 toast（200 宝石的扣减）、后墙 glb=true 且 meshes>0、
 *   z 偏移是否正常、刷新后 style 仍是刚买的那款。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 *     boot 等 tableLib 与 rooms 各 120s，单文件解析慢属正常。
 * 产物：D:/缠毛线/_frames/table_file.png。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const CHROME = BROWSER
const URL = 'file:///D:/%E7%BC%A0%E6%AF%9B%E7%BA%BF/%E6%AF%9B%E7%BA%BF%E5%B0%8F%E9%95%87.html?debug'

const browser = await puppeteer.launch({
  executablePath: CHROME,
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
await page.setViewport({ width: 1100, height: 680 })
const issues = []
page.on('console', (m) => {
  if (m.type() === 'error') issues.push(m.text().slice(0, 200))
})
page.on('pageerror', (e) => issues.push('pageerror: ' + e.message.slice(0, 200)))

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('yarn-town-save-v1') || '{}'))
const toast = () => page.evaluate(() => document.querySelector('.toast')?.textContent?.trim() ?? null)

const roomTable = () =>
  // main 槽专查桌子：除 furni/style/glb/meshes 外多读一个 z 偏移，
  // 桌子被推离墙太远或陷进墙里，z 会先露馅，比单看截图更早发现。
  page.evaluate(() => {
    const room = window.__town?.inside
    if (!room) return { err: '不在屋里' }
    const holder = room.group.getObjectByName(`slot-${room.def.id}-main`)
    const kids = holder ? holder.children.map((c) => c.name) : []
    let meshes = 0
    holder?.traverse((o) => {
      if (o.isMesh) meshes += 1
    })
    return {
      furni: room.furni.get('main') ?? null,
      style: room.tableStyleNow(),
      kids,
      glb: kids.some((n) => n.startsWith('table-')),
      meshes,
      z: holder?.children[0] ? Number(holder.children[0].position.z.toFixed(3)) : null,
      box: room.furniBoxes.get('main') ?? null,
    }
  })

const clickShopItem = (name) =>
  page.evaluate((n) => {
    const items = [...document.querySelectorAll('.roomShop .item')]
    const hit = items.find((b) => b.querySelector('.nm')?.textContent?.trim() === n)
    hit?.click()
    return !!hit
  }, name)

const clickCard = (name) =>
  page.evaluate((n) => {
    const cards = [...document.querySelectorAll('.decorPick .card')]
    const hit = n ? cards.find((c) => c.querySelector('.nm')?.textContent?.trim() === n) : cards[0]
    hit?.click()
    return !!hit
  }, name)

const boots = async () => {
  await page.waitForFunction(() => !!window.__town?.world?.tableLib, { timeout: 120000 })
  await page.waitForFunction(() => (window.__town?.world?.rooms?.size ?? 0) > 0, { timeout: 120000 })
  await wait(2200)
}

await page.goto(URL, { waitUntil: 'load' })
await page.evaluate(() =>
  localStorage.setItem(
    'yarn-town-save-v1',
    JSON.stringify({ gems: 200, built: {}, level: 61, best: {}, sv: 5 }),
  ),
)
await page.reload({ waitUntil: 'load' })
await boots()

console.log('房间数:', await page.evaluate(() => window.__town.world.rooms.size))
await page.evaluate(() => window.__town.enterRoom('h1'))
await wait(900)

await page.keyboard.press('KeyE')
await wait(600)
console.log('点中桌子:', await clickShopItem('桌子'))
await wait(600)
console.log(
  '挑款面板:',
  await page.evaluate(() => ({
    title: document.querySelector('.decorPick .nm')?.textContent?.trim(),
    cards: [...document.querySelectorAll('.decorPick .card .nm')].map((e) => e.textContent.trim()),
    cost: document.querySelector('.decorPick .cost')?.textContent?.replace(/\s+/g, ' ').trim(),
  })),
)

const before = (await read()).gems
await clickCard('圆形木桌')
await wait(1000)
const after = await read()
console.log('买桌子 toast:', await toast(), '| 宝石', before, '→', after.gems)
console.log('后墙:', JSON.stringify(await roomTable()))
await page.screenshot({ path: 'D:/缠毛线/_frames/table_file.png' })

/* 刷新后还在 */
await page.reload({ waitUntil: 'load' })
await boots()
await page.evaluate(() => window.__town.enterRoom('h1'))
await wait(900)
console.log('刷新后:', JSON.stringify(await roomTable()))
console.log('存档:', JSON.stringify({ furni: (await read()).furni, tables: (await read()).tables }))

/* 换回另一款 */
await page.keyboard.press('KeyE')
await wait(500)
await clickShopItem('桌子')
await wait(500)
await clickCard('木床头柜')
await wait(900)
console.log('换款 toast:', await toast(), '| 宝石', (await read()).gems)
console.log('后墙:', JSON.stringify(await roomTable()))

console.log('--- issues ---')
console.log(issues.length ? issues.join('\n') : 'none')
await browser.close()
