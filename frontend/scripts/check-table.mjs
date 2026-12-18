/**
 * 桌子专项验收（dev 环境）
 *
 * v2.2 把后墙那件「桌椅组 / 长桌组」换成四款 GLB，规矩照花坛、书架那套：
 *   1. 布置面板里点「桌子」→ 弹四款并排，挑一款才收钱（60）；
 *   2. 已经摆着桌子时再点开 → 换款模式，当前款绿框，换另一款扣 5；
 *   3. 刷新后款式还在；
 *   4. 屋里那件必须是**真 GLB**（`table-*` 节点），不能是程序化兜底款；
 *   5. 进深差一倍的几款都要后沿对齐，碰撞盒跟着模型走。
 *
 * 老档迁移另算：sv ≤ 4 的档后墙写着 `tableSet` / `longSet`，
 * 进游戏要变成 `table` + 第一款，否则面板上根本没有这一项可换。
 *
 * 怎么跑：先起 vite dev（http://localhost:5199），再 node scripts/check-table.mjs
 * 断言什么：无自动断言；关键看 宝石 300→240（买 60）、240→235（换 5）、
 *   点当前款不扣钱、glb=true、刷新后款式仍在、老档 tableSet 迁成 table。
 * 依赖：vite dev 5199 的 /?debug；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/table_pick.png、table_room.png、table_room2.png。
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
    const hit = n ? cards.find((c) => c.querySelector('.nm')?.textContent?.trim() === n) : cards[0]
    hit?.click()
    return !!hit
  }, name)

/** 后墙那张桌子现在是什么（节点名 + 后沿位置 + 碰撞盒） */
const roomTable = () =>
  page.evaluate(() => {
    const room = window.__town.inside
    if (!room) return { err: '不在屋里' }
    const holder = room.group.getObjectByName(`slot-${room.def.id}-main`)
    if (!holder) return { err: '没有后墙位' }
    const kids = holder.children.map((c) => c.name)
    const g = holder.children[0]
    return {
      furni: room.furni.get('main') ?? null,
      styleNow: room.tableStyleNow(),
      kids,
      glb: kids.some((n) => n.startsWith('table-')),
      z: g ? Number(g.position.z.toFixed(3)) : null,
      box: room.furniBoxes.get('main') ?? null,
      all: room.allBoxes().length,
    }
  })

const boot = async () => {
  await page.waitForFunction(() => !!window.__town?.world?.tableLib, { timeout: 90000 })
  await page.waitForFunction(() => (window.__town?.world?.rooms?.size ?? 0) > 0, { timeout: 90000 })
  await wait(2000)
}

/* 0. 六栋房全开、钱给足 */
await page.goto(URL, { waitUntil: 'load' })
await page.evaluate(() =>
  localStorage.setItem(
    'yarn-town-save-v1',
    JSON.stringify({ gems: 300, built: {}, level: 61, best: {}, sv: 5 }),
  ),
)
await page.reload({ waitUntil: 'load' })
await boot()

/* 1. 进屋 */
await page.evaluate(() => window.__town.enterRoom('h1'))
await wait(900)
console.log('进屋:', await page.evaluate(() => !!window.__town.inside))
console.log('空后墙位:', JSON.stringify(await roomTable()))

/* 2. 布置面板 → 点桌子 → 四款面板 */
await page.keyboard.press('KeyE')
await wait(600)
console.log('布置面板打开:', await page.evaluate(() => !!document.querySelector('.roomShop')))
console.log(
  '后墙那栏:',
  await page.evaluate(() =>
    [...document.querySelectorAll('.roomShop .col')]
      .map((c) => [...c.querySelectorAll('.item .nm')].map((e) => e.textContent.trim()))
      .flat(),
  ),
)
console.log('点中桌子:', await clickShopItem('桌子'))
await wait(600)
console.log('挑款面板:', JSON.stringify(await panel()))
await page.screenshot({ path: 'D:/缠毛线/_frames/table_pick.png' })

