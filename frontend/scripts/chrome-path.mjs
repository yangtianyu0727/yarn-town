/**
 * 无头浏览器路径解析
 *
 * 以前 45 个脚本各自硬编码 Temp 下 puppeteer 下载的路径
 * （…/pptr-browsers/chromium/win64-1726590/chrome-win/chrome.exe）。
 * Windows 清理临时目录之后整条验收链路直接报「Browser was not found」。
 * 现在统一走这里：环境变量 > pptr 缓存里任意版本 > 系统 Chrome > Edge。
 *
 * 缓存被清光了就重新下：
 *   npx @puppeteer/browsers install chrome@stable --path "C:/Users/Lenovo/AppData/Local/Temp/pptr-browsers"
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = 'C:/Users/Lenovo/AppData/Local/Temp/pptr-browsers'

const candidates = []
if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH)

// pptr 下下来的 chrome / chromium：目录是 <ROOT>/<chrome|chromium>/win64-<版本>/…
// 注意没有中间的 win64 目录，版本目录本身就叫 win64-xxx
for (const [sub, tail] of [
  ['chrome', join('chrome-win64', 'chrome.exe')],
  ['chromium', join('chrome-win', 'chrome.exe')],
]) {
  const base = join(ROOT, sub)
  if (!existsSync(base)) continue
  const versions = readdirSync(base)
    .filter((d) => d.startsWith('win64'))
    .sort()
    .reverse()
  for (const v of versions) candidates.push(join(base, v, tail))
}

// 最后兜底系统安装的 Chrome 与 Edge；Edge 在这台机器 headless 起不来，
// 所以只有前三档全落空时才会轮到它，真轮到基本等于本次验收跑不了。
candidates.push(
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
)

export const BROWSER = candidates.find((p) => p && existsSync(p))

if (!BROWSER) {
  throw new Error(
    '找不到可用的无头浏览器。先装一个：\n' +
      '  npx @puppeteer/browsers install chrome@stable --path "' +
      ROOT +
      '"\n或在环境变量 CHROME_PATH 里指一个 chrome.exe。',
  )
}
