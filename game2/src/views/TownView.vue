<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { TownGame, type CameraMode } from '@/game/town/TownGame'
import { useGame } from '@/stores/useGame'
import {
  BUILDINGS,
  DECOR,
  DECOR_BY_ID,
  FIRST_UNLOCK,
  FLOWERS,
  FLOWER_SWAP,
  FURNI,
  HOUSES,
  LAMPS,
  LAMP_SWAP,
  PLOT_BY_ID,
  SHELVES,
  SHELF_SWAP,
  TABLES,
  TABLE_ORDER,
  TABLE_SWAP,
  ZONE_BY_ID,
  type DecorKind,
  type DecorStyle,
  type FlowerStyle,
  type FurniId,
  type FurniSlot,
  type LampStyle,
  type ShelfStyle,
  type TableStyle,
} from '@/game/design'
import ShopDrawer from '@/components/ShopDrawer.vue'
import RoomShop from '@/components/RoomShop.vue'
import DecorPick, { type PickKind, type PickStyle } from '@/components/DecorPick.vue'
import LevelOverlay from '@/components/LevelOverlay.vue'

const store = useGame()
const host = ref<HTMLDivElement | null>(null)

const mode = ref<CameraMode>('fps')
const nearPlot = ref<string | null>(null)
/** 站在哪扇门口。need > 0 = 这扇门还锁着（还差几关） */
const nearDoor = ref<{ id: string; name: string; need: number } | null>(null)
/** 已经进屋了（null = 在街上） */
const inside = ref<{ id: string; name: string; wood: string } | null>(null)
/** 站在哪处空花池旁边（村道边那十处空地） */
const nearDecor = ref<string | null>(null)
/** 旁边这块空地是花坛位还是路灯位 —— 用途固定，提示文案跟着变 */
const nearDecorSpot = computed(() =>
  nearDecor.value ? (DECOR_BY_ID[nearDecor.value] ?? null) : null,
)
/** 站在哪处已经摆好的装饰前 —— 按 E 换款（花坛和路灯都算） */
const nearItem = ref<string | null>(null)
/** 那一处是花坛还是路灯 */
const nearItemKind = ref<DecorKind | null>(null)
/** 那一处现在是哪一款 */
const nearItemStyle = ref<DecorStyle | null>(null)
const nearItemName = computed(() => {
  const s = nearItemStyle.value
  if (!s) return ''
  return s in FLOWERS ? FLOWERS[s as FlowerStyle].name : LAMPS[s as LampStyle].name
})
/** 屋里点开的布置面板 */
const roomShop = ref(false)
/**
 * 挑款面板。
 *
 * 街边（花坛 40 / 路灯 50）和屋里书架（40）共用同一个面板：
 * `buy` 是还没有的（空地新建 / 这面墙还没书架），`swap` 是已有的（5 宝石换一款）。
 * `current` 只在 swap 时有值 —— 面板要靠它标出「现在这款」。
 *
 * `id` 的语义按 kind 分：街上是空地 id（`d1`、`road-0`），书架是**房号**。
 */
const decorPick = ref<{
  id: string
  kind: PickKind
  mode: 'buy' | 'swap'
  current: PickStyle | null
} | null>(null)
/** 进屋 / 出门时那层黑场 */
const veilOn = ref(false)
const selected = ref<string | null>(null)
const locked = ref(false)
const lockBlocked = ref(false)
const inLevel = ref(false)
const toast = ref('')
const loaded = ref(false)

let game: TownGame | null = null
let toastTimer = 0

function showToast(msg: string): void {
  toast.value = msg
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.value = ''
  }, 2200)
}

/**
 * 还没解锁的第一栋房。
 *
 * 放在 HUD 上是为了给个「下一个目标」—— 否则玩家打到第 3 关，
 * 看着六扇全锁的门，不知道要打到什么时候才有盼头。
 */
const nextHouse = computed(() => HOUSES.find((h) => h.unlock > store.cleared) ?? null)

