<script setup lang="ts">
/**
 * 小镇页面的外壳：把 three.js 的 TownGame 挂进 DOM，再把内核抛出来的事件
 * 翻译成 Vue 的状态和面板。
 *
 * 界面从下往上是：canvasHost 铺满整屏跑 3D → HUD（宝石 / 下一步目标 / 通关进度）
 * → 屏幕中下方的按键提示 hintStack → 各层功能面板（商店抽屉 / 屋内布置 / 挑款）
 * → 全屏黑场 veil 与顶部 toast。除 HUD 按钮、各块面板和加载遮罩外，
 * 其余图层都设了 pointer-events: none —— 它们是透明的，不关掉就会把
 * 鼠标转视角的动作吃掉。
 *
 * 这个组件只负责「壳」：相机、碰撞、E 键的距离仲裁都在 TownGame 里算好，
 * 这里只收回调、开面板、发提示。所有要留下来的数据都走 pinia（useGame），
 * 3D 内核每次需要时现读，两边不各存一份。
 *
 * design.ts 是唯一的数据来源：价格、款式目录、分区、解锁门槛全从那里取，
 * 组件里不写死 40 / 50 / 5 这类数字，改价只改一处。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { TownGame, type CameraMode } from '@/game/town/TownGame'
import OnlineRoom from './OnlineRoom.vue'
import { useGame } from '@/stores/useGame'
import {
  BUILDINGS,
  DECOR,
  DECOR_BY_ID,
  FLOWERS,
  FLOWER_SWAP,
  FURNI,
  HOUSE_BY_ID,
  LAMPS,
  LAMP_SWAP,
  PLOT_BY_ID,
  SHELVES,
  TABLES,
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
import RoomLayout from '@/components/RoomLayout.vue'
import { dyes, sunset, nextMorning, weatherNames } from '@/game/neighborhood'
import DecorPick, { type PickKind, type PickStyle } from '@/components/DecorPick.vue'
import LevelOverlay from '@/components/LevelOverlay.vue'
import FarmHud from '@/components/FarmHud.vue'
import TownMap from '@/components/TownMap.vue'

/**
 * 内核实例和几个界面镜像。
 *
 * 下面的 ref 几乎都是「内核告诉我、我只负责显示」的单向镜像：场景逻辑不去读
 * 这些 ref，只通过 sync* 那一族方法接收数据。反过来做（界面驱动内核）会让
 * 存档和场景两份状态互相打架，这里是刻意押在单向上的。
 */
const store = useGame()
const host = ref<HTMLDivElement | null>(null)

const mode = ref<CameraMode>('tps')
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
const catalog=ref(false)
watch(roomShop,on=>{if(!on)catalog.value=false})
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
/**
 * 其余零散状态，全部只服务界面、不进存档：
 *
 * - selected：上帝视角里点中的地块，ShopDrawer 靠它决定展示哪栋房子
 * - locked：鼠标是否已锁定。没锁时准星变淡、屏幕中央给「点一下锁定」的提示
 * - lockBlocked：浏览器拒绝锁指针（比如刚按过 Esc），这时改提示「按住左键拖动」
 * - inLevel：闯关浮层盖住整个小镇，街上所有按键都要先让位给它
 * - toast：同一时刻只显示一条，2.2 秒后自己消失，由 showToast 统一管
 * - loaded：3D 首帧就绪前盖一层「正在铺地…」，避免先看到空舞台再突然出现地面
 */
