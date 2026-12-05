/**
 * 单文件版的家具 / 装饰巡检。
 *
 *   node scripts/check-furni-file.mjs
 *
 * 直接开 D:/缠毛线/毛线小镇.html（双击那个），塞一份「通关 10 关 + 有钱」的存档，
 * 进屋摆四件家具、在街边种一处花坛，然后刷新看东西还在不在。
 *
 * 怎么跑：node scripts/check-furni-file.mjs，file 协议直开根目录单文件，不需要 vite dev。
 * 断言什么：无自动断言；核对四件家具的 furni 映射、花坛/路灯的 toast 与宝石，
 *   刷新后 furni/decor 仍应保留。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：D:/缠毛线/_frames/file_furni.png、file_decor.png。
 */
import puppeteer from 'puppeteer-core'
import { BROWSER } from './chrome-path.mjs'

const EXE = BROWSER
const URL = 'file:///D:/%E7%BC%A0%E6%AF%9B%E7%BA%BF/%E6%AF%9B%E7%BA%BF%E5%B0%8F%E9%95%87.html?debug'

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
  if (t === 'error') logs.push(`[${t}] ${m.text().slice(0, 200)}`)
})

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const txt = (sel) =>
  page.evaluate(
    (s) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? 'NONE',
    sel,
  )
const press = async (k) =>
  page.evaluate((kk) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: kk }))
    window.dispatchEvent(new KeyboardEvent('keyup', { key: kk }))
  }, k)

await page.goto(URL, { waitUntil: 'load' })
await wait(2000)
await page.evaluate(() => {
  localStorage.setItem(
    'yarn-town-save-v1',
    JSON.stringify({ gems: 2000, built: {}, level: 11, best: {}, furni: {}, owned: [], decor: {} }),
  )
})
await page.reload({ waitUntil: 'load' })
await wait(7500)

console.log('宝石:', await txt('.gems'))

// 进屋
await page.evaluate(() => window.__town.setDoorNeed(() => 0))
const door = await page.evaluate(() => {
  const r = window.__town.world.rooms.get('h1')
  return { x: r.door.x, z: r.door.z, fx: r.door.fx, fz: r.door.fz }
})
await page.evaluate(
  (a) =>
    window.__town.debugPose(a.x + a.fx * 1.4, a.z + a.fz * 1.4, Math.atan2(a.fx, a.fz), -0.02),
  door,
)
await wait(700)
await press(' ')
await wait(1500)
console.log('进屋:', await page.evaluate(() => window.__town.isInside()))

await press('e')
await wait(800)
console.log('面板:', (await txt('.roomShop .head')) || 'NONE')
// 挑 4 个「点一下就摆上」的：碗柜 / 花架盆栽 / 条纹毯 / 落地灯。
// 面板里的顺序是 main → wall → floor → corner 平铺：
//   0 桌子  1 书架  2 碗柜  3 花架盆栽  4 素色毯  5 条纹毯  6 落地灯  7 板凳组  8 毛线筐
// **别挑 0（桌子）和 1（书架）** —— 这两样点了都会先弹四款让玩家挑，
// 会把布置面板顶掉，后面几步全乱。它们各自有专项脚本（check-table / check-shelf）。
// 按**名字**点，不用下标：下标会随着「上架 / 下架」漂，
// 而且 `$$().click()` 会按元素中心算坐标 —— 一旦有挑款面板盖上来，
// 点到的就是遮罩，脚本还照样往下跑（这次就是这么点到书架上的）。
// 家具面板买完要记得关掉（.roomShop .close），否则会挡住后续的出门/街边交互。
for (const nm of ['碗柜', '花架盆栽', '条纹毯', '落地灯']) {
  const ok = await page.evaluate((n) => {
    const items = [...document.querySelectorAll('.roomShop .item')]
    const hit = items.find((b) => b.querySelector('.nm')?.textContent?.trim() === n)
    hit?.click()
    return !!hit
  }, nm)
  if (!ok) console.log('没找到:', nm)
  await wait(600)
}
await page.evaluate(() => document.querySelector('.roomShop .close')?.click())
await wait(600)
console.log(
  '四件:',
  await page.evaluate(() => {
    const r = window.__town.world.rooms.get('h1')
    return [...r.furni.entries()].map(([k, v]) => `${k}=${v}`).join(' ')
  }),
)
await page.screenshot({ path: 'D:/缠毛线/_frames/file_furni.png' })
await press(' ')
await wait(1500)

// 街边：找一处花坛位和一处路灯位，各走一遍
const spots = await page.evaluate(() => {
  const out = { flower: null, lamp: null }
  for (const v of window.__town.world.decorSpots.values()) {
    if (!out[v.def.use]) {
      out[v.def.use] = { id: v.def.id, x: v.def.x, z: v.def.z, rot: v.def.rot, use: v.def.use }
    }
  }
  return out
})
async function approach(sp) {
  await page.evaluate(
    (a) =>
      window.__town.debugPose(
        a.x + Math.sin(a.rot) * 1.6,
        a.z + Math.cos(a.rot) * 1.6,
        a.rot,
        -0.28,
      ),
    sp,
  )
  await wait(800)
}

// 花坛位：按 E 应该弹出四款
await approach(spots.flower)
console.log('花坛位提示:', await txt('.eHint'))
await press('e')
await wait(800)
const cards = await page.$$('.decorPick .card')
console.log('面板款式数:', cards.length)
if (cards[1]) await cards[1].click()
await wait(1200)
console.log('种花结果:', await txt('.toast'))
await page.evaluate(
  (a) =>
    window.__town.debugPose(
      a.x + Math.sin(a.rot) * 3.6,
      a.z + Math.cos(a.rot) * 3.6,
      a.rot,
      -0.16,
    ),
  spots.flower,
)
await wait(900)
await page.screenshot({ path: 'D:/缠毛线/_frames/file_decor.png' })

// 路灯位：按 E 弹四款路灯，选一款
await approach(spots.lamp)
console.log('路灯位提示:', await txt('.eHint'))
await press('e')
await wait(800)
const lampCards = await page.$$('.decorPick .card')
console.log('路灯款式数:', lampCards.length)
if (lampCards[2]) await lampCards[2].click()
await wait(1300)
console.log('立灯结果:', await txt('.toast'))

// 刷新看还在不在
await page.reload({ waitUntil: 'load' })
await wait(7800)
const after = await page.evaluate(() => {
  const r = window.__town.world.rooms.get('h1')
  return {
    furni: r ? [...r.furni.keys()].join(',') : 'no-room',
    decor: [...window.__town.world.decorSpots.values()]
      .filter((d) => d.kind)
      .map((d) => `${d.def.id}=${d.kind}${d.style ? '/' + d.style : ''}`)
      .join(' '),
    gems: document.querySelector('.gems .num')?.textContent ?? '?',
  }
})
console.log('刷新后家具:', after.furni)
console.log('刷新后街边:', after.decor, '| 宝石', after.gems)

console.log('--- issues ---')
console.log(logs.length ? logs.join('\n') : 'none')
await browser.close()