const before = (await read()).gems
console.log('点第一款:', await clickCard('古典书桌'))
await wait(900)
const afterBuy = await read()
console.log('买桌子 toast:', await toast(), '| 宝石', before, '→', afterBuy.gems)
console.log(
  '存档 furni:',
  JSON.stringify(afterBuy.furni),
  '| tables:',
  JSON.stringify(afterBuy.tables),
)
console.log('后墙:', JSON.stringify(await roomTable()))
await page.screenshot({ path: 'D:/缠毛线/_frames/table_room.png' })

/* 3. 再开面板 → 换款 */
await page.keyboard.press('KeyE')
await wait(600)
console.log('点中桌子（应显示“摆着 · 点开换款”）:', await clickShopItem('桌子'))
await wait(600)
console.log('换款面板:', JSON.stringify(await panel()))
const beforeSwap = (await read()).gems
console.log('点另一款:', await clickCard('圆形木桌'))
await wait(900)
const afterSwap = await read()
console.log('换款 toast:', await toast(), '| 宝石', beforeSwap, '→', afterSwap.gems)
console.log('后墙:', JSON.stringify(await roomTable()))
await page.screenshot({ path: 'D:/缠毛线/_frames/table_room2.png' })

/* 3b. 四款都能真摆上去 */
// 四款逐个走「开面板→点桌子→点这款」，桌子上读到的 styleNow 必须跟着变；
// 只验面板有没有四张卡片是不够的，模型没加载时点完仍会停在上一款。
const four = []
for (const nm of ['古典书桌', '高脚边几', '木床头柜', '圆形木桌']) {
  await page.keyboard.press('KeyE')
  await wait(600)
  await clickShopItem('桌子')
  await wait(600)
  await clickCard(nm)
  await wait(900)
  four.push({ 点名: nm, 后墙: JSON.stringify(await roomTable()) })
}
console.log('四款轮换:', JSON.stringify(four))

/* 4. 刷新后款式还在 */
await page.reload({ waitUntil: 'load' })
await boot()
await page.evaluate(() => window.__town.enterRoom('h1'))
await wait(900)
console.log('刷新后:', JSON.stringify(await roomTable()))
console.log('存活的档:', JSON.stringify((await read()).tables))

/* 5. 点回现在这款不扣钱（名字不能写死，读面板里 on 的那张） */
await page.keyboard.press('KeyE')
await wait(500)
await clickShopItem('桌子')
await wait(500)
const nowName = (await panel()).cards.find((c) => c.on)?.nm
const beforeSame = (await read()).gems
console.log('现在这款是:', nowName)
await clickCard(nowName)
await wait(700)
const afterSame = (await read()).gems
console.log('点当前款:', beforeSame, '→', afterSame, '|', await toast())

/* 6. 六间屋都能用同一套 */
console.log(
  '六间屋的后墙:',
  await page.evaluate(() =>
    [...window.__town.world.rooms.values()].map((r) => ({
      id: r.def.id,
      main: r.furni.get('main') ?? null,
      style: r.tableStyleNow(),
    })),
  ),
)

/* 7. 老档迁移：sv 4 的档后墙还写着 tableSet，没有 tables 记录 */
await page.evaluate(() =>
  localStorage.setItem(
    'yarn-town-save-v1',
    JSON.stringify({
      gems: 100,
      built: {},
      level: 61,
      best: {},
      sv: 4,
      furni: { 'h1:main': 'tableSet' },
      owned: ['tableSet'],
    }),
  ),
)
await page.reload({ waitUntil: 'load' })
await boot()
await page.evaluate(() => window.__town.enterRoom('h1'))
await wait(900)
console.log('老档迁移:', JSON.stringify(await roomTable()), '| 宝石', (await read()).gems)
console.log(
  '迁移后的存档: furni',
  JSON.stringify((await read()).furni),
  '| tables',
  JSON.stringify((await read()).tables),
)

console.log('--- issues ---')
console.log(issues.length ? issues.join('\n') : 'none')
await browser.close()
