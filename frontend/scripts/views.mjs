/**
 * 截图七个模型（六栋房 + 花园拱门）的四视图对照表。
 *   node scripts/views.mjs
 * 输出 D:/缠毛线/_frames/house_views.png
 *
 * 验什么：houseviews.html 里把 7 个模型按 group 1–4 分组渲染四视图（正/侧/背/斜），
 *   一页对照，检查比例、朝向、贴图在背面的接缝。
 * 怎么跑：node scripts/views.mjs，脚本自己 spawn `npm run dev` 等 5199 端口，
 *   跑完 finally 里 kill；不依赖事先起 server。
 * 断言什么：页面报错或 150×300ms 内未 __views_done 就 throw（四视图渲染超时）。
 * 依赖：本机 npm/vite、./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/views-1…4.png（截 #stage 元素，不是整页）。
 */
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const PORT = 5199
const ROOT = `${import.meta.dirname}/..`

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
    // 每组单开一页（?group=N），避免上一组的相机/光照影响；
    // 每页轮询 __views_done 最多 150×300ms≈45s，err 则直接抛，done 才截图。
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
