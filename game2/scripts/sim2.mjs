/**
 * 蒙特卡洛模拟：每种图案 × 两种打法各跑 100 局，统计胜率、步数、峰值、星级。
 *
 * 跑法：`node scripts/sim2.mjs`（不需要 dev server —— 用 vite 的
 *       `ssrLoadModule` 直接读 TS 源码，跑的就是游戏里那份 buildLevel / starsFor，
 *       所以改完关卡逻辑这里立刻跟着变）。
 *
 * 两种打法：
 *   smart  —— 有能吸的球时，挑「列底露得最多」的颜色（一次容易缠满 3 块）；
 *             都吸不到时，挑槽里已有同色最多的那颗，尽量不占新格子。
 *   random —— 在能吸的球里随机挑，用来量「乱点也能赢吗」。
 *
 * 判据：图案拆空 = 胜；槽满 7 颗 / 球点完了还吸不动 = 负。
 *
 * ⚠️ 这里的峰值比浏览器实测**低约 1 颗**：模拟中球是一步落进槽的，
 *    没有「上一颗还在飞、下一颗又落进来」的瞬时高点。三星判定以浏览器为准
 *    （check-finish-all 读结算弹窗里那句「最多时只有 N 颗」）。
 *
 * 输出：每个图案两行（smart / random），末尾是峰值直方图、星级分布与失败原因。
 * 断言什么：无断言，纯统计；关注 smart 胜率应为 100%、失败原因只有 random 才出现。
 * 产物：只有终端输出，不截图、不写文件。
 */
import { createServer } from 'vite'

// 用 vite 的 SSR 加载器读 TS 源码，脚本跑的就是游戏里跑的那份逻辑
const server = await createServer({ server: { middlewareMode: true }, logLevel: 'error' })
const { buildLevel } = await server.ssrLoadModule('/src/game/level/generate.ts')
const { PATTERNS } = await server.ssrLoadModule('/src/game/level/patterns.ts')
const { TRAY_SIZE, starsFor } = await server.ssrLoadModule('/src/game/design.ts')

/**
 * 固定种子的线性同余随机数。
 *
 * 每局用 `s * 7919 + 13` 派生种子，同一个图案每次跑出来的 100 局完全一样 ——
 * 改了机制之后，胜率变化只可能来自代码，不会来自运气。
 */
