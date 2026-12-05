/**
 * 单文件版（double-click 那个 HTML）的花坛换款验收。
 *
 * dev 跑通不代表 file:// 也跑通 —— 存档走 localStorage、模型是 base64 内联的，
 * 历史上这两处各出过一次问题（CSP 拦 fetch('data:')、localStorage 写不进）。
 *
 * 验：场景自带花坛按 E 换款扣 5、刷新保住；自己买的花坛 40 + 换款 5。
 *
 * 怎么跑：node scripts/check-swap-file.mjs，file 协议直开根目录 毛线小镇.html?debug，
 *   不需要 vite dev。
 * 断言什么：无自动断言，逐项打印「初始 / 提示 / 面板 / toast + 宝石」；
 *   刷新后对照 decorNodes 与存档，宝石差值对不上就是扣费出错。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/file_bed_hint.png、file_swap.png、file_flowered.png。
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
await page.setViewport({ width: 1000, height: 620 })
const issues = []
page.on('console', (m) => {
  if (m.type() === 'error') issues.push(m.text().slice(0, 200))
})
page.on('pageerror', (e) => issues.push('pageerror: ' + e.message.slice(0, 200)))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const boot = async () => {
  await page.waitForFunction(() => !!window.__town?.scene, { timeout: 40000 })
  await wait(6500)
}
const read = () =>
  page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('yarn-town-save-v1') || '{}')
    return { gems: raw.gems, sv: raw.sv, decor: raw.decor, beds: raw.beds }
  })
const hint = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('.eHint')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
  )
const toast = () => page.evaluate(() => document.querySelector('.toast')?.textContent?.trim() ?? null)

await page.goto(URL, { waitUntil: 'load' })
await page.evaluate(() => {
  localStorage.setItem(
    'yarn-town-save-v1',
    JSON.stringify({ gems: 500, built: {}, level: 1, best: {} }),
  )
})
await page.reload({ waitUntil: 'load' })
await boot()
console.log('初始:', JSON.stringify(await read()))

/* --- 场景花坛换款 --- */
// 挑一处「场景自带」的花坛（id 不以 d 开头）；优先 road-*，
// 因为它的位置在主干道旁，摆机位和截图都最稳。
const bed = await page.evaluate(() => {
  const list = [...window.__town.world.decorNodes.values()].filter((n) => n.kind === 'flower' && !n.id.startsWith('d'))
  const pick = list.find((n) => n.id.startsWith('road-')) ?? list[0]
  return pick ? { id: pick.id, x: pick.x, z: pick.z, style: pick.style } : null
})
console.log('挑中:', JSON.stringify(bed))

await page.evaluate((b) => window.__town.debugPose(b.x, b.z + 1.5, 0, -0.12), bed)
await wait(700)
console.log('提示:', JSON.stringify(await hint()))
await page.screenshot({ path: 'D:/缠毛线/_frames/file_bed_hint.png' })

await page.keyboard.press('KeyE')
await wait(600)
const panel = await page.evaluate(() => {
  const el = document.querySelector('.decorPick')
  if (!el) return null
  return {
    head: el.querySelector('.wd')?.textContent?.replace(/\s+/g, ' ').trim(),
    on: [...el.querySelectorAll('.card')].find((c) => c.classList.contains('on'))?.querySelector('.nm')
      ?.textContent?.trim(),
    n: el.querySelectorAll('.card').length,
  }
})
console.log('面板:', JSON.stringify(panel))
await page.screenshot({ path: 'D:/缠毛线/_frames/file_swap.png' })

await page.evaluate(() => {
  const cards = [...document.querySelectorAll('.decorPick .card')]
  const other = cards.find((c) => !c.classList.contains('on'))
  other?.click()
})
await wait(900)
console.log('换款 toast:', await toast(), '| 宝石:', (await read()).gems)

/* --- 自己买一丛 --- */
await page.evaluate(() => window.__town.debugPose(0.99, 13.9, Math.PI, -0.15))
await wait(600)
console.log('空花池提示:', JSON.stringify(await hint()))
await page.keyboard.press('KeyE')
await wait(600)
await page.evaluate(() => document.querySelectorAll('.decorPick .card')[2]?.click())
await wait(900)
console.log('买花坛 toast:', await toast(), '| 宝石:', (await read()).gems)

/* --- 刷新，两处都得保住 --- */
await page.reload({ waitUntil: 'load' })
await boot()
const after = await page.evaluate(() => {
  const nodes = {}
  for (const [id, n] of window.__town.world.decorNodes) nodes[id] = n.style
  return nodes
})
const saved = await read()
console.log('刷新后那个场景花坛:', after[bed.id], '（换的是', saved.beds?.[bed.id], '）')
console.log('刷新后 d2:', after['d2'], '（存档', JSON.stringify(saved.decor?.d2), '）')
console.log('刷新后宝石:', saved.gems)

await page.evaluate(() => window.__town.debugPose(0.99, 15.7, 0, -0.14))
await wait(800)
await page.screenshot({ path: 'D:/缠毛线/_frames/file_flowered.png' })

console.log('--- issues ---')
console.log(issues.length ? issues.join('\n') : 'none')
await browser.close()
