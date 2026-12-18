/**
 * 花坛 / 路灯验收（dev 环境）
 *
 * v1.8：花坛券取消 —— 花坛改成纯金币买（40），买完还能按 E 换款（5）。
 * v1.9：路灯也换成四款 GLB，面板和换款跟花坛完全一致（50 / 5）。
 * 这个脚本按顺序验这几件事：
 *   1. v1 旧档里的花坛全部拆回空地、每处退 40 宝石；
 *   2. 空花池按 E → 四图面板 → 点一款扣 40；
 *   3. 站到种好的花坛前 → 提示「换一款 · 5 宝石 · 现在：XX」；
 *   4. 面板里当前款标「现在这款」，点它不扣钱；
 *   5. 场景自带的 17 处花坛也能换，刷新后款式还在；
 *   6. 路灯位按 E → 四款路灯面板 → 选一款扣 50。
 *
 * 怎么跑：先起 vite dev（http://localhost:5199），再 node scripts/check-flower.mjs
 * 断言什么：无自动断言；关键数字：迁移后 100+40×2=180 宝石、买花 -40、
 *   换款 -5、点当前款不扣钱、路灯 -50；刷新后 beds/lamps 与存档都要在。
 * 依赖：vite dev 5199 的 /?debug；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/pick_buy|pick_flowered|pick_swap|pick_bed.png。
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
await page.setViewport({ width: 1000, height: 620 })
const issues = []
page.on('console', (m) => {
  if (m.type() === 'error') issues.push(m.text().slice(0, 200))
})
page.on('pageerror', (e) => issues.push('pageerror: ' + e.message.slice(0, 200)))

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const read = () =>
  page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('yarn-town-save-v1') || '{}')
    return { gems: raw.gems, sv: raw.sv, decor: raw.decor, beds: raw.beds, lamps: raw.lamps }
  })

const hint = () =>
  page.evaluate(() => [...document.querySelectorAll('.eHint')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()))

const panel = () =>
  page.evaluate(() => {
    const el = document.querySelector('.decorPick')
    if (!el) return null
    return {
      head: el.querySelector('.wd')?.textContent?.replace(/\s+/g, ' ').trim(),
      cards: [...el.querySelectorAll('.card')].map((c) => ({
        nm: c.querySelector('.nm')?.textContent?.trim(),
        on: c.classList.contains('on'),
        badge: c.querySelector('.badge')?.textContent?.trim() ?? null,
      })),
      foot: el.querySelector('.foot')?.textContent?.replace(/\s+/g, ' ').trim(),
    }
  })

const toast = () => page.evaluate(() => document.querySelector('.toast')?.textContent?.trim() ?? null)

const boot = async () => {
  await page.goto(URL, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.__town?.scene, { timeout: 40000 })
  await wait(6500)
}

/* ---------------------------------------------- 1. v1 旧档迁移 */

await page.goto(URL, { waitUntil: 'load' })
await page.evaluate(() => {
  // 故意写成 v1：没有 sv 字段，花坛有两个、路灯一个
  localStorage.setItem(
    'yarn-town-save-v1',
    JSON.stringify({
      gems: 100,
      built: {},
      level: 4,
      best: { 1: 3, 2: 3, 3: 3 },
      decor: {
        d1: { kind: 'lamp', style: null },
        d2: 'flowerbed',
        d3: { kind: 'flower', style: 'bush' },
      },
      usedTickets: 2,
    }),
  )
})
await boot()

const migrated = await read()
console.log('迁移后宝石:', migrated.gems, '（100 + 两处花坛各退 40 = 180）')
console.log('迁移后 sv:', migrated.sv, '| decor:', JSON.stringify(migrated.decor))
console.log('迁移后 beds 条数:', Object.keys(migrated.beds ?? {}).length)

/* ---------------------------------------------- 2. 空花池买一丛 */

await page.evaluate(() => window.__town.debugPose(0.99, 13.9, Math.PI, -0.15))
await wait(600)
console.log('空花池提示:', JSON.stringify(await hint()))

await page.keyboard.press('KeyE')
await wait(600)
let p = await panel()
console.log('购买面板:', JSON.stringify(p))
await page.screenshot({ path: 'D:/缠毛线/_frames/pick_buy.png' })

// 第二款 = 庭院花坛
await page.evaluate(() => document.querySelectorAll('.decorPick .card')[1]?.click())
await wait(900)
console.log('买完 toast:', await toast())
let s = await read()
console.log('买完宝石:', s.gems, '| decor:', JSON.stringify(s.decor))

await page.evaluate(() => window.__town.debugPose(0.99, 15.7, 0, -0.14))
await wait(800)
await page.screenshot({ path: 'D:/缠毛线/_frames/pick_flowered.png' })

