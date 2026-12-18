/**
 * 书架专项验收（dev 环境）
 *
 * v2.0 把屋里的书架换成两款 GLB，规矩照街上花坛那套：
 *   1. 布置面板里点「书架」→ 弹四款并排，挑一款才收钱（40）；
 *   2. 已经摆着书架时再点开 → 换款模式，当前款绿框，换另一款扣 5；
 *   3. 刷新后款式还在；
 *   4. 墙上那个必须是**真 GLB**（`shelf-*` 节点），不能是程序化兜底款；
 *   5. 进深不同的两款都要背板贴墙，碰撞盒跟着模型走。
 *
 * 怎么跑：先起 vite dev（http://localhost:5199），再 node scripts/check-shelf.mjs
 * 断言什么：无自动断言；关键看 宝石 300→260（买 40）、260→255（换 5）、
 *   点当前款不扣钱、glb=true、刷新后款式仍在、老档迁移只把 h1:wall 变过来。
 * 依赖：vite dev 5199 的 /?debug；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/shelf_pick.png、shelf_room.png、shelf_room2.png。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const CHROME = BROWSER
const URL = 'http://localhost:5199/?debug'

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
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

const panel = () =>
  page.evaluate(() => {
    const el = document.querySelector('.decorPick')
    if (!el) return null
    return {
      title: el.querySelector('.nm')?.textContent?.trim(),
      sub: el.querySelector('.wd')?.textContent?.replace(/\s+/g, ' ').trim(),
      duo: !!el.querySelector('.grid.duo'),
      cards: [...el.querySelectorAll('.card')].map((c) => ({
        nm: c.querySelector('.nm')?.textContent?.trim(),
        on: c.classList.contains('on'),
      })),
      cost: el.querySelector('.cost')?.textContent?.replace(/\s+/g, ' ').trim(),
      foot: el.querySelector('.foot')?.textContent?.replace(/\s+/g, ' ').trim(),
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
    const hit = n
      ? cards.find((c) => c.querySelector('.nm')?.textContent?.trim() === n)
      : cards[0]
    hit?.click()
    return !!hit
  }, name)

/** 墙上那个书架现在是什么（节点名 + 是否贴墙 + 世界坐标） */
const wallShelf = () =>
  page.evaluate(() => {
    const room = window.__town.inside
    if (!room) return { err: '不在屋里' }
    const holder = room.group.getObjectByName(`slot-${room.def.id}-wall`)
    if (!holder) return { err: '没有靠墙位' }
    const kids = holder.children.map((c) => c.name)
    const g = holder.children[0]
    return {
      furni: room.furni.get('wall') ?? null,
      styleNow: room.shelfStyleNow(),
      kids,
      glb: kids.some((n) => n.startsWith('shelf-')),
      z: g ? Number(g.position.z.toFixed(3)) : null,
      box: room.furniBoxes.get('wall') ?? null,
      all: room.allBoxes().length,
    }
  })

const boot = async () => {
  await page.waitForFunction(() => !!window.__town?.world?.shelfLib, { timeout: 90000 })
  // 房间是房子加载完才建的，等它出来
  await page.waitForFunction(() => (window.__town?.world?.rooms?.size ?? 0) > 0, { timeout: 90000 })
  await wait(2000)
}

/* 0. 攒一个「六栋房全开」的档，钱给足 */
await page.goto(URL, { waitUntil: 'load' })
await page.evaluate(() =>
  localStorage.setItem(
    'yarn-town-save-v1',
    JSON.stringify({ gems: 300, built: {}, level: 61, best: {}, sv: 4 }),
  ),
)
await page.reload({ waitUntil: 'load' })
await boot()

/* 1. 进屋 */
await page.evaluate(() => window.__town.enterRoom('h1'))
await wait(900)
const inRoom = await page.evaluate(() => !!window.__town.inside)
console.log('进屋:', inRoom)
console.log('空墙位:', JSON.stringify(await wallShelf()))

/* 2. 布置面板 → 点书架 → 两款面板 */
await page.keyboard.press('KeyE')
await wait(600)
console.log('布置面板打开:', await page.evaluate(() => !!document.querySelector('.roomShop')))
console.log('点中书架:', await clickShopItem('书架'))
await wait(600)
const buyPanel = await panel()
console.log('挑款面板:', JSON.stringify(buyPanel))
await page.screenshot({ path: 'D:/缠毛线/_frames/shelf_pick.png' })

