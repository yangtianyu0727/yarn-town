/**
 * 全局存档与商店（Pinia store）。
 *
 * 这个文件管着玩家「攒下来的东西」：金币、建好的地块、通关进度与星级、
 * 屋里的家具、街边的花坛路灯、每间屋的书架和桌子款式。
 *
 * 三条贯穿全文件的规矩：
 * 1. **所有写入都走 localStorage**，key 是 `yarn-town-save-v1`；单文件版
 *    （iframe / file://）也能写，已经验证过，所以不用另做降级。
 * 2. **存档里只记语义 key，不记数组下标**。房子加载失败会被跳过，
 *    用下标的话一处缺失会让后面所有款式整体错位。
 * 3. **老档要能读**。规则改过好几轮（花坛券、程序化桌椅 → 四款 GLB），
 *    迁移逻辑全在这个文件的前半段；迁移完必须立刻把新版本号落盘，
 *    否则玩家开一次没买任何东西就关掉，下次启动又被退一次钱。
 *
 * 场景那边（TownGame / rooms）**不 import 这个 store**，
 * 靠 `setDoorNeed()` 之类的回调注入，避免 three.js 世界跟 UI 状态互相绑死。
 */
import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import {
  BUILDINGS,
  DECOR,
  DECOR_BY_ID,
  FURNI,
  FLOWER_ORDER,
  FLOWER_SWAP,
  HOUSE_BY_ID,
  LAMP_ORDER,
  LAMP_SWAP,
  PLOTS,
  SHELF_ORDER,
  SHELF_SWAP,
  TABLE_ORDER,
  TABLE_SWAP,
  PLOT_BY_ID,
  START_GEMS,
  ZONES,
  gemsFor,
  starsFor,
  type BuildingId,
  type DecorKind,
  type DecorPlacement,
  type DecorStyle,
  type FlowerStyle,
  type FurniId,
  type FurniSlot,
  type LampStyle,
  type ShelfStyle,
  type TableStyle,
  type ZoneId,
} from '@/game/design'

/**
 * 存档的 localStorage key。
 *
 * 带 `-v1` 是因为**存储位置**从第一版起就没换过，换 name 等于让所有老玩家丢档。
 * 结构升级靠下面的 `sv` 字段判断，不靠改 key。
 */
const SAVE_KEY = 'yarn-town-save-v1'

/** 存档结构版本。5 = 后墙的桌椅组合成一项「桌子」，四款 GLB 挑一 */
const SAVE_VERSION = 5

/**
 * 存档里真正写进去的字段。
 *
 * 除了 gems / built / level / best，其余全部是可选的 —— 老档没有这些字段
 * 是正常的，读的时候一律按「空对象」处理，再由 init/migrate 函数补默认值。
 * 别把它们标成必填，否则读老档时类型对得上、运行时却全是 undefined。
 */
import { sunset, newLife, letter, type Life } from '@/game/neighborhood'
interface SaveData {
  life?: Life
  gems: number
  built: Record<string, BuildingId>
  level: number
  best: Record<string, number>
  /** 屋里摆的家具：'h1:main' -> 'tableSet' */
  furni?: Record<string, FurniId>
  /** 买过的家具（换回旧款不再收钱） */
  owned?: FurniId[]
  /** 街边种了什么：spotId -> { kind, style }（v1 档是字符串） */
  decor?: Record<string, DecorPlacement | DecorKind>
  /** 场景自带花坛的款式：bedId -> 款式 */
  beds?: Record<string, FlowerStyle>
  /** 街边自带路灯的款式：lampId -> 款式 */
  lamps?: Record<string, LampStyle>
  /** 每间屋书架用的是哪一款：houseId -> 款式 */
  shelves?: Record<string, ShelfStyle>
  /** 每间屋桌子用的是哪一款：houseId -> 款式 */
  tables?: Record<string, TableStyle>
  /** v1 遗物：用掉的花坛券张数。只在读旧档时用到，写出时不再带 */
  usedTickets?: number
  /** 存档结构版本；没有这个字段就是 v1 */
  sv?: number
}

/**
 * 把存档里一处空地记录折成「花坛还是路灯」。
 *
 * v1 存档里这个字段直接就是个字符串（`'flower'` / `'lamp'`），v2 起改成
 * `{ kind, style }` 对象。两种都得认，认不出来的当 null 丢弃 ——
 * 与其猜，不如让这一处回到空地，玩家还能重新种。
 */
