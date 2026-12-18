<script setup lang="ts">
/**
 * 缠毛线关卡
 *
 * 三段结构：
 *   上方 —— 14×14 的像素图案，开局就是满色的
 *   中间 —— 7 格候补槽，吸不动的球先落这儿，塞满就输
 *   下方 —— 18 堆线球（6 列 × 3 行），每堆只有最上面那颗能点
 *
 * 核心规则：
 *   · 图案里**只有每一列最底下那一块**能被吸走
 *   · **一颗线球的缠绕量是 3 块**：点它就把露在列底的同色方块吸上来，最多 3 块
 *   · 吸不满 3 块，球带着剩下的缠绕量落进候补槽，等这种颜色再露到列底时接着吸，
 *     缠满 3 块才消失
 *   · 列底一颗该色都没有时点它，球直接进候补槽；候补槽塞满 7 颗算输
 *   · 吸掉一块后，这一列上面的方块往下走一格
 *   · 图案拆空 = 通关
 *
 * 缠绕量守恒：所有球的缠绕量加起来正好等于图案块数，
 * 所以图案拆空的那一刻，下面一颗球都不会剩 —— 不会出现「图案没了、底下还一堆球」。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useGame } from '@/stores/useGame'
import {
  PILE_COLS,
  PILE_ROWS,
  TRAY_SIZE,
  YARN_COLORS,
  starsFor,
} from '@/game/design'
import { PATTERN_SIZE, patternFor } from '@/game/level/patterns'
import { BALL_CAPACITY, buildLevel } from '@/game/level/generate'

const emit = defineEmits<{ exit: []; woven: [] }>()
const store = useGame()

interface Ball {
  id: number
  color: number
  /** 还剩几块可用（1–3），吸到 0 这颗球就没了 */
  left: number
  /**
   * 正在这一下里被缠（方块还在往它身上飞）。
   * 这种球只是「过场」占着格子，不算真正在槽里等 —— 既不抬峰值也不判负，
   * 缠满就走，所以它不会让难度变松或变紧。
   */
  collecting?: boolean
}

/** 球堆里露出来的那几颗（最多 3 层），只给模板看，不含整摞数据 */
interface BallView {
  id: number
  color: number
  left: number
  level: number
}

/** 一摞球：count 是整摞还剩几颗，visible 只取最上面 PEEK 颗来画 */
interface PileView {
  count: number
  visible: BallView[]
}

/** 图案上的一块毛线，row 会随着下塌改变，id 不变 */
interface YarnBlock {
  id: number
  color: number
  row: number
  col: number
}

/**
 * 正在飞向线球的那一块。
 *
 * dx / dy 是「从这一格的中心，到被点的那颗线球中心」的像素位移 ——
 * 点球的当下量一次屏幕坐标算出来，之后纯 CSS 跑动画（translate 到 dx/dy、
 * 一路缩小打转），不在 JS 里逐帧改位置。
 *
 * delay 让 3 块依次出发（第 2 块晚 58ms、第 3 块晚 116ms），
 * 一起飞会像一巴掌拍下去，依次飞才像被线一点点收进去。
 */
interface FlyBlock extends YarnBlock {
  dx: number
  dy: number
  delay: number
}

/** 线球被缠住时冒的那一圈光 */
interface Spark {
  id: number
  /** 相对 .level 容器的坐标 */
  x: number
  y: number
  color: number
  /** 这颗球被这一下缠满了 —— 光更大一圈 */
  big: boolean
}

/**
 * 从球堆滑向候补槽的那颗球。
 *
 * 点下去的球先离开球堆、滑进候选格里，等它落进格子之后，
 * 图案上的方块才从这个格子的位置往它身上飞 —— 所以「被收进框里」这件事
 * 有了一个真实的落点，而不是点完球就凭空消失。
 */
interface Travel {
  id: number
  color: number
  /** 起点，相对 .level 容器 */
  x: number
  y: number
  dx: number
  dy: number
}

const levelNo = ref(1)
const patternName = ref('')
/** columns[col] 从下往上排，[0] 是这一列唯一能被吸走的那块 */
const columns = ref<YarnBlock[][]>([])
/** 正在被吸走的块，飞完就丢掉 */
const flying = ref<FlyBlock[]>([])
/** 线球那头冒的光圈 */
const sparks = ref<Spark[]>([])
/** 正从球堆滑向候补槽的球 */
const travels = ref<Travel[]>([])
/**
 * 已经被「预定」的格位。球滑过去要 220ms，这期间格子还是空的，
 * 不预定的话连点两颗会抢同一格，后落的那颗把先落的覆盖掉 —— 缠绕量就漏了。
 */
const reserved = ref<number[]>([])
/** 刚被缠满、正在「鼓一下」的球 id */
const banging = ref<number[]>([])
const piles = ref<Ball[][]>([])
const totalBlocks = ref(0)
/** 这一幅用了几种颜色，星级门槛要用 */
const colorCount = ref(6)
/**
 * 候补槽按「格」存，不再是一个压缩过的数组 —— 因为球要先落进某一格、
 * 再从那一格被收掉，位置必须固定住。空格子是 null。
 */
const tray = ref<(Ball | null)[]>(Array.from({ length: TRAY_SIZE }, () => null))
const peak = ref(0)
const shakeTray = ref(false)
const status = ref<'playing' | 'won' | 'lost'>('playing')
const result = ref<{ stars: number; gained: number } | null>(null)
const elapsed = ref(0)
const artFlash = ref(false)
const modalUp = ref(false)
/** 量屏幕坐标用的两个容器：图案区、整页 */
const artEl = ref<HTMLElement | null>(null)
const levelEl = ref<HTMLElement | null>(null)

let timer = 0
let settled = false
let ballSeq = 0
let flySeq = 0
let sparkSeq = 0
let travelSeq = 0
let modalTimer = 0
let shakeTimer = 0

function hex(n: number): string {
  return `#${n.toString(16).padStart(6, '0')}`
}

/* ---------------------------------------------------------------- 开局 */

function startLevel(): void {
  const pattern = patternFor(store.level)
  const data = buildLevel(pattern)

  levelNo.value = store.level
  patternName.value = pattern.name
  totalBlocks.value = data.totalBlocks
  colorCount.value = data.colorCount

  ballSeq = 0
  piles.value = data.piles.map((queue) =>
    queue.map((seed) => ({ id: ballSeq++, color: seed.color, left: seed.left })),
  )

  flySeq = 100000
  columns.value = data.columns.map((stack, col) =>
    stack.map((cell) => ({ id: flySeq++, color: cell.color, row: cell.row, col })),
  )
  flying.value = []
  sparks.value = []
  travels.value = []
  reserved.value = []
  banging.value = []

  tray.value = Array.from({ length: TRAY_SIZE }, () => null)
  peak.value = 0
  status.value = 'playing'
  result.value = null
  elapsed.value = 0
  settled = false
  modalUp.value = false
  window.clearTimeout(modalTimer)
  window.clearTimeout(shakeTimer)
}

