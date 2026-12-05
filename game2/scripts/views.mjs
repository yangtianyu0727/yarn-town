/**
 * 截图七个模型（六栋房 + 花园拱门）的四视图对照表。
 *   node scripts/views.mjs
 * 输出 D:/缠毛线/_frames/house_views.png
 */
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const EXE =
  'C:/Users/Lenovo/AppData/Local/Temp/pptr-browsers/chromium/win64-1726590/chrome-win/chrome.exe'
const PORT = 5199
const ROOT = 'D:/缠毛线/game2'

mkdirSync('D:/缠毛线/_frames', { recursive: true })

const vite = spawn('npm', ['run', 'dev'], {
  cwd: ROOT,
  shell: true,
  stdio: 'ignore',
  env: { ...process.env, FORCE_COLOR: '0' },
})

async function waitPort(timeoutMs = 40000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(`http://localhost:${PORT}/houseviews.html`, { method: 'HEAD' })
      if (r.ok) return
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error('vite dev 没有在超时前起来')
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
      '--window-size=1240,700',
    ],
  })

  for (const group of [1, 2, 3, 4]) {
    const page = await browser.newPage()
    await page.setViewport({ width: 1200, height: 600 })
    const issues = []
    page.on('console', (m) => {
      if (m.type() === 'error') issues.push(m.text().slice(0, 300))
    })
    page.on('pageerror', (e) => issues.push('pageerror: ' + e.message))

    await page.goto(`http://localhost:${PORT}/houseviews.html?group=${group}`, {
      waitUntil: 'domcontentloaded',
    })

    let ok = false
    for (let i = 0; i < 150; i++) {
      const st = await page.evaluate(() => ({
        done: window.__views_done === true,
        err: window.__views_error ?? null,
      }))
      if (st.err) throw new Error('页面报错：' + st.err)
      if (st.done) {
        ok = true
        break
      }
      await new Promise((r) => setTimeout(r, 300))
    }
    if (!ok) throw new Error('四视图渲染超时')

    await new Promise((r) => setTimeout(r, 400))
    const el = await page.$('#stage')
    await el.screenshot({ path: `D:/缠毛线/_frames/views-${group}.png` })
    console.log(`第 ${group} 组已保存 · 控制台问题:`, issues.join(' | ') || 'none')
    await page.close()
  }

  await browser.close()
} finally {
  vite.kill()
}
