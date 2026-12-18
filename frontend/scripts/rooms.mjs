/**
 * 进屋流程巡检：站到每栋房门口 → 看提示 → 空格进屋 → 截图 → 空格出门。
 *   node scripts/rooms.mjs
 * 输出到 D:/缠毛线/_frames/room_*.png
 *
 * 验什么：六栋房逐栋走「门口提示 → 空格进屋 → 房名条 → 空格出门」，
 *   并单独测 h1 的侧窗/回望、Esc 出门、屋里按 E 不进上帝视角。
 * 怎么跑：node scripts/rooms.mjs，脚本自己 spawn `npm run dev` 并等 5199，
 *   跑完 finally 里 kill。
 * 断言什么：无断言，逐行打印 isInside / 房名条 / 模式，异常状态由人判断。
 * 依赖：本机 npm/vite、./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/room_<id>_door|in.png，h1 另有 room_side / room_back / room_out.png。
 */
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const PORT = 5199
const ROOT = `${import.meta.dirname}/..`

mkdirSync('D:/缠毛线/_frames', { recursive: true })

const vite = spawn('npm', ['run', 'dev'], { cwd: ROOT, shell: true, stdio: 'ignore' })

async function waitPort(timeoutMs = 40000) {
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
      '--window-size=1280,800',
    ],
  })
  const page = await browser.newPage()
  await page.setViewport({ width: 1280, height: 800 })
  const issues = []
  page.on('console', (m) => {
    if (m.type() === 'error') issues.push(m.text().slice(0, 240))
  })
  page.on('pageerror', (e) => issues.push('pageerror: ' + e.message))

  await page.goto(`http://localhost:${PORT}/?debug`, { waitUntil: 'domcontentloaded' })
  await wait(6500)
  // 这个脚本只验「进屋能不能进」，门槛由 check-lock.mjs 单独验，这里全开
  await page.evaluate(() => window.__town.setDoorNeed(() => 0))

  const rooms = await page.evaluate(() =>
    Array.from(window.__town.world.rooms.values()).map((r) => ({
      id: r.def.id,
      name: r.def.name,
      x: r.door.x,
      z: r.door.z,
      fx: r.door.fx,
      fz: r.door.fz,
      out: r.outside,
    })),
  )
  console.log('房间数:', rooms.length)

  const press = async (key) => {
    await page.evaluate((k) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: k }))
      window.dispatchEvent(new KeyboardEvent('keyup', { key: k }))
    }, key)
  }
  const txt = (sel) =>
    page.evaluate((s) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? 'NONE', sel)

  for (const r of rooms) {
    const yaw = Math.atan2(r.fx, r.fz)
    const px = r.x + r.fx * 1.5
    const pz = r.z + r.fz * 1.5
    await page.evaluate((a) => window.__town.debugPose(a.x, a.z, a.yaw, -0.02), { x: px, z: pz, yaw })
    await wait(700)
    console.log(`\n[${r.id}] ${r.name} 门口提示:`, await txt('.eHint'))
    await page.screenshot({ path: `D:/缠毛线/_frames/room_${r.id}_door.png` })

    await press(' ')
    await wait(1400)
    console.log('   进屋:', await page.evaluate(() => window.__town.isInside()))
    console.log('   房名条:', await txt('.roomTag'))
    await page.screenshot({ path: `D:/缠毛线/_frames/room_${r.id}_in.png` })

    // 转头看看侧墙那扇窗（只看 h1，省时间）
    if (r.id === 'h1') {
      const ins = await page.evaluate(() => {
        const t = window.__town
        const p = t.player
        return { x: p.position.x, z: p.position.z, yaw: p.yaw }
      })
      await page.evaluate((a) => window.__town.debugPose(a.x, a.z, a.yaw + Math.PI / 2, -0.02), ins)
      await wait(600)
      await page.screenshot({ path: 'D:/缠毛线/_frames/room_side.png' })
      await page.evaluate((a) => window.__town.debugPose(a.x, a.z, a.yaw + Math.PI, -0.04), ins)
      await wait(600)
      await page.screenshot({ path: 'D:/缠毛线/_frames/room_back.png' })
      await page.evaluate((a) => window.__town.debugPose(a.x, a.z, a.yaw, -0.14), ins)
      await wait(300)
    }

    await press(' ')
    await wait(1400)
    console.log('   出门:', await page.evaluate(() => window.__town.isInside()))
    if (r.id === 'h1') {
      await page.screenshot({ path: 'D:/缠毛线/_frames/room_out.png' })
      // Esc 也要能出门
      await press(' ')
      await wait(1200)
      console.log('   再进去:', await page.evaluate(() => window.__town.isInside()))
      await press('Escape')
      await wait(1200)
      console.log('   Esc 出门:', await page.evaluate(() => window.__town.isInside()))
      // 屋里按 E 不该进上帝视角
      await press(' ')
      await wait(1200)
      await press('e')
      await wait(1400)
      console.log('   屋里按 E 的模式:', await page.evaluate(() => window.__town.getMode()))
      await press('Escape')
      await wait(700)
      await press('Escape')
      await wait(500)
    }
  }

  console.log('\n--- issues ---')
  console.log(issues.length ? issues.join('\n') : 'none')

  await browser.close()
} finally {
  vite.kill()
}