const nearName = computed(() => {
  if (!nearPlot.value) return ''
  const def = PLOT_BY_ID[nearPlot.value]
  return def ? BUILDINGS[def.building].name : ''
})

/**
 * 「下一步做什么」。
 * 新玩家进来说的第一句话就是「我从哪开始」，光有一圈地是不够的 ——
 * 得直接告诉他：建什么、多少钱、在哪个方向、现在是先挣钱还是先动工。
 */
const goal = computed(() => {
  const id = store.activeIds[0]
  if (!id) return null
  const def = PLOT_BY_ID[id]
  if (!def) return null
  const b = BUILDINGS[def.building]
  const zone = ZONE_BY_ID[def.zone]
  const lack = b.price - store.gems
  return {
    name: b.name,
    price: b.price,
    side: zone.side,
    zoneName: zone.name,
    afford: lack <= 0,
    tip:
      lack <= 0
        ? `沿村道${zone.dir}，站到那块空地按 E`
        : `还差 ${lack} 颗宝石，按 Tab 去缠毛线`,
  }
})

onMounted(() => {
  if (!host.value) return
  game = new TownGame(
    host.value,
    () => store.townState,
    {
      onNearPlot: (id) => {
        nearPlot.value = id
      },
      onNearDoor: (id, name, need) => {
        nearDoor.value = id && name ? { id, name, need } : null
      },
      onNearDecor: (spotId) => {
        nearDecor.value = spotId
        if (!spotId && decorPick.value?.mode === 'buy') decorPick.value = null
      },
      onNearItem: (id, kind, style) => {
        nearItem.value = id
        nearItemKind.value = kind
        nearItemStyle.value = style
        if (!id && decorPick.value?.mode === 'swap') decorPick.value = null
      },
      onBedsSettled: (styles) => {
        // 新档第一次算出款式 → 收进存档。老档这里什么都不做
        store.adoptBeds(styles)
      },
      onLampsSettled: (styles) => {
        store.adoptLamps(styles)
      },
      onDoorLocked: (_id, name, need) => {
        // 门锁着时按空格：什么都不发生会让人以为按键失灵，所以明说差多少
        showToast(`「${name}」还差 ${need} 关才能进屋`)
      },
      onRoomChange: (room) => {
        inside.value = room
        roomShop.value = false
      },
      onRoomFade: (on) => {
        veilOn.value = on
      },
      onModeChange: (m) => {
        mode.value = m
        if (m === 'fps') selected.value = null
      },
      onSelectPlot: (id) => {
        selected.value = id
      },
      onLockChange: (l) => {
        locked.value = l
      },
      onLockBlocked: () => {
        lockBlocked.value = true
      },
    },
  )
  // 通关进度在 pinia 里，游戏内核只认这个函数
  game.setDoorNeed(store.doorNeed)
  // 家具和街边装饰同样：买完立刻长出来
  game.setDecorState(
    () => store.furni,
    () => store.decor,
    () => store.beds,
    () => store.lamps,
    () => store.shelves,
    () => store.tables,
  )
  loaded.value = true
  window.addEventListener('keydown', onKeyDown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown)
  window.clearTimeout(toastTimer)
  game?.dispose()
  game = null
})

watch(
  () => store.townState,
  () => game?.syncFromState(true),
  { deep: true },
)

// 刚通关就站在门口的话，门槛提示要当场从「锁着」变成「能进」
watch(
  () => store.cleared,
  () => game?.setDoorNeed(store.doorNeed),
)

// 家具 / 装饰一买完就往场景里塞（store 每次都是新对象，浅监听就够）
watch(
  () => store.furni,
  (v) => game?.syncFurni(v),
)
watch(
  () => store.decor,
  (v) => game?.syncDecor(v),
)
watch(
  () => store.beds,
  (v) => game?.syncBeds(v),
)
watch(
  () => store.lamps,
  (v) => game?.syncLamps(v),
)
watch(
  () => store.shelves,
  (v) => game?.syncShelves(v),
)
watch(
  () => store.tables,
  (v) => game?.syncTables(v),
)

