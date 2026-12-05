/**
 * 新石拱门的观感验收：从土路远看 → 走近 → 门洞里抬头 → 出镇回头。
 *
 * 验什么：五个机位的截图里，拱门石材质感、拱券比例、门洞净空、
 *   与土路/围墙的接缝是否正常。
 * 怎么跑：node scripts/shot-gate.mjs，file 协议直开根目录 毛线小镇.html?debug，
 *   不需要 vite dev。
 * 断言什么：无自动断言，靠看图；console error/warning 与 pageerror 汇总打印。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/gate2_far|near|door|inside|back.png。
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
await page.setViewport({ width: 1000, height: 620 })
const issues = []
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') issues.push(m.text().slice(0, 200))
})
page.on('pageerror', (e) => issues.push('pageerror: ' + e.message.slice(0, 200)))

await page.goto(URL, { waitUntil: 'load' })
await page.waitForFunction(() => !!window.__town?.scene, { timeout: 40000 })
await new Promise((r) => setTimeout(r, 3000))

const shots = [
  // 机位按 z 从外到内排：远看整体轮廓 → 近看门洞 → 穿过门洞抬头看拱顶 →
  // 进镇后回望（yaw=π 朝 +z）看门背面；每拍一张停 700ms 等相机稳定。
  ['far', 0, 24.0, 0, -0.02],
  ['near', 0, 20.6, 0, 0.0],
  ['door', 0, 19.0, 0, 0.06],
  ['inside', 0, 18.0, Math.PI, 0.1],
  ['back', 0, 16.4, Math.PI, 0.0],
]
for (const [name, x, z, yaw, pitch] of shots) {
  await page.evaluate((a) => window.__town.debugPose(a.x, a.z, a.yaw, a.pitch), { x, z, yaw, pitch })
  await new Promise((r) => setTimeout(r, 700))
  await page.screenshot({ path: `D:/缠毛线/_frames/gate2_${name}.png` })
  console.log('拍完', name)
}

console.log('--- issues ---')
console.log(issues.length ? issues.join('\n') : 'none')
await browser.close()
