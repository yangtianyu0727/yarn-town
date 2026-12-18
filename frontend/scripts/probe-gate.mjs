/**
 * 大门造型探针（gateprobe.html）
 *
 * 验什么：独立的 gateprobe.html 场景把大门几种门柱/门楣造型摆出来，
 *   由页面自己把几何尺寸与材质信息写进 window.__probe；本脚本只等它算完、
 *   把结果 JSON 打出来，并给 #stage 截图，用于人工比对造型。
 * 怎么跑：先起 vite dev（只监听 [::1]，地址必须写 http://localhost:5199），
 *   再执行 node scripts/probe-gate.mjs
 * 断言什么：没有硬断言，纯探针。__probe_done === true 且 __probe 有内容即正常，
 *   __probe_error 非空会打印 ERR 并中断等待。
 * 依赖：vite dev 5199 上的 /gateprobe.html；浏览器统一取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/gate-new-faces.png（只截 #stage 元素，不截整页）。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'
const EXE = BROWSER
const browser = await puppeteer.launch({ executablePath: EXE, headless: true,
  args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--in-process-gpu'] })
const page = await browser.newPage()
await page.setViewport({ width: 1240, height: 700 })
page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0,300)))
page.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0,300)) })
await page.goto('http://localhost:5199/gateprobe.html', { waitUntil: 'domcontentloaded' })
// 页面建模是异步的，轮询 150×300ms（约 45s）直到 done 或 error，任一命中即停；
// 比固定 sleep 稳，既不会太早拿到半成品，也不会白等满时长。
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
