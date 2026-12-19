/**
 * 小镇场景编排：相机双模式切换、建造生长动画、拾取、玩家交互
 *
 * 这个类是「内核」，**不 import pinia、不 import 任何 store**。
 * 它需要的外部状态（这扇门还差几关、屋里摆了什么、街边种了什么）
 * 全部由外壳用回调/读取函数注入：`setDoorNeed(fn)`、`setDecorState(...)`。
 * 好处是 game 目录可以脱离 Vue 单独跑（调试页、单文件版都靠这一点），
 * 换存档格式时只需要外壳改一个函数，内核一行不动。
 *
 * 另一个约定：这里几乎所有东西都是「异步到位」的 —— 房子、花坛、路灯、
 * 拱门各自一个 Promise。所以每个 then 里都要先查 `this.disposed`，
 * 否则退出场景后回调还会往已释放的 scene 里塞对象。
 *
 * 两套相机：
 *   - `fps`：玩家在街上走，相机由 Player 每帧写入
 *   - `god`：俯瞰全镇，轨道绕原点转，用来点地块建造
 * 切换走一段 1 秒左右的缓动，中间不做任何输入判定 ——
 * 不然过渡途中按空格会触发一个「看不见的门」。
 */
import * as THREE from 'three'
import { footprint, unstick } from './collision'
import { setFlowerAnisotropy } from './flowers'
import { setMaxAnisotropy } from './houses'
import { setLampAnisotropy } from './lamps'
import { setShelfAnisotropy } from './shelves'
import { precipitation } from './precipitation'
import { sleepPose, bedside } from './sleep'
import { loadBedFrames } from './bedframes'
import { setTableAnisotropy } from './tables'
import { Player, hitT, type AABB } from './player'
import { Avatar } from './avatar'
import type { Pose } from './online'
import { Pasture } from './pasture'
import { ColorGrade } from './post'
import { ROOM, type BuiltRoom } from './rooms'
import { EMPTY_CURB_RADIUS, TownWorld } from './world'
import {
  DISTRICT,
  GATE,
  SLOT_ORDER,
  TOWN,
  type BuildingId,
  type DecorKind,
  type DecorPlacement,
  type DecorStyle,
  type FlowerStyle,
  type FurniId,
  type LampStyle,
  type ShelfStyle,
  type TableStyle,
} from '../design'

/**
 * 相机模式：第三人称逛街 / 第一人称逛街 / 俯瞰建造
 *
 * 地面视角有两种，玩家按 V 随时切；俯瞰是临时状态，进出都走缓动。
 * 三种模式共用同一套玩家物理 —— 换的只是「相机挂在哪」。
 */
export type CameraMode = 'tps' | 'fps' | 'god'

/**
 * 内核需要的存档快照：哪些地块建了什么、当前这一关开放哪些地块。
 *
 * 传一个 getter 进来（constructor 的 getState），每帧现取 ——
 * 建造完一帧内就能看到新房子，不用等外壳通知。
 */
export interface TownState {
  built: Record<string, BuildingId>
  activeIds: string[]
}

/**
 * 外壳与内核之间唯一的通道：全是可选的回调，内核只调、不实现。
 * 少传一个不会崩（都带 `?.`），只是那一类提示不弹。
 */
export interface TownCallbacks {
  onNearPlot?: (plotId: string | null) => void
  /** 走到某扇门前（id / 房名），离开时传 null */
  /** 站到某扇门口。need > 0 表示这扇门还锁着（还差几关） */
  onNearDoor?: (houseId: string | null, name: string | null, need: number) => void
  /** 锁着的门被按了空格 —— need 是还差几关 */
  onDoorLocked?: (houseId: string, name: string, need: number) => void
  /** 站到村道边某处空花池旁（id），离开时传 null */
  onNearDecor?: (spotId: string | null) => void
  /** 站到某处已经种/立好的装饰前（花坛或路灯），离开时传 null */
  onNearItem?: (
    id: string | null,
    kind: DecorKind | null,
    style: DecorStyle | null,
  ) => void
  /**
   * 场景自带的花坛按算法分完款了。
   *
   * 新档没有款式存档，只能先算一版；算完交给 store 落盘，
   * 否则玩家换过的款下次启动就被算法覆盖回去。
   */
  onBedsSettled?: (styles: Record<string, FlowerStyle>) => void
  /** 街边那几盏灯的款式同理 */
  onLampsSettled?: (styles: Record<string, LampStyle>) => void
  /** 进屋 / 出门完成 */
  onRoomChange?: (room: { id: string; name: string; wood: string } | null) => void
  /** 切换房屋时压一层黑场（外壳藏/显的那一下要用它盖住） */
  onRoomFade?: (on: boolean) => void
  onModeChange?: (mode: CameraMode) => void
  onSelectPlot?: (plotId: string | null) => void
  onLockChange?: (locked: boolean) => void
  onLockBlocked?: () => void
}

/**
 * 一段相机缓动。from/to 都存成副本 —— 起手那一刻的相机姿态
 * 必须冻结，否则玩家在过渡途中还在转视角会把插值起点带跑。
 */
interface Transition {
  t: number
  dur: number
  fromP: THREE.Vector3
  fromQ: THREE.Quaternion
  toP: THREE.Vector3
  toQ: THREE.Quaternion
  onDone: () => void
}

// 户外半球光 1.05 → 1.28：房子的背光面和屋檐下原本黑成一片，
// 用户说「这几个房子有点暗」。半球光是补这个的，比拉曝光温和（不会把草地烧白）。
const HEMI_OUT = 1.28
// 室内压到 0.34：外面亮了，室内不跟着抬一点会显得发灰
const HEMI_IN = 0.34

// 俯瞰机位：仰角 0.58 rad（约 33°）、距原点 38.5m。
// 这个距离刚好把整个院子收进 58° 视角里还留一点边；
// 拉到 45m 以上房子小得看不清门，缩到 32m 四角就开始被裁。
const GOD_PITCH = 0.58
const GOD_RADIUS = 38.5
// 视点中心往 -Z 偏 1.5m：房子都在街北侧，构图重心跟着北移，南边土路留白
const GOD_TARGET = new THREE.Vector3(0, 0, -1.5)
/** lookAt 的上方向：俯瞰机位永远以 +Y 为上，提出来避免每帧 new */
const UP_Y = new THREE.Vector3(0, 1, 0)

/**
 * 第三人称的三个数值。
 *
 * 距离 2.6m 是被村道宽度倒推出来的：路 3.0m 宽，站在中线时相机刚好还在
 * 路面上；再远一档，只要转身面向房子，相机就会被墙推近，镜头开始一缩一放。
 * 俯角 10°（-0.175）让角色落在画面下三分之一，前方两三米的路和门都看得见。
 *
 * 室内是另一套：房间只有 5.2 × 4.4m、还有天花板，跟随后拉必穿墙，
 * 所以机位钉死在屋内一角的上方，只转头看向角色。
 */
const TPS_DIST = 2.6
const TPS_PITCH = -0.175
/** 第三人称的俯仰范围：俯 29° 到仰 18°，再大就不像在逛街了 */
const TPS_PITCH_MIN = -0.5
const TPS_PITCH_MAX = 0.32
/** 第一人称的俯仰范围：留 8° 不让视线彻底垂直 */
const FPS_PITCH_MIN = -Math.PI / 2 + 0.14
const FPS_PITCH_MAX = Math.PI / 2 - 0.14
/**
 * 室内固定机位（房间本地坐标：中心为原点，门在 +Z）。
 *
 * 放在**门上方、正对后墙**（2.32m 高，天花板 2.72m）：左右对称，后墙的主
 * 家具位和两侧墙的书架位都在画里，整间屋子的四个位一次看全。
 *
 * 试过三种位置：贴门内侧正上方（俯看一片地板、还漏出门外草地）、
 * 门的左前角（侧墙贴脸占掉四分之一画面）—— 正对后墙才是唯一不偏的。
 */
const ROOM_CAM = new THREE.Vector3(0, 2.32, 1.88)
/**
 * 室内注视点：**固定的房间中心偏后**，不跟角色。
 *
 * 这是固定机位该有的样子 —— 跟角色转头的话，一进屋角色就站在门边，
 * 镜头立刻转向门墙：画面一半是墙、一半是地板，屋子反而看不见了。
 * 钉在房间中心偏后（0.5m 高、略靠后墙），整间屋子和四个家具位永远在画里，
 * 角色走到哪就出现在哪一格里。
 */
const ROOM_LOOK = new THREE.Vector3(0, 0.5, -0.55)

/** 标准缓入缓出（三次），进出俯瞰模式用 —— 两头慢、中间快，看着不突兀 */
function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

/**
 * 回弹缓出（overshoot）。c1 = 1.5 决定过冲幅度：终点前会冲出去约 5%，
 * 再弹回来 —— 房子「长出来」时的那一下弹性就靠它，大了像果冻，小了没劲。
 */
function easeOutBack(t: number): number {
  const c1 = 1.5
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
}

/**
 * 整个小镇的运行时。一个页面只 new 一个，dispose 之后不能再复用
 * （内部所有异步回调都靠 `disposed` 旗子自检，重建要 new 一个新的）。
 */
