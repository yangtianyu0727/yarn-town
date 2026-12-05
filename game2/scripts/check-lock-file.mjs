/**
 * 打包版（单文件 / file://）下的解锁门槛验收。
 *
 * 要验两件事：
 *   1. file:// 下的 localStorage 能不能存进度 —— 存不了的话「通关解锁」在双击版里就是个摆设
 *   2. 门确实锁着、提示确实出来、解锁后确实能进
 *
 *   node scripts/check-lock-file.mjs
 *
 * 怎么跑：node scripts/check-lock-file.mjs，file 协议直开 game2/毛线小镇.html?debug。
 * 断言什么：无自动断言，三组输出对照：新档应看到锁定提示且 isInside=false；
 *   10 关档能进 h1 且 .roomTag 有房名；h2 仍锁（h2 门槛更高）。
 * 依赖：game2/毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/file_lock_locked.png、file_lock_unlocked.png。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const URL =
  'file:///D:/%E7%BC%A0%E6%AF%9B%E7%BA%BF/game2/%E6%AF%9B%E7%BA%BF%E5%B0%8F%E9%95%87.html?debug'
const SAVE_KEY = 'yarn-town-save-v1'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: EXE,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--allow-file-access-from-files',
  ],
})

const logs = []

/** 开一页，先把存档塞成指定通关数（通关 N 关 = level N+1） */
async function openWithCleared(cleared) {
  // 存档必须在页面脚本之前写好（evaluateOnNewDocument），否则游戏已经按
  // 默认新档初始化完，再写 localStorage 这局也不会读到；写失败记在 __lsFailed。
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 800 })
  page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message))
  page.on('console', (m) => {
    const t = m.type()
    if (t === 'error' || t === 'warning') logs.push(`[${t}] ${m.text()}`)
  })
  await page.evaluateOnNewDocument(
    (key, level) => {
      try {
        localStorage.setItem(key, JSON.stringify({ gems: 400, built: {}, level, best: {} }))
      } catch {
        window.__lsFailed = true
      }
    },
    SAVE_KEY,
    cleared + 1,
  )
  await page.goto(URL, { waitUntil: 'load' })
  await wait(7000)
  return page
}

const txt = (page, sel) =>
  page.evaluate((s) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? 'NONE', sel)

const press = (page, key) =>
  page.evaluate((k) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: k }))
    window.dispatchEvent(new KeyboardEvent('keyup', { key: k }))
  }, key)

async function standAtDoor(page, houseId) {
  const info = await page.evaluate((id) => {
    const r = window.__town.world.rooms.get(id)
    return r ? { x: r.door.x, z: r.door.z, fx: r.door.fx, fz: r.door.fz } : null
  }, houseId)
  const yaw = Math.atan2(info.fx, info.fz)
  await page.evaluate(
    (a) => window.__town.debugPose(a.x + a.fx * 1.8, a.z + a.fz * 1.8, a.yaw, -0.02),
    { ...info, yaw },
  )
  await wait(700)
}

/* ---------------------------------------- 0. localStorage 在 file:// 可用吗 */
{
  const page = await openWithCleared(0)
  console.log(
    'file:// 下 localStorage 可写:',
    await page.evaluate(() => {
      try {
        localStorage.setItem('__probe', '1')
        const ok = localStorage.getItem('__probe') === '1'
        localStorage.removeItem('__probe')
        return ok
      } catch (e) {
        return 'ERR: ' + e.message
      }
    }),
  )
  console.log(
    '存档被游戏读到了吗:',
    await page.evaluate((k) => {
      const raw = localStorage.getItem(k)
      if (!raw) return 'NO_SAVE'
      return 'level=' + JSON.parse(raw).level
    }, SAVE_KEY),
  )
  await page.close()
}

/* -------------------------------------------------- 1. 新档：门锁着 */
{
  const page = await openWithCleared(0)
  await standAtDoor(page, 'h1')
  console.log('[新档] h1 胶囊:', await txt(page, '.eHint'))
  await press(page, ' ')
  await wait(600)
  console.log('[新档] toast:', await txt(page, '.toast'))
  console.log('[新档] 进屋:', await page.evaluate(() => window.__town.isInside()))
  await page.screenshot({ path: 'D:/缠毛线/_frames/file_lock_locked.png' })
  await page.close()
}

/* ------------------------------------------- 2. 通关 10 关：能进 h1 */
{
  const page = await openWithCleared(10)
  await standAtDoor(page, 'h1')
  console.log('[10关] h1 胶囊:', await txt(page, '.eHint'))
  await press(page, ' ')
  await wait(1600)
  console.log('[10关] 进屋:', await page.evaluate(() => window.__town.isInside()), '|', await txt(page, '.roomTag'))
  await page.screenshot({ path: 'D:/缠毛线/_frames/file_lock_unlocked.png' })

  await press(page, ' ')
  await wait(1400)
  await standAtDoor(page, 'h2')
  console.log('[10关] h2 胶囊:', await txt(page, '.eHint'))
  await page.close()
}

console.log('--- issues ---')
console.log(logs.length ? logs.join('\n') : 'none')

await browser.close()
