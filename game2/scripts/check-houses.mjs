/**
 * 检查六栋房是否都加载成功（有没有掉到 fallbackHouse）。
 *   node scripts/check-houses.mjs
 *
 * 验什么：场景里名字以 house- 开头的节点是否够 6 个，且 name 里不含 fallback；
 *   每栋再数 Mesh 数，Mesh 为 0 或名字带 fallback 说明 GLB 解析失败走了兜底盒子。
 * 怎么跑：node scripts/check-houses.mjs，file 协议直开根目录 毛线小镇.html?debug，
 *   无需 vite dev。
 * 断言什么：不 throw；等不到六栋会打印「!! 等不到六栋房」，之后照常输出 JSON 供人查。
 * 依赖：根目录那份毛线小镇.html（5MB 单文件，加载慢）；浏览器取 ./chrome-path.mjs。
 * 产物：只有终端 JSON，无截图。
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
await page.setViewport({ width: 900, height: 600 })
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') console.log(`[${m.type()}]`, m.text().slice(0, 300))
})
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 300)))

await page.goto(URL, { waitUntil: 'load' })

// 5 MB 的单文件解析要时间，等场景里真的出现 house-* 再查
await page
  .waitForFunction(() => {
    const s = window.__town?.scene
    if (!s) return false
    let n = 0
    s.traverse((o) => {
      if (o.name && o.name.startsWith('house-')) n += 1
    })
    return n >= 6
  }, { timeout: 30000 })
  .catch(() => console.log('!! 等不到六栋房'))

const info = await page.evaluate(() => {
  // 逐个 house-* 记录：名字、是否 fallback、子树里 Mesh 数量；
  // 只看 count 不够，fallback 也会命名成 house-xxx，必须再看名字和网格数。
  const out = []
  window.__town.scene.traverse((o) => {
    if (o.name && o.name.startsWith('house-')) {
      out.push({
        name: o.name,
        fallback: o.name.includes('fallback'),
        meshes: (() => {
          let n = 0
          o.traverse((c) => {
            if (c.isMesh) n += 1
          })
          return n
        })(),
      })
    }
  })
  return out
})
console.log(JSON.stringify(info, null, 1))

await browser.close()
