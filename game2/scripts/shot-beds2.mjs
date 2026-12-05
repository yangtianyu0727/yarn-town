/** 站路中心正对房子看门口花坛（yaw: forward = (-sin, -cos)） */
/**
 * 验什么：两件事——(1) 「相邻不重样」规则：任意两处花坛间距 < 4.2m 且同款就算违规；
 *   (2) 5 个机位的近景截图，看花坛贴地、与路灯/门廊的相对位置。
 * 怎么跑：先起 vite dev（http://localhost:5199），再 node scripts/shot-beds2.mjs
 * 断言什么：不抛错；打印「同款相邻: {...}」的 badCount，0 才算规则通过；
 *   机位图人工看，issues 非 none 需查控制台错误。
 * 依赖：vite dev 5199 的 /?debug；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/bed2_h1|h2|lamp|enter|north.png。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'
const CHROME = BROWSER
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true,
  args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] })
const page = await browser.newPage()
await page.setViewport({ width: 1000, height: 620 })
const issues = []
page.on('console', m => { if (m.type() === 'error') issues.push(m.text().slice(0,200)) })
page.on('pageerror', e => issues.push('pageerror: ' + e.message.slice(0,200)))
await page.goto('http://localhost:5199/?debug', { waitUntil: 'load' })
await page.waitForFunction(() => !!window.__town?.scene, { timeout: 40000 })
await new Promise(r => setTimeout(r, 6000))

// 验证「相邻不重样」：任意两处花坛距离 < 4.2m 且同款就算违规。
// 按 decorNodes 里的花坛数（一处一个节点），不是按实例 —— 长位置并排的两个
// 本来就故意同款，把它们算成「两处」会永远报红。
const dupe = await page.evaluate(() => {
  const beds = [...window.__town.world.decorNodes.values()]
    .filter((n) => n.kind === 'flower')
    .map((n) => ({ s: n.style, x: n.x, z: n.z }))
  const bad = []
  for (let i = 0; i < beds.length; i++) {
    for (let j = i + 1; j < beds.length; j++) {
      const d = Math.hypot(beds[i].x - beds[j].x, beds[i].z - beds[j].z)
      if (d < 4.2 && beds[i].s === beds[j].s) {
        bad.push(`${beds[i].s} @ ${d.toFixed(1)}m`)
      }
    }
  }
  return { total: beds.length, bad: bad.slice(0, 6), badCount: bad.length }
})
console.log('同款相邻:', JSON.stringify(dupe))

const H = Math.PI / 2
const shots = [
  // H = π/2 朝 -x，-H 朝 +x，π 朝 +z；机位都贴着路面中心线，
  // 平视略低头（pitch -0.13）才看得到花坛底边有没有悬空。
  ['h1', -0.6, 13.1, H, -0.13],
  ['h2', 0.4, 9.3, -H, -0.13],
  ['lamp', 1.47, 12.2, Math.PI, -0.06],
  ['enter', 0.5, 21.5, 0, 0.0],
  ['north', 1.2, -8.0, 0, -0.02],
]
for (const [n, x, z, yaw, pitch] of shots) {
  await page.evaluate(a => window.__town.debugPose(a.x, a.z, a.yaw, a.pitch), { x, z, yaw, pitch })
  await new Promise(r => setTimeout(r, 800))
  await page.screenshot({ path: `D:/缠毛线/_frames/bed2_${n}.png` })
  console.log('拍完', n)
}
console.log('issues:', issues.join(' | ') || 'none')
await browser.close()
