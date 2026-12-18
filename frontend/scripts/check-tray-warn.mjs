/**
 * 候补槽「快满了」告警的验收：只剩 ≤2 格时，空格子要开始呼吸
 *
 *   node scripts/check-tray-warn.mjs
 *
 * 走真链路，不注水：反复点「列底一颗同色都没有」的球 —— 这种球必然吸不动、
 * 直接落进候补槽等，一路把槽填到剩 2 格，看 .tray 有没有挂上 danger。
 * 只看视觉；判负门槛仍是 7 格塞满，星级也没变。
 *
 * 验什么：点时点满过程中 .tray.danger、.trayHint.warn 出现，
 *   空格子的 animationName 含 slotWarn，且没有弹结算（.modalMask）——即告警不改变判负。
 * 怎么跑：node scripts/check-tray-warn.mjs，file 协议直开根目录 毛线小镇.html?debug。
 * 断言什么：ok = danger && warn && anim 含 slotWarn && 未结算 && 无 console 错误；
 *   打印 ✓/✗，失败时附错误清单。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：.tmp/tray-warn-before.png、.tmp/tray-warn-after.png（只截 .trayWrap）。
 */
import puppeteer from 'puppeteer-core'
import { mkdir } from 'node:fs/promises'
import { BROWSER } from './chrome-path.mjs'

const URL = 'file:///D:/%E7%BC%A0%E6%AF%9B%E7%BA%BF/%E6%AF%9B%E7%BA%BF%E5%B0%8F%E9%95%87.html?debug'
const OUT = `${import.meta.dirname}/../.tmp`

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
const issues = []
page.on('pageerror', (e) => issues.push('[pageerror] ' + e.message))
page.on('console', (m) => m.type() === 'error' && issues.push('[console] ' + m.text().slice(0, 160)))

await page.goto(URL, { waitUntil: 'domcontentloaded' })
await page.evaluate(() => {
  localStorage.setItem('yarn-town-save-v1', JSON.stringify({ gems: 999, built: {}, level: 1, best: {} }))
})
await page.reload({ waitUntil: 'networkidle2' })
await page.waitForSelector('.levelBtn', { timeout: 20000 })
await page.click('.levelBtn')
await page.waitForSelector('.art .artCell', { timeout: 10000 })
await new Promise((r) => setTimeout(r, 600))


/** 等槽稳定再决策：球在飞的时候槽的读数会滞后，两颗同时落格会错过「剩 2 格」 */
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

await (await page.$('.trayWrap')).screenshot({ path: `${OUT}/tray-warn-before.png` })
console.log('开局：', await page.evaluate(() => document.querySelector('.trayHint')?.textContent?.trim()))

// 只点列底没有同色的球，它一定吸不满、直接进槽
// 每轮都重新算一次列底颜色再挑球，而不是按固定顺序点：三连消除会改变列底，
// 固定点法很快会点到能吸走的球，槽就填不满。
let clicks = 0
for (let i = 0; i < 16; i++) {
  const stop = await page.evaluate(
    () => !!document.querySelector('.modalMask') || !!document.querySelector('.tray.danger'),
  )
  if (stop) break
  const box = await page.evaluate(() => {
    const bottoms = new Map()
    for (const c of document.querySelectorAll('.art .artCell:not(.flying)')) {
      const col = Number(c.dataset.col)
      const row = Number(c.dataset.row)
      const cur = bottoms.get(col)
      if (!cur || row > cur.row) bottoms.set(col, Number(c.dataset.color))
    }
    const live = new Set(bottoms.values())
    const b = [...document.querySelectorAll('.ball.top')].find(
      (el) => !live.has(Number(el.dataset.color)),
    )
    if (!b) return null
    const r = b.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })
  if (!box) break
  await page.mouse.click(box.x, box.y)
  clicks++
  await waitStable()
}

const state = await page.evaluate(() => {
  const tray = document.querySelector('.tray')
  return {
    danger: tray?.classList.contains('danger') ?? false,
    hint: document.querySelector('.trayHint')?.textContent?.trim(),
    warn: document.querySelector('.trayHint')?.classList.contains('warn') ?? false,
    spent: tray?.querySelectorAll('.slot.filled').length,
    anim: tray ? getComputedStyle(tray.querySelector('.slot:not(.filled)') ?? tray).animationName : '',
    lose: !!document.querySelector('.modalMask'),
  }
})
console.log(`点了 ${clicks} 颗 →`, JSON.stringify(state))

// 钉到呼吸动画中段，静态截图才看得出描边变粗
await page.addStyleTag({
  content:
    '.tray.danger .slot:not(.filled){animation-play-state:paused!important;animation-delay:-800ms!important}',
})
await new Promise((r) => setTimeout(r, 120))
await (await page.$('.trayWrap')).screenshot({ path: `${OUT}/tray-warn-after.png` })

const ok = state.danger && state.warn && state.anim.includes('slotWarn') && !state.lose && issues.length === 0
console.log(ok ? '\n✓ 剩 2 格时告警正常，且没有误判负' : '\n✗ 有问题，看上面的数字')
if (issues.length) console.log(issues.join('\n'))
await browser.close()