function onKeyDown(e: KeyboardEvent): void {
  const k = e.key.toLowerCase()
  if (k === 'escape') {
    if (inLevel.value) return
    // 面板开着的时候，Esc 先收面板 —— 别一下把人从屋里踹出去
    if (roomShop.value) {
      roomShop.value = false
      return
    }
    if (decorPick.value) {
      decorPick.value = null
      return
    }
    // 站在屋里时 Esc 先出门，别直接把上帝视角那套逻辑抢过去
    if (inside.value) {
      game?.exitRoom()
      return
    }
    if (game?.getMode() === 'god') game.exitGod()
    return
  }
  if (k === ' ' || k === 'spacebar') {
    e.preventDefault()
    if (inLevel.value || roomShop.value || decorPick.value) return
    if (inside.value) {
      game?.exitRoom()
      return
    }
    if (nearDoor.value) {
      if (nearDoor.value.need > 0) {
        showToast(`「${nearDoor.value.name}」还差 ${nearDoor.value.need} 关才能进屋`)
        return
      }
      game?.enterRoom(nearDoor.value.id)
    }
    return
  }
  if (k === 'e' && !inLevel.value && game?.getMode() === 'fps') {
    // 屋里：E 打开布置面板
    if (inside.value) {
      if (roomShop.value) {
        roomShop.value = false
      } else {
        if (document.pointerLockElement) document.exitPointerLock()
        roomShop.value = true
      }
      return
    }
    // 街边空地：花坛位 / 路灯位都弹四款让玩家挑（四款一个价）
    if (nearDecor.value) {
      openPick(nearDecor.value, nearDecorSpot.value?.use ?? 'flower', 'buy', null)
      return
    }
    // 已经摆好的（自己买的和场景自带的都算）：换一款
    if (nearItem.value && nearItemKind.value) {
      openPick(nearItem.value, nearItemKind.value, 'swap', nearItemStyle.value)
      return
    }
    if (nearPlot.value) {
      selected.value = nearPlot.value
      game.enterGod()
    }
    return
  }
  if (k === 'tab') {
    e.preventDefault()
    if (!inLevel.value) openLevel()
  }
}

function openLevel(): void {
  if (document.pointerLockElement) document.exitPointerLock()
  if (game) game.paused = true
  inLevel.value = true
}

function closeLevel(): void {
  inLevel.value = false
  if (game) game.paused = false
}

function buy(plotId: string): void {
  const r = store.build(plotId)
  if (!r.ok) {
    showToast(r.reason)
    return
  }
  const def = PLOT_BY_ID[plotId]
  const name = def ? BUILDINGS[def.building].name : '建筑'
  showToast(`${name}建好了`)
  selected.value = null
}

/** 屋里买家具：付了钱就摆上，没付钱就说差多少 */
function buyFurni(slot: FurniSlot, id: FurniId): void {
  const room = inside.value
  if (!room) return
  const r = store.buyFurni(room.id, slot, id)
  if (!r.ok) {
    showToast(r.reason)
    return
  }
  showToast(r.price > 0 ? `「${FURNI[id].name}」摆好了` : `换回「${FURNI[id].name}」`)
}

/**
 * 屋里的书架：先弹两款让玩家挑，挑完再收钱。
 *
 * 跟街上花坛的区别只是入口 —— 街上是「站到空地跟前按 E」，
 * 屋里是「布置面板里点书架」（屋里按 E 是开整个布置面板，不能抢）。
 * 已经摆着书架时打开就是换款模式，当前款绿框标着。
 */
function openShelfPick(): void {
  const room = inside.value
  if (!room) return
  const has = store.furniAt(room.id, 'wall') === 'shelf'
  roomShop.value = false
  openPick(room.id, 'shelf', has ? 'swap' : 'buy', has ? (store.shelves[room.id] ?? null) : null)
}