const selected = ref<string | null>(null)
const hasBed=computed(()=>Object.keys(store.life.layout??{}).some(id=>id.startsWith('bed')))
const weatherDialog=ref<HTMLDialogElement>()
function openWeather(){
  if(!game || game.paused || sleeping.value || decorPick.value || !loaded.value)return
  if(document.pointerLockElement)document.exitPointerLock()
  weatherDialog.value?.showModal()
  game.paused=true
}
function chooseWeather(index:number){
  store.life.weather=index
  if(store.order?.urgent)store.life.rush=true
  game?.setDaylight(store.life.minute,index)
  weatherDialog.value?.close()
  showToast(`今日天气 · ${weatherNames[index]}`)
}
function closeWeather(){if(game)game.paused=false}
const night=computed(()=>store.life.minute>=sunset)
const sleeping=ref(false), restHint=ref(''), sleepOpacity=ref(0)
const clock=computed(()=>[Math.floor(store.life.minute/60),store.life.minute%60].map(n=>String(n).padStart(2,'0')).join(':'))
let dayTimer=0, elapsed=0, lastTick=0
function tickDay(){
  const now=performance.now(), delta=Math.min(1000,now-lastTick)
  lastTick=now
  if(!loaded.value || !game || game.paused || document.hidden || mode.value==='god' || decorPick.value || destination.value || roomShop.value || reading.value || inLevel.value || working.value) return
  const target=inside.value?.id===store.life.home ? game.sleepTarget : undefined
  restHint.value=target==='mat' ? (night.value?'铺睡垫过夜':'') : target ? (night.value?'上床睡觉':'躺下小憩') : ''
  if(night.value)return
  // 现实 25 秒对应游戏 1 小时，保留余数，短暂卡顿后补齐进度。
  elapsed+=delta*60
  const minutes=Math.floor(elapsed/25000)
  if(!minutes)return
  elapsed-=minutes*25000
  const before=store.life.minute
  store.life.minute=Math.min(sunset,before+minutes)
  game.setDaylight(store.life.minute,store.life.weather)
  if(before<1080 && store.life.minute>=1080)showToast('傍晚了，19:00 收工，记得回家休息')
  if(night.value)showToast('天黑了，今天的进度已保留。回家睡一觉吧')
}
function restAtHome(){
  if(!game || sleeping.value)return false
  const target=game.sleepTarget
  if(!target || (target==='mat' && !night.value))return false
  sleepOpacity.value=0
  sleeping.value=game.sleep(()=>{
    sleeping.value=false
    if(night.value){
      nextMorning(store.life)
      elapsed=0
      game?.setDaylight(store.life.minute,store.life.weather)
      showToast(`早安，第 ${store.life.day} 天 · ${weatherNames[store.life.weather]}${store.life.weather>=2?'，信箱里有加急委托':''}`)
    }else{
      store.life.minute+=Math.ceil((sunset-store.life.minute)/2)
      elapsed=0
      game?.setDaylight(store.life.minute,store.life.weather)
      showToast(night.value?'已到 19:00，按 E 睡到明早':`小憩醒来，现在是 ${clock.value}`)
    }
  }, opacity=>{sleepOpacity.value=opacity})
  return sleeping.value
}
const locked = ref(false)
const lockBlocked = ref(false)
const inLevel = ref(false)
const toast = ref('')
const loaded = ref(false)
/** 遮罩上的那行字：铺地 → 搬房子，让人知道它还在干活，不是卡死 */
const loadingTip = ref('正在铺地…')
const canReload = ref(false)
function reloadTown(){ window.location.reload() }

/** 3D 内核实例。和组件同生共死，卸载时必须 dispose，否则渲染循环会一直空转 */
let game: TownGame | null = null
const activeTown = () => game
function currentFarm(){return game!.farm}
function ownRoom(){return game!.currentRoom!}
function updateLayout(){if(store.life.layout)game?.applyLayout(store.life.home,store.life.layout)}
watch(()=>[store.life.layout,store.shelves,store.tables],updateLayout,{deep:true})
watch(roomShop,on=>{if(game)game.paused=on||inLevel.value||working.value||reading.value})
/** 首屏那两个兜底定时器（换文案 / 超时撤遮罩），卸载时一起清掉 */
let bootTimers: number[] = []
/** toast 的定时器句柄：连着弹两条时要清掉上一条的计时，不然新的会提前被撤掉 */
let toastTimer = 0

/**
 * 顶部那条短提示。
 *
 * 固定 2.2 秒：够读完一句话（「还差 3 关才能进屋」），又不至于一直挂在
 * 视野里挡光。重复调用时先 clearTimeout 再重排，连点几次也能完整显示最后一次。
 */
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
import Letters from '@/components/Letters.vue'
import { letter } from '@/game/neighborhood'
const letters=ref<InstanceType<typeof Letters>>()
const reading=ref(false)
function readMail(id=''){
  if(night.value)return showToast('邻居都休息了，明早再来吧')
  if(!game || !loaded.value || game.paused || working.value || roomShop.value || decorPick.value || mode.value==='god')return
  if(document.pointerLockElement)document.exitPointerLock()
  reading.value=game.paused=true
  letters.value?.open(id)
}
function mailTravel(id:string){game?.travelTo(id)}
function closeMail(){
  reading.value=false
  if(game)game.paused=false
}

/** 站在哪块空地前时，那块地将来要盖的建筑名；查不到就空串，界面上别冒出 undefined */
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
        : `还差 ${lack} 金币，按 J 接委托`,
  }
})