import { furnishNeighbors, prioritizeResident } from './residents'
export class TownGame {
  private readonly renderer: THREE.WebGLRenderer
  /**
   * 画面调色（后处理）。所有渲染都走它，不再直接 renderer.render ——
   * 见 post.ts：它自己把场景渲进 HDR 贴图，再叠光晕、做色调映射和调色。
   */
  private readonly post: ColorGrade
  private readonly scene = new THREE.Scene()
  private readonly camera: THREE.PerspectiveCamera
  private readonly world: TownWorld
  private readonly player = new Player()
  private readonly visitors = new Map<string,{avatar:Avatar;target:Pose}>()

  onlinePose(look:import('./characters').Look,name:string):Pose {
    const {x,z}=this.player.position
    return {x,z,yaw:this.player.facing,speed:this.paused?0:this.player.speed,
      place:this.inside?.def.id??'',character:look.character,variant:look.variant,name:name.slice(0,24)}
  }

  setOnlineName(name:string){this.avatar.setOnlineName(name)}

  syncVisitors(poses:Map<string,Pose>){
    for(const [id,{avatar}] of this.visitors)if(!poses.has(id)){
      avatar.setOnlineName('')
      this.scene.remove(avatar.group,avatar.fx)
      this.visitors.delete(id)
    }
    for(const [id,target] of poses){
      const old=this.visitors.get(id)
      if(old){
        if(old.target.name!==target.name)old.avatar.setOnlineName(target.name)
        old.target=target
        continue
      }
      const avatar=new Avatar(target)
      avatar.setOnlineName(target.name)
      void avatar.ready.catch(error => {
        console.warn('访客外观加载失败',error)
        this.scene.remove(avatar.group,avatar.fx)
        if(this.visitors.get(id)?.avatar===avatar) this.visitors.delete(id)
      })
      avatar.group.position.set(target.x,0,target.z)
      avatar.group.rotation.y=target.yaw
      this.scene.add(avatar.group,avatar.fx)
      this.visitors.set(id,{avatar,target})
    }
  }

  private updateVisitors(dt:number){
    for(const {avatar,target:p} of this.visitors.values()){
      const visible=p.place===(this.inside?.def.id??'')
      avatar.setHidden(!visible)
      avatar.fx.visible=visible
      if(!visible)continue
      const {position,rotation}=avatar.group
      const k=Math.hypot(p.x-position.x,p.z-position.z)>2?1:1-Math.exp(-15*dt)
      position.set(position.x+(p.x-position.x)*k,this.inside?ROOM.floorY:0,position.z+(p.z-position.z)*k)
      const angle=p.yaw-rotation.y
      rotation.y+=Math.atan2(Math.sin(angle),Math.cos(angle))*k
      avatar.update(dt,p.speed)
    }
  }
  /**
   * 玩家角色。第一人称时整只藏起来（相机就在它脑袋里），
   * 第三人称和俯瞰时站在地上 —— 俯瞰能看到一个小人在院子里，画面更有生气。
   */
  private readonly avatar: Avatar
  /** 地面视角：第三人称还是第一人称。玩家按 V 切，退出俯瞰时回到这里 */
  private view: 'tps' | 'fps' = 'tps'
  /** 室内固定机位的世界坐标：进屋时算一次（房间本身不会动） */
  private readonly roomCamPos = new THREE.Vector3()
  /** 当前按住的键（小写）。只收 WASD / 方向键 / shift，其它一概不记 */
  private readonly keys = new Set<string>()
  /** 俯瞰模式下点选地块用的射线 */
  private readonly raycaster = new THREE.Raycaster()
  private lastTime = 0
  /** 俯瞰机位复用的一块矩阵：godPose 每帧都要算朝向，不新建 */
  private readonly godMat = new THREE.Matrix4()
  /** 室内固定机位复用的矩阵与注视点：每帧只转头，同样不新建 */
  private readonly roomMat = new THREE.Matrix4()
  /** 室内机位的固定朝向（进屋时算一次） */
  private readonly roomQuat = new THREE.Quaternion()
  private readonly roomLook = new THREE.Vector3()

  /**
   * 阴影贴图默认冻结（构造里关掉了 autoUpdate）。
   *
   * 院子是静止的、太阳是固定的，阴影贴图算一次就能一直用；每帧重画等于
   * 把整个镇再画一遍（995 → 511 draw call 的差额全是白跑的）。这里记脏，
   * 谁改了场景就喊一声（见 loop 里的消费点与 world.markShadow）。
   */
  private shadowDirty = true
  /** 兜底节拍：每 30 帧无条件重画一次，万一哪处新增物件漏了打脏，半秒内也会补上 */
  private shadowTick = 0

  /** 街上所有静态障碍（墙、房、家具）。进屋后换成 roomBoxes */
  private obstacles: AABB[] = []

  private addEmptyObstacles(): void {
    for (const [id, { def: { x, z } }] of this.world.decorSpots) {
      const r = EMPTY_CURB_RADIUS
      const box = { minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, round: true, h: 0.19 }
      this.world.spotBoxes.set(id, box)
      this.obstacles.push(box)
    }
    // 桩帽比桩身宽；地块未激活或建成后，木桩随轮廓一起消失。
    for (const { def, outline } of this.world.plots.values()) {
      for (const cap of outline.children) {
        if (cap.position.y === 0) continue
        const x = def.x + cap.position.x, z = def.z + cap.position.z
        this.obstacles.push({
          minX: x - 0.08, maxX: x + 0.08, minZ: z - 0.08, maxZ: z + 0.08, h: 0.375,
          get active() { return outline.visible },
        })
      }
    }
  }
  /** 正在播放生长动画的对象，t 从 0 走到 1 就出队 */
  private growing: { obj: THREE.Object3D; t: number }[] = []
  private transition: Transition | null = null
  private mode: CameraMode = 'tps'
  private nearPlot: string | null = null
  private nearDoor: string | null = null
  /** 门口那扇门还差几关（0 = 能进）。跟着 nearDoor 一起更新 */
  private nearNeed = 0
  /**
   * 由外部注入的「这扇门还差几关」。
   *
   * 通关进度存在 pinia 里，游戏内核不该直接读 store —— 用回调注入，
   * 这样 game 只认一个函数，换存档格式也不用动这里。
   */
  private doorNeed: ((houseId: string) => number) | null = null
  /** 屋里的家具 / 书架 / 桌子的款式，同样是注入进来的「当前状态」读取器 */
  // 花坛与路灯不需要常驻读取器：它们的款式只在 syncBeds / syncLamps 被调用时
  // 现取一次，取完就能扔，留着字段只是多一处可能过期、没人读的状态。
  private furniState: (() => Record<string, FurniId>) | null = null
  private shelfState: (() => Record<string, ShelfStyle>) | null = null
  private tableState: (() => Record<string, TableStyle>) | null = null
  /** 站在哪处空花池旁边（null = 不在） */
  private nearDecor: string | null = null
  /** 站在哪处种好的装饰前（null = 不在） */
  private nearItem: string | null = null
  private nearItemKind: DecorKind | null = null
  /** 那一处现在是哪一款 —— 换完款要当场把提示刷新 */
  private nearItemStyle: DecorStyle | null = null
  /** 当前所在的房间；null = 在街上 */
  private inside: BuiltRoom | null = null
  private roomBoxes: AABB[] = []
  /** 黑场盖住之后要执行的那一步（藏外壳、瞬移、亮屋子） */
  private roomPending: (() => void) | null = null
  /** 黑场盖满的时刻（performance.now）。用真时间算，别累加 dt —— 掉帧时 dt 会被 clamp，0.2 秒会拖成一秒多 */
  private roomUntil = 0
  /** 俯瞰模式的水平转角，拖鼠标改它；进出 god 不重置，玩家上次转到哪就停在哪 */
  private godYaw = 0
  private raf = 0
  /** 按下时的屏幕坐标，抬起时跟它比距离，判断这一下是「点」还是「拖」 */
  private downAt = { x: 0, y: 0 }
  /** 本次按下累计移动的像素量。超过 8 就当成拖动，不触发地块选中 */
  private dragMoved = 0
  private dragging = false
  /** 指针锁定被浏览器拒过一次之后就不再申请，退回拖动看视角 */
  private lockBlocked = false
  private lockState = false
  /** 半球光：进屋要压暗（屋里没天空，只剩草绿的地面色会把墙染绿） */
  private hemi!: THREE.HemisphereLight
  private sun!: THREE.DirectionalLight
  private nightTarget = 0
  private readonly moonColor = new THREE.Color(0xaccaff)
  private readonly nightFog = new THREE.Color(0x435484)

  private readonly showers: ReturnType<typeof precipitation>
  private rest?: { pose: ReturnType<typeof sleepPose>, elapsed: number, wake: () => void,
    fromP: THREE.Vector3, fromQ: THREE.Quaternion, veil?: (opacity:number)=>void }

  setDaylight(minute:number, weather:number) {
    this.nightTarget = THREE.MathUtils.smoothstep(minute, 18*60, 19*60)
    this.world.weather.value = weather
  }

  get sleepTarget() {
    if (!this.inside || this.roomPending || this.transition || this.paused) return
    return bedside(this.inside, this.player.position)
  }

  sleep(wake:()=>void, veil?:(opacity:number)=>void) {
    const target=this.sleepTarget
    if (!target || !this.inside || this.rest) return false
    this.keys.clear()
    this.player.stop()
    this.paused=true
    this.rest={pose:sleepPose(this.inside,target),elapsed:0,wake,veil,
      fromP:this.camera.position.clone(),fromQ:this.camera.quaternion.clone()}
    this.shadowDirty=true
    return true
  }