/**
 * 屋里的桌子：先弹四款让玩家挑，挑完再收钱。
 *
 * 跟书架一模一样，只是位子换成后墙（`main`）。布置面板上「桌子」那一项
 * 点下去不是直接下单，而是先问款式 —— 四款差得不少，默认款总会有人不喜欢。
 */
function openTablePick(): void {
  const room = inside.value
  if (!room) return
  const has = store.furniAt(room.id, 'main') === 'table'
  roomShop.value = false
  openPick(room.id, 'table', has ? 'swap' : 'buy', has ? (store.tables[room.id] ?? null) : null)
}

/** 开面板前先解锁鼠标 —— 面板要用鼠标点 */
function openPick(
  id: string,
  kind: PickKind,
  mode: 'buy' | 'swap',
  current: PickStyle | null,
): void {
  if (document.pointerLockElement) document.exitPointerLock()
  decorPick.value = { id, kind, mode, current }
}

/** 一款东西的显示名（花坛 / 路灯 / 书架 / 桌子四套目录里查） */
function styleName(style: PickStyle): string {
  if (style in FLOWERS) return FLOWERS[style as FlowerStyle].name
  if (style in LAMPS) return LAMPS[style as LampStyle].name
  if (style in SHELVES) return SHELVES[style as ShelfStyle].name
  return TABLES[style as TableStyle].name
}

/**
 * 面板上点了一款。
 *
 * 两种模式走两个 store 入口：空地是「买了摆下去」（花坛 40 / 路灯 50），
 * 已经摆好的是「换一款」（5）。点回当前这款算没换，不扣钱。
 */
function pickStyle(style: PickStyle): void {
  const pick = decorPick.value
  if (!pick) return
  decorPick.value = null
  const name = styleName(style)

  // 书架 / 桌子：一个入口管买 / 换，价由 store 按「原来有没有这一件」判
  if (pick.kind === 'shelf' || pick.kind === 'table') {
    const r =
      pick.kind === 'shelf'
        ? store.buyShelf(pick.id, style as ShelfStyle)
        : store.buyTable(pick.id, style as TableStyle)
    if (r.same) {
      showToast('还是这一款，没换')
      return
    }
    if (!r.ok) {
      showToast(r.reason)
      return
    }
    showToast(
      pick.mode === 'swap'
        ? `换成「${name}」· ${r.price} 宝石`
        : r.price > 0
          ? `摆上了「${name}」· ${r.price} 宝石`
          : `摆上了「${name}」`,
    )
    return
  }

  if (pick.mode === 'swap') {
    const r = store.swapStyle(pick.id, pick.kind, style as DecorStyle, pick.current as DecorStyle | null)
    if (r.same) {
      showToast('还是这一款，没换')
      return
    }
    if (!r.ok) {
      showToast(r.reason)
      return
    }
    showToast(`换成「${name}」· ${r.price} 宝石`)
    return
  }

  const r =
    pick.kind === 'flower'
      ? store.buyFlower(pick.id, style as FlowerStyle)
      : store.buyLamp(pick.id, style as LampStyle)
  if (!r.ok) {
    showToast(r.reason)
    return
  }
  showToast(pick.kind === 'flower' ? `种下了「${name}」· ${r.price} 宝石` : `立起了「${name}」· ${r.price} 宝石`)
}
</script>