/**
 * 启动 3D 场景。
 *
 * 第二个参数传的是「取存档的函数」而不是快照 —— 内核需要时自己来读，
 * 省得两边各存一份、改了一边忘了另一边。
 *
 * 回调里只做三件事：更新 ref、开关面板、必要时弹一条 toast。凡是判定类的活
 * （离谁最近、门锁没锁、这块地建没建）都在内核里算完再报上来。
 */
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
      // 内核按距离只报最近的站位；但空地和成品是两路回调，ref 有可能同时留着。
      // 这里顺手把「人走开了却还开着」的挑款面板收掉 ——
      // 不然会站在十米外继续种花。
      onNearDecor: (spotId) => {
        nearDecor.value = spotId
        if (!spotId && decorPick.value?.mode === 'buy') decorPick.value = null
      },
      // 成品同理，但它只收 swap 模式的面板；buy 面板属于空地，不能被这条路收掉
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
      // 路灯同理：老档已经存过款式就不动，新档把内核算出来的默认款收下
      onLampsSettled: (styles) => {
        store.adoptLamps(styles)
      },
      // 进 / 出屋。inside 决定 HUD 换成「屋内」那一套提示，同时把布置面板收掉；
      // 黑场单独由 onRoomFade 驱动，先黑再亮，避免玩家看见相机瞬移
      onRoomChange: (room) => {
        inside.value = room
        roomShop.value = false
      },
      onRoomFade: (on) => {
        veilOn.value = on
      },
      // 离开俯瞰时清掉选中的地块，商店抽屉跟着一起卸载
      onModeChange: (m) => {
        mode.value = m
        if (m !== 'god') selected.value = null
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
    store.life,
  )
  // 通关进度在 pinia 里，游戏内核只认这个函数
  game.setDoorNeed(store.doorNeed)
  // 家具和街边装饰同样：买完立刻长出来
  // 六个 getter 依次是家具、街边装饰、花坛、路灯、书架、桌子。传函数而不传值，
  // 内核每次重建模型时现取，存档一更新场景就跟着变，不用记着手动刷新
  game.setDecorState(
    () => store.furni,
    () => store.decor,
    () => store.beds,
    () => store.lamps,
    () => store.shelves,
    () => store.tables,
  )
  // 首屏遮罩要等「南门 + 六栋房 + 门口花坛」都挂上场景才撤（game.worldReady）。
  //
  // 以前是构造完就撤遮罩。本地开发没问题（GLB 就在旁边），线上却要先下载
  // 解包 1.4MB 的 GLB —— 遮罩一撤，玩家看到的是一片光草地加一道门，
  // 房子随后一栋一栋往外蹦，看着就是「房子不出现 / 一直在频闪」。
  // 现在宁可让遮罩多停两秒，也不给一个残缺的首屏。
  //
  // 两个定时器都是兜底：0.9s 后把文案换成「正在搬房子」（免得久等以为卡死），
  // 20s 后允许重试，但不提前进入缺少房屋和碰撞的街区。
  bootTimers.push(
    window.setTimeout(() => {
      loadingTip.value = '正在把房子搬进小镇…'
    }, 900),
    window.setTimeout(() => {
      loadingTip.value = '小镇还在加载，可以继续等待或重新加载。'
      canReload.value = true
    }, 20000),
  )
  game.setDaylight(store.life.minute,store.life.weather)
  lastTick=performance.now()
  dayTimer=window.setInterval(tickDay,150)
  game.worldReady.then(
    () => {
      bootTimers.forEach(t => window.clearTimeout(t))
      game?.personalize(store.life)
      updateLayout()
      if(game)void game.furnitureReady.then(updateLayout)
      game?.travelTo(store.life.home)
      loaded.value = true
    },
    (error) => {
      bootTimers.forEach(t => window.clearTimeout(t))
      console.error('小镇加载失败', error)
      loadingTip.value = '小镇资源未能完整加载，请重试。'
      canReload.value = true
    },
  )
  window.addEventListener('keydown', onKeyDown)
})

/**
 * 卸载顺序是有讲究的：先摘键盘监听（避免在途的回调再触发操作），
 * 再清 toast 计时（不然定时器会在组件没了以后写一个已销毁的 ref），
 * 最后才 dispose 3D。反过来做，中间那段空窗期就可能摸到 null 的 game。
 */
onBeforeUnmount(() => {
  window.clearInterval(dayTimer)
  window.removeEventListener('keydown', onKeyDown)
  window.clearTimeout(toastTimer)
  bootTimers.forEach((t) => window.clearTimeout(t))
  bootTimers = []
  game?.dispose()
  game = null
})

/**
 * 存档整份推给内核（deep）。建房、买家具、换款全走 store，
 * 「界面改数据、数据改场景」只留这一条路，省得每个操作都记得手动刷新。
 */
watch(
  () => store.townState,
  () => game?.syncFromState(true),
  { deep: true },
)

watch(()=>store.life.paint[store.life.home],()=>game?.personalize(store.life))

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

/**
 * 街道上的全局按键。分流顺序是有意排的：
 *
 * - Esc：先收面板 → 再出门 → 最后才把上帝视角降回地面。层级越高的东西越先关，
 *   一按到底会把人从挑款面板直接踹回街上。
 * - 空格：只负责门口进出；面板开着时让位，别一边看款式一边被推进屋。
 * - E：街上最忙的键，按站位分流（屋里布置 / 空地新建 / 成品换款 / 地块规划）。
 * - Tab：返回自宅门口。
 *
 * 所有分支都先看 inLevel —— 闯关浮层在的时候一个键都不能漏进街道，
 * 否则玩游戏时按空格会突然被塞进屋里。
 */
