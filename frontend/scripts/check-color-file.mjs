/**
 * 单文件版的关卡巡检：多色图案 + 吸块飞进线球
 *
 *   node scripts/check-color-file.mjs [关卡号]
 *
 * 开的是双击那个 D:/缠毛线/毛线小镇.html。走的是真存档（localStorage），
 * 塞一份「指定关卡 + 有钱」的档，进关卡点一颗球，看：
 *   · 图案是不是 10 色里的新颜色、球堆有没有跟着变；
 *   · 飞行方块带没带 --dx/--dy，光圈出没出。
 *
 * 怎么跑：node scripts/check-color-file.mjs [关卡号] [play]
 *   例：node scripts/check-color-file.mjs 1         第 1 关，只看画面与一次点击
 *       node scripts/check-color-file.mjs 1 play    第 1 关，接着自动通关并看结算
 * 断言什么：ok = 图案色数 ≥ 4 && 点击后有飞行块 && 落地后飞行块归 0；不满足打 ✗。
 *   自动通关段只打印步数与结算弹窗（星级/收益/剩余），不做断言。
 * 依赖：根目录那份单文件 毛线小镇.html（file:// + ?debug）；浏览器取 ./chrome-path.mjs。
 * 产物：game2/.tmp/file-lv-<关>.png、file-fly-<关>.png、file-after-<关>.png，
 *   带 play 时另有 file-play-<关>.png。
 */
import puppeteer from 'puppeteer-core'
import { mkdir } from 'node:fs/promises'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const URL = 'file:///D:/%E7%BC%A0%E6%AF%9B%E7%BA%BF/%E6%AF%9B%E7%BA%BF%E5%B0%8F%E9%95%87.html?debug'
const LEVEL = Number(process.argv[2] ?? 10)
const OUT = `${import.meta.dirname}/../.tmp`

await mkdir(OUT, { recursive: true })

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
await page.setViewport({ width: 900, height: 780, deviceScaleFactor: 2 })
const issues = []
page.on('pageerror', (e) => issues.push('[pageerror] ' + e.message))
page.on('console', (m) => {
  if (m.type() === 'error') issues.push('[console] ' + m.text().slice(0, 200))
})

await page.goto(URL, { waitUntil: 'domcontentloaded' })
await page.evaluate((lv) => {
  localStorage.setItem(
    'yarn-town-save-v1',
    JSON.stringify({ gems: 999, built: {}, level: lv, best: {} }),
  )
}, LEVEL)
await page.reload({ waitUntil: 'networkidle2' })
await page.waitForSelector('.levelBtn', { timeout: 20000 })
await page.click('.levelBtn')
await page.waitForSelector('.art .artCell', { timeout: 10000 })
await new Promise((r) => setTimeout(r, 600))

const info = await page.evaluate(() => {
  const cells = [...document.querySelectorAll('.art .artCell')]
  const bg = new Set(cells.map((c) => c.querySelector('.chip')?.style.backgroundImage ?? ''))
  const balls = [...document.querySelectorAll('.ball')].map((b) => b.dataset.color)
  return {
    lvl: document.querySelector('.lv')?.textContent?.trim(),
    cells: cells.length,
    distinct: bg.size,
    legend: document.querySelectorAll('.legendItem').length,
    ballColors: new Set(balls).size,
    balls: balls.length,
  }
})
console.log('关卡：', JSON.stringify(info))
await page.screenshot({ path: `${OUT}/file-lv-${LEVEL}.png` })