const before = (await read()).gems
console.log('点第一款:', await clickCard('古董书架'))
await wait(900)
const afterBuy = await read()
console.log('买书架 toast:', await toast(), '| 宝石', before, '→', afterBuy.gems)
console.log('存档 furni:', JSON.stringify(afterBuy.furni), '| shelves:', JSON.stringify(afterBuy.shelves))
console.log('墙上:', JSON.stringify(await wallShelf()))
await page.screenshot({ path: 'D:/缠毛线/_frames/shelf_room.png' })

/* 3. 再开面板 → 换款 */
await page.keyboard.press('KeyE')
await wait(600)
console.log('点中书架（应显示“摆着 · 点开换款”）:', await clickShopItem('书架'))
await wait(600)
const swapPanel = await panel()
console.log('换款面板:', JSON.stringify(swapPanel))
const beforeSwap = (await read()).gems
console.log('点另一款:', await clickCard('木质展示柜'))
await wait(900)
const afterSwap = await read()
console.log('换款 toast:', await toast(), '| 宝石', beforeSwap, '→', afterSwap.gems)
console.log('墙上:', JSON.stringify(await wallShelf()))
await page.screenshot({ path: 'D:/缠毛线/_frames/shelf_room2.png' })

/* 3b. 四款都能真摆上去（新加的两款别只出现在面板上、摆不下来） */
// 四款逐个「开面板→点书架→点这款→读墙上」，任何一款点完墙上还是旧款，
// 就说明它只在面板里存在、模型没加载或样式映射漏了。
const four = []
for (const nm of ['古董书架', '木质展示柜', '红木书柜', '玻璃展柜']) {
  await page.keyboard.press('KeyE')
  await wait(600)
  await clickShopItem('书架')
  await wait(600)
  await clickCard(nm)
  await wait(900)
  four.push({ 点名: nm, 墙上: JSON.stringify(await wallShelf()) })
}
console.log('四款轮换:', JSON.stringify(four))

/* 4. 刷新后款式还在 */
await page.reload({ waitUntil: 'load' })
await boot()
await page.evaluate(() => window.__town.enterRoom('h1'))
await wait(900)
const persisted = await wallShelf()
console.log('刷新后:', JSON.stringify(persisted))
console.log('存活的档:', JSON.stringify((await read()).shelves))

/* 5. 点回现在这款不扣钱 */
await page.keyboard.press('KeyE')
await wait(500)
await clickShopItem('书架')
await wait(500)
// 点「现在这一款」：不能写死名字 —— 上面 3b 轮换到哪一款，这里就得点哪一款。
// 早先写死「木质展示柜」，3b 加进来之后当前款变成玻璃展柜，这条用例就悄悄失效了。
const nowName = (await panel()).cards.find((c) => c.on)?.nm
const beforeSame = (await read()).gems
console.log('现在这款是:', nowName)
await clickCard(nowName)
await wait(700)
const afterSame = (await read()).gems
console.log('点当前款:', beforeSame, '→', afterSame, '|', await toast())

/* 6. 别把别墅写坏：存档里六间屋都要能用同一套 */
console.log(
  '六间屋的靠墙位:',
  await page.evaluate(() =>
    [...window.__town.world.rooms.values()].map((r) => ({
      id: r.def.id,
      wall: r.furni.get('wall') ?? null,
      style: r.shelfStyleNow(),
    })),
  ),
)

/* 7. 老档迁移：v3 存档里已经有书架、但没有 shelves 记录 */
await page.evaluate(() =>
  localStorage.setItem(
    'yarn-town-save-v1',
    JSON.stringify({
      gems: 100,
      built: {},
      level: 61,
      best: {},
      sv: 3,
      furni: { 'h1:wall': 'shelf' },
      owned: ['shelf'],
    }),
  ),
)
await page.reload({ waitUntil: 'load' })
await boot()
await page.evaluate(() => window.__town.enterRoom('h1'))
await wait(900)
console.log('老档迁移:', JSON.stringify(await wallShelf()), '| 宝石', (await read()).gems)
console.log('迁移后的存档:', JSON.stringify((await read()).shelves))

console.log('--- issues ---')
console.log(issues.length ? issues.join('\n') : 'none')
await browser.close()
