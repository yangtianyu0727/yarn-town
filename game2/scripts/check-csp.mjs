/**
 * 模拟「预览面板的 CSP 拦掉 fetch(data:)」：
 * 把 fetch / XHR 对 data: 的请求全部 reject，再看镇子里有没有房子。
 */
import puppeteer from 'puppeteer-core'
const EXE = 'C:/Users/Lenovo/AppData/Local/Temp/pptr-browsers/chromium/win64-1726590/chrome-win/chrome.exe'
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
