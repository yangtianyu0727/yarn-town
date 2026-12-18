/**
 * 启动诊断：白屏 / 报错时第一站先跑它。
 *
 * 验什么：打开 http://localhost:5199/ 后，#app 是否挂载、canvas 实际宽高与
 *   client 尺寸、body 文本前 300 字，以及控制台 error、pageerror、requestfailed 原文。
 * 怎么跑：node scripts/diag.mjs（需 vite dev 在 5199）
 * 断言什么：不做自动判定，靠人读：NO CANVAS / NO #app 就是挂载失败，
 *   [reqfail] 多半是资源 404，[pageerror] 直接是运行时报错栈首行。
 * 依赖：历史遗留脚本，硬编码 Edge 路径；这台机器 Edge headless 起不来，
 *   新脚本统一改用 ./chrome-path.mjs 的 BROWSER，本文件仅留作对照或换机排查。
 * 产物：D:/缠毛线/_frames/diag.png
 */
import puppeteer from 'puppeteer-core'

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const CHROME = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 800 })

page.on('console', (m) => console.log('[console.' + m.type() + ']', m.text()))
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
page.on('requestfailed', (r) => console.log('[reqfail]', r.url(), r.failure()?.errorText))

await page.goto('http://localhost:5199/', { waitUntil: 'networkidle2' })
await new Promise((r) => setTimeout(r, 3500))

const info = await page.evaluate(() => {
  const app = document.getElementById('app')
  const cv = document.querySelector('canvas')
  return {
    appHTML: app ? app.innerHTML.slice(0, 400) : 'NO #app',
    canvas: cv ? { w: cv.width, h: cv.height, cw: cv.clientWidth, ch: cv.clientHeight } : 'NO CANVAS',
    bodyText: document.body.innerText.slice(0, 300),
  }
})
console.log(JSON.stringify(info, null, 2))
await page.screenshot({ path: 'D:/缠毛线/_frames/diag.png' })
await browser.close()
