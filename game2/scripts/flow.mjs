import puppeteer from 'puppeteer-core'
const EXE = 'C:/Users/Lenovo/AppData/Local/Temp/pptr-browsers/chromium/win64-1726590/chrome-win/chrome.exe'
const browser = await puppeteer.launch({ executablePath: EXE, headless: 'new', args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--in-process-gpu','--window-size=1280,800'] })
const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 800 })
const logs = []
page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()) })
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message))
await page.goto('http://localhost:5199/', { waitUntil: 'domcontentloaded' })
const wait = (ms) => new Promise(r => setTimeout(r, ms))
const press = async (k) => {
  await page.evaluate((kk) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: kk }))
    window.dispatchEvent(new KeyboardEvent('keyup', { key: kk }))
  }, k)
}
const hold = async (k, ms) => {
  await page.evaluate((kk) => window.dispatchEvent(new KeyboardEvent('keydown', { key: kk })), k)
  await wait(ms)
  await page.evaluate((kk) => window.dispatchEvent(new KeyboardEvent('keyup', { key: kk })), k)
}
const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.trim().replace(/\s+/g, ' ') ?? '', sel)

await wait(3000)
console.log('开局目标:', await text('.goal'))

// 一小步一小步往前走，直到脚下出现「按 E」提示
for (let i = 0; i < 44; i++) {
  await hold('w', 420)
  const near = await text('.eHint')
  if (near) { console.log(`走了 ${i + 1} 步，${near}`); break }
}
await press('e')
await wait(4200)
console.log('上帝视角卡片:', await text('.card'))
const box = await page.evaluate(() => {
  const b = document.querySelector('.card .buy')
  if (!b) return null
  const r = b.getBoundingClientRect()
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, dis: b.disabled, txt: b.textContent.trim() }
})
console.log('建造按钮:', JSON.stringify(box))
if (box && !box.dis) {
  await page.mouse.move(box.x, box.y)
  await page.mouse.down()
  await wait(60)
  await page.mouse.up()
}
await wait(1800)
await page.screenshot({ path: 'D:/缠毛线/_frames/flow_built.png' })
console.log('宝石:', await text('.gems .num'))
await press('Escape')
await wait(3200)
await page.screenshot({ path: 'D:/缠毛线/_frames/flow_back.png' })
console.log('买完目标:', await text('.goal'))
console.log('错误:', logs.length ? logs.join(' | ') : 'none')
await browser.close()
