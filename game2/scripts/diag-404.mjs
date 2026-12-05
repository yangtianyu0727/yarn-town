/**
 * 抓一下单文件版里那三条 ERR_FILE_NOT_FOUND 到底是谁。
 *   node scripts/diag-404.mjs
 *
 * 验什么：file 协议直开根目录 毛线小镇.html 时，把所有请求与失败请求
 *   （错误码/资源类型/URL）原样列出来，定位缺失的贴图或字体。
 * 怎么跑：node scripts/diag-404.mjs，不需要 vite dev。
 * 断言什么：无断言；requestfailed 为空才是干净，若有 ERR_FILE_NOT_FOUND
 *   说明单文件漏打包了对应资源。
 * 依赖：根目录那份毛线小镇.html；浏览器取 ./chrome-path.mjs 的 BROWSER。
 * 产物：只有终端两段清单，无截图。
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

// 同时记录全部请求和失败请求：只看失败列表不知道上下文，
// 全量清单能看出「本该发但根本没发」的资源（例如内联 data: 被 CSP 拦掉）。
const fails = []
const reqs = []
page.on('requestfailed', (r) =>
  fails.push(`${r.failure()?.errorText}  ${r.resourceType()}  ${r.url().slice(0, 160)}`),
)
page.on('request', (r) => reqs.push(`${r.resourceType()}  ${r.url().slice(0, 160)}`))
page.on('pageerror', (e) => console.log('[pageerror]', e.message))
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 200))
})

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

await page.goto(URL, { waitUntil: 'load' })
await wait(2500)

console.log('--- 总共发出请求 ---')
console.log(reqs.length ? reqs.join('\n') : 'none')
console.log('--- requestfailed ---')
console.log(fails.length ? fails.join('\n') : 'none')

await browser.close()
