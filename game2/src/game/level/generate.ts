/**
 * 关卡生成：图案 → 列结构 → 球池
 *
 * 玩法是三件事的组合：
 *
 * 1. 图案开局就是满色的，玩家要把它拆空。
 * 2. **只有每一列最底下那一块能被吸走**，吸掉后这一列上面的方块往下走一格。
 * 3. **一颗线球的缠绕量是 3 块**：点它就把露在列底的同色方块吸上来，
 *    一次最多 3 块；吸不满 3 块，球就带着剩下的缠绕量落进候补槽，
 *    等这种颜色再露到列底时接着吸，缠满 3 块才消失。候补槽塞满 7 颗算输。
 *
 * 「缠绕量」是这一版最关键的一条：每颗球的缠绕量加起来**正好等于图案的块数**，
 * 所以图案拆空的那一刻，球堆和候补槽里一颗球都不会剩 —— 不会出现
 * 「图案没了、下面还堆着半池子球」的收尾。
 */
import { PILE_COUNT, YARN_COLORS } from '../design'
import { CHAR_TO_COLOR, PATTERN_SIZE, type PatternDef } from './patterns'

/** 一块等待被拆下的毛线 */
export interface YarnCell {
  color: number
  /** 当前所在行，下塌时会变 */
  row: number
}

/** 一颗线球。left 是它还剩几块可吸 —— 吸到 0 才消失 */
export interface BallSeed {
  color: number
  left: number
}

export interface LevelData {
  /** columns[col] 从下往上排，columns[col][0] 就是这一列唯一能被吸走的那块 */
  columns: YarnCell[][]
  /** piles[p][0] 是堆顶（唯一可点），越往后越深 */
  piles: BallSeed[][]
  totalBalls: number
  totalBlocks: number
  /** 这一幅用了几种颜色 —— 星级门槛要按它放宽，见 design.ts 的 starsFor */
  colorCount: number
}

/** 一颗球能吸几块 */
export const BALL_CAPACITY = 3

/**
 * 发牌：按颜色轮流取，再轮流铺到各堆。
 *
 * 「按颜色轮流取」是为了让每种颜色都铺到最上层。一关只发三四十颗球，
 * 而底部同时可能露着两三种颜色；如果洗完牌直接发，数量少的颜色
 * （比如猫的鼻子只有 2 块）可能整批压在第二层，那一段就点不动了。
 *
 * 试过「按图案层次给颜色排序再发」，堆顶会清一色变成同一种颜色，
 * 一旦这个颜色暂时用不上就全卡住，胜率反而从 100% 掉到 0，已废弃。
 */
function dealBalls(pool: BallSeed[]): BallSeed[][] {
  const groups = new Map<number, BallSeed[]>()
  for (const ball of pool) {
    const arr = groups.get(ball.color)
    if (arr) arr.push(ball)
    else groups.set(ball.color, [ball])
  }

  const queue: BallSeed[] = []
  let drained = false
  while (!drained) {
    drained = true
    for (const arr of groups.values()) {
      const next = arr.shift()
      if (next) {
        queue.push(next)
        drained = false
      }
    }
  }

  const piles: BallSeed[][] = Array.from({ length: PILE_COUNT }, () => [])
  queue.forEach((ball, i) => {
    piles[i % PILE_COUNT]?.push(ball)
  })
  return piles
}

export function buildLevel(pattern: PatternDef): LevelData {
  const columns: YarnCell[][] = []
  // 按色板长度开桶，不再写死 6 —— v3.0 加到 10 色，写死的话
  // 后面四种颜色的计数会落到 undefined，整幅图一个球都发不出来
  const colorTotals = new Array<number>(YARN_COLORS.length).fill(0)

  for (let col = 0; col < PATTERN_SIZE; col++) {
    const stack: YarnCell[] = []
    // 从最底下一行往上收，这样 stack[0] 就是这一列露在最外面的那块
    for (let row = PATTERN_SIZE - 1; row >= 0; row--) {
      const ch = pattern.rows[row]?.[col]
      const color = ch ? CHAR_TO_COLOR[ch] : undefined
      if (color === undefined) continue
      stack.push({ color, row })
      colorTotals[color] = (colorTotals[color] ?? 0) + 1
    }
    columns.push(stack)
  }

  // 缠绕量守恒：某色 N 块，就发「N ÷ 3」颗球。
  // 除不尽的余数（1 或 2 块）单独补一颗只有 1～2 点缠绕量的小球，
  // 这样每种颜色的缠绕量之和严格等于块数，收尾时不会剩下用不掉的整球。
  const pool: BallSeed[] = []
  colorTotals.forEach((n, color) => {
    if (n <= 0) return
    const full = Math.floor(n / BALL_CAPACITY)
    for (let i = 0; i < full; i++) pool.push({ color, left: BALL_CAPACITY })
    const rest = n % BALL_CAPACITY
    if (rest > 0) pool.push({ color, left: rest })
  })

  const totalBlocks = colorTotals.reduce((a, b) => a + b, 0)
  const colorCount = colorTotals.filter((n) => n > 0).length
  const piles = dealBalls(pool)

  return { columns, piles, totalBalls: pool.length, totalBlocks, colorCount }
}