function onKeyDown(e: KeyboardEvent): void {
  if (reading.value || destination.value || working.value || e.target instanceof HTMLInputElement) return
  if(e.key.toLowerCase()==='t' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey){openWeather();return}
  if(e.key.toLowerCase()==='j' && !e.repeat){readMail();return}
  const k = e.key.toLowerCase()
  if (sleeping.value || (k==='e' && e.repeat)) return
  if(k==='b' && !e.repeat && inside.value?.id===store.life.home && !decorPick.value){
    if(document.pointerLockElement)document.exitPointerLock()
    roomShop.value=!roomShop.value
    return
  }
  if (k === 'escape') {
    // 闯关浮层自己处理 Esc，这里直接放行，免得一按就退出关卡
    if (inLevel.value) return
    // 面板开着的时候，Esc 先收面板 —— 别一下把人从屋里踹出去
    if(catalog.value){catalog.value=false;return}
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
    // 前面的层级都排除了，这时候 Esc 才轮到「上帝视角降回第一人称」
    if (game?.getMode() === 'god') game.exitGod()
    return
  }
  // 空格：门口进出。面板开着就不管，避免刚点完款式就被推进屋
  if (k === ' ' || k === 'spacebar') {
    e.preventDefault()
    if (inLevel.value || roomShop.value || decorPick.value) return
    if (inside.value) {
      game?.exitRoom()
      return
    }
    if (nearDoor.value) {
      game?.enterRoom(nearDoor.value.id)
    }
    return
  }
  // E 按站位分流。顺序有意义：先判空地、再判成品，两路状态都在时优先「新建」。
  // 只有第一人称且没在闯关时，E 才归街道用
  if (k === 'e' && !inLevel.value && game && game.getMode() !== 'god') {
    // 屋里：E 打开布置面板
    if (inside.value) {
      if (roomShop.value) {
        roomShop.value = false
      } else {
        if (inside.value.id.startsWith('shop')) return showToast('到门外工作台按 E 加工')
        if (inside.value.id!==store.life.home) return readMail(inside.value.id)
        if (document.pointerLockElement) document.exitPointerLock()
        if(restAtHome())return
        roomShop.value = true
      }
      return
    }
    if(night.value)return showToast('今天收工了，按 Tab 回家睡觉')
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
    // 兜底：站在待建地块跟前按 E 升上帝视角去规划。
    // 空地 / 成品 / 门都排除了才轮到它，否则三套提示会抢同一个按键
    if (nearPlot.value) {
      selected.value = nearPlot.value
      game.enterGod()
    }
    return
  }
  // V：地面视角切换（第三人称 ↔ 第一人称）。俯瞰和屋里不响应，
  // 那两种情况下相机是钉死的，切了只会动一下又回去
  if (k === 'v' && !inLevel.value && !roomShop.value && !decorPick.value) {
    game?.toggleView()
    return
  }
  if (k === 'tab' && !inLevel.value && !e.altKey && !e.ctrlKey && !e.shiftKey) {
    e.preventDefault()
    if (!e.repeat) goHome()
  }
}

function goHome() {
  if (!game || !loaded.value || game.paused || mode.value==='god' || decorPick.value) return
  roomShop.value=false
  if (inside.value) game.exitRoom(store.life.home)
  else if (!game.travelTo(store.life.home)) return showToast('请等场景切换完成后再试')
  showToast(night?'空格进屋，按 E '+(hasBed.value?'在床边睡觉':'在门口铺睡垫'):'到家啦 · 空格进屋，按 E 布置家具')
}

/**
 * 打开闯关浮层。两件事缺一不可：先放掉指针锁（否则鼠标被 3D 吃住，
 * 点不到关卡里的按钮），再暂停内核的「时间」——暂停不等于停渲染，
 * 背景小镇还留在那儿，回来时不会黑一下再重画。
 */
const homeName=computed(()=>HOUSE_BY_ID[store.life.home]?.name)
const working=ref(false)
const travelDialog = ref<HTMLDialogElement>()
const destination = ref<{id:string; name:string} | null>(null)
function askTravel(id:string, name:string) {
  if (!game || game.paused || destination.value || !travelDialog.value || !game.canTravel(id)) return
  game.paused = true
  destination.value = {id,name}
  travelDialog.value.showModal()
}
function finishTravel(go:boolean) {
  const target = destination.value
  if (!target || !game) return
  travelDialog.value?.close()
  destination.value = null
  game.paused = working.value || inLevel.value
  if (go && !game.travelTo(target.id)) showToast('暂时无法到达，请稍后再试')
}
function pauseCraft(on:boolean){
  working.value=on
  if(game) game.paused=on||inLevel.value
  if(on && document.pointerLockElement) document.exitPointerLock()
}
let finishWeave:(()=>void)|undefined
function openLevel(finish:()=>void): void {
  if(!game || game.paused || working.value || inLevel.value || !store.order || store.life.ready)return
  finishWeave=finish
  if (document.pointerLockElement) document.exitPointerLock()
  if (game) game.paused = true
  inLevel.value = true
}

/** 关掉浮层，恢复内核时间。相机状态原样保留，回来还站在原地 */
function completeLevel(): void {
  const finish=finishWeave
  finishWeave=undefined
  finish?.()
}
function closeLevel(): void {
  finishWeave=undefined
  inLevel.value = false
  if (game) game.paused = false
}

/**
 * 上帝视角里点「建造」：钱够就扣款、长房子；不够就把原因弹出来（差多少宝石）。
 * 建完清掉 selected，让商店抽屉退回到「点一块空地看看」的空态。
 */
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
  catalog.value=false
  showToast(`「${FURNI[id].name}」已收入家具库，选中后点击地板摆放`)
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
    roomShop.value=true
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
        ? `换成「${name}」· ${r.price} 金币`
        : r.price > 0
          ? `「${name}」已收入家具库 · ${r.price} 金币`
          : `已选择「${name}」`,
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
    showToast(`换成「${name}」· ${r.price} 金币`)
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
  showToast(pick.kind === 'flower' ? `种下了「${name}」· ${r.price} 金币` : `立起了「${name}」· ${r.price} 金币`)
}
</script>

