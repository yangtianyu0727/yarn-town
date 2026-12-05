/**
 * 装饰款式一致性回归（花坛 + 路灯）：
 *   1. 干净存档下算出来的默认款式，落盘后刷新必须一模一样
 *      （否则每次进游戏花坛和路灯都在变）
 *   2. 换过款的那一处不能被启动算法覆盖回默认值
 *   3. 「相邻不重样」在默认分配下成立（花坛 4.2m / 路灯 7.5m）
 *
 * 怎么跑：先起 vite dev（http://localhost:5199），再 node scripts/check-bed-save.mjs
 * 断言什么：无自动断言，四段分别打印：刷新前后差异应为「无」、换过的那一处应为 OK、
 *   其余节点应无被带动、同款相邻清单应为「无」。
 * 依赖：vite dev 5199 的 /?debug；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：只有终端输出，无截图。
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
await page.setViewport({ width: 900, height: 560 })
const issues = []
page.on('console', (m) => {
  if (m.type() === 'error') issues.push(m.text().slice(0, 160))
})
page.on('pageerror', (e) => issues.push('pageerror: ' + e.message.slice(0, 160)))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const boot = async () => {
  await page.waitForFunction(() => !!window.__town?.scene, { timeout: 40000 })
  await wait(6500)
}

/** 只取场景自带的那些（`d*` 是玩家买的，不参与默认分配） */
const snapshot = () =>
  page.evaluate(() => {
    const beds = {}
    const lamps = {}
    for (const [id, n] of window.__town.world.decorNodes) {
      if (id.startsWith('d')) continue
      if (n.kind === 'flower') beds[id] = n.style
      else lamps[id] = n.style
    }
    return { beds, lamps }
  })

const save = () =>
  page.evaluate(() => JSON.parse(localStorage.getItem('yarn-town-save-v1') || '{}'))

/* 1. 干净档 → 默认分配 */
await page.goto(URL, { waitUntil: 'load' })
await page.evaluate(() => localStorage.removeItem('yarn-town-save-v1'))
await page.reload({ waitUntil: 'load' })
await boot()
const first = await snapshot()
console.log('第 1 次进游戏: 花坛', Object.keys(first.beds).length, '处 / 路灯', Object.keys(first.lamps).length, '盏')
console.log('路灯默认:', JSON.stringify(first.lamps))

/* 2. 刷新 → 应该完全一样 */
await page.reload({ waitUntil: 'load' })
await boot()
const second = await snapshot()
const diff = [
  ...Object.keys(first.beds).filter((k) => first.beds[k] !== second.beds[k]).map((k) => `bed:${k}`),
  ...Object.keys(first.lamps).filter((k) => first.lamps[k] !== second.lamps[k]).map((k) => `lamp:${k}`),
]
console.log('刷新后不一致的:', diff.length ? diff : '无')
const saved = await save()
console.log('存档里: beds', Object.keys(saved.beds ?? {}).length, '条 / lamps', JSON.stringify(saved.lamps))

/* 3. 各换一处 → 再刷新，必须保住 */
// 换款要挑「换成另一个款」，而不是随便写一个：先读当前款再二选一，
// 否则存档里写的就是原款，刷新后看不出到底有没有被启动算法覆盖。
const FLOWER_TARGET = 'road-1'
const LAMP_TARGET = 'street-0'
const nextFlower = second.beds[FLOWER_TARGET] === 'tuft' ? 'bush' : 'tuft'
const nextLamp = second.lamps[LAMP_TARGET] === 'lantern' ? 'stone' : 'lantern'

await page.evaluate(
  (bedId, bedStyle, lampId, lampStyle) => {
    window.__town.world.setNodeStyle(bedId, bedStyle)
    window.__town.world.setNodeStyle(lampId, lampStyle)
    // 场景层直接换不会写存档，这里手动同步一次（模拟玩家走面板那条路）
    const raw = JSON.parse(localStorage.getItem('yarn-town-save-v1') || '{}')
    raw.beds = { ...(raw.beds ?? {}), [bedId]: bedStyle }
    raw.lamps = { ...(raw.lamps ?? {}), [lampId]: lampStyle }
    localStorage.setItem('yarn-town-save-v1', JSON.stringify(raw))
  },
  FLOWER_TARGET,
  nextFlower,
  LAMP_TARGET,
  nextLamp,
)

await page.reload({ waitUntil: 'load' })
await boot()
const third = await snapshot()
console.log(
  `换过的花坛 ${FLOWER_TARGET}: 期望 ${nextFlower} → 实际 ${third.beds[FLOWER_TARGET]}`,
  third.beds[FLOWER_TARGET] === nextFlower ? 'OK' : '被覆盖了！',
)
console.log(
  `换过的路灯 ${LAMP_TARGET}: 期望 ${nextLamp} → 实际 ${third.lamps[LAMP_TARGET]}`,
  third.lamps[LAMP_TARGET] === nextLamp ? 'OK' : '被覆盖了！',
)
const others = [
  ...Object.keys(second.beds).filter((k) => k !== FLOWER_TARGET && second.beds[k] !== third.beds[k]),
  ...Object.keys(second.lamps).filter((k) => k !== LAMP_TARGET && second.lamps[k] !== third.lamps[k]),
]
console.log('其余被带动改掉的:', others.length ? others : '无')

/* 4. 相邻同款检查（只对默认分配有意义） */
const pairs = await page.evaluate(() => {
  const grab = (kind) =>
    [...window.__town.world.decorNodes.values()]
      .filter((n) => n.kind === kind)
      .map((n) => ({ id: n.id, x: n.x, z: n.z, s: n.style }))
  const check = (list, spread) => {
    const bad = []
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const d = Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z)
        if (d < spread && list[i].s === list[j].s) bad.push(`${list[i].id}~${list[j].id} ${list[i].s} @${d.toFixed(1)}m`)
      }
    }
    return { total: list.length, bad }
  }
  return { beds: check(grab('flower'), 4.2), lamps: check(grab('lamp'), 7.5) }
})
console.log('同款相邻 · 花坛:', pairs.beds.total, '处 →', pairs.beds.bad.length ? pairs.beds.bad : '无')
console.log('同款相邻 · 路灯:', pairs.lamps.total, '盏 →', pairs.lamps.bad.length ? pairs.lamps.bad : '无')

console.log('--- issues ---')
console.log(issues.length ? issues.join('\n') : 'none')
await browser.close()
