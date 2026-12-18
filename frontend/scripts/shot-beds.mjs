/** 花坛换成 GLB 之后的观感验收 */
/**
 * 验什么：world.root 里花坛节点（flower-*）的实例数与去重后种类数、
 *   bedBoxes 碰撞盒数量，再从 5 个机位截图看花坛有没有穿模、浮空、比例不对。
 * 怎么跑：先起 vite dev（http://localhost:5199，只监听 [::1]），
 *   再 node scripts/shot-beds.mjs
 * 断言什么：不自动判，打印「花坛实例: {...}」里的 total/count/beds 供人核对，
 *   机位图人工看；console error 汇总在 --- issues ---。
 * 依赖：vite dev 5199 的 /?debug；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/bed_lane|h1a|h1b|road|h2.png。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'
const EXE = BROWSER
const URL = 'http://localhost:5199/?debug'

const browser = await puppeteer.launch({ executablePath: EXE, headless: true,
  args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--allow-file-access-from-files'] })
const page = await browser.newPage()
await page.setViewport({ width: 1000, height: 620 })
const issues = []
page.on('console', m => { if (m.type() === 'error') issues.push(m.text().slice(0,200)) })
page.on('pageerror', e => issues.push('pageerror: ' + e.message.slice(0,200)))

await page.goto(URL, { waitUntil: 'load' })
await page.waitForFunction(() => !!window.__town?.scene, { timeout: 40000 })
await new Promise(r => setTimeout(r, 6000))

const info = await page.evaluate(() => {
  const names = []
  window.__town.world.root.traverse(o => { if (o.name?.startsWith('flower-')) names.push(o.name) })
  const count = {}
  for (const n of names) count[n] = (count[n] || 0) + 1
  return { total: names.length, count, beds: window.__town.world.bedBoxes.length }
})
console.log('花坛实例:', JSON.stringify(info))

const shots = [
  // 固定机位（x, z, yaw, pitch）：巷道、house-1 两侧、土路、house-2，
  // 都是花坛最容易露馅的角度；yaw 用 -π/2 表示朝 -x 看。
  ['lane', 0.4, 8.5, 0, -0.03],
  ['h1a', -5.6, 13.1, -Math.PI / 2, -0.08],
  ['h1b', -5.0, 16.9, -Math.PI / 2, -0.1],
  ['road', 1.0, 12.4, -Math.PI / 2, -0.1],
  ['h2', 4.6, 10.6, -Math.PI / 2, -0.1],
]
for (const [n, x, z, yaw, pitch] of shots) {
  await page.evaluate(a => window.__town.debugPose(a.x, a.z, a.yaw, a.pitch), { x, z, yaw, pitch })
  await new Promise(r => setTimeout(r, 700))
  await page.screenshot({ path: `D:/缠毛线/_frames/bed_${n}.png` })
  console.log('拍完', n)
}
console.log('--- issues ---')
console.log(issues.length ? issues.join('\n') : 'none')
await browser.close()