/* ---------------------------------------------------------------- 图案 */

/**
 * 摊平成一份清单给模板画。
 *
 * 每一块的 key 用它的 id（而不是 `${row}-${col}`）—— 下塌时 row 会变，
 * 用行列做 key 会让 Vue 把整列方块当成新节点重建，CSS 的 top 过渡就断了，
 * 看起来是方块瞬间闪到新位置，而不是往下滑一格。
 */
const visibleBlocks = computed(() => {
  const out: YarnBlock[] = []
  for (const col of columns.value) {
    for (const b of col) out.push(b)
  }
  return out
})

/** 图案上还剩多少块（所有列的长度加起来）—— 归零就是通关 */
const leftBlocks = computed(() =>
  columns.value.reduce((n, col) => n + col.length, 0),
)

/** 顶部「已拆 N%」：按块数算，不看颜色，跟通关判定同一口径 */
const donePercent = computed(() =>
  totalBlocks.value === 0
    ? 0
    : Math.round(((totalBlocks.value - leftBlocks.value) / totalBlocks.value) * 100),
)

/** 每色还剩几块 */
const legend = computed(() => {
  const map = new Map<number, number>()
  for (const col of columns.value) {
    for (const b of col) map.set(b.color, (map.get(b.color) ?? 0) + 1)
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([color, left]) => ({
      color,
      left,
      body: YARN_COLORS[color]?.body ?? 0xcccccc,
      name: YARN_COLORS[color]?.name ?? '',
    }))
})

/** 现在露在每列最底下的块有哪几种颜色、各几个 */
const exposedTally = computed(() => {
  const map = new Map<number, number>()
  for (const col of columns.value) {
    const bottom = col[0]
    if (!bottom) continue
    map.set(bottom.color, (map.get(bottom.color) ?? 0) + 1)
  }
  return map
})

/**
 * 一块方块的位置，交给 CSS 变量。
 *
 * 只用 `--row` / `--col` 两个变量、由 CSS 的 `left/top` 换算，
 * 所以下塌时改 row 就能触发 `transition: top`，不用在 JS 里算像素。
 */
function cellStyle(b: YarnBlock): Record<string, string> {
  return { '--row': String(b.row), '--col': String(b.col) }
}

/** 被吸走的那一块：除了自己的格子，还要带上「飞向哪个球」的位移和出发延迟 */
function flyStyle(b: FlyBlock): Record<string, string> {
  return {
    '--row': String(b.row),
    '--col': String(b.col),
    '--dx': `${b.dx}px`,
    '--dy': `${b.dy}px`,
    '--delay': `${b.delay}ms`,
  }
}

function chipStyle(color: number): Record<string, string> {
  const yarn = YARN_COLORS[color] ?? YARN_COLORS[0]
  if (!yarn) return {}
  const body = hex(yarn.body)
  const dark = hex(yarn.dark)
  // 白色斜纹原来是 .18，在 15px 的小格子上会糊成一层灰，把颜色洗成粉白 ——
  // 压到 .12 之后色相才立得住；底部再用深色收一道边，方块之间才分得开
  return {
    backgroundImage: `repeating-linear-gradient(48deg, rgba(255,255,255,.12) 0 1.6px, rgba(255,255,255,0) 1.6px 3.6px), linear-gradient(154deg, ${body} 0%, ${body} 66%, ${dark} 100%)`,
    boxShadow: `inset 0 0 0 0.5px ${dark}59, inset 0 -1px 0 ${dark}4d, inset 0 1px 0 rgba(255,255,255,.26)`,
  }
}

/* ---------------------------------------------------------------- 吸收 */

/** 一块毛线飞进线球要多久（毫秒，必须和 CSS 里 reel 动画的时长一致） */
const FLY_TIME = 440
/** 三块之间的出发间隔：一起飞像一巴掌拍下去，依次飞才像被线收进去 */
const FLY_STAGGER = 50
/** 球从球堆滑进候补槽要多久（必须和 CSS 里 slide 动画的时长一致） */
const SLIDE_TIME = 220
/** 缠满的那一下：球先鼓一下再消失，不要走得太急 */
const BANG_TIME = 150

/** 屏幕坐标上的一个点 —— 方块往这儿飞，光圈也在这儿冒 */
interface Aim {
  x: number
  y: number
}

