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
