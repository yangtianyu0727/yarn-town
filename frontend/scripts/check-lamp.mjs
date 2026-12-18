/**
 * 路灯专项验收（dev 环境）
 *
 * v1.9 把路灯换成四款 GLB，规则跟花坛一致。这个脚本专门验路灯那条路：
 *   1. 街边自带的 3 盏灯默认分配三款不同的；
 *   2. 站到一盏灯前 → 提示「换一款 · 5 宝石 · 现在：XX」；
 *   3. 面板四款（是路灯不是花坛）→ 换一款扣 5，款式当场变；
 *   4. 刷新后款式还在；
 *   5. 每盏灯都有碰撞盒（能穿过去太出戏）。
 *
 * 怎么跑：先起 vite dev（http://localhost:5199），再 node scripts/check-lamp.mjs
 * 断言什么：无自动断言；看「款式种类数 = 3」「碰撞盒数量 = 3」、换款宝石 -5、
 *   刷新后款式与换前不同（OK）、买到的灯 glb=true。
 * 依赖：vite dev 5199 的 /?debug；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/lamp_hint|panel_scene|swapped_scene.png。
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
  page.evaluate(() => JSON.parse(localStorage.getItem('yarn-town-save-v1') || '{}'))
const hint = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('.eHint')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
  )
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
      foot: el.querySelector('.foot')?.textContent?.replace(/\s+/g, ' ').trim(),
    }
  })
const toast = () => page.evaluate(() => document.querySelector('.toast')?.textContent?.trim() ?? null)

const boot = async () => {
  await page.waitForFunction(() => !!window.__town?.world?.lampLib, { timeout: 60000 })
  await wait(2500)
}

/* 0. 干净档，钱管够 */
await page.goto(URL, { waitUntil: 'load' })
await page.evaluate(() =>
  localStorage.setItem(
    'yarn-town-save-v1',
    JSON.stringify({ gems: 300, built: {}, level: 1, best: {}, sv: 3 }),
  ),
)
await page.reload({ waitUntil: 'load' })
await boot()

/* 1. 自带的 3 盏：默认款式 */
const lamps = await page.evaluate(() =>
  [...window.__town.world.decorNodes.values()]
    .filter((n) => n.kind === 'lamp')
    .map((n) => ({ id: n.id, x: n.x, z: n.z, style: n.style })),
)
console.log('场景路灯:', JSON.stringify(lamps))
console.log('款式种类数:', new Set(lamps.map((l) => l.style)).size, '（3 盏应该是 3 种）')
console.log('碰撞盒:', await page.evaluate(() => window.__town.world.lampBoxes.length))

/* 2. 走到第一盏前面 —— 站位要挑「这盏灯最近」的那个方向 */
// 灯是环形分布的，随便站可能被别的灯/花坛抢走最近交互权；这里 16 个方向 × 3 个半径
// 穷举，只接受「最近的是这盏灯且距离 < 1.9」的站位，取距离最近的那个。
const target = lamps[0]
const spot = await page.evaluate((t) => {
  const nodes = [...window.__town.world.decorNodes.values()]
  let best = null
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2
    for (const r of [1.15, 1.35, 1.6]) {
      const x = t.x + Math.cos(a) * r
      const z = t.z + Math.sin(a) * r
      let nearest = null
      let nd = Infinity
      for (const n of nodes) {
        const d = Math.hypot(n.x - x, n.z - z)
        if (d < nd) {
          nd = d
          nearest = n.id
        }
      }
      for (const v of window.__town.world.decorSpots.values()) {
        if (v.kind) continue
        const d = Math.hypot(v.def.x - x, v.def.z - z)
        if (d < nd) {
          nd = d
          nearest = v.def.id
        }
      }
      // 站得够近，而且最近的那个就是这盏灯
      if (nearest === t.id && nd < 1.9 && (!best || nd < best.d)) {
        best = { x, z, d: nd, yaw: Math.atan2(-(t.x - x), -(t.z - z)) }
      }
    }
  }
  return best
}, target)
console.log('站位:', JSON.stringify(spot))
await page.evaluate((s) => window.__town.debugPose(s.x, s.z, s.yaw, -0.02), spot)
await wait(700)
console.log('灯前提示:', JSON.stringify(await hint()))
await page.screenshot({ path: 'D:/缠毛线/_frames/lamp_hint.png' })

/* 3. 换一款 */
await page.keyboard.press('KeyE')
await wait(700)
const p = await panel()
console.log('换款面板:', JSON.stringify(p))
await page.screenshot({ path: 'D:/缠毛线/_frames/lamp_panel_scene.png' })

const before = (await read()).gems
await page.evaluate(() => {
  const cards = [...document.querySelectorAll('.decorPick .card')]
  const other = cards.find((c) => !c.classList.contains('on'))
  other?.click()
})
await wait(1000)
const afterSwap = await read()
console.log('换款 toast:', await toast(), '| 宝石', before, '→', afterSwap.gems)
console.log('存档里的灯:', JSON.stringify(afterSwap.lamps))
await page.screenshot({ path: 'D:/缠毛线/_frames/lamp_swapped_scene.png' })

/* 4. 刷新后还在 */
await page.reload({ waitUntil: 'load' })
await boot()
const persisted = await page.evaluate(
  (id) => window.__town.world.decorNodes.get(id)?.style ?? null,
  target.id,
)
console.log(`刷新后 ${target.id}: ${target.style} → ${persisted}`, persisted !== target.style ? 'OK' : '没换成功？')

/* 5. 买一盏（空灯位），面板必须是路灯 */
await page.evaluate(() => window.__town.debugPose(0.95, 16.4, -0.45, -0.05))
await wait(600)
console.log('空灯位提示:', JSON.stringify(await hint()))
await page.keyboard.press('KeyE')
await wait(700)
const buyPanel = await panel()
console.log('购买面板:', JSON.stringify(buyPanel))
const beforeBuy = (await read()).gems
await page.evaluate(() => document.querySelectorAll('.decorPick .card')[3]?.click())
await wait(1000)
const afterBuy = await read()
console.log('买灯 toast:', await toast(), '| 宝石', beforeBuy, '→', afterBuy.gems, '| decor:', JSON.stringify(afterBuy.decor))

/* 6. 每处灯都必须真的是 GLB 模型，不能是程序化兜底的老灯 */
const real = await page.evaluate(() => {
  const out = []
  for (const v of window.__town.world.decorSpots.values()) {
    if (v.kind !== 'lamp') continue
    out.push({
      id: v.def.id,
      glb: v.built.children.some((c) => c.name.startsWith('lamp-')),
      lights: v.built.children.some((c) => c.type === 'Group' && c.children.some((k) => k.type === 'PointLight')),
    })
  }
  return out
})
console.log('买到的灯是否 GLB:', JSON.stringify(real))

console.log('--- issues ---')
console.log(issues.length ? issues.join('\n') : 'none')
await browser.close()