function rngFactory(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/**
 * 完整复刻 LevelOverlay 的玩法：
 *   · 只有每列最底下的块能被吸
 *   · 一颗球 3 点缠绕量，吸不满就把剩下的带进候补槽
 *   · 槽里满了 7 颗算输
 */
function play(pattern, seed, strategy) {
  const rand = rngFactory(seed)
  const data = buildLevel(pattern)
  const columns = data.columns.map((c) => c.map((x) => x.color))
  const piles = data.piles.map((p) => p.map((b) => ({ ...b })))
  let tray = []
  let peak = 0
  let steps = 0
  let drops = 0

  const exposedOf = (color) => {
    const out = []
    columns.forEach((col, i) => {
      if (col[0] === color) out.push(i)
    })
    return out
  }
  const absorb = (color, max) => {
    const ex = exposedOf(color)
    const take = Math.min(max, ex.length)
    if (take <= 0) return 0
    for (const i of ex.slice(0, take)) columns[i].shift()
    return take
  }
  const drainTray = () => {
    for (let g = 0; g < 40; g++) {
      const at = tray.findIndex((b) => exposedOf(b.color).length > 0)
      if (at < 0) return
      const ball = tray[at]
      const take = absorb(ball.color, ball.left)
      if (take <= 0) return
      ball.left -= take
      if (ball.left <= 0) tray = tray.filter((_, k) => k !== at)
    }
  }

  while (steps < 600) {
    // 每步先查「是不是已经拆空」，再查「球点完了没有」；
    // 两步之间的 drainTray 模拟「已在槽里的球被新露出的同色块吸走」，必须紧跟着做，
    // 否则会误判 tray-full。
    if (columns.every((c) => c.length === 0)) {
      return {
        win: true,
        peak,
        steps,
        drops,
        leftBalls: piles.reduce((n, p) => n + p.length, 0),
        leftTray: tray.length,
        colors: data.colorCount,
        reason: 'clear',
      }
    }
    const tops = piles.map((q, i) => ({ i, b: q[0] })).filter((t) => t.b !== undefined)
    if (!tops.length) {
      drainTray()
      if (columns.every((c) => c.length === 0)) {
        return { win: true, peak, steps, drops, leftBalls: 0, leftTray: tray.length, colors: data.colorCount, reason: 'clear' }
      }
      return { win: false, peak, steps, drops, reason: 'no-balls' }
    }

    const usable = tops.filter((t) => exposedOf(t.b.color).length > 0)
    let pick
    if (usable.length) {
      // 高手会挑「列底露得最多」的颜色，一次缠满 3 块；懒人只挑第一个能用的
      pick =
        strategy === 'random'
          ? usable[Math.floor(rand() * usable.length)]
          : usable.reduce((a, b) =>
              exposedOf(b.b.color).length > exposedOf(a.b.color).length ? b : a,
            )
    } else if (strategy === 'random') {
      pick = tops[Math.floor(rand() * tops.length)]
    } else {
      // 一个都用不上：挑槽里已有同色最多的那颗，尽量不占新格子
      const cnt = new Map()
      for (const b of tray) cnt.set(b.color, (cnt.get(b.color) ?? 0) + 1)
      pick = [...tops].sort((a, b) => (cnt.get(b.b.color) ?? 0) - (cnt.get(a.b.color) ?? 0))[0]
    }

    const ball = piles[pick.i][0]
    piles[pick.i].shift()
    const take = absorb(ball.color, ball.left)
    ball.left -= take
    if (ball.left > 0) {
      tray.push(ball)
      drops++
      if (tray.length > peak) peak = tray.length
      if (tray.length >= TRAY_SIZE) {
        return { win: false, peak, steps, drops, reason: 'tray-full' }
      }
    }
    drainTray()
    steps++
  }
  return { win: false, peak, steps, drops, reason: 'timeout' }
}

for (const pat of PATTERNS) {
  for (const strategy of ['smart', 'random']) {
    let wins = 0
    let stepsSum = 0
    let dropsSum = 0
    let peakSum = 0
    let leftBallSum = 0
    let leftTraySum = 0
    const hist = {}
    const starHist = {}
    const reasons = {}
    const N = 100
    for (let s = 0; s < N; s++) {
      const r = play(pat, s * 7919 + 13, strategy)
      if (r.win) {
        wins++
        if (strategy === 'smart') {
          const st = starsFor(r.peak, r.colors)
          starHist[st] = (starHist[st] ?? 0) + 1
        }
        leftBallSum += r.leftBalls
        leftTraySum += r.leftTray
      } else reasons[r.reason] = (reasons[r.reason] ?? 0) + 1
      stepsSum += r.steps
      dropsSum += r.drops
      peakSum += r.peak
      hist[r.peak] = (hist[r.peak] ?? 0) + 1
    }
    console.log(
      `${pat.id.padEnd(7)} ${strategy.padEnd(6)} 胜 ${String(wins).padStart(3)}/${N}` +
        ` 步数 ${(stepsSum / N).toFixed(0)} 落槽 ${(dropsSum / N).toFixed(1)}` +
        ` 峰值 ${(peakSum / N).toFixed(1)} ${JSON.stringify(hist)}` +
        ` 收尾剩球 ${wins ? (leftBallSum / wins).toFixed(1) : '-'}/${wins ? (leftTraySum / wins).toFixed(1) : '-'}` +
        (strategy === 'smart' ? ' 星 ' + JSON.stringify(starHist) : '') +
        (Object.keys(reasons).length ? ' ' + JSON.stringify(reasons) : ''),
    )
  }
}

await server.close()