/* ---------------------------------------------- 3. 站到自己种的花坛前 */

await page.evaluate(() => window.__town.debugPose(0.99, 13.9, Math.PI, -0.15))
await wait(600)
console.log('花坛前提示:', JSON.stringify(await hint()))

await page.keyboard.press('KeyE')
await wait(600)
p = await panel()
console.log('换款面板:', JSON.stringify(p))
await page.screenshot({ path: 'D:/缠毛线/_frames/pick_swap.png' })

/* 3b. 点「现在这款」不该扣钱 */
await page.evaluate(() => document.querySelector('.decorPick .card.on')?.click())
await wait(700)
console.log('点当前款 toast:', await toast(), '| 宝石:', (await read()).gems)

/* 3c. 换成第一款 */
await page.evaluate(() => window.__town.debugPose(0.99, 13.9, Math.PI, -0.15))
await wait(500)
await page.keyboard.press('KeyE')
await wait(600)
await page.evaluate(() => document.querySelectorAll('.decorPick .card')[0]?.click())
await wait(900)
console.log('换款 toast:', await toast())
s = await read()
console.log('换款后宝石:', s.gems, '| decor:', JSON.stringify(s.decor))

/* ---------------------------------------------- 4. 场景自带的花坛也能换 */

const bed = await page.evaluate(() => {
  const list = [...window.__town.world.decorNodes.values()].filter(
    (n) => n.kind === 'flower' && !n.id.startsWith('d'),
  )
  // 挑一处路边圆坛，好站人
  const pick = list.find((n) => n.id.startsWith('road-')) ?? list[0]
  return pick ? { id: pick.id, x: pick.x, z: pick.z, style: pick.style } : null
})
console.log('场景花坛:', JSON.stringify(bed))

if (bed) {
  await page.evaluate((b) => window.__town.debugPose(b.x, b.z + 1.5, 0, -0.12), bed)
  await wait(700)
  console.log('场景花坛前提示:', JSON.stringify(await hint()))
  await page.screenshot({ path: 'D:/缠毛线/_frames/pick_bed.png' })

  await page.keyboard.press('KeyE')
  await wait(600)
  const p2 = await panel()
  console.log('场景花坛换款面板:', JSON.stringify(p2))
  // 点一个跟现在不一样的
  await page.evaluate((cur) => {
    const cards = [...document.querySelectorAll('.decorPick .card')]
    const other = cards.find((c) => !c.classList.contains('on'))
    other?.click()
    return cur
  }, bed.style)
  await wait(900)
  console.log('场景花坛换款 toast:', await toast())
  s = await read()
  console.log('换完宝石:', s.gems, '| that bed:', s.beds?.[bed.id], '（原来', bed.style, '）')
}

/* ---------------------------------------------- 5. 路灯位（用 d4，d1 在迁移里已经立好了） */

await page.evaluate(() => window.__town.debugPose(1.24, 5.9, Math.PI, -0.1))
await wait(600)
console.log('路灯位提示:', JSON.stringify(await hint()))
await page.keyboard.press('KeyE')
await wait(700)
const lp = await panel()
console.log('路灯面板款式数:', lp ? lp.cards.length : 0, '| 标题:', lp?.cards.map((c) => c.nm).join('/'))
// 选第三款（石灯柱）
await page.evaluate(() => document.querySelectorAll('.decorPick .card')[2]?.click())
await wait(900)
console.log('立灯 toast:', await toast(), '| 宝石:', (await read()).gems)

/* ---------------------------------------------- 6. 刷新验证 */

await boot()
const after = await page.evaluate(() => {
  const kinds = {}
  for (const [id, v] of window.__town.world.decorSpots) if (v.kind) kinds[id] = `${v.kind}/${v.style ?? '-'}`
  const beds = {}
  for (const [id, n] of window.__town.world.decorNodes)
    if (n.kind === 'flower' && !id.startsWith('d')) beds[id] = n.style
  const lamps = {}
  for (const [id, n] of window.__town.world.decorNodes)
    if (n.kind === 'lamp' && !id.startsWith('d')) lamps[id] = n.style
  return {
    kinds,
    beds: Object.keys(beds).length,
    sample: Object.entries(beds).slice(0, 4),
    lamps,
  }
})
const final = await read()
console.log('刷新后街边:', JSON.stringify(after.kinds))
console.log('刷新后场景花坛数:', after.beds, JSON.stringify(after.sample))
console.log('刷新后场景路灯:', JSON.stringify(after.lamps))
console.log('刷新后宝石:', final.gems, '| d2 存档:', JSON.stringify(final.decor?.d2))

console.log('--- issues ---')
console.log(issues.length ? issues.join('\n') : 'none')
await browser.close()