<template>
  <div class="town">
    <div ref="host" class="canvasHost" />

    <div class="hud">
      <div class="hudLeft">
        <div class="gems">
          <span class="gem" />
          <span class="num">{{ store.gems }}</span>
        </div>

        <div v-if="goal && !inLevel && !inside" class="goal" :class="{ ready: goal.afford }">
          <div class="goalHead">
            <span class="pin" />
            {{ store.builtCount === 0 ? '从这儿开始' : '下一步' }}
            <span class="zone">{{ goal.zoneName }}</span>
          </div>
          <div class="goalRow">
            <b>{{ goal.name }}</b>
            <span class="cost">{{ goal.price }}</span>
          </div>
          <div class="goalTip">{{ goal.tip }}</div>
        </div>

        <div v-if="inside && !inLevel" class="roomTag">
          <span class="rn">{{ inside.name }}</span>
          <span class="rs">木地板 · {{ inside.wood }}</span>
        </div>
      </div>

      <div class="hudRight">
        <button class="levelBtn" @click="openLevel">
          <span class="yarn" />
          去缠毛线
          <span class="lvNo">第 {{ store.level }} 关</span>
        </button>
        <div v-if="!inside && !inLevel" class="houseProg">
          <template v-if="nextHouse">
            <template v-if="store.cleared > 0">已通关 {{ store.cleared }} 关 · </template>
            再通 {{ nextHouse.unlock - store.cleared }} 关开「{{ nextHouse.name }}」
          </template>
          <template v-else>六栋房都开了</template>
        </div>
      </div>
    </div>

    <div v-if="mode === 'fps'" class="crosshair" :class="{ dim: !locked }" />

    <div v-if="mode === 'fps' && !locked && !inLevel" class="clickHint">
      <template v-if="lockBlocked">按住鼠标左键拖动看四周 · WASD 走动</template>
      <template v-else>点一下画面锁定鼠标 · WASD 走动</template>
    </div>

    <div v-if="mode === 'fps' && !inLevel && !roomShop && !decorPick" class="hintStack">
      <div v-if="nearDecor && !inside" class="eHint">
        <kbd>E</kbd>
        <span v-if="nearDecorSpot?.use === 'lamp'">立一盏路灯 · {{ DECOR.lamp.price }} 宝石 · 四款挑一</span>
        <span v-else>种花坛 · {{ DECOR.flower.price }} 宝石 · 四款挑一</span>
      </div>
      <div v-if="nearItem && !nearDecor && !inside" class="eHint">
        <kbd>E</kbd>
        <span>
          换一款 ·
          {{ nearItemKind === 'lamp' ? LAMP_SWAP : FLOWER_SWAP }} 宝石
        </span>
        <span class="sep">·</span>
        <span class="now">现在：{{ nearItemName }}</span>
      </div>
      <div v-if="nearPlot && !nearDecor && !nearItem && !inside" class="eHint">
        <kbd>E</kbd>
        <span>规划「{{ nearName }}」</span>
      </div>
      <div v-if="nearDoor && !inside" class="eHint" :class="{ locked: nearDoor.need > 0 }">
        <template v-if="nearDoor.need > 0">
          <span class="lockBadge">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M5 7.2V5.3a3 3 0 0 1 6 0v1.9"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
              />
              <rect x="3.1" y="7.2" width="9.8" height="6.2" rx="1.7" fill="currentColor" />
            </svg>
          </span>
          <span>需通关 {{ nearDoor.need + store.cleared }} 关</span>
          <span class="sep">·</span>
          <span class="done">已通关 {{ store.cleared }}</span>
        </template>
        <template v-else>
          <kbd class="wide">空格</kbd>
          <span>进「{{ nearDoor.name }}」</span>
        </template>
      </div>
      <div v-if="inside" class="eHint">
        <kbd>E</kbd>
        <span>布置屋子</span>
      </div>
      <div v-if="inside" class="eHint">
        <kbd class="wide">空格</kbd>
        <span>出门</span>
      </div>
    </div>

    <div v-if="mode === 'fps' && !nearPlot && !nearDoor && !nearDecor && !nearItem && !inside && !inLevel && locked" class="softHint">
      <span>金色光斑那儿就是该开工的地</span>
      <span class="sep">·</span>
      <span>空地按 E 种花坛 / 立路灯，摆好的按 E 换款</span>
      <span class="sep">·</span>
      <span>通关 {{ FIRST_UNLOCK }} 关就能进屋</span>
    </div>

    <div class="veil" :class="{ on: veilOn }" />

    <ShopDrawer
      v-if="mode === 'god'"
      :plot-id="selected"
      @buy="buy"
      @close="game?.exitGod()"
    />

    <RoomShop
      v-if="roomShop && inside"
      :house-id="inside.id"
      :house-name="inside.name"
      :wood="inside.wood"
      @buy="buyFurni"
      @shelf="openShelfPick"
      @table="openTablePick"
      @close="roomShop = false"
    />

    <DecorPick
      v-if="decorPick && !inLevel"
      :kind="decorPick.kind"
      :mode="decorPick.mode"
      :current="decorPick.current"
      @pick="pickStyle"
      @close="decorPick = null"
    />

    <div v-if="toast" class="toast">{{ toast }}</div>

    <LevelOverlay v-if="inLevel" @exit="closeLevel" />

    <div v-if="!loaded" class="loading">正在铺地…</div>
  </div>
