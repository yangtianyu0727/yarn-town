import puppeteer from 'puppeteer-core'

const EXE = 'C:/Users/Lenovo/AppData/Local/Temp/pptr-browsers/chromium/win64-1726590/chrome-win/chrome.exe'
const URL = 'http://localhost:5199/'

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
await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 })
const logs = []
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`)
})
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))

const shot = async (name) => {
  await page.screenshot({ path: `D:/缠毛线/_frames/shot_${name}.png` })
  console.log('shot', name)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const key = async (k) => {
  await page.evaluate((kk) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: kk, bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keyup', { key: kk, bubbles: true }))
  }, k)
}

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 })
await wait(2500)
await shot('1_town')

// E 进入上帝视角
await key('e')
await wait(1700)
await shot('3_god')

// 直接点入口区中间那块地（按页面实际分辨率换算，不是截图分辨率）
let picked = false
const candidates = [
  [676, 528],
  [676, 505],
  [405, 535],
  [932, 535],
  [640, 560],
]
for (const [x, y] of candidates) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.up()
  const state = await page.evaluate(() => {
    const b = document.querySelector('.card .buy')
    if (!b) return 'none'
    return b.hasAttribute('disabled') ? 'locked' : 'ok'
  })
  console.log('click', x, y, '->', state)
  if (state === 'ok') {
    picked = true
    break
  }
}
console.log('picked a plot:', picked)
if (picked) await shot('4_selected')

await page.evaluate(() => {
  const b = document.querySelector('.card .buy')
  if (b) b.click()
})
await wait(1500)
await shot('5_built')

// 回地面
await key('Escape')
await wait(1600)
await shot('6_back')

// 关卡
await key('Tab')
await wait(1200)
await shot('7_level')

console.log('--- issues ---')
console.log(logs.length ? logs.join('\n') : 'none')
await browser.close()