function asKind(val: DecorPlacement | DecorKind | undefined): DecorKind | null {
  if (typeof val === 'string') return val === 'lamp' ? 'lamp' : 'flower'
  if (!val || typeof val !== 'object') return null
  return val.kind === 'lamp' ? 'lamp' : 'flower'
}

/** 只留认识的款式，防止手改存档塞进乱七八糟的字符串 */
function sanitizeStyles<T extends string>(raw: unknown, order: readonly T[]): Record<string, T> {
  const out: Record<string, T> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [id, s] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof s === 'string' && (order as readonly string[]).includes(s)) {
      out[id] = s as T
    }
  }
  return out
}

/**
 * 从一条老存档记录里挑款式：认识就用，不认识（或者根本没有）用第一款。
 *
 * v2 档的装饰记录是字符串、v3 起是 `{ kind, style }`，两种都要认。
 * 花坛和路灯各有一份同样的判断，收在这里。
 */
/** 装饰记录里带的款式：v1 是纯字符串（没有款式），v2 起才有 `style` 字段 */
function styleOf(val: DecorPlacement | DecorKind | undefined): unknown {
  return typeof val === 'object' && val ? val.style : null
}

function pickStyle<T extends string>(raw: unknown, order: readonly T[]): T {
  return typeof raw === 'string' && (order as readonly string[]).includes(raw)
    ? (raw as T)
    : order[0]!
}

/**
 * 读出「每间屋的某件大件是哪一款」，顺手给老档补上默认款。
 *
 * 书架和桌子共用这段：老档里家具位明明摆着 `shelf` / `tableSet`，
 * 却没有款式记录 —— 不按这些位补一款，玩家一进屋会发现那件家具凭空没了。
 * 已经记过款式的屋不动，玩家自己换的款不能被老档逻辑覆盖。
 */
function initFurniStyles<T extends string>(
  saved: SaveData | null,
  raw: unknown,
  order: readonly T[],
  furniIds: readonly FurniId[],
): Record<string, T> {
  const out = sanitizeStyles(raw, order)
  for (const [key, id] of Object.entries(saved?.furni ?? {})) {
    if (!furniIds.includes(id)) continue
    const houseId = key.split(':')[0] ?? ''
    if (houseId && !out[houseId]) out[houseId] = order[0]!
  }
  return out
}

/**
 * 读出「每间屋的书架是哪一款」，顺手给老档补上默认款。
 *
 * v3 及更早的存档里书架还是程序化那一款，没有款式记录 —— 但家具位里
 * 明明写着 `h1:wall = shelf`。这里按那一项补第一款，不然玩家一进屋
 * 会发现书架凭空没了（屋内家具位还是「书架」，却没有模型可摆）。
 */
function initShelves(saved: SaveData | null): Record<string, ShelfStyle> {
  return initFurniStyles(saved, saved?.shelves, SHELF_ORDER, ['shelf'])
}

/**
 * 后墙那件大件：v2.2 之前是「桌椅组 / 长桌组」两件程序化家具，现在合成一项「桌子」。
 *
 * 老档里 `h1:main = 'tableSet'` 的，一律改写成 `'table'` —— 不改的话房间还是会
 * 按旧的 id 摆那对程序化桌椅（`createFurni` 认得它），但布置面板上根本没有这一项，
 * 玩家看得见却换不掉。
 */
function migrateFurni(raw: Record<string, FurniId> | undefined): Record<string, FurniId> {
  const out: Record<string, FurniId> = {}
  for (const [key, id] of Object.entries(raw ?? {})) {
    out[key] = id === 'tableSet' || id === 'longSet' ? 'table' : id
  }
  return out
}

/**
 * 读出「每间屋的桌子是哪一款」，顺手给老档补上默认款。
 *
 * 跟 `initShelves` 一个道理：老档后墙明明摆着 `tableSet` / `longSet`，
 * 但那时候没有款式记录 —— 不补的话进屋会发现桌子位置空着。
 */
function initTables(saved: SaveData | null): Record<string, TableStyle> {
  return initFurniStyles(saved, saved?.tables, TABLE_ORDER, ['table', 'tableSet', 'longSet'])
}

