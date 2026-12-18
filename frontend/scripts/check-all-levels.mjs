/**
 * 十关全量巡检
 *
 *   node scripts/check-all-levels.mjs [起始关] [结束关]
 *
 * 每关都查四件事，任何一条不对就是「漏了」：
 *   1. 缠绕量守恒 —— 球堆所有 data-left 之和必须正好等于图案格数
 *      （对不上就是某色没发出球，收尾会剩方块或剩球）
 *   2. 图例色数 == 图案实际用到的颜色数（颜色表漏了就会缺图例）
 *   3. 球堆覆盖了图案里的每一种颜色（colorTotals 开桶漏色会直接没球可点）
 *   4. 候补槽剩 2 格时挂上 danger（真点「列底无同色」的球，不注水），且不误判负
 *
 * 怎么跑：node scripts/check-all-levels.mjs [起始关] [结束关]，默认 1→10；
 *   file 协议直开根目录 毛线小镇.html?debug，不需要 vite dev。
 * 断言什么：四项任一不满足就记 problem：缠绕量≠格数、图例≠用色数、缺球/多球、
 *   点 18 颗仍没到剩 2 格、danger 挂了但文字/动画没跟上、填到剩 2 格时误判负、控制台报错。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：game2/.tmp/scan-lv<关>.png（仅该关有问题时截），其余看终端逐关一行。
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

/**
 * 等槽真正稳定再决策。
 * 球从球堆滑进槽要 220ms，落地还要再吸方块 —— 固定 740ms 常不够，
 * 上一颗还在飞就点下一颗，两颗会几乎同时落进槽，脚本就错过了「只剩 2 格」
 * 那个瞬间（表现为从剩 3 格一步跳到 0 格、直接判负）。
 */
async function waitStable() {
  let prev = ''
  for (let i = 0; i < 16; i++) {
    const now = await page.evaluate(() =>
      [
        document.querySelectorAll('.slot.filled').length,
        document.querySelectorAll('.yarn.small.receiving').length,
        document.querySelectorAll('.artCell.flying').length,
        document.querySelector('.trayHint')?.textContent?.trim() ?? '',
      ].join('|'),
    )
    if (now === prev) return
    prev = now
    await new Promise((r) => setTimeout(r, 200))
  }
}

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

  const base = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.art .artCell:not(.flying)')]
    const cellColors = new Set(cells.map((c) => Number(c.dataset.color)))
    const balls = [...document.querySelectorAll('.ball')]
    const ballColors = new Set(balls.map((b) => Number(b.dataset.color)))
    const sumLeft = balls.reduce((n, b) => n + Number(b.dataset.left ?? 0), 0)
    return {
      name: document.querySelector('.lv')?.textContent?.trim() ?? '',
      cells: cells.length,
      cellColors: [...cellColors].sort((a, b) => a - b),
      legend: document.querySelectorAll('.legendItem').length,
      balls: balls.length,
      ballColors: [...ballColors].sort((a, b) => a - b),
      sumLeft,
    }
  })

  const missingBall = base.cellColors.filter((c) => !base.ballColors.includes(c))
  const extraBall = base.ballColors.filter((c) => !base.cellColors.includes(c))

  // 点列底没有同色的球，把槽填到剩 2 格
  let clicks = 0
  let reached = false
  for (let i = 0; i < 18; i++) {
    const stop = await page.evaluate(
      () => !!document.querySelector('.modalMask') || !!document.querySelector('.tray.danger'),
    )
    if (stop) break
    const box = await page.evaluate(() => {
      // 每色露在列底的总块数：0 块的点下去直接进槽；1–2 块的点下去只吸走
      // 一部分、余量会留在槽里等 —— 两条都是「填槽」的路子，优先挑露得少的
      const bottoms = new Map()
      for (const c of document.querySelectorAll('.art .artCell:not(.flying)')) {
        const col = Number(c.dataset.col)
        const row = Number(c.dataset.row)
        const cur = bottoms.get(col)
        if (!cur || row > cur.row) bottoms.set(col, Number(c.dataset.color))
      }
      const exposed = new Map()
      for (const color of bottoms.values()) exposed.set(color, (exposed.get(color) ?? 0) + 1)
      const ranked = [...document.querySelectorAll('.ball.top')]
        .map((el) => ({ el, n: exposed.get(Number(el.dataset.color)) ?? 0 }))
        .filter((x) => x.n <= 2)
        .sort((a, b) => a.n - b.n)
      if (!ranked.length) return null
      const r = ranked[0].el.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })
    if (!box) break
    await page.mouse.click(box.x, box.y)
    clicks++
    await waitStable()
  }

  const warn = await page.evaluate(() => {
    const tray = document.querySelector('.tray')
    const empty = tray?.querySelector('.slot:not(.filled)')
    return {
      danger: tray?.classList.contains('danger') ?? false,
      hint: document.querySelector('.trayHint')?.textContent?.trim() ?? '',
      warnText: document.querySelector('.trayHint')?.classList.contains('warn') ?? false,
      anim: empty ? getComputedStyle(empty).animationName : '',
      lose: !!document.querySelector('.modalMask'),
      peak: 7 - Number((document.querySelector('.trayHint')?.textContent ?? '').replace(/\D/g, '') || 7),
    }
  })
  reached = warn.danger

  const problems = []
  if (base.sumLeft !== base.cells) problems.push(`缠绕量 ${base.sumLeft} ≠ 格子 ${base.cells}`)
  if (base.legend !== base.cellColors.length) problems.push(`图例 ${base.legend} ≠ 用色 ${base.cellColors.length}`)
  if (missingBall.length) problems.push(`这些颜色没球：${missingBall.join(',')}`)
  if (extraBall.length) problems.push(`球颜色图案里没有：${extraBall.join(',')}`)
  if (!reached) problems.push(`点了 ${clicks} 颗仍没到剩 2 格`)
  if (reached && (!warn.warnText || !warn.anim.includes('slotWarn'))) problems.push('danger 挂了但文字/动画没跟上')
  if (warn.lose) problems.push('填到剩 2 格时误判负')
  if (errors.length) problems.push('控制台报错：' + errors[0])

  rows.push({ lv, name: base.name, cells: base.cells, balls: base.balls, colors: base.cellColors.length, clicks, warn: warn.hint, problems })

  if (problems.length) {
    await page.screenshot({ path: `${OUT}/scan-lv${lv}.png` })
  }
  console.log(
    `第 ${lv} 关 ${base.name} | 格 ${base.cells} 缠绕量 ${base.sumLeft} 球 ${base.balls} 色 ${base.cellColors.length} 图例 ${base.legend} | 点 ${clicks} 颗 → ${warn.hint} | ${problems.length ? '✗ ' + problems.join('；') : '✓'}`,
  )
}

const bad = rows.filter((r) => r.problems.length)
console.log(`\n${rows.length} 关扫完：${rows.length - bad.length} 正常，${bad.length} 有问题`)
await browser.close()