// 不能闭眼点第一颗：那颗球的颜色可能根本没露在列底，点了不会吸。
// 先算出「每列最底下那块」都是什么色，再挑一颗颜色对得上的球
const box = await page.evaluate(() => {
  const bottoms = new Map()
  for (const c of document.querySelectorAll('.art .artCell:not(.flying)')) {
    const col = Number(c.dataset.col)
    const row = Number(c.dataset.row)
    const cur = bottoms.get(col)
    if (!cur || row > cur.row) bottoms.set(col, Number(c.dataset.color))
  }
  const live = new Set(bottoms.values())
  const tops = [...document.querySelectorAll('.ball.top')]
  const b = tops.find((el) => live.has(Number(el.dataset.color))) ?? tops[0]
  const r = b.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
})
await page.mouse.click(box.x, box.y)
/**
 * 点下去之后不能固定等一个时刻再采样。
 *
 * 球要先滑进候补槽（220ms）方块才起飞，整段飞行 440ms；而无头环境主线程
 * 被 3D 渲染占着，`page.mouse.click` 返回时可能已经过去大半 —— 固定等 330ms
 * 会刚好落在飞行之后，读成「没有飞行块」，误报「特效没生效」。
 * 改成轮询等它出现：出现即取那一帧，最多等 1.6s。
 */
let mid = { flying: 0, dx: [] }
for (let i = 0; i < 32; i++) {
  mid = await page.evaluate(() => ({
    flying: document.querySelectorAll('.artCell.flying').length,
    dx: [...document.querySelectorAll('.artCell.flying')].map((f) =>
      f.style.getPropertyValue('--dx'),
    ),
  }))
  if (mid.flying > 0) break
  await new Promise((r) => setTimeout(r, 50))
}
await page.screenshot({ path: `${OUT}/file-fly-${LEVEL}.png` })
await new Promise((r) => setTimeout(r, 1200))
const end = await page.evaluate(() => ({
  flying: document.querySelectorAll('.artCell.flying').length,
  cells: document.querySelectorAll('.art .artCell').length,
}))
console.log('点击后：', JSON.stringify(mid), '→ 落地后：', JSON.stringify(end))
await page.screenshot({ path: `${OUT}/file-after-${LEVEL}.png` })

// v3.1 起最素的一关也有 5 色，低关卡不再放宽
const ok = info.distinct >= 4 && mid.flying > 0 && end.flying === 0
console.log(ok ? '\n✓ 多色图案与吸块特效都正常' : '\n✗ 有问题，看上面的数字')

/* ------------------------------------------------- 自动通关（验证结算） */

if (process.argv[3] === 'play') {
  let moved = 0
  for (let i = 0; i < 900; i++) {
    const done = await page.evaluate(() => !!document.querySelector('.modalMask'))
    if (done) break

    // 和 sim2 的 smart 策略一模一样：只在「点了确实能吸」的球里挑，
    // 并且挑那种列底露得最多的颜色 —— 一次能缠满 3 块，槽里就不会越堆越多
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
        usable.sort(
          (a, b) => tally.get(Number(b.dataset.color)) - tally.get(Number(a.dataset.color)),
        )
        target = usable[0]
      } else {
        target = tops[0] ?? null
      }
      if (!target) return false
      target.click()
      return true
    }, )

    if (!clicked) break
    moved++
    // 点击后球要先滑进槽（220ms）才开始吸，脚本得等它吸完再决策，
    // 否则读到的是旧图案，会连点同一个颜色、把球白白塞进槽里
    await new Promise((r) => setTimeout(r, 320))
  }

  await new Promise((r) => setTimeout(r, 1600))
  const fin = await page.evaluate(() => {
    const modal = document.querySelector('.modalMask')
    return {
      modal: modal?.className ?? null,
      h2: document.querySelector('.modal h2')?.textContent?.trim() ?? null,
      stars: document.querySelectorAll('.stars .lit').length,
      gain: document.querySelector('.gain')?.textContent?.trim() ?? null,
      left: document.querySelector('.footnote')?.textContent?.trim() ?? null,
    }
  })
  console.log(`自动点了 ${moved} 步 →`, JSON.stringify(fin))
  await page.screenshot({ path: `${OUT}/file-play-${LEVEL}.png` })
}
if (issues.length) console.log('报错：\n' + issues.join('\n'))
else console.log('控制台无报错')
await browser.close()
