/**
 * 十关「打完收尾」巡检
 *
 *   node scripts/check-finish-all.mjs [起始关] [结束关]
 *
 * 用和 sim2 / check-color-file 一致的 smart 策略逐关打通，重点看收尾干不干净：
 *   · 图案格数必须归 0、球堆必须清空、候补槽必须是空的（不能剩「没用上的球」）
 *   · 星星数与 modal 报的峰值是否对得上（peak ≤ max(2,colors-2) 才该三星）
 *   · 顺带记录真实打法的候补槽峰值 —— 判断「剩 2 格才告警」够不够早
 *
 * 怎么跑：node scripts/check-finish-all.mjs [起始关] [结束关]，默认 1→10；
 *   file 协议直开根目录 毛线小镇.html?debug，不需要 vite dev。
 * 断言什么：每个问题单独判：未打通、（图案/球堆/候补槽）有残留、
 *   峰值 ≤ max(2, colors-2) 却没给三星、峰值超门槛却给三星、控制台报错。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：game2/.tmp/finish-lv<关>.png（只在该关有问题时截），其余看终端表格。
 */
import puppeteer from 'puppeteer-core'
import { mkdir } from 'node:fs/promises'
import { BROWSER } from './chrome-path.mjs'

const URL = 'file:///D:/%E7%BC%A0%E6%AF%9B%E7%BA%BF/%E6%AF%9B%E7%BA%BF%E5%B0%8F%E9%95%87.html?debug'
const OUT = `${import.meta.dirname}/../.tmp`
const FROM = Number(process.argv[2] ?? 1)
const TO = Number(process.argv[3] ?? 10)

await mkdir(OUT, { recursive: true })

const browser = await puppeteer.launch({
  executablePath: BROWSER,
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
await page.setViewport({ width: 900, height: 780, deviceScaleFactor: 2 })
let errors = []
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message))
page.on('console', (m) => m.type() === 'error' && errors.push('[console] ' + m.text().slice(0, 140)))

const rows = []

