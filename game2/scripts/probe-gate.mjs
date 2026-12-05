import puppeteer from 'puppeteer-core'
const EXE = 'C:/Users/Lenovo/AppData/Local/Temp/pptr-browsers/chromium/win64-1726590/chrome-win/chrome.exe'
const browser = await puppeteer.launch({ executablePath: EXE, headless: true,
  args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--in-process-gpu'] })
const page = await browser.newPage()
await page.setViewport({ width: 1240, height: 700 })
page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0,300)))
page.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0,300)) })
await page.goto('http://localhost:5199/gateprobe.html', { waitUntil: 'domcontentloaded' })
for (let i = 0; i < 150; i++) {
  const st = await page.evaluate(() => ({ done: window.__probe_done === true, err: window.__probe_error ?? null }))
  if (st.err) { console.log('ERR', st.err); break }
  if (st.done) break
  await new Promise(r => setTimeout(r, 300))
}
const probe = await page.evaluate(() => window.__probe)
console.log(JSON.stringify(probe, null, 1))
const el = await page.$('#stage')
await el.screenshot({ path: 'D:/缠毛线/_frames/gate-new-faces.png' })
await browser.close()
