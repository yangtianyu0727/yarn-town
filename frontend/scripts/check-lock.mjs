/**
 * 房屋解锁门槛巡检。
 *
 * 三件事要验：
 *   1. 新档（通关 0 关）站到第一栋门口 → 胶囊变成锁、按空格只浮提示、人不进屋
 *   2. 通关 10 关后 → 第一栋能进（真的进得去）
 *   3. 同一时刻第二栋（需 20 关）仍然锁着
 *
 *   node scripts/check-lock.mjs
 * 截图输出到 D:/缠毛线/_frames/lock_*.png
 *
 * 怎么跑：node scripts/check-lock.mjs，脚本自己 spawn `npm run dev` 等 5199，
 *   跑完 finally 里 kill，不依赖事先起 server。
 * 断言什么：无自动断言；三组输出逐项对照：新档应锁、通关 10 关 h1 能进且 h2 仍锁、
 *   通关 60 关三栋都开。没有这间房会直接 throw。
 * 依赖：本机 npm/vite、./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/lock_new_door|new_press|h1_in|h2_press|h6_in.png。
 */
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const PORT = 5199
const ROOT = `${import.meta.dirname}/..`
const SAVE_KEY = 'yarn-town-save-v1'

mkdirSync('D:/缠毛线/_frames', { recursive: true })

const vite = spawn('npm', ['run', 'dev'], { cwd: ROOT, shell: true, stdio: 'ignore' })

async function waitPort(timeoutMs = 60000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(`http://localhost:${PORT}/`, { method: 'HEAD' })
      if (r.ok) return
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error('vite dev 没有在超时前起来')
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * 开一页，进镇之前先把存档塞成指定通关数。
 * level 是「下一关要打的编号」，所以通关 10 关 = level 11。
 */
async function openWithCleared(browser, cleared) {
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 800 })
  const logs = []
  page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message))
  page.on('console', (m) => {
    const t = m.type()
    if (t === 'error' || t === 'warning') logs.push(`[${t}] ${m.text()}`)
  })

  await page.evaluateOnNewDocument(
    (key, level) => {
      localStorage.setItem(key, JSON.stringify({ gems: 400, built: {}, level, best: {} }))
    },
    SAVE_KEY,
    cleared + 1,
  )

  await page.goto(`http://localhost:${PORT}/?debug`, { waitUntil: 'domcontentloaded' })
  await wait(6500)
  return { page, logs }
}

/** 站到某栋房门口正前方 1.5m，面朝房门 */
async function standAtDoor(page, houseId) {
  const info = await page.evaluate((id) => {
    const r = window.__town.world.rooms.get(id)
    if (!r) return null
    return { x: r.door.x, z: r.door.z, fx: r.door.fx, fz: r.door.fz }
  }, houseId)
  if (!info) throw new Error(`没有这间房：${houseId}`)
  const yaw = Math.atan2(info.fx, info.fz)
  await page.evaluate(
    (a) => window.__town.debugPose(a.x + a.fx * 1.5, a.z + a.fz * 1.5, a.yaw, -0.02),
    { ...info, yaw },
  )
  await wait(700)
}

const press = (page, key) =>
  page.evaluate((k) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: k }))
    window.dispatchEvent(new KeyboardEvent('keyup', { key: k }))
  }, key)

const txt = (page, sel) =>
  page.evaluate((s) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? 'NONE', sel)

const inside = (page) => page.evaluate(() => window.__town.isInside())

try {
  await waitPort()
  const browser = await puppeteer.launch({
    executablePath: EXE,
    headless: 'new',
    args: [
      '--no-sandbox',
      '--enable-unsafe-swiftshader',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--in-process-gpu',
    ],
  })

  /* ---------------------------------------------------- 1. 新档：全锁 */
  console.log('=== 新档（通关 0 关）===')
  {
    const { page, logs } = await openWithCleared(browser, 0)
    await standAtDoor(page, 'h1')
    console.log('  h1 门口胶囊:', await txt(page, '.eHint'))
    console.log('  胶囊是锁样式:', await page.evaluate(() => !!document.querySelector('.eHint.locked')))
    await page.screenshot({ path: 'D:/缠毛线/_frames/lock_new_door.png' })

    await press(page, ' ')
    await wait(500)
    console.log('  按空格后的 toast:', await txt(page, '.toast'))
    console.log('  进屋了吗:', await inside(page))
    await page.screenshot({ path: 'D:/缠毛线/_frames/lock_new_press.png' })
    console.log('  issues:', logs.length ? logs.join(' | ') : 'none')
    await page.close()
  }

  /* ------------------------------------- 2. 通关 10 关：h1 开、h2 仍锁 */
  console.log('=== 通关 10 关 ===')
  {
    const { page, logs } = await openWithCleared(browser, 10)

    await standAtDoor(page, 'h1')
    console.log('  h1 门口胶囊:', await txt(page, '.eHint'))
    await press(page, ' ')
    await wait(1500)
    console.log('  h1 进屋了吗:', await inside(page), '|', await txt(page, '.roomTag'))
    await page.screenshot({ path: 'D:/缠毛线/_frames/lock_h1_in.png' })
    await press(page, ' ')
    await wait(1400)
    console.log('  出门:', await inside(page))

    await standAtDoor(page, 'h2')
    console.log('  h2 门口胶囊:', await txt(page, '.eHint'))
    await press(page, ' ')
    await wait(500)
    console.log('  h2 按空格 toast:', await txt(page, '.toast'))
    console.log('  h2 进屋了吗:', await inside(page))
    await page.screenshot({ path: 'D:/缠毛线/_frames/lock_h2_press.png' })

    console.log('  issues:', logs.length ? logs.join(' | ') : 'none')
    await page.close()
  }

  /* --------------------------------------------- 3. 通关 60 关：全开 */
  // 60 关足够越过所有房屋门槛（h6 最高），这里只看三栋代表性房型的提示，
  // 再实际进 h6 确认高门槛房也能打开。
  console.log('=== 通关 60 关 ===')
  {
    const { page, logs } = await openWithCleared(browser, 60)
    const tips = []
    for (const id of ['h1', 'h3', 'h6']) {
      await standAtDoor(page, id)
      tips.push(`${id}: ${await txt(page, '.eHint')}`)
    }
    console.log(' ', tips.join('\n  '))
    await standAtDoor(page, 'h6')
    await press(page, ' ')
    await wait(1500)
    console.log('  h6 进屋了吗:', await inside(page), '|', await txt(page, '.roomTag'))
    await page.screenshot({ path: 'D:/缠毛线/_frames/lock_h6_in.png' })
    console.log('  issues:', logs.length ? logs.join(' | ') : 'none')
    await page.close()
  }

  await browser.close()
} finally {
  vite.kill()
}