/**
 * 旧存档迁移。
 *
 * 两代规则都不一样，所以分两段：
 *  - v1：空地当年可自由选花坛或路灯、花坛还能用券白拿。现在用途固定、
 *    花坛改成纯金币买，所以**旧档里所有花坛一律拆回空花池，每处退 40**。
 *    路灯只要位置还对得上就留着；立在现在花坛位上的那盏退 50 拆掉。
 *  - v2：只清理「跟固定用途对不上」的记录（正常玩法走不到，防手改存档）。
 */
function migrateDecor(
  raw: SaveData['decor'],
  isV1: boolean,
): { map: Record<string, DecorPlacement>; refund: number } {
  const map: Record<string, DecorPlacement> = {}
  let refund = 0
  if (!raw || typeof raw !== 'object') return { map, refund }

  for (const [id, val] of Object.entries(raw)) {
    const spot = DECOR_BY_ID[id]
    if (!spot) continue
    const kind = asKind(val)
    if (!kind) continue

    if (kind === 'lamp') {
      if (spot.use !== 'lamp') {
        refund += DECOR.lamp.price
        continue
      }
      // v2 档里的灯是程序化的、没有款式 —— 统一记成第一款，
      // 之后玩家自己换；不写进存档的话下次启动又会飘回默认款
      map[id] = { kind: 'lamp', style: pickStyle(styleOf(val), LAMP_ORDER) }
      continue
    }

    // 花坛：v1 档一律拆（规则变了），v2 档只在位子用途不对时拆
    if (isV1 || spot.use !== 'flower') {
      refund += DECOR.flower.price
      continue
    }
    map[id] = { kind: 'flower', style: pickStyle(styleOf(val), FLOWER_ORDER) }
  }
  return { map, refund }
}

/**
 * 读存档。任何异常都返回 null，让玩家从新档开始 —— **绝不能抛错**：
 * 存档解析失败只该失去进度，不该让整个游戏白屏。
 *
 * 只做最粗的校验（gems / level 是数字），其余字段交给上面的
 * sanitize / init / migrate 逐个清洗。
 */
function loadSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as SaveData
    if (typeof data.gems !== 'number' || typeof data.level !== 'number') return null
    return data
  } catch {
    return null
  }
}

/**
 * 全局 store。初始化顺序是有讲究的，别随手调换：
 *
 * 1. 先读盘（`loadSave`）；
 * 2. 判断是不是老档（`sv` 缺失或小于当前版本）；
 * 3. **先迁移装饰再赋值** —— `migrateDecor` 会算出该退多少钱（`refund`），
 *    这个钱要加在初始金币上，所以必须在 `gems` 建 ref 之前算完；
 * 4. 家具 / 书架 / 桌子各自再补一遍默认款（老档字段缺失）。
 *
 * 第 3 步顺序错了会导致退款丢失：先建 `gems` 再加 refund，
 * 玩家就看到金币数对不上，而且下次启动不会再退第二次。
 */
