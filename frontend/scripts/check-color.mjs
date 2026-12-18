/**
 * 关卡界面验收：多色图案 + 吸块飞进线球的特效
 *
 * 用法：node scripts/check-color.mjs [关卡号]
 * 关卡号决定看到哪幅图 —— 1 树(2色) … 6 狐狸(5色) 8 猫头鹰(6色) 10 热气球(7色)。
 *
 * 验的事：
 *   1. 图案上出现几种颜色、球堆里有没有新色的球；
 *   2. 点一颗球之后，飞行的方块数量 == 实际吸走的块数；
 *   3. 飞行中的方块带着 --dx/--dy（位移到球心），不是原地消失；
 *   4. 光圈出现在球的位置，且晚于点击（等方块飞到了才冒）。
 *
 * 怎么跑：先起 vite dev 到 5201（注意是 5201，不是常用的 5199），
 *   node scripts/check-color.mjs [关卡号] [FREEZE毫秒]
 *   例：node scripts/check-color.mjs 6     第 6 关（狐狸，5 色）
 *       node scripts/check-color.mjs 10 320  第 10 关并把飞行动画钉在 320ms
 * 断言什么：不自动判失败，打印「飞行方块数 / --dx --dy / --delay / 光圈数」逐帧数据，
 *   由人核对「飞行数 == 吸走块数」、dx/dy 非空、spark 晚于点击。
 * 依赖：vite dev 5201 的 /?debug；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：game2/.tmp/lv-<关>.png、fly-<关>-<帧>.png、lv-<关>-after.png。
 */
import puppeteer from 'puppeteer-core'
import { mkdir } from 'node:fs/promises'
import { BROWSER } from './chrome-path.mjs'

const CHROME = BROWSER
const URL = 'http://localhost:5201/?debug'
const LEVEL = Number(process.argv[2] ?? 10)
/** slow = 把飞行动画定格在某一时刻，方便截图（只看形状，不看节奏） */
const FREEZE = Number(process.argv[3] ?? NaN)
const OUT = `${import.meta.dirname}/../.tmp`

await mkdir(OUT, { recursive: true })

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox'],
})
const page = await browser.newPage()
await page.setViewport({ width: 900, height: 760, deviceScaleFactor: 2 })
const issues = []
page.on('console', (m) => {
  if (m.type() === 'error') issues.push(m.text().slice(0, 200))
})
page.on('pageerror', (e) => issues.push('pageerror: ' + e.message.slice(0, 200)))

// 直接把存档改成指定关卡，免得从第 1 关一路打上来
await page.goto(URL, { waitUntil: 'domcontentloaded' })
await page.evaluate((lv) => {
  localStorage.setItem(
    'yarn-town-save-v1',
    JSON.stringify({ gems: 999, built: {}, level: lv, best: {} }),
  )
}, LEVEL)
await page.reload({ waitUntil: 'networkidle2' })
await page.waitForSelector('.levelBtn', { timeout: 15000 })
await page.click('.levelBtn')
await page.waitForSelector('.art .artCell', { timeout: 10000 })
await new Promise((r) => setTimeout(r, 500))

const info = await page.evaluate(() => {
  const cells = [...document.querySelectorAll('.art .artCell')]
  const colors = new Set(cells.map((c) => c.querySelector('.chip')?.style.backgroundImage ?? ''))
  return {
    lvl: document.querySelector('.lv')?.textContent?.trim(),
    cells: cells.length,
    distinct: colors.size,
    legend: document.querySelectorAll('.legendItem').length,
    balls: document.querySelectorAll('.ball').length,
    artW: Math.round(document.querySelector('.art')?.getBoundingClientRect().width ?? 0),
  }
})
console.log('关卡界面：', JSON.stringify(info))
await page.screenshot({ path: `${OUT}/lv-${LEVEL}.png` })

// 挑一颗「点了能吸到东西」的球：优先列底露得最多的颜色
const pickInfo = await page.evaluate(() => {
  const bottomColors = {}
  document.querySelectorAll('.art .artCell:not(.flying)').forEach((c) => {
    // 直接读不出颜色名，交给下面按球试
  })
  const balls = [...document.querySelectorAll('.ball.top')]
  return { tops: balls.length }
})
console.log('可点的球：', pickInfo.tops)

const box = await page.evaluate(() => {
  const b = document.querySelector('.ball.top')
  const r = b.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
})

if (Number.isFinite(FREEZE)) {
  // 把飞行中的方块钉在动画的第 FREEZE 毫秒 —— 截图有几百毫秒延迟，
  // 不钉住根本截不到中间帧
  await page.addStyleTag({
    content: `.artCell.flying{animation-play-state:paused !important;animation-delay:-${FREEZE}ms !important}`,
  })
}
await page.mouse.click(box.x, box.y)

// 连拍几帧：刚起飞 / 飞到一半 / 快到球
// 点了球之后，球要先滑进候补槽（220ms），方块才开始飞 —— 采样点必须往后挪
// 第二个采样点只有 220ms 是故意的：正好落在方块刚起飞那一刻，能抓到 --delay 还没走完的状态。
const marks = Number.isFinite(FREEZE) ? [260] : [260, 220, 200]
const frames = []
for (const [i, wait] of marks.entries()) {
  await new Promise((r) => setTimeout(r, wait))
  const snap = await page.evaluate(() => {
    const fly = [...document.querySelectorAll('.artCell.flying')]
    const sparks = [...document.querySelectorAll('.spark')]
    return {
      flying: fly.length,
      dxdy: fly.map((f) => `${f.style.getPropertyValue('--dx')}/${f.style.getPropertyValue('--dy')}`),
      delay: fly.map((f) => f.style.getPropertyValue('--delay')),
      sparks: sparks.length,
      sparkAt: sparks.map((s) => `${s.style.left},${s.style.top}`),
    }
  })
  frames.push(snap)
  await page.screenshot({ path: `${OUT}/fly-${LEVEL}-${i}.png` })
  console.log(`第 ${i} 帧：`, JSON.stringify(snap))
}

await new Promise((r) => setTimeout(r, 1400))
const after = await page.evaluate(() => ({
  flying: document.querySelectorAll('.artCell.flying').length,
  sparks: document.querySelectorAll('.spark').length,
  cells: document.querySelectorAll('.art .artCell').length,
}))
console.log('落地后：', JSON.stringify(after))
await page.screenshot({ path: `${OUT}/lv-${LEVEL}-after.png` })

console.log(issues.length ? '\n控制台报错：\n' + issues.join('\n') : '\n控制台无报错')
await browser.close()
