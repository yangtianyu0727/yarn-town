import puppeteer from 'puppeteer-core'
const EXE = 'C:/Users/Lenovo/AppData/Local/Temp/pptr-browsers/chromium/win64-1726590/chrome-win/chrome.exe'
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

const rooms = await page.evaluate(() => Array.from(window.__town.world.rooms.values()).map(r => ({ id: r.def.id, name: r.def.name, x: r.door.x, z: r.door.z, fx: r.door.fx, fz: r.door.fz })))
console.log('房间数:', rooms.length)
const txt = sel => page.evaluate(s => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? 'NONE', sel)
const press = async k => page.evaluate(kk => { window.dispatchEvent(new KeyboardEvent('keydown', { key: kk })); window.dispatchEvent(new KeyboardEvent('keyup', { key: kk })) }, k)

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
