import { createServer } from 'vite'

// 用 vite 的 SSR 加载器读 TS 源码，脚本跑的就是游戏里跑的那份逻辑
const server = await createServer({ server: { middlewareMode: true }, logLevel: 'error' })
const { buildLevel } = await server.ssrLoadModule('/src/game/level/generate.ts')
const { PATTERNS } = await server.ssrLoadModule('/src/game/level/patterns.ts')
const { TRAY_SIZE, starsFor } = await server.ssrLoadModule('/src/game/design.ts')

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
