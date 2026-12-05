/**
 * 单文件产物「进屋 / 出门」冒烟测试
 *
 * 验什么：打包好的毛线小镇.html 用 file:// 直开时，走到房间门口按空格能进屋、
 *   再按空格能出门，顺带确认 .eHint（门口提示）与 .roomTag（房间名）两处文案存在。
 * 怎么跑：node scripts/check-room-file.mjs，不需要 vite dev，直接读 game2/毛线小镇.html。
 * 断言什么：不自动判失败，只打印「进屋: true/false」「出门: false」给人读；
 *   门锁规则不在这里验——开头就把门槛需求置 0，锁的验收在 check-lock.mjs。
 * 依赖：game2/毛线小镇.html（file 协议 + ?debug）；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/file_room.png；error/warning 汇总打印在 --- issues --- 之后。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'
const EXE = BROWSER
const URL = 'file:///D:/%E7%BC%A0%E6%AF%9B%E7%BA%BF/game2/%E6%AF%9B%E7%BA%BF%E5%B0%8F%E9%95%87.html?debug'
const browser = await puppeteer.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--allow-file-access-from-files'] })
const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 800 })
const logs = []
page.on('pageerror', e => logs.push('[pageerror] ' + e.message))
page.on('console', m => { const t = m.type(); if (t === 'error' || t === 'warning') logs.push(`[${t}] ${m.text()}`) })
await page.goto(URL, { waitUntil: 'load' })
const wait = ms => new Promise(r => setTimeout(r, ms))
await wait(7000)
// 打包版默认是锁着的（新档 0 通关），这里只验进屋流程，门槛交给 check-lock.mjs
await page.evaluate(() => window.__town.setDoorNeed(() => 0))

// 直接读 world 里的房间表：id/名字/门口坐标/朝向，比按 UI 文案反推可靠；
// 取 rooms[1]（第二间）当样本，避开第一间可能被剧情或引导占用的特例。
const rooms = await page.evaluate(() => Array.from(window.__town.world.rooms.values()).map(r => ({ id: r.def.id, name: r.def.name, x: r.door.x, z: r.door.z, fx: r.door.fx, fz: r.door.fz })))
console.log('房间数:', rooms.length)
const txt = sel => page.evaluate(s => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? 'NONE', sel)
const press = async k => page.evaluate(kk => { window.dispatchEvent(new KeyboardEvent('keydown', { key: kk })); window.dispatchEvent(new KeyboardEvent('keyup', { key: kk })) }, k)

// 用 debugPose 站到门外 1.5m 处、面朝门（forward = (-sin yaw, -cos yaw) 反推 yaw），
// 不用键盘走位：无头下 dt 被 clamp，走位会走一半，直接摆位更稳。
const r = rooms[1]
const yaw = Math.atan2(r.fx, r.fz)
await page.evaluate(a => window.__town.debugPose(a.x + a.fx * 1.5, a.z + a.fz * 1.5, a.yaw, -0.02), { ...r, yaw })
await wait(700)
console.log('门口提示:', await txt('.eHint'))
await press(' ')
await wait(1500)
console.log('进屋:', await page.evaluate(() => window.__town.isInside()), '|', await txt('.roomTag'))
await page.screenshot({ path: 'D:/缠毛线/_frames/file_room.png' })
await press(' ')
await wait(1500)
console.log('出门:', await page.evaluate(() => window.__town.isInside()))
console.log('--- issues ---')
console.log(logs.length ? logs.join('\n') : 'none')
await browser.close()