</template>

<style scoped>
.town {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #cfe3ee;
  font-family: var(--font-ui, 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif);
  user-select: none;
}
.canvasHost {
  position: absolute;
  inset: 0;
}
.hud {
  position: absolute;
  top: 16px;
  left: 16px;
  right: 16px;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  pointer-events: none;
}
.hudLeft {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
}
.goal {
  background: rgba(253, 247, 234, 0.92);
  border-radius: 14px;
  padding: 10px 14px 11px;
  box-shadow: 0 8px 22px rgba(50, 36, 18, 0.16);
  backdrop-filter: blur(6px);
  border-left: 3px solid #cbb289;
  max-width: 250px;
}
.goal.ready {
  border-left-color: #c98a3f;
}
.goalHead {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  letter-spacing: 0.06em;
  color: #9c7f56;
}
.pin {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #c98a3f;
  box-shadow: 0 0 0 3px rgba(201, 138, 63, 0.18);
}
.zone {
  margin-left: auto;
  padding-left: 8px;
  color: #b49a74;
  letter-spacing: 0;
}
.goalRow {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-top: 5px;
}
.goalRow b {
  font-size: 16px;
  font-weight: 600;
  color: #5c4630;
}
.cost {
  margin-left: auto;
  font-size: 14px;
  font-weight: 600;
  color: #b0762f;
  font-variant-numeric: tabular-nums;
  padding-left: 16px;
  position: relative;
}
.cost::before {
  content: '';
  position: absolute;
  left: 0;
  top: 50%;
  width: 9px;
  height: 9px;
  margin-top: -4.5px;
  border-radius: 2px;
  transform: rotate(45deg);
  background: linear-gradient(140deg, #f3c96b, #d9922c);
}
.goalTip {
  margin-top: 5px;
  font-size: 11.5px;
  line-height: 1.45;
  color: #8d7654;
}
.gems {
  display: flex;
  align-items: center;
  gap: 8px;
  background: rgba(253, 247, 234, 0.9);
  border-radius: 999px;
  padding: 8px 16px 8px 13px;
  box-shadow: 0 6px 18px rgba(50, 36, 18, 0.16);
  backdrop-filter: blur(6px);
}
.gem {
  width: 13px;
  height: 13px;
  background: linear-gradient(140deg, #f3c96b, #d9922c);
  transform: rotate(45deg);
  border-radius: 3px;
  box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, 0.5);
}
.num {
  font-size: 17px;
  font-weight: 600;
  color: #6b5334;
  font-variant-numeric: tabular-nums;
}
.hudRight {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}
.houseProg {
  font-size: 12px;
  line-height: 1;
  color: #6b543a;
  background: rgba(253, 247, 234, 0.78);
  padding: 6px 11px;
  border-radius: 999px;
  letter-spacing: 0.02em;
  box-shadow: 0 4px 12px rgba(50, 36, 18, 0.1);
}
.levelBtn {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  border: none;
  background: #b9743f;
  color: #fff8ec;
  padding: 10px 16px;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  box-shadow: 0 8px 20px rgba(150, 90, 45, 0.3);
  transition: transform 0.12s ease;
}
.levelBtn:hover {
  transform: translateY(-1px);
  background: #a5652f;
}
.yarn {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: radial-gradient(circle at 33% 30%, #fff8 0%, transparent 45%), #e0685f;
  box-shadow: inset 0 -2px 0 #b44a4355;
}
.lvNo {
  font-size: 11px;
  opacity: 0.78;
  padding-left: 7px;
  border-left: 1px solid rgba(255, 255, 255, 0.35);
}
.crosshair {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 5px;
  height: 5px;
  margin: -2.5px 0 0 -2.5px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 0 0 1.5px rgba(80, 60, 35, 0.28);
  pointer-events: none;
}
.crosshair.dim {
  opacity: 0.35;
}
.clickHint {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, 46px);
  background: rgba(45, 34, 20, 0.55);
  color: #fff7e8;
  font-size: 13px;
  padding: 9px 16px;
  border-radius: 999px;
  pointer-events: none;
  backdrop-filter: blur(4px);
}
.hintStack {
  position: absolute;
  left: 50%;
  bottom: 46px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
}
.eHint {
  display: flex;
  align-items: center;
  gap: 9px;
  background: rgba(253, 247, 234, 0.95);
  color: #5c4730;
  padding: 9px 18px 9px 10px;
  border-radius: 999px;
  font-size: 14px;
  box-shadow: 0 10px 26px rgba(50, 36, 18, 0.2);
  pointer-events: none;
}
.eHint kbd {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: #b9743f;
  color: #fff8ec;
  font-size: 13px;
  font-weight: 600;
  font-family: inherit;
}
.eHint kbd.wide {
  width: auto;
  min-width: 26px;
  padding: 0 9px;
  font-size: 12px;
}
/* 锁着的门：整条胶囊换成深木色，跟「空格 · 进」一眼分得开 */
.eHint.locked {
  background: rgba(63, 50, 39, 0.92);
  color: #efe3cd;
  padding-right: 16px;
}
.eHint.locked .sep {
  opacity: 0.45;
}
.eHint.locked .done {
  color: #b8a68c;
}
/* 花坛那一档：「现在：庭院花坛」比主文案淡一档，不抢「换一款」 */
.eHint .now {
  font-size: 12px;
  color: #9c7f56;
}
.lockBadge {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: #8a765c;
  color: #f4e7d1;
  flex: none;
}
.lockBadge svg {
  width: 15px;
  height: 15px;
}
.roomTag {
  display: flex;
  flex-direction: column;
  gap: 2px;
  background: rgba(253, 247, 234, 0.92);
  border-radius: 14px;
  padding: 9px 15px 10px;
  box-shadow: 0 8px 22px rgba(50, 36, 18, 0.16);
  backdrop-filter: blur(6px);
  border-left: 3px solid #b98a5e;
}
.rn {
  font-size: 15px;
  font-weight: 600;
  color: #5c4630;
}
.rs {
  font-size: 11px;
  letter-spacing: 0.05em;
  color: #9c7f56;
}
.veil {
  position: absolute;
  inset: 0;
  background: #241a12;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.17s ease;
  z-index: 30;
}
.veil.on {
  opacity: 1;
}
.softHint {
  position: absolute;
  left: 50%;
  bottom: 22px;
  transform: translateX(-50%);
  font-size: 12px;
  color: rgba(255, 252, 244, 0.85);
  text-shadow: 0 1px 3px rgba(60, 45, 25, 0.4);
  display: flex;
  gap: 8px;
  pointer-events: none;
}
.sep {
  opacity: 0.6;
}
.toast {
  position: absolute;
  left: 50%;
  top: 84px;
  transform: translateX(-50%);
  background: rgba(45, 34, 20, 0.82);
  color: #fff7e8;
  font-size: 13px;
  padding: 10px 18px;
  border-radius: 999px;
  animation: toastIn 0.25s ease;
  pointer-events: none;
}
@keyframes toastIn {
  from {
    opacity: 0;
    transform: translate(-50%, -8px);
  }
  to {
    opacity: 1;
    transform: translate(-50%, 0);
  }
}
.loading {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: #cfe3ee;
  color: #6b7c88;
  font-size: 14px;
}
</style>
