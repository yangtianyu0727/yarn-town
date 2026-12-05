/**
 * 早期自动通关脚本（按图例实时状态点球，全流程截图）。
 *
 * 跑法：先 `npm run dev`（vite 只监听 [::1]，地址写死 http://localhost:5199），
 *       再 `node scripts/auto2.mjs`。
 * 验什么：循环「读一次状态 → 点一个堆顶颜色在 live 图例里的球」，直到图案拆空
 *       或结算框出现；每步打印块数、槽数、缠绕量，结束时看「剩格 / 剩球 / 槽」。
 * 判据：只认「图例亮着的颜色」，不看列底露了几块，所以会统计「空点」次数
 *       （点了却吸不到、球只能落进槽）。这是**旧版策略**，只用来复现肉眼可见的
 *       「点球原地消失」「收尾还剩球」这类问题；正式验收请用 check-all-levels /
 *       check-finish-all，它们带 waitStable 和真实峰值。
 * 产物：D:/缠毛线/_frames/shot_v1_start / v2_mid / v4_clear / v3_end.png
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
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
    '--user-data-dir=C:/Users/Lenovo/AppData/Local/Temp/pptr-lv',
  ],
})

const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 })
const logs = []
page.on('console', (m) => {
  if (m.type() === 'error') logs.push(`[${m.type()}] ${m.text()}`)
})
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const shot = async (name) => {
  await page.screenshot({ path: `D:/缠毛线/_frames/shot_${name}.png` })
  console.log('shot', name)
}

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 })
await wait(2600)

await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) =>
    (b.textContent ?? '').includes('缠毛线'),
  )
  if (btn) btn.click()
})
await wait(1400)

const readState = () =>
  page.evaluate(() => {
    // 读计算后的 backgroundColor：yarnStyle 里是「gradient, #hex」，
    // getAttribute 拿到的可能是 hex，backgroundColor 一定是 rgb() 好比对
    const rgb = (el) => (el ? getComputedStyle(el).backgroundColor : '')
    const live = [...document.querySelectorAll('.legendItem.live .dot')].map(rgb).filter(Boolean)
    const piles = [...document.querySelectorAll('.pile')].map((el, i) => {
      const top = el.querySelector('.ball.top')
      if (!top) return { i, color: null, count: 0 }
      const badge = el.querySelector('.badge')
      return { i, color: rgb(top), count: badge ? Number(badge.textContent?.trim()) : 1 }
    })
    const cells = [...document.querySelectorAll('.artCell')].map((el) => {
      const style = el.getAttribute('style') ?? ''
      return {
        row: Number(style.match(/--row:\s*(\d+)/)?.[1] ?? -1),
        col: Number(style.match(/--col:\s*(\d+)/)?.[1] ?? -1),
        flying: el.classList.contains('flying'),
      }
    })
    return {
      live,
      piles,
      blocks: cells.filter((c) => !c.flying).length,
      flying: cells.filter((c) => c.flying).length,
      topRows: cells.filter((c) => !c.flying).map((c) => `${c.col}:${c.row}`).join(','),
      tray: document.querySelectorAll('.slot.filled').length,
      balls: document.querySelectorAll('.ball').length,
      capacity: [...document.querySelectorAll('.ball')].reduce(
        (n, el) => n + Number(el.getAttribute('data-left') ?? 0),
        0,
      ),
      left: document.querySelector('.footnote')?.textContent?.trim() ?? '',
      modal: document.querySelector('.modal h2')?.textContent ?? null,
    }
  })

const clickPile = async (i) => {
  await page.evaluate((idx) => {
    const el = document.querySelectorAll('.pile')[idx]
    const top = el?.querySelector('.ball.top')
    if (top instanceof HTMLElement) top.click()
  }, i)
  await wait(240)
}

let state = await readState()
console.log('开局：', state.blocks, '块，', state.piles.filter((p) => p.color).length, '堆有球')
console.log('  能吸的颜色：', state.live.length, '种')
await shot('v1_start')

let steps = 0
let wasted = 0
let drops = 0
let prevRows = state.topRows

while (!state.modal && state.blocks > 0 && steps < 200) {
  // 策略核心：只点「堆顶颜色在 live 图例里」的球，能吸走就赚；
  // 找不到就退而求其次随便点（进候补槽，记一次空点）。上限 200 步防死循环。
  const live = new Set(state.live)
  let target = state.piles.find((p) => p.color && live.has(p.color))
  if (!target) {
    // 没有能吸的堆顶，随便点一个（会进候补槽）
    const tops = [...new Set(state.piles.filter((p) => p.color).map((p) => p.color))]
    console.log(`  step ${steps} 空点！live=[${state.live.join(' | ')}] tops=[${tops.join(' | ')}] tray=${state.tray}`)
    target = state.piles.find((p) => p.color)
    wasted++
  }
  if (!target) break

  await clickPile(target.i)
  steps++
  state = await readState()

  if (state.topRows !== prevRows) drops++
  prevRows = state.topRows

  if (steps === 20) await shot('v2_mid')
}

// 拆空的瞬间（结算面板还有 1.1s 才升起）先拍一张，看球堆是不是真的空了
await shot('v4_clear')
await wait(1400)
state = await readState()
await shot('v3_end')

console.log('步数:', steps, '| 空点:', wasted)
console.log('结束时图案:', state.blocks, '块 | 槽:', state.tray, '| 球堆剩:', state.balls, '颗 / 缠绕量', state.capacity)
console.log('图案位置变化次数:', drops)
console.log('模态框:', state.modal)

if (state.modal) {
  const detail = await page.evaluate(() => ({
    title: document.querySelector('.modal h2')?.textContent ?? '',
    sub: document.querySelector('.modal .sub')?.textContent ?? '',
    gain: document.querySelector('.modal .gain')?.textContent ?? '',
    stars: document.querySelectorAll('.stars .lit').length,
  }))
  console.log('result:', JSON.stringify(detail))
}

console.log('--- issues ---')
console.log(logs.length ? logs.join('\n') : 'none')
await browser.close()