  private updateSleep(dt:number) {
    const rest=this.rest!
    const {pose}=rest
    rest.elapsed+=dt
    const a=this.avatar, t=rest.elapsed
    a.setHidden(false)
    a.setFade(this.mode==='fps'?THREE.MathUtils.smoothstep(t,.22,.52):1)
    a.group.position.copy(this.player.position).setY(ROOM.floorY)
    a.group.rotation.set(0,this.player.facing,0)
    a.update(dt,0)
    a.setSleepPose(t,this.player.facing,pose)
    a.hideSleepShadow()
    // 坐稳时镜头也已就位。后仰全程固定侧视，黑场与动画共用时钟。
    const cameraT=THREE.MathUtils.smoothstep(t,0,.95)
    this.camera.position.lerpVectors(rest.fromP,pose.camera,cameraT)
    this.camera.quaternion.slerpQuaternions(rest.fromQ,pose.view,cameraT)
    rest.veil?.(THREE.MathUtils.smoothstep(t,2.75,3.43))
    if(rest.elapsed>=3.6){
      a.group.rotation.set(0,this.player.facing,0)
      a.group.position.copy(this.player.position)
      pose.dispose()
      this.rest=undefined
      this.paused=false
      this.shadowDirty=true
      this.writeRoomCamera()
      this.updateAvatar(0)
      rest.wake()
    }
  }

  private updateSky(dt: number): void {
    const mix = this.world.nightMix
    const target = this.inside ? .36*this.nightTarget : this.nightTarget
    const n = mix.value += THREE.MathUtils.clamp(target-mix.value,-dt,dt)
    const weather=this.inside ? 0 : this.world.weather.value
    this.world.sunDisc.material.opacity = weather ? 0 : 1-n
    this.sun.color.setHex(weather ? 0xdce9ff : 0xfff2da).lerp(this.moonColor, n)
    this.sun.intensity = (2.05 - n * 1.62) * ([1,.6,.74,.42][weather] ?? 1)
    this.hemi.color.setHex(0xe7f4ff).lerp(this.moonColor, n)
    this.hemi.groundColor.setHex(0x93a86a).lerp(this.nightFog, n)
    this.hemi.intensity = this.inside ? HEMI_IN : HEMI_OUT - .82 * n
    this.scene.fog?.color.setHex(0xd5e7f1).lerp(this.nightFog, n)
  }
  private disposed = false

  /**
   * 外壳让它暂停（比如弹了结算面板）。只停玩家移动和交互检测，
   * 渲染和动画照跑 —— 面板背后的小镇还得是活的。
   */
  readonly farm: Pasture
  paused = false