<template>
  <!-- 整页只有一个全屏容器：3D 在 canvasHost 里跑，其余都是浮在它上面的 HTML 层 -->
  <div class="town">
    <!-- 3D 画布宿主。ref 交给 TownGame 去挂 renderer，尺寸由 CSS 撑满整屏 -->
    <div ref="host" class="canvasHost" />
    <TownMap v-if="loaded && !inside && !inLevel && !working && !decorPick && mode !== 'god'" :player="currentFarm()" @select="askTravel" />
    <dialog ref="travelDialog" class="travel" aria-labelledby="travel-name" aria-describedby="travel-question" @cancel.prevent="finishTravel(false)">
      <strong id="travel-name">{{ destination?.name }}</strong>
      <p id="travel-question">要瞬移到这里的门口吗？</p>
      <button autofocus @click="finishTravel(false)">否</button>
      <button class="go" @click="finishTravel(true)">是</button>
    </dialog>
    <dialog ref="weatherDialog" class="weatherPanel" aria-label="调节天气" @keydown.stop @close="closeWeather">
      <strong>调节天气</strong>
      <p>立即生效，明早恢复随机天气</p>
      <div><button v-for="(name,i) in weatherNames" :key="name" :aria-pressed="store.life.weather===i" @click="chooseWeather(i)">{{name}}</button></div>
      <button @click="weatherDialog?.close()">取消</button>
    </dialog>
    <Letters ref="letters" :indoor="!!inside" :here="inside?.id || nearDoor?.id || ''" @close="closeMail" @travel="mailTravel" />
    <FarmHud @weave="openLevel" @craft="pauseCraft" v-if="loaded" :farm="currentFarm()" :active="!night && !reading && !inside && !inLevel && mode !== 'god' && !decorPick && !roomShop && !destination" />

    <!-- 顶部 HUD：左边是「我有多少宝石 / 下一步建什么 / 屋里叫什么」，
         右边是「去闯关 / 还差几关开下一栋」。整条不接鼠标，免得挡视角 -->
    <div v-if="sleeping" class="sleepVeil" :style="{opacity:sleepOpacity}">{{night?'晚安，明早见':'小憩片刻'}}</div>
    <div v-show="!sleeping" class="hud">
      <div class="hudLeft">
        <!-- 宝石余额：全游戏唯一的货币，所有价格都以它为单位 -->
        <div class="gems">
          <span class="gem" />
          <span class="num">{{ store.gems }} 金币 · {{store.life.name}} / {{homeName}}</span>
        </div>

        <!-- 下一步目标卡：只在街上、且不在闯关时出现。
             第一栋房建之前标题写「从这儿开始」，之后变「下一步」，
             让新玩家一进来就知道该往哪走，而不是对着一圈空地发呆 -->
        <div v-if="night && !inside" class="goal"><b>今晚收工了</b><div>Tab 回家 · 空格进屋 · 床边按 E 睡觉</div></div>
        <div v-else-if="!inLevel && !inside && mode !== 'god' && (store.order || !nearPlot)" class="goal" :class="{ ready: store.life.ready }">
          <div class="goalHead"><span class="pin" />{{store.order?.urgent?'加急 · ':''}}{{ store.order ? `${store.order.who} · ${store.order.house}` : '欢迎入住' }}</div>
          <div class="goalRow"><b>{{ store.order ? (store.life.ready ? '送出' : '制作') + dyes[store.order.target] + store.order.item.name : '按 J 拆开邻居的来信' }}</b><span v-if="store.order">+{{ store.order.reward }} 金币</span></div>
          <div class="goalTip">{{ store.life.ready ? '按 J 前往委托人家，在门口或屋内交付' : store.order ? '按 J 去草甸 · 织造工艺为' + store.order.item.method : '拜访邻居时，也可以进屋按 E 交谈' }}</div>
        </div>
        <div v-else-if="goal && !inLevel && !inside" class="goal" :class="{ ready: goal.afford }">
          <div class="goalHead">
            <span class="pin" />
            小镇建设
            <span class="zone">{{ goal.zoneName }}</span>
          </div>
          <div class="goalRow">
            <b>{{ goal.name }}</b>
            <span class="cost">{{ goal.price }}</span>
          </div>
          <div class="goalTip">{{ goal.tip }}</div>
        </div>

        <!-- 进屋后目标卡让位给门牌：这是谁家、地板用什么木料。
             屋里不需要「下一步建什么」，玩家需要的是「我在哪」 -->
        <div v-if="inside && !inLevel" class="roomTag">
          <span class="rn">{{ inside.name }}</span>
          <span class="rs">木地板 · {{ inside.wood }}</span>
        </div>
      </div>

      <!-- 返回自宅与居民来信 -->
      <div class="hudRight">
        <OnlineRoom v-if="loaded && activeTown()" v-show="!inLevel && !working && !decorPick && mode !== 'god'" :game="activeTown()!" :look="store.life" />
        <button v-if="!inLevel" class="skySwitch" :class="{ dark: night }" title="切换今日天气" aria-haspopup="dialog" @click="openWeather">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
            <path v-if="night" d="M20.8 15.3A9.4 9.4 0 018.7 3.2a9.5 9.5 0 1012.1 12.1Z"/>
            <g v-else><circle cx="12" cy="12" r="5"/><path stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></g>
          </svg>第 {{store.life.day}} 天 · {{clock}} · {{weatherNames[store.life.weather]}} · T ▾
        </button>
        <button v-if="loaded && !inLevel && !working && !decorPick && mode !== 'god'" class="levelBtn" @click="goHome">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M2 11 12 3 22 11 M5 9v12h5v-7h4v7h5V9"/></svg>
          {{night?'回家睡觉':'装扮我的家'}}
          <span class="lvNo">Tab</span>
        </button>
        <button v-if="loaded && !night && !inLevel && mode !== 'god'" class="mailBtn" @click="readMail()">J · {{store.order ? (store.life.ready?'交付给'+store.order.who:'制作'+store.order.item.name) : '邻居来信'}} / 我的家</button>
      </div>
    </div>

    <!-- 第一人称准星。鼠标没锁定（转不了视角）时变淡，
         等于用视觉告诉你「现在按 WASD 也不受控」 -->
    <div v-if="mode === 'fps'" class="crosshair" :class="{ dim: !locked }" />

    <!-- 鼠标还没锁时的引导。lockBlocked 表示浏览器拒绝了锁定（常见于刚按过 Esc），
         这时改说「按住左键拖动」；两种文案都带上 WASD，先把最基本的操作教会 -->
    <div v-if="mode !== 'god' && !locked && !inLevel" class="clickHint">
      <template v-if="lockBlocked">拖动鼠标绕人转 · WASD 走动</template>
      <template v-else>点一下画面锁定鼠标 · WASD 走动</template>
    </div>

    <!-- 屏幕下方的按键提示栈。任一时刻只该亮一条：E 的四种用途（空地 / 成品 /
         地块 / 门口）和屋里的两条互斥，靠各自的 v-if 条件保证不重叠。
         面板或闯关浮层一开，整栈让位 -->
    <div v-if="mode !== 'god' && !inLevel && !roomShop && !decorPick" class="hintStack">
      <!-- 空地：花坛位和路灯位共用一条提示，只有价格和动词不同。
           用途由 nearDecorSpot.use 决定，站到哪块地文案就换哪套 -->
      <div v-if="nearDecor && !inside && !night" class="eHint">
        <kbd>E</kbd>
        <span v-if="nearDecorSpot?.use === 'lamp'">立一盏路灯 · {{ DECOR.lamp.price }} 金币 · 四款挑一</span>
        <span v-else>种花坛 · {{ DECOR.flower.price }} 金币 · 四款挑一</span>
      </div>
      <!-- 已经摆好的成品：换款提示。末尾叠一句「现在：某某」，
           用淡一档的颜色压住，不跟「换一款」抢眼球 -->
      <div v-if="nearItem && !nearDecor && !inside && !night" class="eHint">
        <kbd>E</kbd>
        <span>
          换一款 ·
          {{ nearItemKind === 'lamp' ? LAMP_SWAP : FLOWER_SWAP }} 金币
        </span>
        <span class="sep">·</span>
        <span class="now">现在：{{ nearItemName }}</span>
      </div>
      <!-- 待建地块：按 E 升上帝视角去规划。排在装饰和成品后面，
           同一站位有装饰时优先显示装饰那条 -->
      <div v-if="nearPlot && !nearDecor && !nearItem && !inside && !night" class="eHint">
        <kbd>E</kbd>
        <span>规划「{{ nearName }}」</span>
      </div>
      <div v-if="nearDoor && !inside" class="eHint">
        <kbd class="wide">空格</kbd>
        <span>进「{{ nearDoor.name }}」</span>
      </div>
      <!-- 屋里：E 开布置面板，空格出门。屋里按 E 不进上帝视角，
           这是它和街上 E 键最重要的区别 -->
      <div v-if="inside" class="eHint">
        <span v-if="night && inside.id!==store.life.home">已经收工，按 Tab 回家休息</span>
        <span v-else-if="inside.id.startsWith('shop')">加工请到门外工作台</span>
        <span v-else-if="inside.id!==store.life.home"><kbd>E</kbd> 与{{letter(store.life,inside.id)?.who}}交谈</span>
        <template v-else-if="restHint"><kbd>E</kbd>{{restHint}} · <kbd>B</kbd>布置屋子</template>
        <template v-else><kbd>E</kbd><span>布置屋子{{night?(hasBed?' · 靠近床边睡觉':' · 回门口铺睡垫'):''}}</span></template>
      </div>
      <div v-if="inside" class="eHint">
        <kbd class="wide">空格</kbd>
        <span>出门 · 按住左键拖动看四周</span>
      </div>
    </div>

    <!-- 什么都不挨着时的兜底提示，三条最基础的玩法说明。
         条件特意写得很长（六个 near* 全空 + 没进屋 + 没闯关 + 鼠标已锁），
         保证它只在真正无事可做时出现，不跟上下文提示打架 -->
    <div v-if="mode !== 'god' && !nearPlot && !nearDoor && !nearDecor && !nearItem && !inside && !inLevel && locked" class="softHint">
      <span>金色光斑那儿就是该开工的地</span>
      <span class="sep">·</span>
      <span>空地按 E 种花坛 / 立路灯，摆好的按 E 换款</span>
      <span class="sep">·</span>
      <span>V 切第一人称看细节</span>
      <span class="sep">·</span>
      <span>空格进屋 · Esc 释放鼠标后可点地图瞬移</span>
    </div>

    <!-- 进屋 / 出门的黑场。常驻 DOM 只切 opacity，
         避免每次切房间都重建节点、把过渡效果弄丢 -->
    <div class="veil" :class="{ on: veilOn }" />

    <!-- 上帝视角的商店抽屉。plotId 为空时是「点一块地看看」的空态，
         选中地块后才展示建筑、价格和建造按钮 -->
    <ShopDrawer
      v-if="mode === 'god'"
      :plot-id="selected"
      @buy="buy"
      @close="game?.exitGod()"
    />

    <!-- 屋内布置面板。站在屋里按 E 才挂载，关掉即卸载。
         普通家具走 @buy，书架 / 桌子先走 @shelf / @table 弹款式再收钱 -->
    <RoomLayout v-if="roomShop && inside" :room="ownRoom()" @close="roomShop=false" @shop="catalog=true" />
    <RoomShop
      v-if="roomShop && inside && catalog"
      :house-id="inside.id"
      :house-name="inside.name"
      :wood="inside.wood"
      @buy="buyFurni"
      @shelf="openShelfPick"
      @table="openTablePick"
      @close="catalog = false"
    />

    <!-- 四类物品共用同一个挑款面板（花坛 / 路灯 / 书架 / 桌子）。
         闯关浮层开着时不挂载，免得两层弹窗叠在一起 -->
    <DecorPick
      v-if="decorPick && !inLevel"
      :kind="decorPick.kind"
      :mode="decorPick.mode"
      :current="decorPick.current"
      @pick="pickStyle"
      @close="decorPick = null"
    />

    <!-- 一条短提示，由 showToast 统一计时清空，同一时刻只有一条 -->
    <div v-if="toast" class="toast">{{ toast }}</div>

    <!-- 闯关浮层：挂载即盖满全屏，退出由它自己 emit exit -->
    <LevelOverlay v-if="inLevel" @woven="completeLevel" @exit="closeLevel" />

    <!-- 首屏就绪前的遮罩。纯色底 + 一句进度，防止先看到空舞台 -->
    <div v-if="!loaded" class="loading" role="status" style="z-index:100;align-content:center;gap:16px;pointer-events:auto">
      {{ loadingTip }}
      <button v-if="canReload" type="button" @click="reloadTown">重新加载</button>
    </div>
  </div>
