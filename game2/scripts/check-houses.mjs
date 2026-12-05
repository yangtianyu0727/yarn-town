/**
 * 检查六栋房是否都加载成功（有没有掉到 fallbackHouse）。
 *   node scripts/check-houses.mjs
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
await page.setViewport({ width: 900, height: 600 })
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') console.log(`[${m.type()}]`, m.text().slice(0, 300))
})
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 300)))

await page.goto(URL, { waitUntil: 'load' })

// 5 MB 的单文件解析要时间，等场景里真的出现 house-* 再查
await page
  .waitForFunction(() => {
    const s = window.__town?.scene
    if (!s) return false
    let n = 0
    s.traverse((o) => {
      if (o.name && o.name.startsWith('house-')) n += 1
    })
    return n >= 6
  }, { timeout: 30000 })
  .catch(() => console.log('!! 等不到六栋房'))

const info = await page.evaluate(() => {
  const out = []
  window.__town.scene.traverse((o) => {
    if (o.name && o.name.startsWith('house-')) {
      out.push({
        name: o.name,
        fallback: o.name.includes('fallback'),
        meshes: (() => {
          let n = 0
          o.traverse((c) => {
            if (c.isMesh) n += 1
          })
          return n
        })(),
      })
    }
  })
  return out
})
console.log(JSON.stringify(info, null, 1))

await browser.close()
