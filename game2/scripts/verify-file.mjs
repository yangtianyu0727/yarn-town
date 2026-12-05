import puppeteer from 'puppeteer-core'

const EXE =
  'C:/Users/Lenovo/AppData/Local/Temp/pptr-browsers/chromium/win64-1726590/chrome-win/chrome.exe'
const URL = 'file:///D:/%E7%BC%A0%E6%AF%9B%E7%BA%BF/game2/%E6%AF%9B%E7%BA%BF%E5%B0%8F%E9%95%87.html'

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
const logs = []
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))
page.on('console', (m) => {
  if (m.type() === 'error') logs.push(`[console.error] ${m.text()}`)
})

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

await page.goto(URL, { waitUntil: 'load' })
await wait(3500)

await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) =>
    (b.textContent ?? '').includes('缠毛线'),
  )
  btn?.click()
})
await wait(1400)

const start = await page.evaluate(() => ({
  canvas: Boolean(document.querySelector('canvas')),
  piles: document.querySelectorAll('.pile').length,
  blocks: document.querySelectorAll('.artCell:not(.dying)').length,
  pct: document.querySelector('.pct')?.textContent ?? '',
  footnote: document.querySelector('.footnote')?.textContent ?? '',
}))
console.log('开局:', JSON.stringify(start))

// 连点前 8 堆各一次，确认球进槽、三连会把图案拆掉
for (let i = 0; i < 8; i++) {
  await page.evaluate((n) => {
    const pile = document.querySelectorAll('.pile')[n]
    const top = pile?.querySelector('.ball.top')
    if (top instanceof HTMLElement) top.click()
  }, i)
  await wait(220)
}

const after = await page.evaluate(() => ({
  tray: document.querySelectorAll('.slot.filled').length,
  blocks: document.querySelectorAll('.artCell:not(.dying)').length,
  pct: document.querySelector('.pct')?.textContent ?? '',
}))
console.log('点 8 次后:', JSON.stringify(after))

await page.screenshot({ path: 'D:/缠毛线/_frames/single_file.png' })
console.log('--- issues ---')
console.log(logs.length ? logs.join('\n') : 'none')
await browser.close()