export const useGame = defineStore('game', () => {
  const saved = loadSave()
  const life = ref({...newLife(), ...saved?.life})
  const order = computed(()=>letter(life.value,life.value.active))
  if(saved?.life?.ready && saved.life.legacyDye===undefined && [0,1,2].includes(saved.life.dye))life.value.legacyDye=saved.life.dye
  if(life.value.ready && life.value.dye!==order.value?.target)life.value.ready=false
  function accept(id:string){
    const req = letter(life.value,id)
    if(life.value.minute < sunset && !life.value.active && req){
      life.value.rush=req.urgent
      life.value.active=id
    }
  }
  function weaveOrder(dye:number){
    if(life.value.minute>=sunset)return false
    if(!order.value || life.value.ready || dye!==order.value.target) return false
    life.value.dye=dye
    life.value.ready=true
    return true
  }
  function deliver(id:string){
    const req=order.value
    if(life.value.minute>=sunset || !req || req.id!==id || !life.value.ready || life.value.dye!==req.target) return 0
    life.value.done[id]=(life.value.done[id]??0)+1
    life.value.legacyDye=-1
    life.value.active=''
    life.value.ready=false
    life.value.rush=false
    gems.value+=req.reward
    return req.reward
  }
  function repaint(color:string){
    const {home,paint}=life.value
    if(!home || gems.value<10 || paint[home]===color || !/^#[0-9a-f]{6}$/i.test(color)) return false
    gems.value-=10
    paint[home]=color
    return true
  }
  const isV1 = (saved?.sv ?? 1) < SAVE_VERSION
  const migrated = migrateDecor(saved?.decor, isV1)

  const gems = ref((saved?.gems ?? START_GEMS) + migrated.refund)
  const built = ref<Record<string, BuildingId>>(saved?.built ?? {})
  const level = ref(saved?.level ?? 1)
  const best = ref(saved?.best ?? {})
  const furni = ref<Record<string, FurniId>>(migrateFurni(saved?.furni))
  const owned = ref<FurniId[]>(saved?.owned ?? [])
  const decor = ref<Record<string, DecorPlacement>>(migrated.map)
  /**
   * 场景自带那 17 处花坛的款式。
   *
   * 以前是每次进游戏按「四款轮流 + 就近避让」现算，不落盘 —— 反正玩家改不了。
   * 现在能换款了，就得记住：不然换完一刷新又变回去，等于白花 5 枚金币。
   * 新档这里先是空的，第一帧由 `adoptBeds` 把现算的结果收进来。
   */
  const beds = ref<Record<string, FlowerStyle>>(sanitizeStyles(saved?.beds, FLOWER_ORDER))
  /**
   * 街边自带那几盏灯的款式。跟花坛完全同理：
   * 以前每次进游戏现算，现在能换款就必须落盘。
   */
  const lamps = ref<Record<string, LampStyle>>(sanitizeStyles(saved?.lamps, LAMP_ORDER))
  /**
   * 每间屋书架用的是哪一款。
   *
   * 老档里已经有书架的（`furni['h1:wall'] === 'shelf'`）没有这一项 ——
   * 那就补第一款，让人一进屋还是有个书架站着；之后玩家想换再花 5 颗。
   */
  const shelves = ref<Record<string, ShelfStyle>>(initShelves(saved))
  const tables = ref<Record<string, TableStyle>>(initTables(saved))

  /** 当前正在开发的区：第一个还有空地的区 */
  const activeZone = computed<ZoneId | null>(() => {
    for (const z of ZONES) {
      const plots = PLOTS.filter((p) => p.zone === z.id)
      if (plots.some((p) => !built.value[p.id])) return z.id
    }
    return null
  })

  /** 当前这一区里还没建的地块 id —— 引导光斑只照这几块，别区的点了也没用 */
  const activeIds = computed<string[]>(() => {
    const z = activeZone.value
    if (!z) return []
    return PLOTS.filter((p) => p.zone === z && !built.value[p.id]).map((p) => p.id)
  })

  /** 左上「下一步」卡片上的区名；全建完了显示「小镇建完了」 */
  const activeZoneName = computed(() => {
    const z = activeZone.value
    return z ? (ZONES.find((x) => x.id === z)?.name ?? '') : '小镇建完了'
  })

  /** 建了几块地（HUD 的进度用） */
  const builtCount = computed(() => Object.keys(built.value).length)

  /**
   * 已通关的关数。
   *
   * `level` 是「下一关要打的编号」，从 1 起 —— 一关没打时 level = 1、已通关 0。
   * 所以已通关数永远是 level - 1，别直接拿 level 当通关数用
   * （那样没打过任何关卡的新档会显示「已通关 1 关」）。
   */
  const cleared = computed(() => Math.max(0, level.value - 1))

  /**
   * 把场景现算出来的默认款式收进存档（花坛 / 路灯共用）。
   *
   * 只在「存档里还没有这一处」时才写，已经有的以存档为准 ——
   * 玩家花 5 枚金币换过的款式不能被启动算法覆盖掉。
   * 反过来，存档里多出来的 key（场景改过、那一处没了）要丢掉。
   */
  function adoptStyles<T extends string>(
    target: { value: Record<string, T> },
    map: Record<string, T>,
  ): void {
    let changed = false
    const next: Record<string, T> = {}
    for (const [id, style] of Object.entries(map)) {
      const kept = target.value[id]
      next[id] = kept ?? style
      if (!kept) changed = true
    }
    if (!changed && Object.keys(target.value).length !== Object.keys(next).length) changed = true
    if (!changed) return
    target.value = next
  }

  /** 花坛：第一帧把场景现算的结果收进存档，之后以存档为准 */
  function adoptBeds(map: Record<string, FlowerStyle>): void {
    adoptStyles(beds, map)
  }

  /** 街边那几盏灯同理 */
  function adoptLamps(map: Record<string, LampStyle>): void {
    adoptStyles(lamps, map)
  }

  /**
   * 保留旧的门口查询接口，所有住宅均可自由访问。
   */
  function doorNeed(_houseId: string): number {
    return 0
  }

  /** 这栋房现在能不能进 */
  function doorOpen(houseId: string): boolean {
    return houseId===life.value.home
  }

  const townState = computed(() => ({
    built: built.value,
    activeIds: activeIds.value,
  }))

  /**
   * 能不能在这块地建东西，以及不能的原因（reason 直接弹给玩家看）。
   *
   * 三道门槛的顺序是故意的：先「建过了」，再「还没轮到这一区」，
   * 最后才是「钱不够」。因为玩家最常犯的是手快点了别区的空地，
   * 先说钱会让人以为攒够钱就能建，实际上得先把当前区填完。
   */
  function canBuild(plotId: string): { ok: boolean; reason: string } {
    const def = PLOT_BY_ID[plotId]
    if (!def) return { ok: false, reason: '这块地不存在' }
    if (built.value[plotId]) return { ok: false, reason: '这里已经建好了' }
    if (!activeIds.value.includes(plotId)) return { ok: false, reason: '先把当前区建完' }
    const price = BUILDINGS[def.building].price
    if (gems.value < price) return { ok: false, reason: `还差 ${price - gems.value} 金币` }
    return { ok: true, reason: '' }
  }

  /**
   * 真正建。先跑一遍 `canBuild`（它把三条门槛都写在一处，
   * 别在这里重复写一份，否则两处规则迟早不一致）。
   *
   * 扣钱与记录必须同一步完成：`built` 用新对象整体替换而不是原地改，
   * 这样 `watch` 的 deep 侦听和 computed 才会可靠地重算。
   */
  function build(plotId: string): { ok: boolean; reason: string } {
    const check = canBuild(plotId)
    if (!check.ok) return check
    const def = PLOT_BY_ID[plotId]
    if (!def) return { ok: false, reason: '这块地不存在' }
    gems.value -= BUILDINGS[def.building].price
    built.value = { ...built.value, [plotId]: def.building }
    return { ok: true, reason: '' }
  }

/**
   * 关卡结算。**只补差额**，不给重复刷同一关的机会：
   *
   * `level` 是「下一关编号」，结算时先记下 `levelNo`，打完才 +1。
   * 如果这一关以前打过（`best` 里有星级），已经发过的那部分不再发，
   * 只补「这次星级更高」的差价。比如上次 1 星拿 18，这次 3 星拿 36，
   * 就到手 18，不是 36 + 18。
   *
   * `colors` 必须由调用方传进来（这一关用了几种颜色），星级门槛按它放宽；
   * 不传就按 6 色算 —— 老调用点不会因为少传参数而变严。
   */
  function settleLevel(
    peak: number,
    colors = 6,
  ): { stars: number; earned: number; gained: number; levelNo: number } {
    const levelNo = level.value
    const stars = starsFor(peak, colors)
    const earned = gemsFor(levelNo, stars)
    const played = best.value[String(levelNo)] ?? 0
    const already = played > 0 ? gemsFor(levelNo, played) : 0
    const gained = Math.max(0, earned - already)
    gems.value += gained
    if (stars > played) {
      best.value = { ...best.value, [String(levelNo)]: stars }
    }
    level.value = levelNo + 1
    return { stars, earned, gained, levelNo }
  }

  /**
   * 清档重来。只清内存里的 ref，**不删 localStorage** ——
   * 紧接着 `watch` 侦听到变化，会把这份空档原样写回去，
   * 效果等价于重置，但少一个「写失败就假装重置了」的分支。
   */
  function reset(): void {
    gems.value = START_GEMS
    built.value = {}
    level.value = 1
    best.value = {}
    life.value.layout=null
    furni.value = {}
    owned.value = []
    decor.value = {}
    beds.value = {}
    lamps.value = {}
    shelves.value = {}
    tables.value = {}
  }

  /* ------------------------------------------------------ 家具 / 装饰 */

  /** 这栋房某个位上摆的是什么 */
  function furniAt(houseId: string, slot: FurniSlot): FurniId | null {
    return furni.value[`${houseId}:${slot}`] ?? null
  }

  /** 买过没有 —— 买过的换回来不再收钱 */
  function ownsFurni(id: FurniId): boolean {
    return owned.value.includes(id)
  }

  /**
   * 买一件家具摆到某个位上。
   *
   * 顺序检查：这件家具存不存在 → 它该放哪个位 → 房子在不在 → 屋锁没锁开 →
   * 是不是已经摆着同款。全部通过才谈钱。
   *
   * **买过的免费**（`owned` 里记着）：换回旧款不再收钱。这条很重要 ——
   * 家具是「给屋子换气质的」，如果每次换都收全价，玩家选一次就不敢再动了。
   * 只有首次购买才把 id 记进 `owned`。
   */
  function buyFurni(
    houseId: string,
    slot: FurniSlot,
    id: FurniId,
  ): { ok: boolean; reason: string; price: number } {
    const def = FURNI[id]
    if (!def) return { ok: false, reason: '没有这件家具', price: 0 }
    if (def.slot !== slot) return { ok: false, reason: '这个位置放不下它', price: 0 }
    if (!HOUSE_BY_ID[houseId]) return { ok: false, reason: '这栋房不存在', price: 0 }
    if (!doorOpen(houseId)) return { ok: false, reason: '只能布置自己的家', price: 0 }
    if (furniAt(houseId, slot) === id) return { ok: false, reason: '已经摆着了', price: 0 }

    const price = ownsFurni(id) ? 0 : def.price
    if (gems.value < price) {
      return { ok: false, reason: `还差 ${price - gems.value} 枚金币`, price }
    }
    gems.value -= price
    if (price > 0) owned.value = [...owned.value, id]
    // 自由布置只入库，保留旧存档的固定槽位。
    if (!life.value.layout) furni.value = { ...furni.value, [`${houseId}:${slot}`]: id }
    return { ok: true, reason: '', price }
  }

  /**
   * 在花坛位上种一款花：40 枚金币，一手交钱一手交货。
   *
   * 不再有花坛券 —— 攒券那套是「每关白拿一个」的思路，
   * 但玩家真正想要的是「金币够了就能买」，所以门槛只剩钱。
   */
  function buyFlower(
    spotId: string,
    style: FlowerStyle,
  ): { ok: boolean; reason: string; price: number } {
    const spot = DECOR_BY_ID[spotId]
    if (!spot) return { ok: false, reason: '这块空地不存在', price: 0 }
    if (spot.use !== 'flower') return { ok: false, reason: '这儿是路灯位', price: 0 }
    if (decor.value[spotId]) return { ok: false, reason: '这儿已经种上了', price: 0 }
    if (!FLOWER_ORDER.includes(style)) return { ok: false, reason: '没有这一款', price: 0 }

    const price = DECOR.flower.price
    if (gems.value < price) {
      return { ok: false, reason: `还差 ${price - gems.value} 枚金币`, price }
    }
    gems.value -= price
    decor.value = { ...decor.value, [spotId]: { kind: 'flower', style } }
    return { ok: true, reason: '', price }
  }

  /**
   * 给已经种好/立好的装饰换一款，5 枚金币。
   *
   * `id` 可能是玩家自己那十处（`d2`、`d1` 这种），也可能是场景自带的
   * （`road-0` / `bed-h1-0` / `street-0`）—— 前者记在 `decor`、
   * 花坛记在 `beds`、路灯记在 `lamps`，靠 key 归属自动分路，调用方不用关心。
   *
   * 点回当前这款不算换：不扣钱，`same` 为 true，UI 直接收面板。
   */
  function swapStyle(
    id: string,
    kind: DecorKind,
    style: DecorStyle,
    current: DecorStyle | null,
  ): { ok: boolean; reason: string; price: number; same: boolean } {
    const none = { ok: false, reason: '', price: 0, same: false }
    const order: readonly string[] = kind === 'flower' ? FLOWER_ORDER : LAMP_ORDER
    if (!order.includes(style)) return { ...none, reason: '没有这一款' }
    if (current === style) return { ...none, same: true }

    const placed = decor.value[id]
    const isSpot = Boolean(placed && placed.kind === kind)
    const isScene = kind === 'flower' ? Boolean(beds.value[id]) : Boolean(lamps.value[id])
    if (!isSpot && !isScene) {
      return { ...none, reason: kind === 'flower' ? '这处花坛不在了' : '这盏灯不在了' }
    }

    const price = kind === 'flower' ? FLOWER_SWAP : LAMP_SWAP
    if (gems.value < price) {
      return { ...none, reason: `换一款要 ${price} 枚金币，还差 ${price - gems.value} 颗`, price }
    }
    gems.value -= price
    if (isSpot) {
      decor.value = { ...decor.value, [id]: { kind, style } }
    } else if (kind === 'flower') {
      beds.value = { ...beds.value, [id]: style as FlowerStyle }
    } else {
      lamps.value = { ...lamps.value, [id]: style as LampStyle }
    }
    return { ok: true, reason: '', price, same: false }
  }

  /**
   * 在路灯位立一盏灯：50 枚金币，款式在面板里挑。
   *
   * 跟花坛一样，四款一个价 —— 挑款式不该变成挑价格。
   */
  function buyLamp(
    spotId: string,
    style: LampStyle,
  ): { ok: boolean; reason: string; price: number } {
    const spot = DECOR_BY_ID[spotId]
    if (!spot) return { ok: false, reason: '这块空地不存在', price: 0 }
    if (spot.use !== 'lamp') return { ok: false, reason: '这儿是花坛位', price: 0 }
    if (decor.value[spotId]) return { ok: false, reason: '这儿已经立好了', price: 0 }
    if (!LAMP_ORDER.includes(style)) return { ok: false, reason: '没有这一款', price: 0 }
    const price = DECOR.lamp.price
    if (gems.value < price) {
      return { ok: false, reason: `还差 ${price - gems.value} 枚金币`, price }
    }
    gems.value -= price
    decor.value = { ...decor.value, [spotId]: { kind: 'lamp', style } }
    return { ok: true, reason: '', price }
  }

  /**
   * 在墙边摆一个书架，或者给已经摆好的换一款。
   *
   * 一个入口管两件事，因为玩家心里也是同一件事 ——「这面墙要哪个书架」：
   *   · 原来没有书架：走家具那套价（40，买过的免费换回来）；
   *   · 原来就是书架、只是想换款：5 颗，跟花坛、路灯一个价。
   * 点回现在这款不扣钱（`same`），面板直接收起来。
   */
  function buyShelf(
    houseId: string,
    style: ShelfStyle,
  ): { ok: boolean; reason: string; price: number; same: boolean } {
    const none = { ok: false, reason: '', price: 0, same: false }
    if (!HOUSE_BY_ID[houseId]) return { ...none, reason: '这栋房不存在' }
    if (!doorOpen(houseId)) return { ...none, reason: '只能布置自己的家' }
    if (!SHELF_ORDER.includes(style)) return { ...none, reason: '没有这一款' }

    const cur = furniAt(houseId, 'wall')
    if (cur === 'shelf') {
      if (shelves.value[houseId] === style) return { ...none, same: true }
      if (gems.value < SHELF_SWAP) {
        return {
          ...none,
          reason: `换一款要 ${SHELF_SWAP} 枚金币，还差 ${SHELF_SWAP - gems.value} 颗`,
          price: SHELF_SWAP,
        }
      }
      gems.value -= SHELF_SWAP
      shelves.value = { ...shelves.value, [houseId]: style }
      return { ok: true, reason: '', price: SHELF_SWAP, same: false }
    }

    // 空位（或者被碗柜、花架占着）→ 按买家具算
    const price = ownsFurni('shelf') ? 0 : FURNI.shelf.price
    if (gems.value < price) {
      return { ...none, reason: `还差 ${price - gems.value} 枚金币`, price }
    }
    gems.value -= price
    if (price > 0) owned.value = [...owned.value, 'shelf']
    furni.value = { ...furni.value, [`${houseId}:wall`]: 'shelf' }
    shelves.value = { ...shelves.value, [houseId]: style }
    return { ok: true, reason: '', price, same: false }
  }

  /**
   * 在后墙摆一张桌子，或者给已经摆好的换一款。
   *
   * 跟 `buyShelf` 是同一个形状（一个入口管买和换），只是位子换成 `main`
   * —— 桌子是屋里最大的一件，占后墙正中，一个位只放一张。
   *
   * 老档里买过「桌椅组 / 长桌组」的算买过桌子，换 GLB 不再收钱：
   * 那两款现在下架了，不能让人为同一件东西掏第二次。
   */
  function buyTable(
    houseId: string,
    style: TableStyle,
  ): { ok: boolean; reason: string; price: number; same: boolean } {
    const none = { ok: false, reason: '', price: 0, same: false }
    if (!HOUSE_BY_ID[houseId]) return { ...none, reason: '这栋房不存在' }
    if (!doorOpen(houseId)) return { ...none, reason: '只能布置自己的家' }
    if (!TABLE_ORDER.includes(style)) return { ...none, reason: '没有这一款' }

    const cur = furniAt(houseId, 'main')
    if (cur === 'table') {
      if (tables.value[houseId] === style) return { ...none, same: true }
      if (gems.value < TABLE_SWAP) {
        return {
          ...none,
          reason: `换一款要 ${TABLE_SWAP} 枚金币，还差 ${TABLE_SWAP - gems.value} 颗`,
          price: TABLE_SWAP,
        }
      }
      gems.value -= TABLE_SWAP
      tables.value = { ...tables.value, [houseId]: style }
      return { ok: true, reason: '', price: TABLE_SWAP, same: false }
    }

    // 空位 → 按买家具算；老档买过桌椅组的算数
    const had = ownsFurni('table') || ownsFurni('tableSet') || ownsFurni('longSet')
    const price = had ? 0 : FURNI.table.price
    if (gems.value < price) {
      return { ...none, reason: `还差 ${price - gems.value} 枚金币`, price }
    }
    gems.value -= price
    if (!ownsFurni('table')) owned.value = [...owned.value, 'table']
    furni.value = { ...furni.value, [`${houseId}:main`]: 'table' }
    tables.value = { ...tables.value, [houseId]: style }
    return { ok: true, reason: '', price, same: false }
  }

  /**
   * 存档写入。侦听全部状态，任何一处变化就整份重写。
   *
   * 整份覆盖而不是增量，是因为存档只有几 KB，写一次的开销远小于
   * 「增量合并写错一个字段导致乱档」的风险。
   *
   * `immediate: true` 是为了**迁移过旧档就立刻把新 sv 落下去**：
   * 不然玩家开一次游戏什么都没买就关掉，下次启动又被当成 v1 再退一次钱。
   */
  watch(
    [life, gems, built, level, best, furni, owned, decor, beds, lamps, shelves, tables],
    () => {
      const data: SaveData = {
        life: life.value,
        gems: gems.value,
        built: built.value,
        level: level.value,
        best: best.value,
        furni: furni.value,
        owned: owned.value,
        decor: decor.value,
        beds: beds.value,
        lamps: lamps.value,
        shelves: shelves.value,
        tables: tables.value,
        sv: SAVE_VERSION,
      }
      try {
        localStorage.setItem(SAVE_KEY, JSON.stringify(data))
      } catch {
        /* 隐私模式下可能写不进去，忽略 */
      }
    },
    // deep 必须有：decor / furni / beds 都是嵌套对象，浅比较抓不到
    // 「某个 key 换了款式」。immediate 的用处见上方那段说明。
    { deep: true, immediate: true },
  )

/**
 * 对外暴露的东西。分成三类：
 * 状态（gems / built / level / best / furni / owned / decor / beds / lamps / shelves / tables）、
 * 派生态（activeZone / activeIds / activeZoneName / builtCount / cleared / townState）、
 * 动作（canBuild / build / settleLevel / reset 与五个 buy/swap / adopt）。
 * UI 只读状态、只调动作，不要自己去改 ref，否则存档写回会跳过校验。
 */
  return {
    life, order, accept, weaveOrder, deliver, repaint,
    gems,
    built,
    level,
    best,
    furni,
    owned,
    decor,
    beds,
    lamps,
    shelves,
    tables,
    activeZone,
    activeIds,
    activeZoneName,
    builtCount,
    cleared,
    doorNeed,
    doorOpen,
    townState,
    canBuild,
    build,
    settleLevel,
    reset,
    furniAt,
    ownsFurni,
    buyFurni,
    buyFlower,
    swapStyle,
    buyLamp,
    buyShelf,
    buyTable,
    adoptBeds,
    adoptLamps,
  }
})
