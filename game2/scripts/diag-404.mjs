/**
 * 抓一下单文件版里那三条 ERR_FILE_NOT_FOUND 到底是谁。
 *   node scripts/diag-404.mjs
 */
import puppeteer from 'puppeteer-core'

const EXE =
  'C:/Users/Lenovo/AppData/Local/Temp/pptr-browsers/chromium/win64-1726590/chrome-win/chrome.exe'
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
await page.setViewport({ width: 1280, height: 800 })

const fails = []
const reqs = []
page.on('requestfailed', (r) =>
  fails.push(`${r.failure()?.errorText}  ${r.resourceType()}  ${r.url().slice(0, 160)}`),
)
page.on('request', (r) => reqs.push(`${r.resourceType()}  ${r.url().slice(0, 160)}`))
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 200))
})

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

await page.goto(URL, { waitUntil: 'load' })
await wait(2500)

console.log('--- 总共发出请求 ---')
console.log(reqs.length ? reqs.join('\n') : 'none')
console.log('--- requestfailed ---')
console.log(fails.length ? fails.join('\n') : 'none')

await browser.close()