  /**
   * 装配整个场景。构造函数里干的事很多，顺序是有讲究的：
   * 先 renderer / camera，再按显卡能力灌各向异性，然后建 world、
   * 补碰撞、绑事件，最后才起主循环 —— 反过来的话第一帧会在
   * world 还没就绪时渲染。
   */
  constructor(
    private readonly host: HTMLElement,
    private readonly getState: () => TownState,
    private readonly cb: TownCallbacks = {},
    look?: import('./characters').Look,
  ) {
    this.avatar = new Avatar(look)
    // high-performance：双显卡笔记本上明确要独显（默认可能落在核显上，
    // 这个镇子有 1000 个 mesh，核显跑起来会明显掉帧）。
    // stencil: false：全项目没有一处用模板缓冲，省掉它也就省掉一层带宽。
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    })
    // 像素比封顶 2：3x 屏上再往上拉只是白烧 GPU，边缘锯齿肉眼已经看不出来
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    // 阴影只在场景变了的那一帧重画（见 shadowDirty / loop）：院子是静止的，
    // 太阳和阴影相机都不动，贴图算一次就够用一辈子
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    // 1.06：配合半球光抬一点整体亮度，草和天空仍在安全范围内
    this.renderer.toneMappingExposure = 1.06
    this.renderer.domElement.style.display = 'block'
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    host.appendChild(this.renderer.domElement)

    // 后处理要在第一次 resize 之前建好，否则首帧没有贴图可渲
    this.post = new ColorGrade(this.renderer)

    // FOV 58°：第三人称和第一人称共用一档。视角比常见的 70 窄一截，
    // 透视变形小、房子不容易「倒」；near 0.1 够用（碰撞半径 0.42 挡着，
    // 第三人称最近也就 0.9m），far 500 把远处天空盒也包进来
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.1, 500)
    // 一进场就是第三人称。先把俯角设成默认值再摆相机 ——
    // 不这么做的话第一帧会从人眼高度「跳」到角色身后
    this.player.pitch = TPS_PITCH
    this.scene.add(this.avatar.group)
    // 扬尘不挂在角色身下 —— 尘要留在被踩出来的那块地上
    this.scene.add(this.avatar.fx)
    this.avatar.group.position.copy(this.player.position)
    this.avatar.group.rotation.y = this.player.facing
    this.player.writeThirdPersonCamera(this.camera, TPS_DIST, this.obstacles, 0)

    // 房子是 1024 贴图，斜着看必须靠各向异性才不糊；等级按显卡能力给
    const aniso = this.renderer.capabilities.getMaxAnisotropy()
    setMaxAnisotropy(aniso)
    setFlowerAnisotropy(aniso)
    setLampAnisotropy(aniso)
    setShelfAnisotropy(aniso)
    setTableAnisotropy(aniso)

    this.setupLights()
    this.world = new TownWorld(this.scene)
    this.showers=precipitation(this.world.weather,this.world.nightMix)
    this.scene.add(this.showers.points)
    // 外壳靠这个承诺撤首屏遮罩：门、房、花坛都到位才算「能看」
    const beds = loadBedFrames(aniso)
    // 碰撞盒按来源分五批加：纺车是死的、房子要等异步、门和围栏分开放，
    // 每批单独一个函数，出问题好定位是哪一类挡错了
    this.obstacles=this.world.solids
    this.addEmptyObstacles()
    this.addHouseObstacles()
    this.addGateObstacles()
    this.addFenceObstacles()
    this.farm = new Pasture(this.world.root, this.obstacles)
    this.worldReady = Promise.all([this.world.coreReady, this.avatar.ready, beds,
      this.farm.ateliersReady, this.world.lampsReady, this.furnitureReady]).then(() => {
      if (!this.disposed) this.world.verifyModels()
    })
    this.resize()
    this.syncFromState(false)
    // 花坛按算法分完款 → 交给 store 落盘（新档才有这一步，老档以存档为准）
    void this.world.bedsReady.then(() => {
      if (this.disposed) return
      const styles = this.world.defaultBedStyles
      if (Object.keys(styles).length > 0) this.cb.onBedsSettled?.({ ...styles })
    })
    // 路灯同理，晚一步（花坛那批模型之后才加载）
    void this.world.lampsReady.then(() => {
      if (this.disposed) return
      const styles = this.world.defaultLampStyles
      if (Object.keys(styles).length > 0) this.cb.onLampsSettled?.({ ...styles })
    })
    this.bindEvents()
    this.loop()

    // 调试用：开发模式，或者打开页面时带上 ?debug，就能在控制台里摆相机截图
    // （单文件版没有构建期判断，只能靠这个开关，用来验证打包后的东西）
    if (import.meta.env.DEV || window.location.search.includes('debug')) {
      ;(window as unknown as { __town?: TownGame }).__town = this
    }
  }

  /**
   * 首屏该等的时刻：南门、六栋房、门口花坛都挂上场景了。
   *
   * 外壳拿它决定什么时候撤加载遮罩。以前遮罩在构造末尾就撤，线上要先下载
   * 解包 1.4MB 的 GLB，玩家就会先看到空草地、然后房子一栋一栋蹦出来。
   * 这里只转手 world 的承诺，判断逻辑全在 world 里。
   */
  readonly worldReady: Promise<void>

  /** 仅开发用：把玩家（也就是相机）挪到指定位置并转向 */
  debugPose(x: number, z: number, yaw: number, pitch = TPS_PITCH): void {
    this.player.position.set(x, 0, z)
    this.player.yaw = yaw
    this.player.pitch = pitch
    // 角色背对相机站好 —— 验收截图要跟玩的时候一个构图
    this.player.facing = yaw
    this.player.resetCameraDist()
    this.avatar.setFade(1)
  }

  /* ------------------------------------------------------ 初始化 */

  /**
   * 三盏灯定下整个镇的光：半球光（天光 + 地面反射）、一盏投影的太阳、
   * 一盏不投影的补光。没有环境贴图，全靠这三盏撑住体积感。
   */
  private setupLights(): void {
    this.hemi = new THREE.HemisphereLight(0xe7f4ff, 0x93a86a, HEMI_OUT)
    this.scene.add(this.hemi)

    // 太阳放在 +X+Z 的东南方向：房子都朝南，这样正脸是亮的、背面进阴影，
    // 从门口看过去有明暗层次。强度 2.05 配 ACES + 1.06 曝光是调平的结果
    const sun = this.sun = new THREE.DirectionalLight(0xfff2da, 2.05)
    sun.position.set(28, 42, 22)
    sun.castShadow = true
    // 2048 的阴影图：再低屋檐下的影子会出锯齿，再高在集显上开始掉帧
    sun.shadow.mapSize.set(2048, 2048)
    // 正交投影范围 ±44：院子只有 23×36，但太阳是斜的，影子会拖到院外，
    // 范围按院子两倍多留 —— 卡得太紧的话远处的房子会整块丢阴影
    sun.shadow.camera.left = -44
    sun.shadow.camera.right = 44
    sun.shadow.camera.top = 44
    sun.shadow.camera.bottom = -44
    sun.shadow.camera.near = 1
    sun.shadow.camera.far = 150
    // bias / normalBias 一起调：单靠 bias 会让墙角漏光，加 normalBias
    // 把采样点沿法线推 2cm，细窄的窗框才不会出现条纹
    sun.shadow.bias = -0.0006
    sun.shadow.normalBias = 0.02
    this.scene.add(sun)

    // 补光 0.35 → 0.55：太阳在 +X+Z 一侧，门朝街的那几面全靠这盏兜住
    const fill = new THREE.DirectionalLight(0xd6e4ff, 0.55)
    fill.position.set(-30, 18, -26)
    this.scene.add(fill)
  }

  /**
   * 所有事件都在这里挂上，dispose 里逐个摘掉 —— 两边必须一一对应，
   * 漏一个就会在退出场景后继续收到事件（典型的「切关卡后视角还在转」）。
   * 键盘挂在 window 上是因为焦点可能落在 canvas 之外。
   */
  private bindEvents(): void {
    window.addEventListener('resize', this.resize)
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    document.addEventListener('pointerlockchange', this.onLockChange)
    document.addEventListener('pointerlockerror', this.onLockError)
    document.addEventListener('mousemove', this.onMouseMove)
    const el = this.renderer.domElement
    el.style.touchAction='none'
    el.addEventListener('pointermove',this.onRoomMove)
    el.addEventListener('lostpointercapture',this.onPointerLeave)
    el.addEventListener('pointerdown', this.onPointerDown)
    el.addEventListener('pointerleave', this.onPointerLeave)
    window.addEventListener('pointerup', this.onPointerUp)
    window.addEventListener('blur', this.onPointerLeave)
  }

  /**
   * 鼠标移出画布 / 窗口失焦：立刻停人。
   * 不这么做的话 keyup 会丢在画布外，人一直往墙里走。
   */
  private onPointerLeave = (): void => {
    this.roomPointer=null
    this.dragging = false
    this.player.stop()
  }

  /* ------------------------------------------------------ 状态同步 */

  /**
   * 把世界对齐到存档：把该建但还没建的地块补上。
   *
   * 只补不删 —— 游戏里没有「拆房子」，所以存档少了什么不代表要拆掉，
   * 直接跳过就行。animate=true 时新房子从压扁状态弹起来。
   */
  syncFromState(animate: boolean): void {
    const st = this.getState()
    for (const [plotId, bid] of Object.entries(st.built)) {
      const v = this.world.plots.get(plotId)
      if (!v || v.built) continue
      const g = this.world.showBuilding(plotId, bid)
      if (!g) continue
      this.obstacles.push(footprint(g))
      if (animate) {
        // 从 2cm 高开始长：0 会让矩阵退化（scale 为 0 时法线算不出来，
        // 某些显卡上会整块变黑），2cm 视觉上跟 0 没区别
        g.scale.set(1, 0.02, 1)
        this.growing.push({ obj: g, t: 0 })
      }
    }
    this.world.setHighlight(this.nearPlot, st.activeIds)
    // 当前区里第一块还没建的，就是「下一步该建的地方」，给它立一根光柱
    this.world.setBeacon(st.activeIds[0] ?? null)
  }

  private safeLanding(){
    const room=this.inside
    if(!room){unstick(this.player.position,this.player.radius,this.obstacles);return}
    const center=room.group.position,side=Math.abs(Math.sin(room.def.rotY))>.5
    unstick(this.player.position,this.player.radius,this.roomBoxes,(x,z)=>
      Math.abs(x-center.x)<(side?ROOM.d:ROOM.w)/2 && Math.abs(z-center.z)<(side?ROOM.w:ROOM.d)/2)
  }

  /**
   * 六栋房子的碰撞盒。房子是异步加载的，尺寸要等模型量出来才知道 ——
   * 所以拿到结果再补，加载失败就一栋也不加（宁可穿模也别拿错尺寸挡住路）。
   */
  private addHouseObstacles(): void {
    for (const {id,x,z,hx,hz} of DISTRICT) {
      if(id.startsWith('north'))continue
      this.obstacles.push({minX:x-hx,maxX:x+hx,minZ:z-hz,maxZ:z+hz})
    }
    void this.world.housesReady.then((list) => {
      if (this.disposed) return
      for (const h of list) {
        this.obstacles.push(footprint(h.group))
      }
      // 房间是房子加载完才建出来的 —— 存档里买的家具要在这之后再摆一遍
      if (this.furniState) this.syncFurni(this.furniState())

      // 花坛比房子还晚一步（要等四个 GLB 下完才算得出碰撞盒），单独等
      void this.world.bedsReady.then(() => {
        if (this.disposed) return
        for (const b of this.world.bedBoxes) this.obstacles.push(b)
      })
      // 路灯再晚一步（花坛那批之后才加载）
      void this.world.lampsReady.then(() => {
        if (this.disposed) return
        for (const b of this.world.lampBoxes) this.obstacles.push(b)
      })
      // 书架最后到（屋里的东西，晚一步没人看得见）—— 到了要重算屋里的碰撞盒，
      // 否则先用程序化书架量的那个盒子会一直留在那儿
      void this.world.shelvesReady.then(() => {
        if (this.disposed) return
        this.refreshRoomBoxes()
      }, error => console.warn('家具加载失败', error))
      // 桌子比书架还晚一步：同样要重算 —— 兜底的方桌配椅占地 0.92，
      // 换成书桌只有 0.49 深，不重算的话玩家会撞在一圈空气上
      void this.world.tablesReady.then(() => {
        if (this.disposed) return
        this.refreshRoomBoxes()
      }, error => console.warn('家具加载失败', error))
    })
  }

  // 模型到达前后分别使用木牌坊和石拱的净宽，门洞始终留空。
  private addGateObstacles(): void {
    const posts=[-2.15,2.15].map(x=>({minX:x-.15,maxX:x+.15,minZ:TOWN.halfZ-.15,maxZ:TOWN.halfZ+.15,active:true}))
    this.obstacles.push(...posts)
    void this.world.gateReady.then((gate) => {
      if (!gate || this.disposed) return
      for(const post of posts)post.active=false
      const z = TOWN.halfZ
      const half = gate.halfZ
      const inner = gate.halfOpening
      this.obstacles.push(
        { minX: -gate.halfX - 0.1, maxX: -inner, minZ: z - half, maxZ: z + half },
        { minX: inner, maxX: gate.halfX + 0.1, minZ: z - half, maxZ: z + half },
      )
    })
  }

  /**
   * 院墙也要撞得住 —— 不然从院外的土路可以直接走进镇子（出生点在门外）。
   * 南面按门洞宽度断开，玩家只能从门口进。
   */
  private addFenceObstacles(): void {
    const hx = TOWN.outerX
    const hz = TOWN.halfZ
    const t = 0.1
    const gate = GATE.halfWidth + 0.5
    this.obstacles.push(
      { minX: -hx - t, maxX: hx + t, minZ: TOWN.north - t, maxZ: TOWN.north + t, h: 1.15 },
      { minX: -hx - t, maxX: -hx + t, minZ: TOWN.north - t, maxZ: hz + t, h: 1.15 },
      { minX: hx - t, maxX: hx + t, minZ: TOWN.north - t, maxZ: hz + t, h: 1.15 },
      { minX: -hx - t, maxX: -gate, minZ: hz - t, maxZ: hz + t, h: 1.15 },
      { minX: gate, maxX: hx + t, minZ: hz - t, maxZ: hz + t, h: 1.15 },
    )
  }

  /* ------------------------------------------------------ 相机 */

  /**
   * 按当前 godYaw 算俯瞰机位：绕原点的球坐标（水平半径 × cos/sin 仰角）。
   *
   * 朝向用 lookAt 的矩阵反推四元数，而不是手动算欧拉角 ——
   * 手写欧拉在仰角接近 ±90° 时会出万向锁，虽然 0.58 rad 碰不到，
   * 但哪天要改成俯视 90° 就得重写一遍。
   */
  /**
   * 俯瞰机位：写进调用方给的 pos / quat，不新建对象。
   *
   * 俯瞰模式下每帧都要算一次，以前一帧要 new 位置、矩阵、上方向、四元数
   * 四五个对象；现在只借两块 scratch。进 god 的那一下要冻结起点，
   * 调用方自己 new 一对新的传进来就行。
   */
  private godPose(pos: THREE.Vector3, quat: THREE.Quaternion): void {
    const cp = Math.cos(GOD_PITCH)
    pos.set(
      Math.sin(this.godYaw) * cp * GOD_RADIUS,
      Math.sin(GOD_PITCH) * GOD_RADIUS,
      Math.cos(this.godYaw) * cp * GOD_RADIUS,
    )
    this.godMat.lookAt(pos, GOD_TARGET, UP_Y)
    quat.setFromRotationMatrix(this.godMat)
  }

  /**
   * 室内固定机位：位置与朝向都在进屋时算好，每帧只把数值抄进相机。
   *
   * 小屋 5.2 × 4.4m、还有天花板，第三人称跟随后拉一定会穿墙。位置钉在
   * 门的对角上方、朝向钉在房间中心 —— 整间屋子和四个家具位永远在画里，
   * 角色走到哪就出现在哪，相机本身一动不动。
   *
   * 因为全是常量，进屋时算一次四元数就够了，每帧零计算。
   */
  private writeRoomCamera(): void {
    const room=this.inside!
    const p=this.player
    if(this.mode==='fps'){
      p.writeFirstPersonCamera(this.camera)
      return
    }
    // 沿玩家背后的射线计算到四面墙的距离，避免镜头越过墙面。
    const local=room.group.worldToLocal(this.roomLook.copy(p.position))
    const angle=p.yaw-room.group.rotation.y
    const dx=Math.sin(angle), dz=Math.cos(angle)
    const limit=(pos:number,dir:number,half:number)=>Math.abs(dir)<1e-6 ? Infinity : (half-.2-Math.sign(dir)*pos)/Math.abs(dir)
    const distance=Math.max(.05,Math.min(2.55*Math.cos(p.pitch),limit(local.x,dx,ROOM.w/2),limit(local.z,dz,ROOM.d/2)))
    this.roomLook.copy(p.position).setY(.78)
    this.roomCamPos.set(p.position.x+Math.sin(p.yaw)*distance,
      Math.min(ROOM.h-.24,.78-2.55*Math.sin(p.pitch)),p.position.z+Math.cos(p.yaw)*distance)
    // 室内墙面已限距，另查镜头到玩家之间的高家具和展示架。
    if(!this.rest){
      const a=this.roomLook,b=this.roomCamPos
      let limit=1
      for(const box of this.roomBoxes){
        if(box.active===false || box.h===undefined)continue
        const t=hitT(a.x,a.z,b.x,b.z,box,.18)
        if(t<limit && box.h+.1>=Math.min(b.y,a.y+(b.y-a.y)*t))limit=t
      }
      if(limit<1)b.lerp(a,1-limit)
    }
    this.roomMat.lookAt(this.roomCamPos,this.roomLook,UP_Y)
    this.camera.position.copy(this.roomCamPos)
    this.roomQuat.setFromRotationMatrix(this.roomMat)
    this.camera.quaternion.copy(this.roomQuat)
    if(!this.rest)this.avatar.setFade(THREE.MathUtils.smoothstep(this.roomCamPos.distanceTo(this.roomLook),.53,1.15))
  }

  /**
   * 角色每帧跟随：位置、朝向、步行动画。
   *
   * 第一人称藏掉（相机就在它脑袋里）；屋里要显示（固定机位正看着它）；
   * 俯瞰也显示 —— 院子里有个小人站着，比一圈空模型有生气。
   */
  private updateAvatar(dt: number): void {
    const a = this.avatar
    a.setHidden(this.mode === 'fps')
    if (this.mode !== 'fps') {
      a.group.position.set(
        this.player.position.x,
        this.inside ? ROOM.floorY : 0,
        this.player.position.z,
      )
      a.group.rotation.y = this.player.facing
    }
    a.update(dt, this.player.speed)
  }

  /**
   * 起一段相机缓动。同一时刻只允许一段 —— 直接覆盖 this.transition，
   * 旧的那段 onDone 就永远不会被调。所以调用前都要先查 `this.transition`。
   */
  private startTransition(
    toP: THREE.Vector3,
    toQ: THREE.Quaternion,
    dur: number,
    onDone: () => void,
    fromP: THREE.Vector3 = this.camera.position.clone(),
    fromQ: THREE.Quaternion = this.camera.quaternion.clone(),
  ): void {
    this.transition = {
      t: 0,
      dur,
      fromP,
      fromQ,
      toP,
      toQ,
      onDone,
    }
  }

  /**
   * 进俯瞰模式。
   *
   * 1.15 秒比退回地面的 0.95 长：从角色身后 2.6m 抬到 20 多米的高空，
   * 位移大得多，同样的时长会觉得「嗖」一下飞上去。
   * 进屋过程中（roomPending）不许切，否则黑场里相机被两套逻辑抢。
   */
  enterGod(): void {
    if (this.mode === 'god' || this.inside || this.roomPending) return
    this.mode = 'god'
    this.dragging = false
    this.player.stop()
    this.nearPlot = null
    this.cb.onNearPlot?.(null)
    if (document.pointerLockElement) document.exitPointerLock()
    // 过渡的起点要冻结，这里必须新建一对，不能借 godPose 的 scratch
    const pos = new THREE.Vector3()
    const quat = new THREE.Quaternion()
    this.godPose(pos, quat)
    this.startTransition(pos, quat, 1.15, () => {
      this.cb.onModeChange?.('god')
    })
  }

  /**
   * 退回地面：落到玩家最后站的位置，朝向还原成进俯瞰前的朝向
   * （所以只是「回到刚才站的地方」，不会把人扔回出生点）。
   *
   * 回第三人称时终点不是人眼，而是角色身后 2.6m —— 所以要先按第三人称
   * 算一遍目标姿态再插值，否则镜头会从高空直接砸到角色脸上再弹到背后。
   * 算目标会把相机临时改掉，所以起点的副本必须在算之前就冻结。
   */
  exitGod(): void {
    if (this.mode !== 'god') return
    this.mode = this.view
    this.dragging = false
    this.cb.onSelectPlot?.(null)
    const fromP = this.camera.position.clone()
    const fromQ = this.camera.quaternion.clone()
    let p: THREE.Vector3
    let q: THREE.Quaternion
    if (this.mode === 'tps') {
      this.player.writeThirdPersonCamera(this.camera, TPS_DIST, this.obstacles, 0)
      p = this.camera.position.clone()
      q = this.camera.quaternion.clone()
      this.avatar.setFade(1)
    } else {
      p = new THREE.Vector3(this.player.position.x, this.player.eyeHeight, this.player.position.z)
      const e = new THREE.Euler(this.player.pitch, this.player.yaw, 0, 'YXZ')
      q = new THREE.Quaternion().setFromEuler(e)
    }
    this.startTransition(p, q, 0.95, () => {
      this.cb.onModeChange?.(this.view)
    }, fromP, fromQ)
  }

  /**
   * 切换地面视角（第三人称 / 第一人称）。外壳把它绑在 V 键上。
   *
   * 俯瞰和屋里都不切：俯瞰是临时状态，屋里机位是钉死的，
   * 在这两种情况下换视角只会让相机动一下又回去。
   */
  toggleView(): void {
    if (this.mode === 'god' || this.inside || this.roomPending || this.transition) return
    this.view = this.view === 'tps' ? 'fps' : 'tps'
    this.mode = this.view
    // 第三人称的俯仰范围是给「相机绕人」用的，切回第一人称时可能已经在
    // 别扭的角度（比如相机在脚底下）；把俯角拉回一个中性值
    this.player.pitch = this.view === 'tps' ? TPS_PITCH : -0.05
    this.player.facing = this.player.yaw
    this.player.resetCameraDist()
    this.avatar.setFade(1)
    this.cb.onModeChange?.(this.mode)
  }

  /** 外壳用来判断该显示哪套 UI（准星 / 建造面板） */
  getMode(): CameraMode {
    return this.mode
  }

  /* ------------------------------------------------------ 进屋 / 出门 */

  /**
   * 进屋。
   *
   * 三个动作必须同时发生，不然会穿帮：藏外壳、亮室内、把玩家挪到门内。
   * 所以中间垫一层黑场 —— 0.2 秒全黑时做完这三件事，再慢慢亮起来，
   * 玩家看到的就是「推门、屋里一暗、再亮起来就进来了」。
   */
  enterRoom(houseId: string): void {
    if (this.inside || this.mode === 'god' || this.transition || this.roomPending) return
    const room = this.world.rooms.get(houseId)
    if (!room) return

    prioritizeResident(room)
    // 通关进度仅限制家具布置，参观随时开放。

    this.player.stop()
    this.cb.onRoomFade?.(true)
    // 200ms 是黑场盖满的时间，跟外壳那层遮罩的 CSS 过渡时长对齐；
    // 早一点做切换，玩家会看见屋壳瞬间消失
    this.roomUntil = performance.now() + 200
    this.roomPending = () => {
      this.world.root.visible = false
      room.shell.visible = false
      room.group.visible = true
      this.inside = room
      this.roomBoxes = room.allBoxes()
      this.hemi.intensity = HEMI_IN
      this.player.position.set(room.inside.x, 0, room.inside.z)
      this.safeLanding()
      this.player.yaw = room.inside.yaw
      this.player.facing = room.inside.yaw
      // 屋里走的是固定机位，pitch 这时没用；留着给出门回街上用
      this.player.pitch = this.mode==='fps' ? -.1 : -.55
      this.dragging=false
      if(document.pointerLockElement)document.exitPointerLock()
      this.player.resetCameraDist()
      this.avatar.setFade(1)
      // 固定机位的世界坐标与朝向：房间本地坐标换算过来。
      // 房间不缩放也不移动，进屋算一次就够 —— 每帧再算一遍纯属浪费
      room.group.updateMatrixWorld(true)
      this.roomCamPos.copy(ROOM_CAM).applyMatrix4(room.group.matrixWorld)
      this.roomLook.copy(ROOM_LOOK).applyMatrix4(room.group.matrixWorld)
      this.roomMat.lookAt(this.roomCamPos, this.roomLook, UP_Y)
      this.roomQuat.setFromRotationMatrix(this.roomMat)
      this.nearDoor = null
      this.nearNeed = 0
      this.cb.onNearDoor?.(null, null, 0)
      this.cb.onRoomChange?.({ id: room.def.id, name: room.def.name, wood: room.wood })
      this.cb.onRoomFade?.(false)
      // 外壳藏、屋子亮，可见性变了 —— 阴影得重画（黑场正好盖着这一下）
      this.shadowDirty = true
    }
  }

  /** 出门：反过来做一遍，落在门口石阶外 1.3m，面朝街道 */
  exitRoom(destination?: string): void {
    if (!this.inside || this.roomPending) return
    const room = this.inside
    this.player.stop()
    this.cb.onRoomFade?.(true)
    // 同样等 200ms 黑场盖满：外壳要先显出来，才把室内藏掉
    this.roomUntil = performance.now() + 200
    this.roomPending = () => {
      room.group.visible = false
      this.world.root.visible = true
      room.shell.visible = true
      this.inside = null
      this.roomPointer=null
      this.roomBoxes = []
      this.hemi.intensity = HEMI_OUT
      this.player.position.set(room.outside.x, 0, room.outside.z)
      this.safeLanding()
      this.player.yaw = room.outside.yaw
      this.player.facing = room.outside.yaw
      // 出门回街上：默认俯角，不然从固定机位出来会仰着天走路
      this.player.pitch = TPS_PITCH
      this.player.resetCameraDist()
      this.avatar.setFade(1)
      if (destination) this.travelTo(destination)
      this.cb.onRoomChange?.(null)
      this.cb.onRoomFade?.(false)
      this.shadowDirty = true
      this.detectDoor()
    }
  }

  /** 现在是否在屋里（外壳据此切换 UI：街上才显示建造入口） */
  isInside(): boolean {
    return this.inside !== null
  }

  personalize(life:import('../neighborhood').Life){
    furnishNeighbors(this.world.root,this.world.rooms,life)
    this.refreshRoomBoxes()
    this.shadowDirty=true
  }

  canTravel(id: string): boolean {
    return !this.disposed && !this.inside && !this.transition && !this.roomPending &&
      this.mode !== 'god' && (id === 'meadow' || this.world.rooms.has(id))
  }

  travelTo(id: string): boolean {
    if (this.paused || !this.canTravel(id)) return false
    const { outside, def } = id==='meadow' ? {outside:{x:0,z:25},def:{rotY:0}} : this.world.rooms.get(id)!
    this.keys.clear()
    this.player.stop()
    this.player.position.set(outside.x, 0, outside.z)
    this.safeLanding()
    this.player.yaw = this.player.facing = def.rotY
    this.player.pitch = TPS_PITCH
    this.player.resetCameraDist()
    this.farm.update(0, this.player.position, this.player.facing)
    this.detectDoor()
    this.shadowDirty = true
    return true
  }

  /** 当前站在哪扇门口（没在门口就是 null） */
  getNearDoor(): string | null {
    return this.nearDoor
  }

  /**
   * 注入「这扇门还差几关」的判定。
   *
   * 传一个函数进来而不是一个快照，是因为通关数是随时变的 ——
   * 玩家刚通关、结算完回到镇上，走到下一栋门口就该立刻是开着的。
   */
  setDoorNeed(fn: (houseId: string) => number): void {
    this.doorNeed = fn
    // 站在门口时改门槛（比如刚通关回来），提示要立刻跟着变
    if (this.nearDoor && !this.inside) {
      const need = fn(this.nearDoor)
      if (need !== this.nearNeed) {
        this.nearNeed = need
        const room = this.world.rooms.get(this.nearDoor)
        this.cb.onNearDoor?.(this.nearDoor, room ? room.def.name : '', need)
      }
    }
  }

  /* ------------------------------------------------------ 家具 / 装饰 */

  /**
   * 注入「屋里摆了什么、街边种了什么」。
   *
   * 跟门一样传函数而不是快照 —— 玩家刚花完宝石就得当场长出来，
   * 不能等下次进屋或者刷新页面才看见。
   */
  setDecorState(
    furni: () => Record<string, FurniId>,
    decor: () => Record<string, DecorPlacement>,
    beds: () => Record<string, FlowerStyle>,
    lamps: () => Record<string, LampStyle>,
    shelves: () => Record<string, ShelfStyle>,
    tables: () => Record<string, TableStyle>,
  ): void {
    this.furniState = furni
    this.shelfState = shelves
    this.tableState = tables
    // 款式要先灌进去，再摆家具 —— 不然第一帧的书架 / 桌子用的是兜底款
    // 顺序具体是：书架、桌子（房间要按款式重建那面墙）→ 家具 → 装饰 → 花坛 → 路灯
    this.syncShelves(shelves())
    this.syncTables(tables())
    this.syncFurni(furni())
    this.syncDecor(decor())
    this.syncBeds(beds())
    this.syncLamps(lamps())
  }

  /**
   * 把六个房间里的家具对齐到存档状态。
   *
   * 只动「该摆的和现在摆的不一样」的那些位 —— 全量重建的话，
   * 买一件桌子会把另外三件已经摆好的也拆了重拼，闪一下。
   */
  syncFurni(map: Record<string, FurniId>): void {
    let changed = false
    for (const [houseId, room] of this.world.rooms) {
      // 槽位顺序来自设计表，六个房间都按同一套槽位摆，房间之间才对齐
      for (const slot of SLOT_ORDER) {
        const want = map[`${houseId}:${slot}`] ?? null
        const now = room.furni.get(slot) ?? null
        // 书架 / 桌子还得多比一项款式：位子上都是「书架」「桌子」，
        // 但换了一款也得重摆，光比 furni 那张表看不出来
        const restyle =
          (want === 'shelf' && room.shelfStyleNow() !== (this.shelfState?.()[houseId] ?? null)) ||
          (want === 'table' && room.tableStyleNow() !== (this.tableState?.()[houseId] ?? null))
        if (want === now && !restyle) continue
        room.placeFurni(slot, want)
        changed = true
      }
    }
    // 家具是整件换掉的，没有生长动画，换完影子要跟着换
    if (changed) this.shadowDirty = true
    this.refreshRoomBoxes()
  }

  /**
   * 种花坛 / 立路灯 / 换款式。
   *
   * `kind` 已经有值的那几处不能再建（不然买第二次会叠一丛），
   * 但**款式可以变** —— 玩家刚花 5 颗宝石换了款，得当场看见，
   * 不能等下次刷新。
   */
  syncDecor(map: Record<string, DecorPlacement>): void {
    for (const [spotId, p] of Object.entries(map)) {
      const v = this.world.decorSpots.get(spotId)
      if (!v) continue

      if (!v.kind) {
        this.world.placeDecor(spotId, p.kind, p.style ?? null)
        // 模型异步就位、换款时原位改写同一个碰撞盒。
        continue
      }

      // 已经建好的：款式不一样就换（两种都能换）
      if (p.style && v.style !== p.style) {
        this.world.setNodeStyle(spotId, p.style)
      }
    }
  }

  /** 场景自带那 17 处花坛的款式（换款后从存档推回来） */
  syncBeds(map: Record<string, FlowerStyle>): void {
    // 新档这里还是空的 —— 让 world 先用算法分一版，分完再回填
    if (Object.keys(map).length === 0) return
    this.world.setBedStyles(map)
  }

  /** 街边自带那几盏灯的款式 */
  syncLamps(map: Record<string, LampStyle>): void {
    if (Object.keys(map).length === 0) return
    this.world.setLampStyles(map)
  }

  /**
   * 屋里书架换成存档里那一款。
   *
   * 玩家在布置面板上点了另一款：store 改完 → 这里灌给 world → 房间整面重摆。
   * 不能等下次进屋才换，那是花了 5 颗宝石之后最难受的一秒。
   */
  syncShelves(map: Record<string, ShelfStyle>): void {
    this.world.setShelfStyles(map)
    this.refreshRoomBoxes()
  }

  /**
   * 屋里桌子换成存档里那一款。
   *
   * 跟 `syncShelves` 同一条路：store 改完 → 灌给 world → 房间重摆 → 重算碰撞盒。
   * 换款式时那位子上的家具 id 还是 'table'，光比 `furni` 那张表看不出来，
   * 所以在 `syncFurni` 里额外比一次 `tableStyleNow()`。
   */
  syncTables(map: Record<string, TableStyle>): void {
    this.world.setTableStyles(map)
    this.refreshRoomBoxes()
  }

  /** 家具一动，屋里的碰撞盒跟着重算（不然新买的书架能穿过去） */
  get currentRoom(){return this.inside}
  get furnitureReady(){return Promise.all([this.world.shelvesReady,this.world.tablesReady])}
  applyLayout(id:string, layout:import('../neighborhood').Layout){
    const room=this.world.rooms.get(id)
    if(!room)return
    room.arrange(layout)
    if(this.inside===room){
      this.player.position.set(room.inside.x,ROOM.floorY,room.inside.z)
      this.refreshRoomBoxes()
    }
    this.shadowDirty=true
  }
  private refreshRoomBoxes(): void {
    if (this.inside){
      this.roomBoxes=this.inside.allBoxes()
      this.safeLanding()
    }
  }

  /* ------------------------------------------------------ 事件 */

  /** 窗口尺寸变化：跟着画布走，比例用 Math.max(1, h) 兜住「高度为 0」的那一帧 */
  private resize = (): void => {
    const w = this.host.clientWidth || window.innerWidth
    const h = this.host.clientHeight || window.innerHeight
    this.renderer.setSize(w, h, false)
    // 后处理的贴图要跟着一起改，不然窗口拉大后画面会被拉伸
    this.post.setSize(w, h)
    this.camera.aspect = w / Math.max(1, h)
    this.camera.updateProjectionMatrix()
  }

  /**
   * 只收移动相关的键，其它键一概不进集合 ——
   * 不然按空格进屋之后，空格会一直躺在 keys 里，Player 还得过滤一遍。
   */
  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.paused || e.target instanceof HTMLInputElement) return
    const k = e.key.toLowerCase()
    if (['w', 'a', 's', 'd', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
      this.keys.add(k)
    }
  }

  /** 抬起就删，不看白名单 —— 集合里没有的键删一次也没有副作用 */
  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.key.toLowerCase())
  }

  /** 指针锁定状态变了就同步给外壳（鼠标图标、提示文案要跟着换） */
  private onLockChange = (): void => {
    this.lockState = Boolean(document.pointerLockElement)
    this.cb.onLockChange?.(this.lockState)
  }

  /** 浏览器拒绝指针锁定时退回「按住拖动看四周」，并通知 UI 换提示文案 */
  private onLockError = (): void => {
    this.lockBlocked = true
    this.cb.onLockBlocked?.()
  }

  /**
   * 鼠标移动：地面视角转相机，俯瞰模式转轨道。
   *
   * 地面视角有两套来源，优先指针锁定，锁定被拒时退回「按住左键拖动」——
   * 两者都走 applyLook，所以手感一致。指针锁定的状态变化顺手在这里补同步：
   * 有些浏览器（尤其 iframe 里）不派发 pointerlockchange，只能靠这里兜。
   *
   * 屋里不转：室内是固定机位，相机被钉在墙角，转鼠标没有可转的东西。
   */
  private onMouseMove = (e: MouseEvent): void => {
    if (this.paused) return
    if (this.mode === 'god') {
      if (this.dragging) {
        this.godYaw -= e.movementX * 0.005
        this.dragMoved += Math.abs(e.movementX) + Math.abs(e.movementY)
      }
      return
    }
    const locked = Boolean(document.pointerLockElement)
    if (this.inside) {
      if (locked) this.turnRoom(e.movementX,e.movementY)
      return
    }
    if (locked || this.dragging) {
      // 两套视角的俯仰范围不同：第三人称不能抬到头顶也不能压成地图
      const tps = this.mode === 'tps'
      this.player.applyLook(
        e.movementX,
        e.movementY,
        tps ? TPS_PITCH_MIN : FPS_PITCH_MIN,
        tps ? TPS_PITCH_MAX : FPS_PITCH_MAX,
      )
      if (locked !== this.lockState) {
        this.lockState = locked
        this.cb.onLockChange?.(locked)
      }
    }
  }

  /**
   * 按下：记起点、开拖动，第一人称下顺手申请指针锁定。
   *
   * requestPointerLock 在新版浏览器返回 Promise，老版返回 undefined，
   * 所以两种都兼容 —— 返回 Promise 时要 catch，否则用户在 iframe 里
   * 点一下会在控制台留一个未捕获的 rejection。
   */
  private turnRoom(dx:number,dy:number){
    if(this.mode==='fps')this.player.applyLook(dx*4,dy*4,-1.35,1.25)
    else this.player.applyLook(dx*4,dy*3,-.72,.06)
  }

  private roomPointer:number | null=null
  private onRoomMove=(e:PointerEvent)=>{
    if(this.roomPointer!==e.pointerId || !this.inside || document.pointerLockElement)return
    if(!this.paused)this.turnRoom(e.clientX-this.downAt.x,e.clientY-this.downAt.y)
    this.downAt.x=e.clientX
    this.downAt.y=e.clientY
  }

  private onPointerDown = (e: PointerEvent): void => {
    if(this.paused)return
    if(this.inside){
      if(e.button!==0 || !e.isPrimary || document.pointerLockElement)return
      this.roomPointer=e.pointerId
      this.downAt={x:e.clientX,y:e.clientY}
      this.renderer.domElement.setPointerCapture(e.pointerId)
      return
    }
    this.downAt = { x: e.clientX, y: e.clientY }
    this.dragMoved = 0
    this.dragging = true
    // 第三人称同样要锁指针（转相机靠它），但屋里是固定机位、俯瞰要拖轨道，
    // 这两种情况都不申请
    if (this.mode !== 'god' && !this.inside && !document.pointerLockElement && !this.lockBlocked) {
      try {
        const p = this.renderer.domElement.requestPointerLock() as unknown as
          | Promise<void>
          | undefined
        if (p && typeof p.catch === 'function') p.catch(() => this.onLockError())
      } catch {
        this.onLockError()
      }
    }
  }

  /**
   * 抬起：只有「在俯瞰模式 + 没拖动」才算一次点选。
   *
   * 8px 的容差是给手抖留的 —— 拖轨道时松开鼠标是常态，
   * 不设阈值的话每次拖完都会误选中脚下一块地。
   */
  private onPointerUp = (e: PointerEvent): void => {
    this.dragging = false
    const wasGod = this.mode === 'god'
    const dist = Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y)
    const dragged = this.dragMoved > 8 || dist > 8
    if (!wasGod || dragged) return

    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(ndc, this.camera)
    const hits = this.raycaster.intersectObjects(this.world.pickMeshes, false)
    const id = hits.length > 0 ? (hits[0]?.object.userData.plotId as string | undefined) : undefined
    this.cb.onSelectPlot?.(id ?? null)
  }

  /* ------------------------------------------------------ 主循环 */

  /**
   * 主循环。每帧顺序：动画（生长 / 缓动 / 黑场）→ 世界 → 输入与相机 → 高亮 → 渲染。
   *
   * 动画放在输入之前，是为了让 transition 在这一帧就先判掉：
   * 过渡途中直接跳过玩家更新，相机插值不会被每帧的视角写入抢走。
   */
  private loop = (): void => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.loop)
    const now = performance.now()
    // dt 夹在 0.05 秒（20fps）以内：切标签页回来时 now 会跳好几十秒，
    // 不夹住的话玩家一帧就穿到围墙外面去了
    const dt = this.lastTime === 0 ? 0.016 : Math.min(0.05, (now - this.lastTime) / 1000)
    this.lastTime = now

    this.updateGrowing(dt)
    this.updateTransition(dt)
    this.updateRoomFade()
    this.updateSky(dt)
    this.world.update(dt)

    if (!this.transition) {
      if (this.mode === 'god') {
        // 直接写进相机，不新建向量：俯瞰模式下这条每帧都跑
        this.godPose(this.camera.position, this.camera.quaternion)
      } else {
        // 屋里用屋子的碰撞盒，街上用街上的 —— 两边不能混，
        // 否则在屋里会被街上的房子挡住（房子的盒子正好压在房间位置上）
        const boxes = this.inside ? this.roomBoxes : this.obstacles
        if (!this.paused) this.player.update(dt, this.keys, boxes)
        // 暂停时也写相机：物理不推进，但镜头仍按当前状态摆好，
        // 恢复的那一帧不会从旧姿态跳一下
        if (this.inside) {
          this.writeRoomCamera()
        } else if (this.mode === 'tps') {
          const d = this.player.writeThirdPersonCamera(this.camera, TPS_DIST, this.obstacles, dt)
          // 相机被墙压到 1.7m 以内时把角色淡掉：后脑勺糊满屏幕比看不见更难受。
          // 1.7 → 1.15 是 0.55m 的过渡带（比 0.3 更缓），玩家能感觉到「角色在让开」，
          // 而不是啪一下消失。到最后完全隐掉：半透明的身体糊在画面正中，
          // 后面围栏的影子透过来，比干脆看不见还怪
          this.avatar.setFade((d - 1.15) / 0.55)
        } else {
          this.player.writeFirstPersonCamera(this.camera)
        }
        if (!this.paused) {
          // 三个检测互不干扰，各管一类交互（地块 / 门 / 花池与装饰）
          this.detectNear()
          this.detectDoor()
          this.detectPicks()
        }
      }
    }

    if(this.rest)this.updateSleep(dt)
    else this.updateAvatar(dt)
    this.showers.update(dt,!this.inside)
    this.farm.cameraYaw = this.player.yaw
    if (!this.inside) this.farm.update(dt, this.player.position, this.player.facing)

    this.world.setHighlight(this.nearPlot, this.getState().activeIds)
    // 阴影只在有变化的那一帧重画。三路来源：本类自己改过场景（建房 / 家具）、
    // 世界改过场景（门 / 房子 / 花坛 / 换款）、以及每 30 帧一次的兜底。
    this.shadowTick = (this.shadowTick + 1) % 30
    if (this.shadowDirty || this.world.takeShadowDirty() || this.shadowTick === 0) {
      this.shadowDirty = false
      this.renderer.shadowMap.needsUpdate = true
    }
    if(this.visitors.size)this.updateVisitors(dt)
    this.post.render(this.scene, this.camera)
  }

  /**
   * 推进相机缓动。t 用 dt/dur 累加（帧率无关），位置用线性插值、
   * 朝向用四元数球面插值 —— 朝向必须 slerp，lerp 四元数在中段会变速，
   * 转 180° 时看起来会「先快后慢」再「猛地一顿」。
   */
  private updateTransition(dt: number): void {
    const tr = this.transition
    if (!tr) return
    tr.t = Math.min(1, tr.t + dt / tr.dur)
    const k = easeInOut(tr.t)
    this.camera.position.lerpVectors(tr.fromP, tr.toP, k)
    this.camera.quaternion.slerpQuaternions(tr.fromQ, tr.toQ, k)
    if (tr.t >= 1) {
      this.transition = null
      tr.onDone()
    }
  }

  /** 黑场盖满之后做切换（藏外壳 / 亮屋子 / 挪人），然后再亮回来 */
  private updateRoomFade(): void {
    if (!this.roomPending) return
    if (performance.now() < this.roomUntil) return
    const step = this.roomPending
    this.roomPending = null
    step()
  }

  /**
   * 建造生长动画：0.85 秒从压扁弹到原尺寸。
   *
   * 倒序遍历再 splice —— 正序删元素会漏掉下一个。结束时强制写回 (1,1,1)：
   * easeOutBack 的终值不是精确的 1（浮点误差），留着会让房子永远差一丁点。
   */
  private updateGrowing(dt: number): void {
    if (this.growing.length === 0) return
    // 房子在弹，影子得逐帧跟着弹
    this.shadowDirty = true
    for (let i = this.growing.length - 1; i >= 0; i--) {
      const g = this.growing[i]
      if (!g) continue
      g.t += dt / 0.85
      if (g.t >= 1) {
        g.obj.scale.set(1, 1, 1)
        this.growing.splice(i, 1)
      } else {
        g.obj.scale.set(1, Math.max(0.02, easeOutBack(g.t)), 1)
      }
    }
  }

  /** 找出脚下最近的可建地块 */
  private detectNear(): void {
    // 在屋里的时候不算地块 —— 隔着墙给你亮一个「按 E 规划」会很离谱
    if (this.inside) {
      if (this.nearPlot !== null) {
        this.nearPlot = null
        this.cb.onNearPlot?.(null)
      }
      return
    }
    const st = this.getState()
    let best: string | null = null
    // 3.2m 是触发提示的距离上限；判距离时先减掉 2.4m（地块半宽 2.2 再加 0.2 的宽容），
    // 等于「站到地块边缘 0.8m 以内」才算 —— 不减的话站在 4.4m 地块的正中央
    // 距离就是 0，提示会一直亮着，人都不用走近
    let bestD = 3.2
    const px = this.player.position.x
    const pz = this.player.position.z
    for (const id of st.activeIds) {
      const v = this.world.plots.get(id)
      if (!v || v.built) continue
      const dx = Math.max(0, Math.abs(px - v.def.x) - 2.4)
      const dz = Math.max(0, Math.abs(pz - v.def.z) - 2.4)
      const d = Math.hypot(dx, dz)
      if (d < bestD) {
        bestD = d
        best = id
      }
    }
    if (best !== this.nearPlot) {
      this.nearPlot = best
      this.cb.onNearPlot?.(best)
    }
  }

  /**
   * 找出离得最近的那扇门。
   *
   * 两条判断缺一不可：距离 2.2m 以内，而且人得站在**门外侧** ——
   * 只按距离算的话，贴着房子背面走也会跳出「进屋」提示。
   */
  private detectDoor(): void {
    const idle = this.mode === 'god' || this.inside !== null || this.roomPending !== null
    if (idle) {
      if (this.nearDoor !== null) {
        this.nearDoor = null
        this.nearNeed = 0
        this.cb.onNearDoor?.(null, null, 0)
      }
      return
    }

    const px = this.player.position.x
    const pz = this.player.position.z
    let best: BuiltRoom | null = null
    let bestD = 2.2
    for (const room of this.world.rooms.values()) {
      const dx = px - room.door.x
      const dz = pz - room.door.z
      if (Math.abs(dx) > bestD || Math.abs(dz) > bestD) continue
      const dist = Math.hypot(dx, dz)
      if (dist > bestD) continue
      // 只有站在门前面（朝外那一侧）才算
      if (dx * room.door.fx + dz * room.door.fz < -0.25) continue
      bestD = dist
      best = room
    }

    const id = best ? best.def.id : null
    const need = id ? (this.doorNeed?.(id) ?? 0) : 0
    // need 也要比：站在门口时刚好通关，提示得从「锁着的」当场变成「能进」
    if (id !== this.nearDoor || need !== this.nearNeed) {
      this.nearDoor = id
      this.nearNeed = need
      this.cb.onNearDoor?.(id, best ? best.def.name : null, need)
    }
  }

  /** 传给外部用的当前可交互地块 */
  getNearPlot(): string | null {
    return this.nearPlot
  }

  /**
   * 找出脚边最近的「可交互点」：还没建的空花池，或者一处已经种好的装饰。
   *
   * 两类必须一起算。它们经常挨着（路边圆坛和空花池只隔一两米 ——
   * road-0 到 d1 才 1.9m），各算各的话「先判空花池」会把花坛的 E 抢走：
   * 玩家站在花坛前想换款，结果立了一盏灯、扣了 50 颗宝石。
   * 所以统一比实际距离，谁近算谁；正好一样近时让空花池赢。
   *
   * 花坛和路灯也在同一张表里（`decorNodes`），所以这里不用再分两套 ——
   * 两套并行检测正是当初那个抢按键 bug 的来源。
   *
   * 半径：花池 1.95m、已建好的 2.1m —— 花坛有碰撞盒，人会被挡在 0.7m 外，
   * 判得太近反而站定了提示不出来。
   */
  private detectPicks(): void {
    const idle = this.mode === 'god' || this.inside !== null || this.roomPending !== null
    if (idle) {
      if (this.nearDecor !== null) {
        this.nearDecor = null
        this.cb.onNearDecor?.(null)
      }
      if (this.nearItem !== null) {
        this.nearItem = null
        this.nearItemKind = null
        this.nearItemStyle = null
        this.cb.onNearItem?.(null, null, null)
      }
      return
    }

    const px = this.player.position.x
    const pz = this.player.position.z

    let spotId: string | null = null
    let spotD = 1.95
    for (const [id, v] of this.world.decorSpots) {
      if (v.kind) continue
      const dx = px - v.def.x, dz = pz - v.def.z
      if (Math.abs(dx) >= spotD || Math.abs(dz) >= spotD) continue
      const d = Math.hypot(dx, dz)
      if (d < spotD) {
        spotD = d
        spotId = id
      }
    }

    let itemId: string | null = null
    let itemD = 2.1
    for (const [id, node] of this.world.decorNodes) {
      const dx = px - node.x, dz = pz - node.z
      if (Math.abs(dx) >= itemD || Math.abs(dz) >= itemD) continue
      const d = Math.hypot(dx, dz)
      if (d < itemD) {
        itemD = d
        itemId = id
      }
    }

    const itemWins = itemId !== null && (spotId === null || itemD < spotD)
    const nextSpot = itemWins ? null : spotId
    const nextItem = itemWins ? itemId : null
    const itemNode = nextItem ? this.world.decorNodes.get(nextItem) : null
    const nextKind = itemNode?.kind ?? null
    const nextStyle = itemNode?.style ?? null

    if (nextSpot !== this.nearDecor) {
      this.nearDecor = nextSpot
      this.cb.onNearDecor?.(nextSpot)
    }
    // 款式也要比：换完款站在原地，提示得从「现在：花卉」立刻变成「现在：花坛」
    if (
      nextItem !== this.nearItem ||
      nextKind !== this.nearItemKind ||
      nextStyle !== this.nearItemStyle
    ) {
      this.nearItem = nextItem
      this.nearItemKind = nextKind
      this.nearItemStyle = nextStyle
      this.cb.onNearItem?.(nextItem, nextKind, nextStyle)
    }
  }

  /* ------------------------------------------------------ 清理 */

  /**
   * 销毁：停循环、摘事件、释放 GPU 资源、把 canvas 从 DOM 上摘掉。
   *
   * 先把 disposed 置 true 再干别的 —— 所有异步 then 都靠它自检，
   * 晚一步的话正在飞的加载回调会往已经 dispose 的 scene 里加对象。
   */
  dispose(): void {
    this.disposed = true
    this.roomPending = null
    this.rest?.pose.dispose()
    this.showers.dispose()
    this.farm.dispose()
    this.world.dispose()
    this.post.dispose()
    cancelAnimationFrame(this.raf)
    window.removeEventListener('resize', this.resize)
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    document.removeEventListener('pointerlockchange', this.onLockChange)
    document.removeEventListener('pointerlockerror', this.onLockError)
    document.removeEventListener('mousemove', this.onMouseMove)
    window.removeEventListener('pointerup', this.onPointerUp)
    window.removeEventListener('blur', this.onPointerLeave)
    this.renderer.domElement.removeEventListener('pointermove',this.onRoomMove)
    this.renderer.domElement.removeEventListener('lostpointercapture',this.onPointerLeave)
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown)
    this.renderer.domElement.removeEventListener('pointerleave', this.onPointerLeave)
    // dispose() 只清 three 自己的缓存表，WebGL 上下文还活着 —— 纹理和顶点缓冲
    // 仍然占着显存，浏览器对同时存在的上下文数量也有上限。显式丢一次上下文，
    // 让驱动把这些一次全收回去（热更新反复挂载时尤其明显）。
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }
}