for (let lv = FROM; lv <= TO; lv++) {
  errors = []
  await page.goto(URL, { waitUntil: 'domcontentloaded' })
  await page.evaluate((l) => {
    localStorage.setItem('yarn-town-save-v1', JSON.stringify({ gems: 999, built: {}, level: l, best: {} }))
  }, lv)
  await page.reload({ waitUntil: 'networkidle2' })
  await page.waitForSelector('.levelBtn', { timeout: 20000 })
  await page.click('.levelBtn')
  await page.waitForSelector('.art .artCell', { timeout: 10000 })
  await new Promise((r) => setTimeout(r, 600))

  const meta = await page.evaluate(() => ({
    name: document.querySelector('.lv')?.textContent?.trim() ?? '',
    colors: new Set([...document.querySelectorAll('.art .artCell')].map((c) => Number(c.dataset.color))).size,
  }))

  // 和 sim2 的 smart 一致：只在「点了确实能吸」的球里挑，且挑列底露得最多的颜色
  // 每步只等 320ms 就再读一次（球滑槽 220ms + 一点余量）；这里靠 320ms 固定等，
  // 峰值容易漏采，所以最终以结算弹窗里的「最多时只有 N 颗」为准。
  let steps = 0
  let peak = 0
  for (let i = 0; i < 900; i++) {
    const shot = await page.evaluate(() => {
      const modal = !!document.querySelector('.modalMask')
      const left = Number((document.querySelector('.trayHint')?.textContent ?? '').replace(/\D/g, '') || 7)
      return { modal, waiting: Math.max(0, 7 - left) }
    })
    if (shot.modal) break
    peak = Math.max(peak, shot.waiting)

    const clicked = await page.evaluate(() => {
      const bottoms = new Map()
      for (const c of document.querySelectorAll('.art .artCell:not(.flying)')) {
        const col = Number(c.dataset.col)
        const row = Number(c.dataset.row)
        const cur = bottoms.get(col)
        if (!cur || row > cur.row) bottoms.set(col, { row, color: Number(c.dataset.color) })
      }
      const tally = new Map()
      for (const { color } of bottoms.values()) tally.set(color, (tally.get(color) ?? 0) + 1)
      const tops = [...document.querySelectorAll('.ball.top')]
      const usable = tops.filter((b) => tally.has(Number(b.dataset.color)))
      let target = null
      if (usable.length) {
        usable.sort((a, b) => tally.get(Number(b.dataset.color)) - tally.get(Number(a.dataset.color)))
        target = usable[0]
      } else target = tops[0] ?? null
      if (!target) return false
      target.click()
      return true
    })
    if (!clicked) break
    steps++
    await new Promise((r) => setTimeout(r, 320))
  }

  await new Promise((r) => setTimeout(r, 1700))
  const fin = await page.evaluate(() => {
    const modal = document.querySelector('.modalMask')
    return {
      won: modal?.className?.includes('win') ?? false,
      modal: modal?.className ?? null,
      h2: document.querySelector('.modal h2')?.textContent?.trim() ?? null,
      stars: document.querySelectorAll('.stars .lit').length,
      gain: document.querySelector('.gain')?.textContent?.trim() ?? null,
      cellsLeft: document.querySelectorAll('.art .artCell').length,
      ballsLeft: document.querySelectorAll('.board .ball').length,
      trayLeft: document.querySelectorAll('.slot.filled').length,
      note:
        document.querySelector('.modal .sub')?.textContent?.replace(/\s+/g, ' ').trim() ??
        document.querySelector('.footnote')?.textContent?.replace(/\s+/g, ' ').trim() ??
        null,
      starsHtml: document.querySelector('.stars')?.outerHTML ?? null,
      subRaw: document.querySelector('.modal .sub')?.textContent ?? null,
    }
  })

  // 游戏自己报的峰值（modal 脚注「最多时只有 N 颗球…」），比脚本采样准：
  // 采样只在每次点击前取一次，球飞进槽那 320ms 里的瞬时峰值会漏掉
  const gamePeak = Number((fin.note?.match(/最多时只有\s*(\d+)/)?.[1] ?? NaN))
  const shownPeak = Number.isFinite(gamePeak) ? gamePeak : peak
  const limit3 = Math.max(2, meta.colors - 2)
  const problems = []
  if (fin.cellsLeft || fin.ballsLeft || fin.trayLeft) problems.push('没打通')
  if (fin.cellsLeft) problems.push(`图案还剩 ${fin.cellsLeft} 块`)
  if (fin.ballsLeft) problems.push(`球堆还剩 ${fin.ballsLeft} 颗`)
  if (fin.trayLeft) problems.push(`候补槽还剩 ${fin.trayLeft} 颗`)
  if (fin.stars !== 3 && shownPeak <= limit3) problems.push(`峰值 ${shownPeak} ≤ ${limit3} 应该三星，实际 ${fin.stars} 星`)
  if (fin.stars === 3 && shownPeak > limit3) problems.push(`峰值 ${shownPeak} > ${limit3} 却给了三星`)
  if (errors.length) problems.push('控制台报错：' + errors[0])

  rows.push({ lv, ...meta, steps, peak, shownPeak, ...fin, problems })
  if (problems.length) {
    await page.screenshot({ path: `${OUT}/finish-lv${lv}.png` })
    console.log('  脚注原文：', fin.note)
    console.log('  星星：', fin.starsHtml, '| 标题：', fin.h2raw)
  }
  console.log(
    `第 ${lv} 关 ${meta.name} | ${meta.colors} 色 步 ${steps} 峰值 ${shownPeak}（采样 ${peak}） | ${fin.stars} 星 剩格 ${fin.cellsLeft} 剩球 ${fin.ballsLeft} 槽 ${fin.trayLeft} | ${problems.length ? '✗ ' + problems.join('；') : '✓'}`,
  )
}

const bad = rows.filter((r) => r.problems.length)
console.log(`\n${rows.length} 关打完：${rows.length - bad.length} 干净，${bad.length} 有残留`)
console.log('游戏报的峰值：', rows.map((r) => `${r.lv}:${r.shownPeak}（3星门槛${Math.max(2, r.colors - 2)}）`).join('  '))
await browser.close()