</template>

<style scoped>
.sleepVeil{position:absolute;inset:0;z-index:60;display:grid;place-items:center;color:#fff3dc;background:#192039;font-size:24px;letter-spacing:4px}
.town:has(.sleepVeil) .hintStack{display:none}
.travel{margin:auto;padding:26px 30px;background:#fff5de;color:#613d28;text-align:center;border:3px solid #e3bb83;border-radius:24px;box-shadow:0 10px 40px #3b29194d}
.travel::backdrop{background:#20333280}
.travel strong{font-size:22px}
.travel p{margin:8px 0 20px}
.travel button{cursor:pointer;font:inherit;font-weight:700;border:none;border-radius:18px;padding:10px 32px;margin:0 6px;background:#edd9b7;color:#65472f}
.travel .go{background:#277762;color:white}
.travel button:hover{filter:brightness(1.1)}
/* 页面根：撑满父容器、裁掉 3D 溢出。天空蓝是底衬 —— 场景还没加载出来时
   先看到的是这片颜色，不是白屏；同时兜住窗口缩放的瞬间空白 */
.town {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #cfe3ee;
  font-family: var(--font-ui, 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif);
  user-select: none;
}
/* renderer 的宿主，绝对定位铺满。所有 HTML 层都盖在它上面 */
.canvasHost {
  position: absolute;
  inset: 0;
}
/* 顶部 HUD：左右两端对齐。pointer-events: none 是关键 ——
   这条横带压在画面上，不关掉的话鼠标拖不动视角 */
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
/* 左边一列：宝石胶囊、目标卡、门牌依次往下堆，间距 10px 不挤在一起 */
.hudLeft {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
}
/* 目标卡。米色半透明 + 轻微模糊，压在 3D 上也能读；
   左侧 3px 描边是状态条，默认土黄，钱够了换成金色（见 .goal.ready） */
.goal {
  background: rgba(253, 247, 234, 0.92);
  border-radius: 14px;
  padding: 10px 14px 11px;
  box-shadow: 0 8px 22px rgba(50, 36, 18, 0.16);
  backdrop-filter: blur(6px);
  border-left: 3px solid #cbb289;
  max-width: 250px;
}
/* 买得起：描边转成琥珀色，不动文案也不闪，让「可以动工了」一眼可见 */
.goal.ready {
  border-left-color: #c98a3f;
}
/* 卡片头：一个定位小圆点 + 「下一步」+ 右对齐的分区名。
   小圆点带一圈淡光环，像地图上的标记 */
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
/* 建筑名与价格同一行，按基线对齐；价格靠右，数字用等宽字形防止跳动 */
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
/* 价格前的宝石图标：用伪元素画，省得为了一个小菱形再塞一个 DOM 节点 */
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
/* 一句话行动指引：往哪走、按什么键，或者还差多少钱 */
.goalTip {
  margin-top: 5px;
  font-size: 11.5px;
  line-height: 1.45;
  color: #8d7654;
}
/* 宝石余额胶囊。数字用 tabular-nums，涨钱时宽度不抖 */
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
/* 菱形宝石：旋转 45° 的方块 + 斜向渐变，内描一圈白边提亮 */
.gem {
  width: 13px;
  height: 13px;
  background: linear-gradient(140deg, #f3c96b, #d9922c);
  border-radius: 50%;
  box-shadow: inset 0 0 0 2px #ffdc80, 0 1px 0 #a55d12;
}
.num {
  font-size: 17px;
  font-weight: 600;
  color: #6b5334;
  font-variant-numeric: tabular-nums;
}
/* 右上一列：主按钮在上，通关进度药丸在下，整体贴右对齐 */
.hudRight {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}
/* 通关进度：小字 + 淡底药丸。信息密度低，不能跟主按钮抢分量 */
.mailBtn {
  pointer-events:auto;cursor:pointer;border:2px solid #f8cb78;font-weight:800;min-height:34px;
  font-size: 12px;
  line-height: 1;
  color: #6b543a;
  background: rgba(253, 247, 234, 0.78);
  padding: 6px 11px;
  border-radius: 999px;
  letter-spacing: 0.02em;
  box-shadow: 0 4px 12px rgba(50, 36, 18, 0.1);
}
/* 主按钮「去缠毛线」。pointer-events: auto 是 HUD 里唯一放开鼠标的元素 ——
   整条 HUD 不接事件，只有这个按钮要能点 */
.weatherPanel{pointer-events:auto;margin:auto;border:0;border-radius:22px;padding:24px;background:#fff6e4;color:#64432b;text-align:center;font-size:19px}
.weatherPanel::backdrop{background:#14243766}
.weatherPanel p{font-size:14px}
.weatherPanel div{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-bottom:14px}
.weatherPanel button{cursor:pointer;border:0;border-radius:12px;background:#f5dfb8;color:inherit;font-weight:700;padding:12px 22px}
.weatherPanel button[aria-pressed=true]{background:#286753;color:white}
.weatherPanel button:hover{box-shadow:0 0 0 2px #c98a49}
.skySwitch {
  order: 2; pointer-events: auto; display: flex; gap: 6px; align-items: center;
  cursor: pointer; border: 1px dashed #ffffff94; border-radius: 24px;
  padding: 9px 15px; color: #fff8dc; background: #34466b; font-weight: 700;
  box-shadow: 0 0 0 2px #34466b, 0 4px 12px #211b3926; margin: 4px 2px;
}
.skySwitch.dark { background: #fff1ce; color: #79431f; box-shadow: 0 0 0 2px #ecc995; }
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
/* 准星：居中的 5px 白点，外圈一层浅描边保证在亮天空和暗墙角都能看见 */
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
/* 鼠标没锁：变淡表示「视角此刻不受控」，但别整个藏掉，否则找不到中心点 */
.crosshair.dim {
  opacity: 0.35;
}
/* 锁定提示：在准星下方 46px，深色半透明底 + 白字，压在草地上也读得清 */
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
/* 提示栈：底部居中、纵向排列。pointer-events: none 让整片区域不挡鼠标 */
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
/* 一条按键提示：奶白胶囊 + 深木色按键块。这条是「可以做什么」的主提示，
   视觉分量比 softHint 重，但不抢面板 */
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
/* 键帽：26px 的圆角方块。宽版（空格）撑开宽度，长键名不换行 */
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
/* 锁图标底块：26px 圆角方块，跟 E 键帽同尺寸，换进来时整条胶囊高度不变 */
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
/* 屋内门牌：跟目标卡同一套卡片样式，只是左描边换成木色，
   让人一眼分出「这是屋里」而不是「这是街上的任务」 */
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
/* 屋名与木地板说明：主名 15px，副行 11px 加字距，像一块小铭牌 */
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
/* 进屋黑场：常驻、只改透明度，0.17s 淡入淡出。
   z-index 30 压住所有面板，切换房间时先遮住再换场景 */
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
/* 兜底提示：底部 22px，浅白字带投影。比按键提示更轻，
   只在玩家完全不挨着任何东西时出现 */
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
/* 分隔点：抬高不透明度的浅色「·」，两侧信息靠它断开 */
.sep {
  opacity: 0.6;
}
/* toast：顶部 84px，避开通关按钮和 HUD；深底白字，0.25s 从上往下淡入。
   只做动画不做位移逻辑，消失靠 showToast 把值清空 */
.toast {
  z-index: 28;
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
/* 入场：从上方 8px 落下并淡入。只动 opacity 和 transform，不触发重排 */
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
/* 首帧遮罩：铺满全屏，与 .town 同底色，所以「正在铺地…」消失时背景不会跳色 */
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