/** 取某个元素中心的屏幕坐标 */
function centerOf(el: Element | null | undefined): Aim | null {
  if (!el) return null
  const r = el.getBoundingClientRect()
  if (!r.width || !r.height) return null
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

/**
 * 线球那一头的光圈。
 *
 * 一定要等方块飞到才冒，不能点下去就冒 —— 冒早了看起来是「点球 = 炸一下」，
 * 冒在落点才像「三块线被收进这颗球里」。delay 由调用方按飞行时长算好。
 */
function pulse(aim: Aim | null, color: number, big: boolean, delay: number): void {
  const box = levelEl.value
  if (!aim || !box) return
  const rect = box.getBoundingClientRect()
  const id = ++sparkSeq
  window.setTimeout(() => {
    sparks.value = [
      ...sparks.value,
      { id, x: aim.x - rect.left, y: aim.y - rect.top, color, big },
    ]
    window.setTimeout(
      () => {
        sparks.value = sparks.value.filter((s) => s.id !== id)
      },
      big ? 760 : 560,
    )
  }, Math.max(0, delay))
}

/** 该色现在露在列底的块所在列号 */
function exposedOf(color: number): number[] {
  const out: number[] = []
  columns.value.forEach((col, i) => {
    const bottom = col[0]
    if (bottom && bottom.color === color) out.push(i)
  })
  return out
}

/**
 * 把这色露在列底的方块吸走，最多 max 块，返回实际吸了几块。
 * 只吸「每列最底下那一块」，吸掉后这一列上面的整体往下走一格。
 *
 * `aim` 是被点的那颗线球的屏幕坐标。每一块都单独算一次「我这一格中心 → 球心」
 * 的位移，所以三块是从三个不同方向收进去的，而不是排队走同一条直线。
 */
function absorb(color: number, max: number, aim: Aim | null): number {
  const exposed = exposedOf(color)
  const take = Math.min(max, exposed.length)
  if (take <= 0) return 0

  // 图案当前的格子边长，用来把「第几列第几行」折算成屏幕像素
  const artRect = artEl.value?.getBoundingClientRect()
  const cell = artRect ? artRect.width / PATTERN_SIZE : 0

  const batch: FlyBlock[] = []
  // 固定按列号从左往右取，不随机。随机挑列会把某几列吸穿，
  // 剩下的同色被压在上面露不出来，模拟里胜率直接崩掉。
  exposed.slice(0, take).forEach((i, k) => {
    const stack = columns.value[i]
    if (!stack) return
    const block = stack.shift()
    if (!block) return
    // 这一列上面剩下的整体往下走一格
    for (const b of stack) b.row += 1

    let dx = 0
    let dy = 0
    if (artRect && aim && cell > 0) {
      const cx = artRect.left + (block.col + 0.5) * cell
      const cy = artRect.top + (block.row + 0.5) * cell
      dx = Math.round(aim.x - cx)
      dy = Math.round(aim.y - cy)
    }
    batch.push({ ...block, dx, dy, delay: k * FLY_STAGGER })
  })

  flying.value = [...flying.value, ...batch]
  // 只清这一批：原来用同一个计时器清全部，快速连点会把前一批提前清掉
  const ids = new Set(batch.map((b) => b.id))
  window.setTimeout(
    () => {
      flying.value = flying.value.filter((b) => !ids.has(b.id))
    },
    FLY_TIME + FLY_STAGGER * batch.length + 160,
  )

  return take
}

/** 这种颜色现在有没有露在某一列的底下 —— 没有就点不出东西，球只能进槽 */
function canAbsorb(color: number): boolean {
  return exposedOf(color).length > 0
}

/** 槽里真正在等的球有几颗 —— 正在被缠的过场球不算 */
const waitingCount = computed(() => tray.value.filter((b) => b && !b.collecting).length)

/** 候补槽里第一个空格子（已预定出去的不算），点了球就往这儿落 */
function freeSlot(): number {
  return tray.value.findIndex((b, i) => b === null && !reserved.value.includes(i))
}

/**
 * 记峰值 —— 星级只看这一个数。
 *
 * 峰值必须在**球真正落进格子之后**更新（见 settleSlot），
 * 不能在点下去的那一刻算：那时球还在飞，槽里那个格子不算占着。
 * 反过来，`collecting` 的过场球不算，所以缠满即走的那一下不会把峰值抬高。
 */
function updatePeak(): void {
  if (waitingCount.value > peak.value) peak.value = waitingCount.value
}

/**
 * 方块落进这一格之后才结算：冒光、球鼓一下。
 * 缠满 3 块 → 停一拍再消失；没缠满 → 留在这一格里带着剩余点数继续等。
 */
function settleSlot(
  ballId: number,
  color: number,
  aim: Aim | null,
  left: number,
): void {
  // 按 id 找，不信调用方传来的槽位号 —— 格子可能已经被别的球用过
  const slot = tray.value.findIndex((b) => b?.id === ballId)
  if (slot < 0) return
  const cur = tray.value[slot]
  if (!cur) return

  // 光就在击中的这一刻冒（不再往后推延迟，因为这儿已经是落地时刻）
  pulse(aim, color, left <= 0, 0)

  if (left <= 0) {
    banging.value = [...banging.value, ballId]
    window.setTimeout(() => {
      banging.value = banging.value.filter((id) => id !== ballId)
      tray.value = tray.value.map((b, i) => (i === slot ? null : b))
      updatePeak()
      drainTray()
      settle()
    }, BANG_TIME)
    return
  }

  tray.value = tray.value.map((b, i) => (i === slot ? { ...cur, left, collecting: false } : b))
  updatePeak()
  nudgeTray()
  drainTray()
  settle()
}

/**
 * 图案变了，槽里没缠满的球再试一遍。
 * 落点是它自己那一格 —— 所以看起来是「框里那颗球又在往身上收线」。
 */
function drainTray(): void {
  if (status.value !== 'playing') return
  let guard = 0
  while (guard++ < 40) {
    const slot = tray.value.findIndex((b) => !!b && !b.collecting && canAbsorb(b.color))
    if (slot < 0) break
    const ball = tray.value[slot]
    if (!ball) break

    const aim = centerOf(levelEl.value?.querySelector(`.slot[data-slot="${slot}"]`))
    const take = absorb(ball.color, ball.left, aim)
    if (take <= 0) break

    const left = ball.left - take
    tray.value = tray.value.map((b, i) => (i === slot ? { ...ball, left, collecting: true } : b))
    window.setTimeout(
      () => settleSlot(ball.id, ball.color, aim, left),
      FLY_TIME + FLY_STAGGER * (take - 1) + 30,
    )
  }
}

/* ---------------------------------------------------------------- 线球堆 */

/**
 * 一摞只画最上面 3 颗。
 *
 * 一关发 28–42 颗球、摊到 18 摞，每摞 2–3 颗 —— 3 层刚好把一摞画完，
 * 画更多层在小屏上会叠成一根柱子，反而看不出还剩几颗（右上角的数字负责说数量）。
 */
const PEEK = 3

const pileViews = computed<PileView[]>(() =>
  piles.value.map((queue) => ({
    count: queue.length,
    visible: queue.slice(0, PEEK).map((ball, level) => ({
      id: ball.id,
      color: ball.color,
      left: ball.left,
      level,
    })),
  })),
)

/** 球堆里还剩多少颗（不含槽里的） */
const leftBalls = computed(() => piles.value.reduce((n, queue) => n + queue.length, 0))

/** 候补槽的 7 个格子，空格是 null；位置就是格位号，不再压缩 */
const trayViews = computed<(Ball | null)[]>(() => tray.value)

/** 整局还剩多少缠绕量：每颗球还能吸几块加起来 */
const leftCapacity = computed(
  () =>
    piles.value.reduce((n, queue) => n + queue.reduce((m, b) => m + b.left, 0), 0) +
    tray.value.reduce((n, b) => n + (b ? b.left : 0), 0),
)

/**
 * 还剩几个空格，用来点亮告警。
 *
 * 按「真正在等的球」算，过场球（正在收线的）不占格 ——
 * 否则刚点完一颗、它正在缠的时候会误报「只剩 1 格」，玩家以为要输了。
 */
const trayLeft = computed(() => TRAY_SIZE - waitingCount.value)

/**
 * 线球的质感：三圈叠出来 —— 左上高光、两道交叉的斜纹（毛线的缠绕）、
 * 底下一圈暗压住轮廓。原来只是一个纯色圆加高光，摆一屏像一堆塑料珠子。
 */
function yarnStyle(color: number): Record<string, string> {
  const yarn = YARN_COLORS[color] ?? YARN_COLORS[0]
  if (!yarn) return {}
  return {
    backgroundImage: [
      'radial-gradient(circle at 33% 25%, rgba(255,255,255,.8) 0%, rgba(255,255,255,.24) 24%, rgba(255,255,255,0) 50%)',
      'repeating-linear-gradient(42deg, rgba(255,255,255,.22) 0 1.5px, rgba(255,255,255,0) 1.5px 3.4px)',
      'repeating-linear-gradient(-26deg, rgba(0,0,0,.11) 0 1.5px, rgba(0,0,0,0) 1.5px 3.6px)',
      `radial-gradient(circle at 50% 116%, rgba(0,0,0,.22) 0%, rgba(0,0,0,0) 54%)`,
      `radial-gradient(circle at 50% 45%, ${hex(yarn.body)} 0%, ${hex(yarn.body)} 62%, ${hex(yarn.dark)} 100%)`,
    ].join(', '),
    boxShadow: `inset 0 -2px 3px ${hex(yarn.dark)}88, inset 0 2px 2px rgba(255,255,255,.35), 0 2px 4px rgba(70,52,32,.18)`,
  }
}

/**
 * 一摞球里第 level 层的位置。
 *
 * 每深一层往上抬 13%、缩一圈（见模板里的 .ball 尺寸），
 * 所以一摞看起来是斜着叠的，不是正上正下压成一条线 —— 正上正下会互相完全遮住，
 * 只剩最上面一颗看得见。
 */
function ballStyle(ball: BallView): Record<string, string> {
  const bottom = ball.level === 0 ? 26 : ball.level === 1 ? 13 : 0
  return {
    ...yarnStyle(ball.color),
    bottom: `${bottom}%`,
    zIndex: String(PEEK - ball.level),
  }
}

/* ---------------------------------------------------------------- 操作 */

/**
 * 点一颗线球。
 *
 * 顺序是：球先离开球堆、滑进候补槽里第一个空格 —— 落进格子之后，
 * 图案上那种颜色露在列底的方块才从这个格子往球身上飞。
 * 所以「收纳」有一个看得见的落点：框里那颗球，而不是点完就凭空消失。
 */
function pick(pileIndex: number, ev?: MouseEvent): void {
  if (status.value !== 'playing') return

  const queue = piles.value[pileIndex]
  const ball = queue?.[0]
  if (!queue || !ball) return

  // 得先有个空格子装它；没有格子的时候槽其实已经该判负了
  const slot = freeSlot()
  if (slot < 0) return
  // 滑行这 220ms 里先把格子占住，免得连点两颗抢同一格
  reserved.value = [...reserved.value, slot]

  const box = levelEl.value?.getBoundingClientRect()
  const from = centerOf(ev?.currentTarget as Element | null)
  const to = centerOf(levelEl.value?.querySelector(`.slot[data-slot="${slot}"]`))

  // 先从球堆拿走，下面那颗立刻补位 —— 手感不能等动画
  piles.value[pileIndex] = queue.slice(1)

  /** 球落进格子：这时才开始吸，落点就是这一格 */
  const drop = (): void => {
    reserved.value = reserved.value.filter((i) => i !== slot)
    tray.value = tray.value.map((b, i) => (i === slot ? { ...ball, collecting: true } : b))
    const aim = centerOf(levelEl.value?.querySelector(`.slot[data-slot="${slot}"]`))
    const take = absorb(ball.color, ball.left, aim)
    const left = ball.left - take

    if (take <= 0) {
      // 列底一颗这色都没有：球就是单纯落进槽里等，不是「过场」
      tray.value = tray.value.map((b, i) => (i === slot ? { ...ball, collecting: false } : b))
      updatePeak()
      nudgeTray()
      settle()
      return
    }

    // 剩余量立刻写进这颗球：方块已经从图案上拿掉了，HUD 的缠绕量不能还挂着旧的
    tray.value = tray.value.map((b, i) => (i === slot ? { ...ball, left, collecting: true } : b))
    flashArt()
    window.setTimeout(
      () => settleSlot(ball.id, ball.color, aim, left),
      FLY_TIME + FLY_STAGGER * (take - 1) + 30,
    )
  }

  if (!box || !from || !to) {
    drop()
    return
  }

  const id = ++travelSeq
  travels.value = [
    ...travels.value,
    {
      id,
      color: ball.color,
      x: from.x - box.left,
      y: from.y - box.top,
      dx: to.x - from.x,
      dy: to.y - from.y,
    },
  ]
  window.setTimeout(() => {
    travels.value = travels.value.filter((t) => t.id !== id)
    drop()
  }, SLIDE_TIME)
}

/**
 * 让候补槽抖一下：球落进格子时给一点触觉反馈。
 *
 * 先把 shake 置回 false 再在下一帧置 true —— 同一个类名连续加两次
 * 不会重新触发动画，中间必须有一个「关掉」的瞬间。10ms 够浏览器重排。
 */
function nudgeTray(): void {
  shakeTray.value = false
  window.clearTimeout(shakeTimer)
  shakeTimer = window.setTimeout(() => {
    shakeTray.value = true
  }, 10)
}

/** 图案被吸走方块时轻轻放大一下（1.2%），像布被扯了一下，240ms 收回 */
function flashArt(): void {
  artFlash.value = true
  window.setTimeout(() => {
    artFlash.value = false
  }, 240)
}

/**
 * 把槽里的球往左靠拢，不留空心格。
 * 只在「没有任何球在滑/在收」的时候做 —— 飞行途中挪格子会让落点全错。
 */
function compactTray(): void {
  if (travels.value.length > 0 || tray.value.some((b) => b?.collecting)) return
  const balls = tray.value.filter((b): b is Ball => !!b)
  if (balls.length === TRAY_SIZE) return
  const next: (Ball | null)[] = [
    ...balls,
    ...Array.from({ length: TRAY_SIZE - balls.length }, () => null),
  ]
  if (next.some((b, i) => b !== tray.value[i])) tray.value = next
}

/**
 * 每一步动作之后都调一次，判断这局有没有结束。
 *
 * 三条出路，顺序不能乱：
 * 1. **图案拆空 → 通关**。先 `compactTray()` 收一下槽，再结算；
 *    `settled` 保证只结算一次（否则反复触发的每一步都会加宝石）。
 * 2. **槽里真有 7 颗球 → 判负**。只数 `waitingCount`，正在收线的过场球不算 ——
 *    它们缠满就走，不该背判负的锅。
 * 3. **走不动了 → 判负**：球堆空了、槽里有球、而且槽里没有一颗能吸。
 *
 * 中间那道「还有球在滑/在收就 return」很关键：过场球会让状态在几十毫秒里
 * 处于「球没了、槽里也没东西」的中间态，这时判死会误伤。
 */
function settle(): void {
  if (status.value !== 'playing') return

  compactTray()

  if (leftBlocks.value === 0) {
    status.value = 'won'
    if (!settled) {
      settled = true
      const stars = starsFor(peak.value, colorCount.value)
      emit('woven')
      const gained = store.life.ready && store.order?.target===store.life.dye
        ? store.settleLevel(peak.value, colorCount.value).gained : 0
      result.value = { stars, gained }
      modalTimer = window.setTimeout(() => {
        modalUp.value = true
      }, 1100)
    }
    return
  }

  if (waitingCount.value >= TRAY_SIZE) {
    status.value = 'lost'
    modalUp.value = true
    return
  }

  // 还有球在滑/在收 —— 这些都是过场，先别急着判死
  if (travels.value.length > 0 || tray.value.some((b) => b?.collecting)) return

  // 球都点完了，槽里的也吸不动了 —— 走不动了，算输
  if (
    leftBalls.value === 0 &&
    waitingCount.value > 0 &&
    !tray.value.some((b) => b && canAbsorb(b.color))
  ) {
    status.value = 'lost'
    modalUp.value = true
  }
}

/**
 * 重试与下一关都只是重建这一关 —— 区别不在函数里，而在 store 的 level：
 * 通关时 `settleLevel` 已经把 level + 1，所以「下一关」进来就是新的关卡号；
 * 失败时没结算过，level 没动，重建出来还是这一关。
 */
function retry(): void {
  startLevel()
}


/* ---------------------------------------------------------------- 生命周期 */

/** 进场就开局，同时起一个秒表 —— 计时只是看着玩，不参与星级，也没有倒计时 */
onMounted(() => {
  startLevel()
  timer = window.setInterval(() => {
    if (status.value === 'playing') elapsed.value += 1
  }, 1000)
})

/**
 * 卸载时把三个计时器全部清掉。
 *
 * 尤其是 `modalTimer`（通关后 1.1 秒弹结算窗）：玩家点「回小镇」时它可能还挂着，
 * 不清的话组件已经卸载、回调再去改 `modalUp`，会报对一个已销毁的 ref 赋值。
 */
onBeforeUnmount(() => {
  window.clearInterval(timer)
  window.clearTimeout(modalTimer)
  window.clearTimeout(shakeTimer)
})

/** 计时器显示成 m:ss（只做展示，不影响任何判定） */
const mmss = computed(() => {
  const m = Math.floor(elapsed.value / 60)
  const s = elapsed.value % 60
  return `${m}:${String(s).padStart(2, '0')}`
})
</script>

<template>
  <div ref="levelEl" class="level">
    <!-- 顶栏：回小镇、关卡名、计时（计时只展示，不参与任何判定） -->
    <div class="topbar">
      <button class="ghost" @click="emit('exit')">← 回小镇</button>
      <div class="lv">{{ store.order?.item.name }} · 第 {{ levelNo }} 关 · {{ patternName }}</div>
      <div class="time">{{ mmss }}</div>
    </div>

    <!-- 图案区：头部是完成度与图例（亮起的色 = 此刻露在列底），下面 14×14 的布 -->
    <div class="artWrap">
      <div class="artHead">
        <span class="pct">已拆 {{ donePercent }}%</span>
        <span class="legend">
          <span
            v-for="g in legend"
            :key="g.color"
            class="legendItem"
            :class="{ live: (exposedTally.get(g.color) ?? 0) > 0 }"
            :title="`${g.name}：整幅还剩 ${g.left} 块，露在列底 ${exposedTally.get(g.color) ?? 0} 块`"
          >
            <i class="dot" :style="{ background: hex(g.body) }" />
            <b>{{ g.left }}</b>
          </span>
        </span>
      </div>
      <div class="artFrame">
        <div ref="artEl" class="art" :class="{ flash: artFlash }">
          <div
            v-for="b in visibleBlocks"
            :key="b.id"
            class="artCell"
            :style="cellStyle(b)"
            :data-color="b.color"
            :data-col="b.col"
            :data-row="b.row"
          >
            <i class="chip" :style="chipStyle(b.color)" />
          </div>
          <div
            v-for="b in flying"
            :key="'fly-' + b.id"
            class="artCell flying"
            :style="flyStyle(b)"
          >
            <i class="chip" :style="chipStyle(b.color)" />
          </div>
        </div>
      </div>
    </div>

    <!-- 候补槽：7 格，按格位存（空格是 null）。满 7 颗判负，剩 2 格起空格子开始呼吸 -->
    <div class="trayWrap">
      <div class="tray" :class="{ shake: shakeTray, danger: trayLeft <= 2 }">
        <div
          v-for="(ball, i) in trayViews"
          :key="i"
          class="slot"
          :class="{ filled: ball !== null }"
          :data-slot="i"
        >
          <template v-if="ball">
            <span
              class="yarn small"
              :class="{ receiving: ball.collecting, bang: banging.includes(ball.id) }"
              :style="yarnStyle(ball.color)"
            />
            <span
              v-if="ball.left < BALL_CAPACITY && !ball.collecting"
              class="pips"
              :title="`还能再吸 ${ball.left} 块`"
            >
              <i v-for="k in ball.left" :key="k" />
            </span>
          </template>
        </div>
      </div>
      <div class="trayHint" :class="{ warn: trayLeft <= 2 }">
        {{ trayLeft <= 2 ? `只剩 ${trayLeft} 格了` : `候补槽剩 ${trayLeft} 格` }}
      </div>
    </div>

    <!-- 球堆：6 列 × 3 行，每摞只有 level 0 那颗可点，右上角数字是整摞余量 -->
    <div class="boardWrap">
      <div class="board">
        <div
          v-for="(pile, pi) in pileViews"
          :key="pi"
          class="pile"
          :class="{ empty: pile.count === 0 }"
        >
          <TransitionGroup name="ball">
            <button
              v-for="ball in pile.visible"
              :key="ball.id"
              class="ball"
              :class="{ top: ball.level === 0 }"
              :style="ballStyle(ball)"
              :data-color="ball.color"
              :data-left="ball.left"
              :disabled="ball.level !== 0 || status !== 'playing'"
              @click="pick(pi, $event)"
            >
              <span v-if="ball.left < BALL_CAPACITY" class="pips inBall" :title="`还能再吸 ${ball.left} 块`">
                <i v-for="k in ball.left" :key="k" />
              </span>
              <span v-if="ball.level === 0 && pile.count > 1" class="badge">
                {{ pile.count }}
              </span>
            </button>
          </TransitionGroup>
        </div>
      </div>
    </div>

    <!-- 一行总账：剩几块 / 几颗球 / 缠绕量。缠绕量与剩块数应当始终相等 -->
    <div class="footnote">
      还剩 {{ leftBlocks }} 块没拆 · 线球 {{ leftBalls }} 颗 · 缠绕量 {{ leftCapacity }} 块
    </div>

    <!-- 方块收进线球的那一刻，在球上冒一圈同色光 -->
    <div class="fx" aria-hidden="true">
      <!-- 点了球之后，它先滑进候补槽的格子里 -->
      <span
        v-for="t in travels"
        :key="'t' + t.id"
        class="travel"
        :style="{
          left: t.x + 'px',
          top: t.y + 'px',
          '--tdx': t.dx + 'px',
          '--tdy': t.dy + 'px',
          ...yarnStyle(t.color),
        }"
      />
      <span
        v-for="s in sparks"
        :key="s.id"
        class="spark"
        :class="{ big: s.big }"
        :style="{
          left: s.x + 'px',
          top: s.y + 'px',
          '--c': hex(YARN_COLORS[s.color]?.body ?? 0xdf7a6a),
          '--d': hex(YARN_COLORS[s.color]?.dark ?? 0xa8503f),
        }"
      >
        <i class="ring" />
        <i class="ring r2" />
        <i class="core" />
      </span>
    </div>

    <!-- 结算：通关展示星级与宝石（脚注里那句「最多时只有 N 颗」是星级判据），失败只提示重来 -->
    <div v-if="status !== 'playing' && modalUp" class="modalMask" :class="status">
      <div class="modal">
        <template v-if="status === 'won'">
          <div class="stars">
            <span v-for="i in 3" :key="i" :class="{ lit: i <= (result?.stars ?? 0) }">★</span>
          </div>
          <h2>{{ store.order?.item.name }}织好了</h2>
          <p>送给{{ store.order?.house }}的{{ store.order?.who }}，领取委托报酬。</p>
          <p class="sub">
            「{{ patternName }}」整幅都拆下来了，球堆也正好用完 —— 最多时只有 {{ peak }} 颗球在候补槽里等着
          </p>
          <p class="gain">金币 +{{ result?.gained ?? 0 }}</p>
          <div class="actions">
            <button class="primary" @click="emit('exit')">返回织造坊 · 按 J 送货</button>
          </div>
        </template>
        <template v-else>
          <h2>线缠住了</h2>
          <p class="sub">
            候补槽塞满了。一颗球要缠满 3 块才消失，缠不满就先看准图案「每列最底下那块」的颜色再点。
          </p>
          <div class="actions">
            <button class="primary" @click="retry">再试一次</button>
            <button class="ghost" @click="emit('exit')">回小镇</button>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.level {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 10px 14px 12px;
  color: #4a3b2a;
  font-family: var(--font-ui, 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif);
  /* v3.1：原来是一整片米黄（#f7efdd → #eee2cb），十种颜色摆上去全被染成一个调子。
     现在底子还是暖的，但左上抹一层淡紫、右上抹一层淡蓝、底下透一点桃粉 ——
     冷暖一衬，图案和线球自己就跳出来了，也不用把背景真刷成彩色 */
  background:
    radial-gradient(circle at 16% 4%, rgba(153, 96, 214, 0.2) 0%, rgba(153, 96, 214, 0) 42%),
    radial-gradient(circle at 88% 2%, rgba(74, 156, 232, 0.22) 0%, rgba(74, 156, 232, 0) 40%),
    radial-gradient(circle at 50% 104%, rgba(242, 114, 159, 0.16) 0%, rgba(242, 114, 159, 0) 46%),
    linear-gradient(180deg, #fdfaf3 0%, #f4ebdc 100%);
  overflow: hidden;
  /* 方块飞进球要多久 —— 必须和脚本里的 FLY_TIME（440）保持一致，
     两边不一致会出现「动画还没完就把方块删掉」或者「飞完了还僵在那儿」 */
  --fly-time: 440ms;
}

/* 顶栏：回镇 / 关卡名 / 计时 三件一行排开，两端对齐，宽度跟图案区一致 */
.topbar {
  width: 100%;
  max-width: 560px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex: 0 0 auto;
}
.lv {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.03em;
}
.time {
  font-size: 12px;
  color: #9a8a72;
  font-variant-numeric: tabular-nums;
  min-width: 38px;
  text-align: right;
}
.ghost {
  border: none;
  background: rgba(255, 255, 255, 0.62);
  color: #6b5a44;
  padding: 6px 12px;
  border-radius: 999px;
  font-size: 12px;
  cursor: pointer;
  box-shadow: 0 1px 3px rgba(80, 60, 35, 0.1);
}
.ghost:hover {
  background: rgba(255, 255, 255, 0.9);
}

/* ---------------------------------------------------------------- 图案 */

.artWrap {
  width: 100%;
  max-width: 560px;
  flex: 0 0 auto;
  background: rgba(255, 255, 255, 0.6);
  border-radius: 16px;
  padding: 8px 10px 10px;
  box-shadow: 0 4px 14px rgba(90, 70, 40, 0.07);
}
.artHead {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11px;
  margin-bottom: 5px;
  gap: 8px;
}
.pct {
  color: #b9743f;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.legend {
  display: flex;
  align-items: center;
  gap: 7px;
  /* 十色之后一行放不下，宁可变两行也别把数字挤丢 */
  flex-wrap: wrap;
  row-gap: 2px;
  justify-content: flex-end;
}
.legendItem {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: #a4937a;
  font-variant-numeric: tabular-nums;
  transition: color 0.2s ease;
}
/* 这种颜色现在露在底下的够 3 块，可以吸 —— 数字亮起来 */
.legendItem.live {
  color: #7a6242;
}
.legendItem b {
  font-weight: 600;
  font-size: 11px;
}
.dot {
  display: block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  /* 十色的圆点挤在一行里，得靠白边把相邻的颜色隔开，不然桃粉和朱红挨着会糊成一团 */
  box-shadow:
    0 0 0 1.5px rgba(255, 255, 255, 0.92),
    0 1px 2px rgba(80, 60, 35, 0.2);
}
.legendItem.live .dot {
  box-shadow:
    0 0 0 1.5px rgba(255, 255, 255, 0.95),
    0 0 0 3.5px rgba(184, 51, 42, 0.16);
}

.artFrame {
  display: grid;
  place-items: center;
}
.art {
  position: relative;
  width: min(100%, 40vh, 420px);
  aspect-ratio: 1;
  /* 底布比原来深一档：色板里的奶白（#fdf3df）跟原来的 #f4ecda 几乎同色，
     浅色方块摆上去像缺口。但也不能压太暗 —— 拆到一半时会露出一大片底布，
     太深会像块脏补丁。v3.1 色板整体提亮之后底布再压深一点，浅色才立得住 */
  /* 底布用去饱和的中性暖灰，不是米黄 —— 米黄(#ddcfae 试过)跟焦糖、桃粉、朱红
     都是一个调子，暖色方块摆上去像陷进布里。中性灰当底，十种颜色才各自跳出来 */
  background-color: #c4bdae;
  background-image: repeating-linear-gradient(
    45deg,
    rgba(120, 95, 60, 0.07) 0 1px,
    transparent 1px 3px
  );
  border-radius: 8px;
  /* 给图案加一圈白布边，像绣棚绷着的那块底布 */
  box-shadow:
    0 0 0 3px rgba(255, 252, 245, 0.9),
    0 0 0 4px rgba(150, 120, 82, 0.18),
    0 6px 16px rgba(90, 70, 40, 0.12);
  transition: transform 0.22s ease;
}
.art.flash {
  transform: scale(1.012);
}

.artCell {
  position: absolute;
  box-sizing: border-box;
  width: calc(100% / 14);
  height: calc(100% / 14);
  left: calc(100% / 14 * var(--col, 0));
  top: calc(100% / 14 * var(--row, 0));
  padding: 0.9px;
  /* 被吸掉一块后，这一列上面的整体往下走一格 */
  transition: top 0.32s cubic-bezier(0.3, 1.15, 0.5, 1);
  will-change: top;
}
.artCell.flying {
  z-index: 3;
  pointer-events: none;
  /* 位移量由 JS 按「这一格中心 → 球心」算好塞进 --dx/--dy，
     所以三块是从三个方向收进去的，不是排队走同一条线 */
  animation: reel var(--fly-time, 520ms) cubic-bezier(0.42, 0.02, 0.62, 1) var(--delay, 0ms)
    forwards;
}
.chip {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 1.5px;
  /* 描边和高光在 chipStyle() 里按颜色算，一种色一层深边 */
}

/* 被吸走的一块：先鼓一下（像被线头拽住），再沿着弧线缩成一个小点飞进球里 */
@keyframes reel {
  0% {
    opacity: 1;
    transform: translate(0, 0) scale(1.32) rotate(0deg);
  }
  14% {
    opacity: 1;
    transform: translate(calc(var(--dx) * 0.02), calc(var(--dy) * 0.02 - 10px)) scale(1.55)
      rotate(-8deg);
  }
  46% {
    opacity: 1;
    transform: translate(calc(var(--dx) * 0.42), calc(var(--dy) * 0.42 - 6px)) scale(1.02)
      rotate(12deg);
  }
  100% {
    opacity: 0;
    transform: translate(var(--dx), var(--dy)) scale(0.14) rotate(36deg);
  }
}
/* 飞行中的方块要能从图案里「跳出来」：放大 + 白描边 + 投影，
   否则同色方块贴在图案上根本看不出它在飞 */
.artCell.flying .chip {
  outline: 1.5px solid rgba(255, 255, 255, 0.92);
  outline-offset: -0.5px;
  border-radius: 3px;
  filter: drop-shadow(0 2px 5px rgba(40, 28, 14, 0.45));
}

/* ------------------------------------------------------------ 线球上的光 */

.fx {
  position: absolute;
  inset: 0;
  z-index: 12;
  pointer-events: none;
  overflow: hidden;
}
/**
 * 点了的球从球堆滑进候补槽 —— 起点是它原来在屏幕上的位置，
 * 所以能看见「球进框」这一下，而不是点完就没了
 */
.travel {
  position: absolute;
  width: 46px;
  height: 46px;
  margin: -23px 0 0 -23px;
  border-radius: 50%;
  animation: slideInto 220ms cubic-bezier(0.35, 0.04, 0.3, 1) forwards;
}
@keyframes slideInto {
  0% {
    transform: translate(0, 0) scale(1);
  }
  60% {
    transform: translate(calc(var(--tdx) * 0.72), calc(var(--tdy) * 0.72 - 10px)) scale(0.86);
  }
  100% {
    transform: translate(var(--tdx), var(--tdy)) scale(0.72);
  }
}
.spark {
  position: absolute;
  width: 0;
  height: 0;
}
.spark .ring {
  position: absolute;
  left: 0;
  top: 0;
  width: 46px;
  height: 46px;
  margin: -23px 0 0 -23px;
  border-radius: 50%;
  border: 2px solid var(--c);
  opacity: 0;
  animation: ringOut 0.5s cubic-bezier(0.2, 0.7, 0.35, 1) forwards;
}
.spark .ring.r2 {
  animation-delay: 0.07s;
  border-color: var(--d);
  border-width: 1px;
}
.spark .core {
  position: absolute;
  left: 0;
  top: 0;
  width: 34px;
  height: 34px;
  margin: -17px 0 0 -17px;
  border-radius: 50%;
  background: radial-gradient(
    circle,
    rgba(255, 255, 255, 0.95) 0%,
    var(--c) 55%,
    rgba(255, 255, 255, 0) 72%
  );
  animation: corePop 0.4s ease-out forwards;
}
/* 这一下把球缠满了：光扩得更大、散得更慢 */
.spark.big .ring {
  width: 64px;
  height: 64px;
  margin: -32px 0 0 -32px;
  animation-duration: 0.68s;
}
.spark.big .core {
  width: 46px;
  height: 46px;
  margin: -23px 0 0 -23px;
  animation-duration: 0.56s;
}
@keyframes ringOut {
  0% {
    opacity: 0.85;
    transform: scale(0.26);
  }
  70% {
    opacity: 0.32;
  }
  100% {
    opacity: 0;
    transform: scale(1.55);
  }
}
@keyframes corePop {
  0% {
    opacity: 0.9;
    transform: scale(0.45);
  }
  100% {
    opacity: 0;
    transform: scale(1.5);
  }
}

/* ---------------------------------------------------------------- 候补槽 */

.trayWrap {
  width: 100%;
  max-width: 560px;
  flex: 0 0 auto;
}
.tray {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 5px;
  background: rgba(255, 255, 255, 0.72);
  border-radius: 13px;
  padding: 5px;
  box-shadow: inset 0 2px 6px rgba(120, 95, 60, 0.08);
}
.tray.shake {
  animation: nudge 0.34s ease;
}
@keyframes nudge {
  0%,
  100% {
    transform: translateX(0);
  }
  22% {
    transform: translateX(-3px);
  }
  52% {
    transform: translateX(3px);
  }
  78% {
    transform: translateX(-1.5px);
  }
}
.slot {
  aspect-ratio: 1;
  max-height: 44px;
  border-radius: 9px;
  background: #fbf4e5;
  display: grid;
  place-items: center;
  box-shadow:
    inset 0 1px 3px rgba(120, 95, 60, 0.12),
    0 0 0 1px rgba(180, 152, 112, 0.16);
  transition: background 0.18s ease;
}
.slot.filled {
  background: #fffdf7;
  box-shadow:
    inset 0 1px 3px rgba(120, 95, 60, 0.1),
    0 0 0 1px rgba(180, 152, 112, 0.26);
}
/* 只剩 2 格（含）以内：空格子自己会呼吸，不用低头看小字也知道快满了 */
.tray.danger .slot:not(.filled) {
  background: #fbeee1;
  box-shadow:
    inset 0 1px 3px rgba(120, 95, 60, 0.12),
    0 0 0 1px rgba(192, 102, 63, 0.3);
  animation: slotWarn 1.6s ease-in-out infinite;
}
@keyframes slotWarn {
  0%,
  100% {
    box-shadow:
      inset 0 1px 3px rgba(120, 95, 60, 0.12),
      0 0 0 1px rgba(192, 102, 63, 0.24);
  }
  50% {
    box-shadow:
      inset 0 1px 3px rgba(120, 95, 60, 0.12),
      0 0 0 2px rgba(192, 102, 63, 0.55);
  }
}
.trayHint {
  margin-top: 3px;
  text-align: center;
  font-size: 11px;
  color: #a4937a;
}
.trayHint.warn {
  color: #c0663f;
  font-weight: 600;
}

/* ---------------------------------------------------------------- 球堆 */

.boardWrap {
  width: 100%;
  max-width: 520px;
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  place-items: center;
  padding: 2px 0;
}
.board {
  width: 100%;
  height: 100%;
  display: grid;
  grid-template-columns: repeat(v-bind(PILE_COLS), 1fr);
  grid-template-rows: repeat(v-bind(PILE_ROWS), 1fr);
  gap: 5px;
  place-items: center;
}
.pile {
  position: relative;
  width: 100%;
  height: 100%;
  max-width: 88px;
  max-height: 112px;
  border-radius: 12px;
  transition:
    background 0.3s ease,
    box-shadow 0.3s ease;
}
.pile:not(.empty) {
  background: rgba(255, 255, 255, 0.4);
  box-shadow: 0 1px 3px rgba(90, 70, 40, 0.06);
}
.pile.empty {
  background: rgba(255, 255, 255, 0.1);
}

.ball {
  position: absolute;
  left: 13%;
  width: 74%;
  aspect-ratio: 1;
  border: none;
  padding: 0;
  border-radius: 50%;
  cursor: default;
}
.ball.top {
  cursor: pointer;
}
.ball.top:hover:not(:disabled) {
  filter: brightness(1.08);
}
.ball.top:active:not(:disabled) {
  transform: scale(0.93);
}
.badge {
  position: absolute;
  top: -2px;
  right: -6px;
  min-width: 16px;
  height: 16px;
  padding: 0 3px;
  border-radius: 8px;
  background: #fffaf0;
  color: #7a6647;
  font-size: 10px;
  font-weight: 700;
  line-height: 16px;
  text-align: center;
  box-shadow: 0 1px 3px rgba(70, 52, 32, 0.24);
  pointer-events: none;
}

/* 缠绕量还剩几点（1–3）：球走完 3 块才消失，没走完的带着余量进槽 */
.pips {
  position: absolute;
  left: 50%;
  bottom: 3px;
  transform: translateX(-50%);
  display: flex;
  gap: 3px;
  padding: 1px 3px;
  border-radius: 999px;
  background: rgba(58, 44, 28, 0.32);
  pointer-events: none;
}
.pips.inBall {
  bottom: 6%;
}
.pips i {
  display: block;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #fffaf0;
}

.yarn {
  display: block;
  width: 74%;
  height: 74%;
  border-radius: 50%;
}
.yarn.small {
  animation: pop 0.18s ease;
}
/* 格子里的球正在被缠：方块还在往它身上飞 */
.yarn.small.receiving {
  animation: none;
  box-shadow:
    0 0 0 2px rgba(255, 255, 255, 0.85),
    0 0 10px 2px rgba(255, 240, 200, 0.55);
}
/* 缠满的那一下：先鼓一拍，再消失 */
.yarn.small.bang {
  animation: yarnBang 0.15s ease;
}
@keyframes yarnBang {
  0% {
    transform: scale(1);
  }
  45% {
    transform: scale(1.3);
  }
  100% {
    transform: scale(0.6);
    opacity: 0.4;
  }
}
@keyframes pop {
  from {
    transform: scale(0.4);
    opacity: 0.3;
  }
  to {
    transform: scale(1);
    opacity: 1;
  }
}

.ball-enter-active,
.ball-leave-active {
  transition: all 0.2s cubic-bezier(0.3, 0.7, 0.4, 1);
}
.ball-enter-from {
  opacity: 0;
  transform: scale(0.6);
}
.ball-leave-active {
  opacity: 0;
  transform: scale(0.55);
  pointer-events: none;
}

.footnote {
  font-size: 11px;
  color: #a4937a;
  flex: 0 0 auto;
}

/* ---------------------------------------------------------------- 结算 */

.modalMask {
  position: absolute;
  inset: 0;
  z-index: 20;
  background: rgba(58, 44, 28, 0.42);
  display: grid;
  place-items: center;
  padding: 20px;
  animation: fade 0.25s ease;
}
.modalMask.won {
  align-items: center;
  background: linear-gradient(180deg, rgba(58, 44, 28, 0.2) 0%, rgba(58, 44, 28, 0.5) 100%);
  padding: 20px;
}
.modalMask.won .modal {
  width: min(440px, 100%);
  padding: 16px 18px 14px;
  border-radius: 20px;
}
.modalMask.won .stars {
  font-size: 24px;
}
.modalMask.won h2 {
  font-size: 18px;
  margin: 2px 0 4px;
}
.modalMask.won .sub {
  margin-bottom: 8px;
}
.modalMask.won .gain {
  margin-bottom: 10px;
  font-size: 17px;
}
.modalMask.won .actions {
  flex-direction: row;
}
.modalMask.won .actions > * {
  flex: 1;
}
@keyframes fade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
/* 结算卡片本体：暖米底 + 大圆角，跟整个界面一个调子；通关时额外拉宽到 440px */
.modal {
  width: min(340px, 100%);
  background: #fdf7ea;
  border-radius: 22px;
  padding: 24px 20px 20px;
  text-align: center;
  box-shadow: 0 18px 40px rgba(50, 36, 20, 0.28);
}
.modal h2 {
  margin: 6px 0 8px;
  font-size: 20px;
  font-weight: 600;
}
.sub {
  margin: 0 0 12px;
  font-size: 13px;
  color: #8d7c63;
  line-height: 1.6;
}
.stars {
  font-size: 28px;
  letter-spacing: 6px;
  color: #ded1b8;
}
.stars .lit {
  color: #e0a33c;
}
.gain {
  font-size: 18px;
  font-weight: 600;
  color: #b9743f;
  margin: 0 0 18px;
}
.actions {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.primary {
  border: none;
  background: #b9743f;
  color: #fff8ec;
  padding: 12px;
  border-radius: 13px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(150, 90, 45, 0.28);
}
.primary:hover {
  background: #a5652f;
}

/*
 * 矮屏降级：竖着放不下时先缩图案（它是最大的那块），再缩格子高度。
 * 只动尺寸不动字号 —— 缩字号会让「已拆 N%」和提示读不清，
 * 反而比图案小一点更难受。
 */
@media (max-height: 800px) {
  .art {
    width: min(100%, 32vh);
  }
  .board {
    gap: 4px;
  }
}
@media (max-height: 700px) {
  .art {
    width: min(100%, 27vh);
  }
  .slot {
    max-height: 36px;
  }
}
</style>
