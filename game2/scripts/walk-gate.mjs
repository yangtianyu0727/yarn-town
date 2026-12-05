/**
 * 穿门实测：从门外一路走到门内，每 0.4m 截一张。
 *
 * 目的只有一个 —— 看玩家穿过花园拱门时，会不会有几帧是「满屏绿叶子」。
 * 这个拱门是双榀门廊、深 4.2m，模型自带大量垂藤，必须亲眼过一遍。
 */
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const EXE =
  'C:/Users/Lenovo/AppData/Local/Temp/pptr-browsers/chromium/win64-1726590/chrome-win/chrome.exe'
const PORT = 5199
const ROOT = 'D:/缠毛线/game2'

mkdirSync('D:/缠毛线/_frames/walk', { recursive: true })

const vite = spawn('npm', ['run', 'dev'], {
  cwd: ROOT,
  shell: true,
  stdio: 'ignore',
  env: { ...process.env, FORCE_COLOR: '0' },
})

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitPort(timeoutMs = 60000) {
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
