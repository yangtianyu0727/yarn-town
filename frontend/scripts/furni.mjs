/**
 * 家具和街边装饰的巡检。
 *   node scripts/furni.mjs
 *
 * 流程：给一档「通关 10 关 + 3000 宝石」的存档 → 进 h1 → 按 E 布置屋子
 * → 四件家具各买一件 → 出门 → 找一处空地种花坛 → 再找一处立路灯。
 * 输出到 D:/缠毛线/_frames/f_*.png
 *
 * 验什么：从空屋开始走完「买家具 → 摆满四格 → 出门种花坛/立路灯 → 刷新还原」，
 *   最后给六间房统一套家具，看不同屋型下同一套家具是否都摆得下。
 * 怎么跑：node scripts/furni.mjs，脚本自己 spawn `npm run dev` 并等 5199，finally 里 kill。
 * 断言什么：无自动断言；对照「屋里四件」「刷新后屋里/街边」「六间房家具数」，
 *   刷新后丢东西就是存档没落盘。
 * 依赖：本机 npm/vite、./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/f_shop|f_room|f_room2|f_spot*|f_pick*|f_built*|f_lamp|f_god|f_street|f_reload|f_h2|f_h6.png。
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
  await wait(1500)

  // 造一份「已经打了 10 关、手上有 3000 颗宝石」的档
  await page.evaluate(() => {
    localStorage.setItem(
      'yarn-town-save-v1',
      JSON.stringify({ gems: 3000, built: {}, level: 11, best: {}, furni: {}, owned: [], decor: {} }),
    )
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await wait(7000)

  const press = async (key) => {
    await page.evaluate((k) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: k }))
      window.dispatchEvent(new KeyboardEvent('keyup', { key: k }))
    }, key)
  }
  const txt = (sel) =>
    page.evaluate(
      (s) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? 'NONE',
      sel,
    )
  const gems = () => page.evaluate(() => window.__town.__store?.gems ?? 'n/a')

  console.log('宝石(HUD):', await txt('.gems'))

  // ---------- 进屋，布置四件家具 ----------
  const door = await page.evaluate(() => {
    const r = window.__town.world.rooms.get('h1')
    return { x: r.door.x, z: r.door.z, fx: r.door.fx, fz: r.door.fz, name: r.def.name }
  })
  await page.evaluate(
    (a) =>
      window.__town.debugPose(a.x + a.fx * 1.4, a.z + a.fz * 1.4, Math.atan2(a.fx, a.fz), -0.02),
    door,
  )
  await wait(700)
  console.log('门口:', await txt('.eHint'))
  await press(' ')
  await wait(1500)
  console.log('进屋:', await page.evaluate(() => window.__town.isInside()))

  await press('e')
  await wait(900)
  console.log('布置面板:', (await txt('.roomShop .head')) || 'NONE')
  await page.screenshot({ path: 'D:/缠毛线/_frames/f_shop.png' })

  const items = await page.$$('.roomShop .item')
  console.log('候选数:', items.length)
  // 每个位点第一个（四件：桌椅组 / 书架 / 素色毯 / 落地灯）
  // 下标 0/2/5/7 是按 main→wall→floor→corner 平铺后的位置取的；
  // 每次循环重新 $$ 一遍，因为买完会重建列表，旧句柄会失效。
  for (const idx of [0, 2, 5, 7]) {
    const btns = await page.$$('.roomShop .item')
    if (!btns[idx]) continue
    await btns[idx].click()
    await wait(700)
    console.log(`  买第 ${idx} 个 →`, await txt('.toast'))
  }
  await page.evaluate(() => document.querySelector('.roomShop .close')?.click())
  await wait(700)

  // 从门口往里看
  await page.evaluate(() => {
    const r = window.__town.world.rooms.get('h1')
    window.__town.debugPose(r.inside.x, r.inside.z, r.inside.yaw, -0.12)
  })
  await wait(900)
  await page.screenshot({ path: 'D:/缠毛线/_frames/f_room.png' })

  // 站到左前角，斜着看整个屋子（四件家具应该都在视野里）
  await page.evaluate(() => {
    const r = window.__town.world.rooms.get('h1')
    const c = Math.cos(r.def.rotY)
    const s = Math.sin(r.def.rotY)
    const cx = r.group.position.x
    const cz = r.group.position.z
    const lx = -1.7
    const lz = 1.25
    window.__town.debugPose(cx + lx * c + lz * s, cz - lx * s + lz * c, r.def.rotY - Math.PI / 5, -0.12)
  })
  await wait(900)
  await page.screenshot({ path: 'D:/缠毛线/_frames/f_room2.png' })

  console.log('屋里四件:', await page.evaluate(() => {
    const r = window.__town.world.rooms.get('h1')
    return [...r.furni.entries()].map(([k, v]) => `${k}=${v}`).join(' ')
  }))

  await press(' ')
  await wait(1500)
  console.log('出门:', await page.evaluate(() => window.__town.isInside()))

  // ---------- 街边：种花坛 + 立路灯 ----------
  const spots = await page.evaluate(() =>
    [...window.__town.world.decorSpots.values()].map((v) => ({
      id: v.def.id,
      x: v.def.x,
      z: v.def.z,
      rot: v.def.rot,
      kind: v.kind,
    })),
  )
  console.log('空地块数:', spots.length)

  for (const [i, s] of spots.slice(0, 2).entries()) {
    // 走到空地旁边（交互范围 1.95m，站 1.6 米刚好）
    const px = s.x + Math.sin(s.rot) * 1.6
    const pz = s.z + Math.cos(s.rot) * 1.6
    await page.evaluate((a) => window.__town.debugPose(a.px, a.pz, a.rot, -0.3), {
      px,
      pz,
      rot: s.rot,
    })
    await wait(800)
    console.log(`[${s.id}] 提示:`, await txt('.eHint'))
    await page.screenshot({ path: `D:/缠毛线/_frames/f_spot${i}.png` })
    await press('e')
    await wait(700)
    console.log('  选择卡:', (await txt('.decorPick .dpHead')) || 'NONE')
    await page.screenshot({ path: `D:/缠毛线/_frames/f_pick${i}.png` })
    const btns = await page.$$('.decorPick .dpItem')
    await btns[i === 0 ? 0 : 1].click()
    await wait(1100)
    console.log('  结果:', await txt('.toast'))
    // 退远一点看成品
    await page.evaluate((a) => window.__town.debugPose(a.px, a.pz, a.rot, -0.16), {
      px: s.x + Math.sin(s.rot) * 3.6,
      pz: s.z + Math.cos(s.rot) * 3.6,
      rot: s.rot,
    })
    await wait(900)
    await page.screenshot({ path: `D:/缠毛线/_frames/f_built${i}.png` })
  }

  // 路灯近景：站远一点看整盏灯和脚下的光
  const lit = await page.evaluate(() => {
    const v = [...window.__town.world.decorSpots.values()].find((d) => d.kind === 'lamp')
    return v ? { x: v.def.x, z: v.def.z, rot: v.def.rot } : null
  })
  if (lit) {
    const px = lit.x + Math.sin(lit.rot) * 3.4
    const pz = lit.z + Math.cos(lit.rot) * 3.4
    await page.evaluate((a) => window.__town.debugPose(a.px, a.pz, a.rot, -0.12), {
      px,
      pz,
      rot: lit.rot,
    })
    await wait(900)
    await page.screenshot({ path: 'D:/缠毛线/_frames/f_lamp.png' })
  }

  // 上帝视角看整条街
  await page.evaluate(() => {
    window.__town.debugPose(0, 10, Math.PI, -0.05)
    window.__town.enterGod()
  })
  await wait(2200)
  await page.screenshot({ path: 'D:/缠毛线/_frames/f_god.png' })
  await page.evaluate(() => window.__town.exitGod())
  await wait(1600)
  await page.screenshot({ path: 'D:/缠毛线/_frames/f_street.png' })

  console.log('\n存档:', await page.evaluate(() => localStorage.getItem('yarn-town-save-v1')))

  // 刷新一遍：家具和装饰得从存档里长回来，不能只活在内存里
  await page.reload({ waitUntil: 'domcontentloaded' })
  await wait(7800)
  const restored = await page.evaluate(() => {
    const r = window.__town.world.rooms.get('h1')
    return {
      furni: r ? [...r.furni.entries()].map(([k, v]) => `${k}=${v}`).join(' ') : 'no-room',
      decor: [...window.__town.world.decorSpots.values()]
        .filter((d) => d.kind)
        .map((d) => `${d.def.id}=${d.kind}`)
        .join(' '),
      gems: document.querySelector('.gems .num')?.textContent ?? '?',
    }
  })
  console.log('刷新后屋里:', restored.furni)
  console.log('刷新后街边:', restored.decor, '| 宝石', restored.gems)
  await page.screenshot({ path: 'D:/缠毛线/_frames/f_reload.png' })

  // 六间房各摆一套不一样的，看看不同木色下家具搭不搭
  await page.evaluate(() => {
    const all = {}
    for (const id of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) {
      all[`${id}:main`] = 'longSet'
      all[`${id}:wall`] = 'cupboard'
      all[`${id}:floor`] = 'rugStripe'
      all[`${id}:corner`] = 'stools'
    }
    window.__town.setDoorNeed(() => 0)
    window.__town.syncFurni(all)
  })
  console.log(
    '六间房家具数:',
    await page.evaluate(() =>
      [...window.__town.world.rooms.values()].map((r) => `${r.def.id}:${r.furni.size}`).join(' '),
    ),
  )

  for (const hid of ['h2', 'h6']) {
    await page.evaluate((id) => window.__town.enterRoom(id), hid)
    await wait(1500)
    await page.evaluate((id) => {
      const r = window.__town.world.rooms.get(id)
      const c = Math.cos(r.def.rotY)
      const s = Math.sin(r.def.rotY)
      const cx = r.group.position.x
      const cz = r.group.position.z
      const lx = -1.7
      const lz = 1.25
      window.__town.debugPose(
        cx + lx * c + lz * s,
        cz - lx * s + lz * c,
        r.def.rotY - Math.PI / 5,
        -0.12,
      )
    }, hid)
    await wait(900)
    await page.screenshot({ path: `D:/缠毛线/_frames/f_${hid}.png` })
    await page.evaluate(() => window.__town.exitRoom())
    await wait(1400)
  }

  console.log('console issues:', issues.length ? issues : 'none')
  await browser.close()
} finally {
  vite.kill()
}
