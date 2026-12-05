/**
 * 最早期的全流程试玩脚本（**已过时，不要拿它验收**）。
 *
 * 跑法：`npm run dev` 后 `node scripts/play.mjs`。
 *
 * 它跑的是 v1 时代的关卡 DOM：格子类名还叫 `.cell` / `.gone`，
 * 进关卡还是按 Tab 键；现在的关卡是 `.artCell` + 「缠毛线」按钮，
 * 所以这个脚本现在找不到格子、会直接空跑到底 —— 只留作历史参考。
 * 另外浏览器路径还硬编码着 Edge（这台机器 headless 起不来），
 * 真要再跑，先把 `EXE` 换成 `./chrome-path.mjs` 的 `BROWSER`。
 * 现役的自动通关见 auto2.mjs（旧策略）与 check-finish-all.mjs（正式）。
 */
import puppeteer from 'puppeteer-core'

const EXE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const URL = 'http://localhost:5199/'

const browser = await puppeteer.launch({
  executablePath: EXE,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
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

const shot = async (n) => {
  await page.screenshot({ path: `D:/缠毛线/_frames/shot_${n}.png` })
  console.log('shot', n)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

await page.goto(URL, { waitUntil: 'networkidle2', timeout: 30000 })
await page.evaluate(() => localStorage.clear())
await page.reload({ waitUntil: 'networkidle2' })
await wait(2200)

const gemsOf = () =>
  page.evaluate(() => {
    const el = document.querySelector('.gems .num')
    return el ? Number(el.textContent) : -1
  })

console.log('开局宝石', await gemsOf())

// 进关卡
await page.evaluate(() => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }))
})
await wait(900)

// 按颜色分组，一组 3 个地点
async function playBoard() {
  for (let round = 0; round < 20; round++) {
    const done = await page.evaluate(() => {
      const btn = document.querySelector('.modal .primary')
      return Boolean(btn)
    })
    if (done) break

    const target = await page.evaluate(() => {
      const cells = [...document.querySelectorAll('.cell')]
      const groups = {}
      for (const c of cells) {
        if (c.classList.contains('gone')) continue
        const k = c.dataset.color
        ;(groups[k] ||= []).push(c)
      }
      for (const k of Object.keys(groups)) {
        if (groups[k].length >= 3) return groups[k].slice(0, 3).map((x) => x.dataset.color)
      }
      return null
    })
    if (!target) break

    const boxes = await page.evaluate(() => {
      const cells = [...document.querySelectorAll('.cell')]
      const groups = {}
      for (const c of cells) {
        if (c.classList.contains('gone')) continue
        const k = c.dataset.color
        ;(groups[k] ||= []).push(c.getBoundingClientRect())
      }
      for (const k of Object.keys(groups)) {
        if (groups[k].length >= 3) {
          return groups[k].slice(0, 3).map((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }))
        }
      }
      return null
    })
    if (!boxes) break
    for (const b of boxes) {
      await page.mouse.click(b.x, b.y)
      await wait(60)
    }
    await wait(140)
  }
}

await playBoard()
await wait(700)
await shot('8_win')

const modal = await page.evaluate(() => {
  const m = document.querySelector('.modal')
  if (!m) return null
  const stars = m.querySelectorAll('.stars .lit').length
  return { text: m.innerText.replace(/\n+/g, ' | '), stars }
})
console.log('结算弹窗', modal)
console.log('结算后宝石', await gemsOf())

// 再来一关 → 应进入第 2 关
await page.evaluate(() => {
  const b = document.querySelector('.modal .primary')
  if (b) b.click()
})
await wait(600)
const lv = await page.evaluate(() => document.querySelector('.lv')?.textContent)
console.log('下一关标题', lv)

// 回小镇，看第一人称视角 + 上帝视角
await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.ghost')]
  const b = btns.find((x) => x.textContent.includes('回小镇'))
  if (b) b.click()
})
await wait(900)
await shot('9_town_after')

await page.evaluate(() => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' }))
})
await wait(1600)
await shot('10_god2')

console.log('--- issues ---')
console.log(logs.length ? logs.join('\n') : 'none')
await browser.close()
