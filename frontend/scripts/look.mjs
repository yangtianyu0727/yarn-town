/**
 * 逛一圈截图：门口、路中、北头、上帝视角。
 *   node scripts/look.mjs
 * 输出到 D:/缠毛线/_frames/look_*.png
 *
 * 验什么：9 个机位覆盖「进门→穿门→村道→北头」整条动线，外加一张上帝视角，
 *   检查沿途有没有穿模、地皮接缝、遮挡。
 * 怎么跑：node scripts/look.mjs，脚本自己 spawn `npm run dev` 并等 5199（必须是
 *   localhost，dev 只监听 [::1]），跑完 finally 里 kill。
 * 断言什么：无断言，纯截图；控制台 error 与 pageerror 汇总在 --- issues ---。
 * 依赖：本机 npm/vite、./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/look_gate|enter|through|inside|back|lane1|lane2|lane3|north|god.png。
 */
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const PORT = 5199
const ROOT = `${import.meta.dirname}/..`

mkdirSync('D:/缠毛线/_frames', { recursive: true })

const vite = spawn('npm', ['run', 'dev'], { cwd: ROOT, shell: true, stdio: 'ignore' })

async function waitPort(timeoutMs = 40000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(`http://localhost:${PORT}/`, { method: 'HEAD' })
      if (r.ok) return
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error('vite dev 没有在超时前起来')
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

try {
  await waitPort()

  const browser = await puppeteer.launch({
    executablePath: EXE,
    headless: 'new',
    args: [
      '--no-sandbox',
      '--enable-unsafe-swiftshader',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--in-process-gpu',
      '--window-size=1280,800',
    ],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 800 })
  const issues = []
  page.on('console', (m) => {
    if (m.type() === 'error') issues.push(m.text().slice(0, 240))
  })
  page.on('pageerror', (e) => issues.push('pageerror: ' + e.message))

  await page.goto(`http://localhost:${PORT}/?debug`, { waitUntil: 'domcontentloaded' })
  await wait(6000)

  const shots = [
    // 前五张沿中轴 z 递减走过拱门（24.5→14.2），后四张在村道左右摆动，
    // 最后一张到北头；yaw 小角度偏转是为了避开正对时的对称呆板。
    ['gate', 0, 24.5, 0, 0.02],
    ['enter', 0, 21.2, 0.02, -0.02],
    ['through', 0, 19.2, 0.02, -0.02],
    ['inside', 0, 15.6, 0.02, -0.02],
    ['back', 0, 14.2, Math.PI, 0.04],
    ['lane1', -2.2, 11, 0.12, -0.03],
    ['lane2', -2.6, 4, -0.18, -0.02],
    ['lane3', 2.2, -4, 0.22, -0.02],
    ['north', -0.6, -12, -0.05, 0.0],
  ]

  for (const [name, x, z, yaw, pitch] of shots) {
    await page.evaluate(
      (a) => window.__town?.debugPose(a.x, a.z, a.yaw, a.pitch),
      { x, z, yaw, pitch },
    )
    await wait(700)
    await page.screenshot({ path: `D:/缠毛线/_frames/look_${name}.png` })
    console.log('shot', name)
  }

  // 上帝视角
  await page.evaluate(() => window.__town?.enterGod())
  await wait(2400)
  await page.screenshot({ path: 'D:/缠毛线/_frames/look_god.png' })
  console.log('shot god')

  console.log('--- issues ---')
  console.log(issues.length ? issues.join('\n') : 'none')

  await browser.close()
} finally {
  vite.kill()
}
