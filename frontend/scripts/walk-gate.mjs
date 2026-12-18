/**
 * 穿门实测：从门外一路走到门内，每 0.4m 截一张。
 *
 * 目的只有一个 —— 看玩家穿过花园拱门时，会不会有几帧是「满屏绿叶子」。
 * 这个拱门是双榀门廊、深 4.2m，模型自带大量垂藤，必须亲眼过一遍。
 *
 * 怎么跑：node scripts/walk-gate.mjs，脚本自己 spawn `npm run dev` 并等 5199 端口，
 *   跑完在 finally 里 kill 掉，不依赖你事先起 server。
 * 断言什么：无断言，看 _frames/walk 下 z23→z15.6 的连续帧里有没有遮挡异常。
 * 依赖：本机 npm、vite dev（脚本自己拉起）、./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/walk/z<z>.png，共 16 张。
 */
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const PORT = 5199
const ROOT = `${import.meta.dirname}/..`

mkdirSync('D:/缠毛线/_frames/walk', { recursive: true })

const vite = spawn('npm', ['run', 'dev'], {
  cwd: ROOT,
  shell: true,
  stdio: 'ignore',
  env: { ...process.env, FORCE_COLOR: '0' },
})

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitPort(timeoutMs = 60000) {
  // 轮询 HEAD /：vite 冷启动加依赖预打包常见十几秒，别写死 sleep。
  // 必须用 localhost —— dev server 只监听 [::1]，127.0.0.1 会 ECONNREFUSED。
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(`http://localhost:${PORT}/`, { method: 'HEAD' })
      if (r.ok) return
    } catch {
      /* 还没起来 */
    }
    await wait(400)
  }
  throw new Error('vite dev 没起来')
}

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
    ],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 900, height: 560 })
  await page.goto(`http://localhost:${PORT}/?debug`, { waitUntil: 'domcontentloaded' })
  await wait(6500)

  const info = await page.evaluate(() => {
    const g = window.__town?.world?.gate
    return g ? { halfX: g.halfX, halfZ: g.halfZ, halfOpening: g.halfOpening } : null
  })
  console.log('拱门尺寸:', JSON.stringify(info))

  const zs = [23, 22, 21, 20.6, 20.2, 19.8, 19.4, 19.0, 18.6, 18.2, 17.8, 17.4, 17.0, 16.6, 16.2, 15.6]
  // 采样点从门外 23m 到门内 15.6m，拱门附近（20.6–18.2）加密到 0.4m，
  // 因为「满屏叶子」只在穿过门廊那两米内出现；每点停 420ms 等渲染稳定再截。
  for (const z of zs) {
    await page.evaluate((zz) => window.__town.debugPose(0, zz, 0, 0), z)
    await wait(420)
    await page.screenshot({ path: `D:/缠毛线/_frames/walk/z${z.toFixed(1)}.png` })
  }
  console.log('拍完', zs.length, '张')
  await browser.close()
} finally {
  vite.kill()
}
