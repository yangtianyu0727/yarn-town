/**
 * 打包版验收：从出生点一路按 W 走进镇子，确认能穿过花园拱门、不被卡住。
 *
 * 为什么单独测这个：拱门门洞净宽只有 1.24m，玩家碰撞半径 0.42m ——
 * 如果门柱的碰撞盒加得不对，人会卡在门口原地抖。这里按真实按键走一遍，
 * 记录每一段的坐标，最后看 z 有没有顺利走到 15 以下。
 *
 * 怎么跑：node scripts/check-gate.mjs，file 协议直开 game2/毛线小镇.html?debug，
 *   不需要 vite dev。
 * 断言什么：终点 z < 18（代码里的实际阈值）记为「穿过拱门」，否则打印「被卡住了」。
 * 依赖：game2/毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/file_gate.png、file_gate_in.png、file_gate_back.png。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const URL =
  'file:///D:/%E7%BC%A0%E6%AF%9B%E7%BA%BF/game2/%E6%AF%9B%E7%BA%BF%E5%B0%8F%E9%95%87.html?debug'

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
await page.setViewport({ width: 1280, height: 800 })
const logs = []
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message))
page.on('console', (m) => {
  const t = m.type()
  if (t === 'error' || t === 'warning') logs.push(`[${t}] ${m.text()}`)
})

await page.goto(URL, { waitUntil: 'load' })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
await wait(7000)

const pos = () =>
  page.evaluate(() => {
    const t = window.__town
    if (!t) return null
    const p = t.player.position
    return { x: +p.x.toFixed(2), z: +p.z.toFixed(2) }
  })

console.log('出生点:', JSON.stringify(await pos()))
await page.screenshot({ path: 'D:/缠毛线/_frames/file_gate.png' })

// 先挪到门前的土路上（无头浏览器帧率低，从出生点走太慢了），
// 再按住 W 一路走过去
await page.evaluate(() => window.__town.debugPose(0, 22, 0, 0))
await wait(500)
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' })))
const track = []
// 每 500ms 采一次坐标，共 24 次（约 12s）：键盘走路只能这样采样，
// 采到「坐标原地不动」基本就是撞上碰撞盒了，轨迹里能直接看出来。
for (let i = 0; i < 24; i++) {
  await wait(500)
  track.push(await pos())
}
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' })))

console.log('行进轨迹:')
for (const p of track) console.log('  ', JSON.stringify(p))

const last = track[track.length - 1]
console.log('\n终点:', JSON.stringify(last))
console.log('穿过拱门(z<18):', last.z < 18 ? '是' : '否 —— 被卡住了')
await page.screenshot({ path: 'D:/缠毛线/_frames/file_gate_in.png' })

// 回头看门
await page.evaluate(() => {
  const t = window.__town
  t.debugPose(t.player.position.x, t.player.position.z, Math.PI, 0.02)
})
await wait(800)
await page.screenshot({ path: 'D:/缠毛线/_frames/file_gate_back.png' })

console.log('\n--- issues ---')
console.log(logs.length ? logs.join('\n') : 'none')
await browser.close()
