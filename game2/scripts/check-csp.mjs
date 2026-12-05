/**
 * 模拟「预览面板的 CSP 拦掉 fetch(data:)」：
 * 把 fetch / XHR 对 data: 的请求全部 reject，再看镇子里有没有房子。
 *
 * 怎么跑：node scripts/check-csp.mjs，file 协议直开 game2/毛线小镇.html，
 *   无需 vite dev。
 * 断言什么：不自动判失败，打印 hasTown（window.__town 在不在）与
 *   canvas 个数；若整页白屏/报 SecurityError，说明还有资源走 data: URL，
 *   在 CSP 严格的宿主里会坏，需要改成内联或 blob。
 * 依赖：game2/毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/csp_before.png，控制台前 6 条错误随终端输出。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'
const EXE = BROWSER
const URL = 'file:///D:/%E7%BC%A0%E6%AF%9B%E7%BA%BF/game2/%E6%AF%9B%E7%BA%BF%E5%B0%8F%E9%95%87.html'
const browser = await puppeteer.launch({
  executablePath: EXE,
  headless: true,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--allow-file-access-from-files'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 800 })
const logs = []
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message))
page.on('console', (m) => {
  const t = m.type()
  if (t === 'error' || t === 'warning') logs.push(`[${t}] ${m.text()}`)
})
// 注入必须发生在页面脚本之前（evaluateOnNewDocument），否则贴图早就加载完了；
// 只拦 data: 前缀，其余请求透传给原生实现，避免误伤正常网络资源。
await page.evaluateOnNewDocument(() => {
  const of = window.fetch
  window.fetch = (input, init) => {
    const u = typeof input === 'string' ? input : input && input.url
    if (typeof u === 'string' && u.startsWith('data:')) {
      return Promise.reject(new TypeError('Refused to connect: data: blocked by CSP'))
    }
    return of(input, init)
  }
  const OX = window.XMLHttpRequest
  const open = OX.prototype.open
  OX.prototype.open = function (m, u, ...rest) {
    if (typeof u === 'string' && u.startsWith('data:')) {
      throw new DOMException('data: blocked by CSP', 'SecurityError')
    }
    return open.call(this, m, u, ...rest)
  }
})
await page.goto(URL, { waitUntil: 'load' })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
await wait(6000)
const info = await page.evaluate(() => {
  const t = window.__town
  return {
    hasTown: !!t,
    houses: document.querySelectorAll('canvas').length,
  }
})
console.log('页面:', JSON.stringify(info))
await page.screenshot({ path: 'D:/缠毛线/_frames/csp_before.png' })
console.log('--- console ---')
console.log(logs.slice(0, 6).join('\n') || 'none')
await browser.close()
