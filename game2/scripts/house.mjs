/**
 * 镇长小屋（GLB）自检：确认模型真的进了场景、面数没炸、朝向和体积对。
 *
 * 同时能验两种产物：
 *   node scripts/house.mjs           开发服务器（默认 localhost:5199）
 *   node scripts/house.mjs --file    打包好的单文件版（file:// 打开，带 ?debug）
 *
 * 页面里 `?debug` 就会挂上 `window.__town`，没有它单文件版拿不到场景句柄。
 */
import puppeteer from 'puppeteer-core'

const EXE =
  'C:/Users/Lenovo/AppData/Local/Temp/pptr-browsers/chromium/win64-1726590/chrome-win/chrome.exe'
const useFile = process.argv.includes('--file')
const url = useFile ? 'file:///D:/缠毛线/game2/毛线小镇.html?debug' : 'http://localhost:5199/'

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
    '--allow-file-access-from-files',
  ],
})
const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 800 })
const issues = []
page.on('console', (m) => {
  if (m.type() === 'error') issues.push(m.text().slice(0, 200))
})
page.on('pageerror', (e) => issues.push('pageerror: ' + e.message))

await page.goto(url, { waitUntil: 'domcontentloaded' })
await new Promise((r) => setTimeout(r, 6000))

const info = await page.evaluate(() => {
  let group = null
  window.__town?.world.root.traverse((o) => {
    if (o.name === 'keeper-house') group = o
  })
  if (!group) return { found: false }
  let tris = 0
  let meshes = 0
  group.traverse((o) => {
    if (!o.isMesh) return
    meshes += 1
    tris += o.geometry.index ? o.geometry.index.count / 3 : 0
  })
  const V = group.position.constructor
  return {
    found: true,
    meshes,
    tris: Math.round(tris),
    world: group.getWorldPosition(new V()).toArray().map((n) => +n.toFixed(2)),
  }
})

console.log('场景:', JSON.stringify(info))

// 站到门口拍一张，人眼距离看一眼体积是否合适
await page.evaluate((a) => window.__town?.debugPose(a.x, a.z, a.yaw, a.pitch), {
  x: 6.6,
  z: 15.0,
  yaw: -0.42,
  pitch: 0.06,
})
await new Promise((r) => setTimeout(r, 900))
await page.screenshot({ path: 'D:/缠毛线/_frames/house_check.png' })

const bad = []
if (!info.found) bad.push('场景里没有 keeper-house')
if (info.tris > 200_000) bad.push(`面数偏高：${info.tris}`)
console.log('问题:', [...bad, ...issues].join(' | ') || 'none')

await browser.close()
if (bad.length || issues.length) process.exitCode = 1
