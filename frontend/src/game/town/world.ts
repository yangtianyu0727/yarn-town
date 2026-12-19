import { gardenTree, mountainValley } from './landscape'
import { buildHamlet, markEntry } from './hamlet'
import { DISTRICT, GATE, HOUSES } from '../design'
import { workshopSites } from './pasture'
import { weave, wool, woolEnabled } from './wool'
/**
 * 小镇场景：天空 / 地面 / 村道 / 栅栏 / 六栋房子 / 花坛 / 植被 / 地块
 *
 * v1.0 是一条村道穿过镇子：南门进来一条弯曲的路通到北头，
 * 六栋房子左右错落挂在路两边，房子之间的空隙全部用来种花。
 * 没有广场，没有十字路 —— 路本身就是小镇的骨架。
 *
 * 这个文件是小镇的总装配，按地形 → 村道 → 院墙 → 房子 → 地块 → 装饰一层层垒：
 *   - buildSky / buildGround / buildFence：静止的底子，同步建完立刻可见；
 *   - buildHouses：六栋房各自带入户路、台阶、花盆、后院，家具房间挂在同位；
 *   - buildPlot：设施地（当前 5 块），位置和数量都以 design 的 PLOTS 为准；
 *   - buildDecorSpots / buildRoadBeds / addStreetProps：能换款的花坛路灯；
 *   - buildNature：花草石头，避让数据来自村道采样。
 *
 * 坐标约定：+Z 朝南（门口），-Z 朝北（巷子深处）；房子在 x = ±7，
 * 院墙半宽 11.6 / 半深 18.0，玩家碰撞半径 0.42 —— 所有贴墙的摆件都要留出这条缝。
 * 碰撞不在这里做：world 只负责长相，盒子由 TownGame 从这里导出的表里取。
 */
import * as THREE from 'three'
import { bounds, footprint } from './collision'
import type { AABB } from './player'
import {
  DECOR_SPOTS,
  FLOWER_ORDER,
  FLOWER_SPREAD,
  LAMP_ORDER,
  LAMP_SPREAD,
  LANE,
  LANE_WIDTH,
  PLOTS,
  SHELF_ORDER,
  TABLE_ORDER,
  TOWN,
  ZONE_BY_ID,
  bedKey,
  lampKey,
  type BuildingId,
  type DecorKind,
  type DecorSpot,
  type DecorStyle,
  type FlowerStyle,
  type LampStyle,
  type PlotDef,
  type ShelfStyle,
  type TableStyle,
} from '../design'
import { createBuilding, spinningWheel } from './buildings'
import { yarnify, yarnifyAuto, YARN_FENCE, YARN_GROUND, YARN_PROP } from './yarn'
import { SKY_FRAG, SKY_VERT } from './shaders'
import { instantiateFlower, loadFlowers, type FlowerModel } from './flowers'
import { loadGate, type LoadedGate } from './gate'
import { loadHouses, type LoadedHouse } from './houses'
import { instantiateLamp, loadLamps, type LampModel } from './lamps'
import { buildRoom, ROOM, type BuiltRoom } from './rooms'
import { loadShelves, type ShelfModel } from './shelves'
import { loadTables, type TableModel } from './tables'
import { buildNature } from './scatter'
import {
  dirtTexture,
  glowTexture,
  grassTexture,
  plotPadTexture,
  signTexture,
  stoneTexture,
  cloudTexture,
} from './textures'

/**
 * 一块设施地在场景里的全部零件。
 *
 * 未建成时可见的是 pad（羽化土色底）、outline（四角木桩）、fill（暖色待建填充）
 * 和 tuft（散碎石）；建成后只剩 pad 淡淡留着，其余全藏，建筑挂进 built。
 * pick 是一块透明圆盘，专门吃鼠标/手指，半径比地块略大，点着不费劲。
 */
export interface PlotVisual {
  def: PlotDef
  pad: THREE.Mesh
  padMat: THREE.MeshStandardMaterial
  /** 四角木桩：表示「这块地划给我了」，建成后隐藏 */
  outline: THREE.Group
  fill: THREE.Mesh
  fillMat: THREE.MeshBasicMaterial
  tuft: THREE.Group
  pick: THREE.Mesh
  built: THREE.Group | null
}

// 草地和地块底图都只生成一张、全院共用：纹理是 GPU 资源，
// 每块地面各画一张会多占显存，也会让风格出现细微差异。
let cachedGrass: THREE.Texture | null = null
function grassMap(): THREE.Texture {
  if (!cachedGrass) cachedGrass = grassTexture()
  return cachedGrass
}

let cachedPad: THREE.Texture | null = null
function plotPadMap(): THREE.Texture {
  if (!cachedPad) cachedPad = plotPadTexture()
  return cachedPad
}

/*
 * 石板 / 土 / 匾额三张纹理也一样：画布生成一次就够。
 *
 * 石板纹理在场景里被用了三处（村道、入户小路、入户台阶），土被用了两处
 * （路肩、门外土路）。以前每处各画一张 256² / 128² 的画布，内容一模一样
 * —— 多占三四份显存，也多跑了几遍画布绘制。纹理的随机数是固定种子，
 * 共享同一份和各自画一张的像素结果完全相同。
 */
let cachedStone: THREE.Texture | null = null
function stoneMap(): THREE.Texture {
  if (!cachedStone) cachedStone = stoneTexture()
  return cachedStone
}

let cachedDirt: THREE.Texture | null = null
function dirtMap(): THREE.Texture {
  if (!cachedDirt) cachedDirt = dirtTexture()
  return cachedDirt
}

let cachedSign: THREE.Texture | null = null
function signMap(): THREE.Texture {
  if (!cachedSign) cachedSign = signTexture('毛线小镇')
  return cachedSign
}

/**
 * 五块设施地共用的几何体。
 *
 * 每块地的尺寸都是 TOWN.plotSize，形状完全一样，只有材质颜色不同
 * （底皮按分区上色、高亮层按是否轮到你亮）。以前每块地各建一套
 * （底板 + 4 根桩 + 4 个桩帽 + 6 块碎石 + 拾取盘），五块加起来四十多份
 * 一模一样的 BufferGeometry。几何体只读不写，共享完全安全。
 */
interface PlotGeo {
  size: number
  pad: THREE.PlaneGeometry
  post: THREE.BoxGeometry
  cap: THREE.BoxGeometry
  stone: THREE.IcosahedronGeometry
  pick: THREE.CircleGeometry
}

let cachedPlotGeo: PlotGeo | null = null

function plotGeometries(size: number): PlotGeo {
  if (cachedPlotGeo && cachedPlotGeo.size === size) return cachedPlotGeo

  // 底皮：四角羽化边要落在格子外，所以比地块大半圈
  const pad = new THREE.PlaneGeometry(size + 0.9, size + 0.9)
  pad.rotateX(-Math.PI / 2)

  // 木桩：translate 把轴心挪到桩底，摆位置时 y 直接给 0
  const post = new THREE.BoxGeometry(0.12, 0.34, 0.12)
  post.translate(0, 0.17, 0)

  // 拾取盘：半径 2.5 比地块半宽 2.2 大一圈，点在格子外一点也能选中；
  // 转平放在这里做一次，别再对每个 mesh 的 geometry 原地改
  const pick = new THREE.CircleGeometry(2.5, 18)
  pick.rotateX(-Math.PI / 2)

  cachedPlotGeo = {
    size,
    pad,
    post,
    cap: new THREE.BoxGeometry(0.16, 0.05, 0.16),
    stone: new THREE.IcosahedronGeometry(0.11, 0),
    pick,
  }
  return cachedPlotGeo
}

/**
 * 铺一块水平面。tile = 一张纹理铺多少米，按世界尺度缩放 UV，
 * 这样同一张纹理铺在 3m 的小路和 41m 的草地上，颗粒大小是一样的。
 *
 * 默认 tile = 2.2m：草地、土路、石板用同一个密度，几种地面拼在一起
 * 颗粒尺度才不会一个粗一个细。receiveShadow 必须开 —— 树影、房檐影
 * 落在草地上才有实感，整个院子的地面都靠它接光。
 */
function flat(
  w: number,
  d: number,
  material: THREE.Material,
  x: number,
  z: number,
  y: number,
  tile = 2.2,
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(w, d)
  geo.rotateX(-Math.PI / 2)
  const uv = geo.attributes.uv
  if (uv) {
    const sx = w / tile
    const sy = d / tile
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (uv.getX(i) ?? 0) * sx, (uv.getY(i) ?? 0) * sy)
    }
    uv.needsUpdate = true
  }
  const m = new THREE.Mesh(geo, material)
  m.position.set(x, y, z)
  m.receiveShadow = true
  return m
}

/* ------------------------------------------------------------ 村道几何 */

/** 沿曲线生成一条带状路面（左右各偏移半宽），UV 沿路径平铺 */
// 切线取前后采样点的差分（而不是曲线在该点的导数），急弯处法线不会突然翻转；
// run 累加实际弧长当 V 坐标，弯道内侧的路面纹理才不会被压扁。
// 120 段对约 35m 的村道约 0.3m 一段，转弯圆滑，顶点数也不心疼。
function ribbon(
  curve: THREE.Curve<THREE.Vector3>,
  width: number,
  samples: number,
  tile: number,
): THREE.BufferGeometry {
  const pts = curve.getSpacedPoints(samples)
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const h = width / 2
  let run = 0

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!
    const prev = pts[Math.max(0, i - 1)]!
    const next = pts[Math.min(pts.length - 1, i + 1)]!
    const tx = next.x - prev.x
    const tz = next.z - prev.z
    const len = Math.hypot(tx, tz) || 1
    const nx = tz / len
    const nz = -tx / len
    if (i > 0) run += p.distanceTo(prev)
    pos.push(p.x + nx * h, 0, p.z + nz * h)
    pos.push(p.x - nx * h, 0, p.z - nz * h)
    const u = width / tile
    uv.push(0, run / tile, u, run / tile)
    if (i > 0) {
      const a = (i - 1) * 2
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/* ------------------------------------------------------------ 花坛数据 */

/**
 * 一处门口花坛的摆放参数，单位米，全部相对房子的本地坐标：
 * `along` 沿房子正面平移、`out` 从墙根往外、`w` / `d` 是两个方向的长短。
 * 注意 `w` / `d` 的字段含义和实际用法正好相反（见 buildHouseBeds 的注释）：
 * 位置是对的，别照着字面「修正」。
 */
interface BedSpec {
  /** 挂在哪栋房的门口 */
  house: string
  /** 沿着房子正面方向的偏移（米），用来做「参差」 */
  along: number
  /** 从墙根往外多远开始 */
  out: number
  /** 沿正面方向的长度 */
  w: number
  /** 垂直于正面的进深 */
  d: number
}

/**
 * 六栋房门口的花坛，**每一栋的配置都不一样**：
 * 有的门左长门右短，有的只有一侧，有的一大一小前后错开。
 * 完全对称地摆一遍最省事，也最假 —— 村子里没有两家庭院是一样的。
 *
 * 一共 11 处：h1–h5 各两处（门左右各一，长短和退距都不同），h6 只在门左一处。
 * along 取 ±1.5～2.1 是门脸半宽的范围；out 0.45～0.7 是从墙根退出来的距离，
 * 贴到 0 会跟模型自带的墙裙、台阶穿插。
 */
const BEDS: BedSpec[] = [
  { house: 'h1', along: -1.9, out: 0.55, w: 2.2, d: 1.3 },
  { house: 'h1', along: 1.9, out: 0.7, w: 1.3, d: 1.2 },

  { house: 'h2', along: 1.7, out: 0.45, w: 3.0, d: 1.2 },
  { house: 'h2', along: -1.9, out: 0.6, w: 1.4, d: 1.4 },

  { house: 'h3', along: 1.6, out: 0.5, w: 2.4, d: 1.2 },
  { house: 'h3', along: -1.8, out: 0.65, w: 1.5, d: 1.3 },

  { house: 'h4', along: 0.9, out: 0.5, w: 1.6, d: 1.1 },
  { house: 'h4', along: -1.9, out: 0.45, w: 1.7, d: 1.3 },

  { house: 'h5', along: 1.9, out: 0.5, w: 1.5, d: 1.1 },
  { house: 'h5', along: -1.5, out: 0.6, w: 2.6, d: 1.2 },

  { house: 'h6', along: -2.1, out: 0.5, w: 2.0, d: 1.5 },
]

/**
 * 路边的零散圆花坛。
 *
 * 位置写死成世界坐标，而不是「沿路的 t」—— 因为 t 算出来的点会飘到
 * 人家门口的小路上，摆出来像有人把花坛砌在路中间。
 * 这五个点都挑在「房子空档 + 地块旁边」的草地上，紧挨路缘但不挡道。
 *
 * r 取 0.7～0.75：直径 1.5m，摆一丛花刚好，再大就会啃到门前小路；
 * z 从 12.4 排到 -16.2，间隔 5～7m、刻意不均匀，走起来才有「零星几处」的节奏。
 * 路尽头那处不在这里，单独用 `road-end` 这个 key（见 addEndPiece）。
 */
const ROAD_BEDS: { x: number; z: number; r: number }[] = [
  { x: 2.9, z: 12.4, r: 0.75 },
  { x: -3.1, z: 6.6, r: 0.7 },
  { x: 3.2, z: -6.0, r: 0.72 },
  { x: -3.2, z: -11.0, r: 0.75 },
  { x: 3.1, z: -16.2, r: 0.7 },
]

// 街边小物的朝向全是 ±90°（本地 +Z 要扭向村道），提出来省得多层括号。
const HALF_PI = Math.PI / 2

/** 村道边一处空地的运行时状态 */
// holder 只管位置和朝向，base（空花池）与 built（后期种的）都挂在它下面；
// 换款只清 built、不动 holder —— 换款式不能把花坛挪位。
export const EMPTY_CURB_RADIUS = 0.78

export interface DecorVisual {
  def: DecorSpot
  /** 跟着点位走的容器（位置 / 朝向都在这儿） */
  holder: THREE.Group
  /** 还没建时的「空花池」 */
  base: THREE.Group
  /** 建好之后的东西放这儿 */
  built: THREE.Group
  /** 现在是什么；null = 还空着 */
  kind: DecorKind | null
  /** 种/立的哪一款；空位是 null */
  style: DecorStyle | null
}

/** 排队中的一处花坛。`id` 是存档 key，跨启动不变 */
interface QueuedBed {
  id: string
  x: number
  z: number
  /** 本地 X 方向的长度 */
  span: number
  /** 本地 Z 方向的长度 */
  depth: number
  rot: number
}

/** 花坛碰撞盒（世界坐标）。换款时会改字段，所以外部拿到的是同一个对象 */
export interface BedBox {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  /**
   * 给第三人称相机用的高度（米）。角色碰撞完全不看它 —— 角色只有一个高度。
   * 花坛不到 1m、路灯底座更矮，相机在它们上方路过时不该被推近。
   */
  h?: number
}

/**
 * 场景里一处能换款的装饰（花坛或路灯）。
 *
 * 花坛和路灯走同一张表：站到跟前按 E 的判定只有一套，
 * 谁近算谁 —— 分两套的话又会出现「贴着花坛按 E 却立了灯」那种抢按键的 bug。
 */
export interface DecorNode {
  /** 存档 key：玩家位是 `d2` 这种，场景位是 `road-0` / `bed-h1-0` / `street-0` */
  id: string
  kind: DecorKind
  x: number
  z: number
  /** 现在这一款 */
  style: DecorStyle
  /** 换成另一款：拆旧的、建新的、播生长动画 */
  setStyle: (style: DecorStyle) => void
}

/** 排队中的一盏路灯 */
interface QueuedLamp {
  id: string
  x: number
  z: number
  /** 本地 +Z 朝村道 */
  rot: number
}

/**
 * 用 id 算一个稳定的整数种子。
 *
 * 同一处花坛摆两个实例时要大小不一、角度微差，否则一眼看出是复制的；
 * 但又不能每次进游戏换个随机数 —— 花坛会「抖」一下。所以从 id 现算。
 */
function bedIndexSeed(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) | 0
  return Math.abs(h)
}

/** 长出来的那一下要有点弹性，不然像凭空贴上去的 */
// 标准 easeOutBack：c1 = 1.6 控制回弹幅度，再大像弹簧玩具，再小就只剩普通缓出。
function easeOutBack(t: number): number {
  const c1 = 1.6
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
}

/**
 * 四款轮流 + 就近避让。
 *
 * 单靠轮转不够：路边和门口的点位 z 会交错，轮转下来经常出现
 * 「斜对面两处同款」。所以每排一个都回头看一眼 `spread` 内的邻居，
 * 撞了就顺延到下一款 —— 四款里总有一款是空出来的。
 *
 * 花坛和路灯共用这段：两边都是「一排同类东西不许挨着重样」。
 *
 * 先按 z 从南到北排：游标沿着街走，轮转顺序才和玩家走路的顺序一致，
 * 相邻两处才轮得开。复杂度 O(n²)，但 n 只有二三十，不值得上空间索引。
 */
function assignSpread<T extends string>(
  items: { id: string; x: number; z: number }[],
  order: T[],
  spread: number,
): Record<string, T> {
  const out: Record<string, T> = {}
  const sorted = [...items].sort((a, b) => b.z - a.z)
  const taken: { x: number; z: number; s: T }[] = []
  let cursor = 0
  for (const item of sorted) {
    const near = taken.filter((t) => Math.hypot(t.x - item.x, t.z - item.z) < spread)
    let pick = order[cursor % order.length]!
    for (let k = 0; k < order.length; k += 1) {
      const cand = order[(cursor + k) % order.length]!
      if (!near.some((t) => t.s === cand)) {
        pick = cand
        break
      }
    }
    cursor += 1
    out[item.id] = pick
    taken.push({ x: item.x, z: item.z, s: pick })
  }
  return out
}

/**
 * 小镇的装配总成。构造时按「静态 → 动态 → 异步」三层铺开：
 *
 * 1. 同步：天空、地面、村道、院墙、远景、植被、花坛位、空地、地块 —— 立刻可见。
 *    任何异步资源失败，院子本身仍然成立，不会白屏；
 * 2. 异步：拱门 → 六栋房 → 花坛模型 → 路灯模型 → 书架 → 桌子，逐级 then 排队；
 *    重资源排在后面，是为了让首帧先出画面；
 * 3. 每帧：update 只推动「长出来」的动画和指引光斑的呼吸，不做布局计算。
 *
 * 所有异步结果都挂在 readonly 的 Promise 上，TownGame 靠它们判断
 * 「什么时候能安全读碰撞盒」；销毁后异步回调靠 disposed 拦住。
 */
export class TownWorld {
  readonly solids:AABB[]=[]
  readonly spotBoxes=new Map<string,AABB>()

  private registerScenery(){
    const matrix=new THREE.Matrix4(), p=new THREE.Vector3(), box=new THREE.Box3()
    for(const obj of this.root.children){
      if(obj.name==='building-tree'){this.solids.push(footprint(obj));continue}
      if(!(obj instanceof THREE.InstancedMesh) || (obj.geometry.name!=='solid-rocks' && obj.name!=='spruce-groves'))continue
      obj.updateWorldMatrix(true,false)
      const pos=obj.geometry.getAttribute('position')
      for(let i=0;i<obj.count;i++){
        obj.getMatrixAt(i,matrix);matrix.premultiply(obj.matrixWorld)
        p.setFromMatrixPosition(matrix)
        if(p.z<TOWN.north-3 || p.z>GATE.outsideZ+3 || Math.abs(p.x)>(p.z>21?TOWN.halfX:TOWN.outerX)+3)continue
        box.makeEmpty()
        let h=0
        for(let j=0;j<pos.count;j++){
          p.fromBufferAttribute(pos,j).applyMatrix4(matrix)
          h=Math.max(h,p.y)
          if(p.y<=1.35)box.expandByPoint(p)
        }
        if(!box.isEmpty() && h>0)this.solids.push({minX:box.min.x,maxX:box.max.x,minZ:box.min.z,maxZ:box.max.z,h})
      }
    }
  }
  readonly root = new THREE.Group()
  readonly interiors = new THREE.Group()
  readonly plots = new Map<string, PlotVisual>()
  readonly pickMeshes: THREE.Mesh[] = []

  /** 六栋房子的加载结果，碰撞盒要等它 */
  readonly housesReady: Promise<LoadedHouse[]>

  /**
   * 花坛摆完的时刻（比房子还晚一步：要等四个 GLB 下载 + 分配款式）。
   * 碰撞盒是这时候才填进 `bedBoxes` 的，别提前读。
   */
  readonly bedsReady: Promise<void>

  /** 南门拱门（null = 读不出来，已退回程序化木牌坊）；门柱碰撞盒要等它 */
  readonly gateReady: Promise<LoadedGate | null>

  /**
   * 「第一眼该看见的东西」都到位了：南门、六栋房、门口花坛。
   *
   * 存在的理由只有一个 —— 首屏遮罩该撤的时候。以前外壳构造完就撤遮罩，
   * 本地看不出来，线上却要先把 1.4MB 的 GLB 下载加解析完，于是玩家先看到
   * 一片光草地加一道门，房子随后一栋一栋往外蹦（用户报的「房子不出现、频闪」）。
   * 现在外壳等这个承诺再撤遮罩，慢就慢在遮罩上，不会闪。
   *
   * 不含路灯/书架/桌子：那些是进屋或走远了才看见的东西，晚一两秒无所谓，
   * 让它们拖住首屏反而是白等。
   */
  readonly coreReady: Promise<void>

  /** 六间室内房间（按房子 id），平时都藏着，进屋时才亮出来 */
  readonly rooms = new Map<string, BuiltRoom>()

  /** 村道边的十处空地：种花坛还是立路灯，由玩家花钱决定 */
  readonly decorSpots = new Map<string, DecorVisual>()

  /**
   * 正在「长出来」的东西（花坛、路灯）。
   *
   * `rest` 是长完后的目标缩放：长位置并排的两个花坛刻意做了 ±8% 的大小差，
   * 动画收尾不能一律压成 1，否则两个长得一样大，一眼看出是复制的。
   */
  private growing: { obj: THREE.Object3D; t: number; rest?: number }[] = []

  private readonly metalMat = new THREE.MeshStandardMaterial({
    color: 0x6f7885,
    roughness: 0.5,
    metalness: 0.35,
  })

  private disposed = false

  /**
   * 阴影贴图要不要重画。
   *
   * 院子里除了「长出来」的动画和玩家自己改建的东西，其余全是静止的；
   * 平行光是固定的，阴影相机也固定 —— 换句话说阴影贴图本质上是个常量。
   * 以前每帧都重画一遍：整镇 995 个 draw call 里有 484 个是阴影通道白跑的。
   * 现在默认冻结（TownGame 关掉 autoUpdate），谁真的改了场景就在这儿打一枪。
   *
   * 初值 true：第一帧必须先把阴影算出来，否则开局全院没有影子。
   */
  private shadowDirty = true

  /** 场景结构变了（加/删/换物件）：请求重画一次阴影 */
  markShadow(): void {
    this.shadowDirty = true
  }

  /** 取走脏标记，读一次就清掉 */
  takeShadowDirty(): boolean {
    if (!this.shadowDirty) return false
    this.shadowDirty = false
    return true
  }

  /** 场景销毁：拦住还在飞的异步回调，别往已经拆掉的 root 上挂东西 */
  dispose(): void {
    this.disposed = true
    this.cloudMap.dispose()
  }

  private laneCurve: THREE.CatmullRomCurve3
  private laneSamples: THREE.Vector3[] = []
  /** 「下一块该建的地」上的光斑与光圈 */
  private beacon = new THREE.Group()
  private beaconGlow!: THREE.Mesh
  private beaconRing!: THREE.Mesh
  private beaconMark!: THREE.Mesh
  private clock = 0
  /**
   * 上一次真正写进材质的高亮状态（plotId + 当前区未建地块）。
   *
   * 主循环每帧都调 setHighlight，但绝大多数帧玩家既没走近别的格子、
   * 也没建东西，状态一模一样。以前每帧无条件 forEach 五块地、改
   * 材质颜色和透明度，等于每帧白跑一遍 5×setHex + 数组 includes。
   * 记一个字符串指纹，没变就直接返回；建成一块地时由 showBuilding 清空指纹。
   */
  private highlightKey = ''

  /**
   * 建场景。参数 scene 是渲染器那个场景，院子自己挂 root；
   * 天空、太阳、雾挂在 scene 上 —— 它们是全局氛围，不该跟着院子一起隐藏。
   *
   * 构造顺序就是玩家第一眼看到的顺序：先有天地和门，再有路和房子；
   * 重资源全部异步，先保证站在门口能看见一个完整的院子。
   */
  verifyModels(): void {
    if (this.lampLib?.size !== LAMP_ORDER.length || this.flowerLib?.size !== FLOWER_ORDER.length ||
        this.shelfLib?.size !== SHELF_ORDER.length || this.tableLib?.size !== TABLE_ORDER.length) {
      throw new Error('街景或家具模型未完整加载')
    }
  }

  constructor(scene: THREE.Scene) {
    scene.add(this.root, this.interiors)

    this.laneCurve = new THREE.CatmullRomCurve3(
      LANE.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    )
    // centripetal 是 CatmullRom 里最稳的一种：均匀参数化在急弯会过冲，
    // 这 11 个点有三个反向弯，只有 centripetal 能保证曲线不自交。
    this.laneCurve.curveType = 'centripetal'
    // 160 个等距点给「最近路点」「栅栏沿路排布」「植被避让」共用，间距约 0.3m。
    this.laneSamples = this.laneCurve.getSpacedPoints(160)

    // 同步层：天地 → 院墙 → 门（先立兜底牌坊）→ 远景与植被 → 花坛位/空地 → 地块桩
    this.buildSky(scene)
    this.buildGround()
    this.buildFence()
    this.gateReady = this.buildGate()
    this.buildScenery()
    this.buildNatureLayer()
    this.registerScenery()
    this.buildRoadBeds()
    this.buildDecorSpots()
    // 异步层：房子到位后才有门口花坛和室内；花坛 → 路灯 → 书架 → 桌子逐级排，
    // 一批模型解包完再下一批，避免四五个 GLB 同时解析把首帧拖长。
    // 花坛的 GLB 现在就开下，**不等**房子 —— 它只是「摆」要等房子定位，
    // 下载完全不用等。串在房子后面等于把 4 个文件的往返排到首屏后面，
    // 线上首屏就是这么被拖到十几秒的（loadFlowers 内部有缓存，重复调用无副作用）。
    void loadFlowers().catch(error => console.warn('花坛预加载失败', error))
    this.housesReady = this.buildHouses()
    const hamletReady = this.housesReady.then(() => {
      if (!this.disposed) return buildHamlet(this.root, () => this.disposed, this.solids)
    })
    this.bedsReady = this.housesReady.then(() => this.flushBeds())
    // 首屏该等的三样：门、房、门口花坛。Promise.all 里任何一个 reject 都算失败，
    // 但门和房子各自的 catch 已经把错误吞掉了（最差是退回兜底模型），所以这里
    // 实际只会在极端情况下 reject —— 外壳那边另外挂了超时兜底，不会卡死遮罩。
    this.coreReady = Promise.all([this.gateReady, this.housesReady, this.bedsReady, hamletReady]).then(
      ([gate,houses]) => {
        if (!this.disposed && !gate) throw new Error('花园拱门未完整加载')
        if (!this.disposed && (houses.length !== HOUSES.length || houses.some(h => !h.tris))) {
          throw new Error('住宅原模型未完整载入')
        }
      },
    )
    // 路灯排在花坛之后：两批模型各 1MB 出头，同时解会把首帧拖长
    this.lampsReady = this.bedsReady.then(() => this.flushLamps())
    // 书架和桌子（一共 2.7MB）**等房子完了再开下载**。
    // 它们只在屋里看得见，而屋子要通关 10 关才能进 —— 抢在首屏前面下载，
    // 抢的是房子的带宽，纯粹是让玩家多等。这里只是把「什么时候发请求」推后，
    // 解包完照样通知房间刷新，逻辑没变。
    const shelvesLoading = this.housesReady.then(() => loadShelves())
    this.shelvesReady = shelvesLoading.then((lib) => {
      this.shelfLib = lib
      this.rooms.forEach((r) => r.refreshShelf())
    })
    // 桌子（四款 GLB）同理，排在书架旁边
    const tablesLoading = this.housesReady.then(() => loadTables())
    this.tablesReady = tablesLoading.then((lib) => {
      this.tableLib = lib
      this.rooms.forEach((r) => r.refreshTable())
    })
    // 地块数量跟着 design.PLOTS 走，不写死 5 —— 以后改布局不用回来改这里。
    PLOTS.forEach((p) => this.buildPlot(p))
    this.beacon = this.buildBeacon()

    // 同步层到这儿全齐了（天地、路、栅栏、门、植被、地皮桩），一次扫完最保险。
    //
    // 为什么整棵 root 扫、而不是逐个 build 函数里补 yarnify：这些东西散在十几个
    // 函数里各造各的材质（长椅、招牌、盆栽、灌木、石阶、木牌坊、地皮桩……），
    // 逐个补必漏 —— 上一版就漏了整片灌木和花坛的土。扫一遍的成本是一次遍历，
    // 已经织过的材质带 MARK 会直接跳过。天空是 ShaderMaterial 且挂在 scene 上、
    // 玻璃和灯泡由 yarnifyAuto 自己的判据过滤，都不用在这里点名。
    yarnifyAuto(this.root, YARN_PROP)

    // 异步层（房子就位后才有）的花坛土、石缘、门口盆栽、后院灌木，是在上面
    // 这行跑完之后才挂上来的，所以等最后一批（路灯）落位再补扫一次。
    // 有 MARK 的不会重复织，重复调用只是又遍历一遍。
    this.lampsReady.then(() => yarnifyAuto(this.root, YARN_PROP))
  }

  /** 把玩家放到村道上：t=0 是南门，t=1 是北头 */
  lanePointAt(t: number): THREE.Vector3 {
    return this.laneCurve.getPointAt(Math.min(1, Math.max(0, t)))
  }

  /** 离给定点最近的村道中心点 —— 入户小路要连到路上 */
  // 全量扫 160 个采样点：只在建场景时每栋房调一次，不值得做空间索引。
  nearestLane(x: number, z: number): THREE.Vector3 {
    let best = this.laneSamples[0]!
    let bestD = Infinity
    for (const p of this.laneSamples) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2
      if (d < bestD) {
        bestD = d
        best = p
      }
    }
    return best
  }

  /* ------------------------------------------------------ 天空 */

  /**
   * 天空：一个背面渲染的大球，按顶点高度混三段颜色；再加一个叠加发光的太阳贴片。
   *
   * 不用 HDR 环境贴图：镇上没有反射材质（metalness 都压得很低），
   * 一张渐变就能顶事，还省几十 MB。球半径 420、相机远端 500：天空要大到
   * 看不见球面边界，又要给 400m 外的远山留出绘制余量；雾色 0xe4eedd
   * 也得贴近天空底部的暖白，远处林线才能融进天色里。
   */
  private buildSky(scene: THREE.Scene): void {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(420, 32, 20),
      new THREE.ShaderMaterial({
        uniforms: {
          cloudMap: { value: this.cloudMap },
          skyTime: this.breeze,
          nightMix: this.nightMix,
          weather: this.weather,
          woolMap: { value: wool.map },
          woolMean: { value: wool.mean },
          cloudWool: { value: woolEnabled ? .32 : 0 },
          /* 这三组数是**线性 HDR 辐亮度**，不是平时写的那种 sRGB 颜色。
             天空球是裸 ShaderMaterial，出片直接写 gl_FragColor，以前它把线性值
             当成屏幕色用，等于跳过了色调映射；现在它和其它材质一样要过
             post.ts 里的 ACES + sRGB，所以得反过来给「ACES 之后正好等于想要的色」
             那个输入值（用 .tmp/grade/solve-sky.mjs 数值反解出来的）。
             晴空目标 sRGB：天顶 (.32,.69,.83)，中线 (.56,.82,.90)，地平线保持暖白。 */
          topColor: { value: new THREE.Color().setRGB(0.0381, 0.3347, 0.6626, THREE.LinearSRGBColorSpace) },
          midColor: { value: new THREE.Color().setRGB(0.0837, 0.5954, 1.0849, THREE.LinearSRGBColorSpace) },
          bottomColor: { value: new THREE.Color().setRGB(2.543, 2.093, 1.242, THREE.LinearSRGBColorSpace) },
        },
        // GLSL 本体与「两段 smoothstep 为什么重叠」的说明都在 shaders/sky.glsl.ts
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    )
    scene.add(sky)

    const sunCanvas = document.createElement('canvas')
    sunCanvas.width = sunCanvas.height = 128
    const sctx = sunCanvas.getContext('2d')
    if (sctx) {
      const g = sctx.createRadialGradient(64, 64, 0, 64, 64, 64)
      g.addColorStop(0, 'rgba(255,252,230,1)')
      g.addColorStop(0.35, 'rgba(255,244,196,0.85)')
      g.addColorStop(0.62, 'rgba(255,235,170,0.22)')
      g.addColorStop(1, 'rgba(255,235,170,0)')
      sctx.fillStyle = g
      sctx.fillRect(0, 0, 128, 128)
    }
    const sunTex = new THREE.CanvasTexture(sunCanvas)
    sunTex.colorSpace = THREE.SRGBColorSpace
    // 太阳不是真光源（照亮场景的是渲染器里的方向光），只是一张加色精灵：
    // 放 170/210/-270 那么远、开 depthTest false，它就永远叠在天空上，不参与遮挡。
    const sunSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: sunTex,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    sunSprite.position.set(170, 210, -270)
    sunSprite.scale.setScalar(105)
    this.sunDisc = sunSprite
    scene.add(sunSprite)

    // 雾从 85m 起、380m 全遮蔽：85m 内是院子与近景，不需要雾；
    // 再远只剩林线轮廓，雾正好把它们压成一层青灰背景，接缝看不见。
    scene.fog = new THREE.Fog(0xd5e7f1, 46, 312)
  }

  /* ------------------------------------------------------ 地面与村道 */

  /**
   * 地面：镇外一张 2400m 的草绿底板，镇里一张带纹理的草地，再铺村道、路肩和门外土路。
   *
   * 四层高度只差几毫米（-0.08 / 0.002 / 0.012 / 0.024），靠 polygonOffset 加显式 y
   * 拉开顺序：完全共面会闪，拉太开又会看出台阶。村道压草地用 -1，
   * 正好是「看起来贴在一起、深度上又不会打架」的那一档。
   */
  private buildGround(): void {
    // 远景底板压到 -0.08：比院内草地低 8cm，站在墙边望出去时地平线略往下沉，
    // 远景才不会跟院子在同一张纸上。它不用纹理，靠雾和远山遮住大片纯色。
    const farMat = new THREE.MeshStandardMaterial({ color: 0x86a957, roughness: 1 })
    // 远景底板也要织，否则院墙外那一大片是唯一一块光板草地，站在墙边一眼看出边界。
    // 它铺到 2400m 见方，针脚早被防摩尔纹淡掉了，所以用地面那一档（疏的）就够
    yarnify(farMat, YARN_GROUND)
    this.root.add(flat(2400, 2400, farMat, 0, 0, -0.08))

    // 草地比院墙每边多 0.8m（总尺寸 +1.6），墙根外一圈不至于直接露出底板的色差；
    // tile 3.6 让一张 512 图覆盖 3.6m，约 7 像素/厘米，草丝凑近能看清。
    const grass = new THREE.MeshStandardMaterial({
      map: grassMap(),
      color: 0xffffff,
      roughness: 1,
      metalness: 0,
    })
    // 草地也当织物：17 针/米（一格约 6cm），比房子疏一档。
    // 地面是唯一一整块铺满屏幕的面，针脚跟房子一样密会在脚下糊成噪点；
    // 疏一点反而读得出「草地是另一种针法的毛线」。bump=0 省掉梯度那三次采样。
    weave(grass, 14, .68)
    this.root.add(
      flat(
        TOWN.outerX * 2 + 1.6,
        TOWN.halfZ - TOWN.north + 1.6,
        grass,
        0,
        (TOWN.halfZ + TOWN.north) / 2,
        0.002,
        3.6,
      ),
    )

    this.root.add(flat(25, 42, grass, 0, 39.8, .002, 3.6))
    // 村道：一条完整的带状路面，从南门通到北头
    const roadMat = new THREE.MeshStandardMaterial({
      map: stoneMap(),
      color: 0xd9cfba,
      roughness: 0.95,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
    // 石板路用和草地同一套参数：它俩是连成一片的地面，针脚密度必须一致，
    // 否则路边会出现一条「缝」—— 路是细针织、草地是粗针织，看着像两块布拼的
    yarnify(roadMat, YARN_GROUND)
    const road = new THREE.Mesh(ribbon(this.laneCurve, LANE_WIDTH, 120, 2.1), roadMat)
    road.position.y = 0.024
    road.receiveShadow = true
    this.root.add(road)

    // 路肩：路面两侧再铺一层淡土色，硬边就不会像一条贴纸切在草地上
    const shoulder = new THREE.Mesh(
      ribbon(this.laneCurve, LANE_WIDTH + 1.7, 120, 2.6),
      new THREE.MeshStandardMaterial({
        map: dirtMap(),
        transparent: true,
        opacity: 0.55,
        roughness: 1,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    )
    shoulder.position.y = 0.012
    shoulder.receiveShadow = true
    this.root.add(shoulder)

    // 南门外的土路：从院外一直铺到门口，跟院里的村道接上
    // 拆成变量只为织毛线：它跟村道是同一片地面，针脚必须共用同一套
    const dirtMat = new THREE.MeshStandardMaterial({ map: dirtMap(), color: 0xcbbfa6, roughness: 1 })
    yarnify(dirtMat, YARN_GROUND)
    this.root.add(flat(3.4, 15, dirtMat, 0, 36.6, .004, 1.6))
    for (const z of [31, 37]) this.root.add(flat(12, 2, dirtMat, 0, z, .009, 1.6))
    this.root.add(flat(4, 1.8, dirtMat, -2, 39, .009, 1.6))
    this.root.add(
      flat(
        3.4,
        13,
        dirtMat,
        0,
        TOWN.halfZ + 4.6,
        0.004,
        1.6,
      ),
    )
  }

  /* ------------------------------------------------------ 栅栏 */

  /**
   * 院墙：木栏杆 + 深色立柱，南面正中留 4.4m 给拱门。
   *
   * 门洞两侧的栏杆各缩进 2.2m（`hx - 2.2`），正好接上拱门模型；
   * 这里只负责长相 —— 围栏碰撞在 TownGame.addFenceObstacles 里按同一尺寸另建。
   * 改院墙尺寸时两处都得改，否则会出现「看着有墙、人却能穿过去」。
   */
  private buildFence(): void {
    const hx = TOWN.outerX
    const hz = TOWN.halfZ
    const north = TOWN.north
    const gap = GATE.halfWidth + .5
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xc09468, roughness: 0.95 })
    const darkMat = new THREE.MeshStandardMaterial({ color: 0xa87c52, roughness: 0.95 })

    const rail = (w: number, d: number, x: number, z: number, y: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), woodMat)
      m.position.set(x, y, z)
      m.castShadow = true
      this.root.add(m)
    }
    ;[0.38, 0.74].forEach((y) => {
      // 只做上下两道横杆，不做竖密条：村里没刷漆的矮栏杆就是这个密度，
      // 条子一多就成了公园围栏，挡住院子里花的视线。
      rail(hx * 2, .1, 0, north, y)
      for (const side of [-1, 1]) {
        rail(hx - gap, .1, side * (hx + gap) / 2, hz, y)
        rail(.1, hz - north, side * hx, (hz + north) / 2, y)
      }
    })

    const posts: [number, number, number][] = []
    // 立柱间距 2.6m：再远横杆会明显下垂，再密就看出是机器排的；
    // 南面 |x| ≤ 2.2 的柱子跳过 —— 那两根门柱由拱门模型自己带。
    const step = 2.6
    for (let v = -hx; v <= hx + 0.01; v += step) {
      posts.push([v, north, 0.98])
      if (Math.abs(v) > gap) posts.push([v, hz, 0.98])
    }
    const spans = Math.ceil((hz - north) / step)
    for (let i = 1; i < spans; i++) {
      const v = north + (hz - north) * i / spans
      posts.push([-hx, v, 0.98])
      posts.push([hx, v, 0.98])
    }
    // 门洞两侧的门柱交给拱门模型（见 buildGate），围栏只负责把缺口围住
    const geo = new THREE.BoxGeometry(0.19, 1, 0.19)
    geo.translate(0, 0.5, 0)
    const inst = new THREE.InstancedMesh(geo, darkMat, posts.length)
    inst.castShadow = true
    inst.receiveShadow = true
    const matrix = new THREE.Matrix4()
    posts.forEach(([x, z, hgt], i) => {
      matrix.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(1, hgt, 1))
      inst.setMatrixAt(i, matrix)
    })
    inst.instanceMatrix.needsUpdate = true
    this.root.add(inst)

    // 进门右手边的纺车 —— 广场拆了，它挪到门口当迎宾
    // 坐标必须和 scatter.ts 的 WHEEL、TownGame 里的纺车碰撞盒三处一致；
    // 0.95 缩放 + 手转 -0.35，是让它侧对来客，轮辐不糊成一团。
    const wheel = spinningWheel()
    wheel.position.set(5.0, 0, 15.0)
    wheel.scale.setScalar(0.95)
    wheel.rotation.y = -0.35
    this.root.add(wheel)
    this.solids.push(bounds(wheel))
  }

  /**
   * 南门：花园拱门 GLB。
   *
   * 门开在围栏南面的缺口正中，正面（花饰那面）朝 +Z，正对从门外走进来的玩家。
   * 模型是异步加载的，所以先用程序化木牌坊顶上，读成功再撤掉 ——
   * 无论模型能不能读出来，门口都不会空着（用户对「空」很敏感）。
   */
  private buildGate(): Promise<LoadedGate | null> {
    const fellBack = this.buildWoodGate()
    return loadGate().then((gate) => {
      if (this.disposed || !gate) return null
      this.root.remove(fellBack)
      gate.group.position.set(0, 0, TOWN.halfZ)
      this.root.add(gate.group)
      // 拱门是异步到的、也不播放生长动画，影子得单独点名重画
      this.markShadow()
      return gate
    })
  }

  /**
   * 程序化木牌坊 —— 花园拱门读不出来时的兜底。
   *
   * 不是备胎就可以糊弄：两根门柱 + 横梁 + 「毛线小镇」匾 + 小披檐，
   * 单独看也立得住。模型正常加载时它会被 remove 掉。
   */
  private buildWoodGate(): THREE.Group {
    const hz = TOWN.halfZ
    const g = new THREE.Group()

    const woodMat = new THREE.MeshStandardMaterial({ color: 0xc09468, roughness: 0.95 })
    const darkMat = new THREE.MeshStandardMaterial({ color: 0xa87c52, roughness: 0.95 })
    const sideMat = new THREE.MeshStandardMaterial({ color: 0xb98a5e, roughness: 0.94 })

    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.9, 0.3), darkMat)
      post.position.set(sx * 2.15, 1.45, hz)
      post.castShadow = true
      g.add(post)
    }

    const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.3, 0.36), woodMat)
    lintel.position.set(0, 2.9, hz)
    lintel.castShadow = true
    g.add(lintel)

    const sign = new THREE.Mesh(new THREE.BoxGeometry(2.86, 0.94, 0.12), [
      sideMat,
      sideMat,
      sideMat,
      sideMat,
      // BoxGeometry 的材质按 +X、-X、+Y、-Y、+Z、-Z 排；第五个才是朝南的正面，
      // 只给它贴字，其余五面用同一块木头色，省一张贴图也省得侧面露字。
      new THREE.MeshStandardMaterial({ map: signMap(), roughness: 0.92 }),
      sideMat,
    ])
    sign.position.set(0, 2.9, hz + 0.2)
    sign.castShadow = true
    g.add(sign)

    // 匾上的小披檐，让门从远处看有个顶
    const eave = new THREE.Mesh(new THREE.BoxGeometry(5.7, 0.16, 0.86), darkMat)
    eave.position.set(0, 3.44, hz + 0.08)
    eave.castShadow = true
    g.add(eave)
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.1, 0.16), woodMat)
    ridge.position.set(0, 3.56, hz + 0.44)
    g.add(ridge)

    this.root.add(g)
    return g
  }

  /**
   * 街道小物：路灯、长椅、信箱。
   *
   * 这些不是地块、不能建、也没有碰撞 —— 纯粹是让路「有人住」。
   * 六栋房子再密，一条街上光有房子和花坛还是像布景；
   * 隔几步来一盏灯、拐角放张长椅，走起来才像村里。
   *
   * v1.9 起这三盏灯不再是程序化拼的，改成排队等四个 GLB 模型
   * （`flushLamps`），跟玩家买的那四盏走同一套换款逻辑。
   */
  private addStreetProps(): void {
    // 三盏自带路灯分布在南 / 中 / 北三段，沿路大约等距；
    // 灯头（本地 +Z 扭 ±90°）朝村道探出，位置都落在路缘外的草地上，不占路面。
    const LAMPS_AT: [number, number, number][] = [
      [2.85, 5.6, -HALF_PI],
      [-2.95, -5.0, HALF_PI],
      [2.8, -13.0, -HALF_PI],
    ]
    LAMPS_AT.forEach(([x, z, rot], i) => {
      this.queueLamp(lampKey(i), x, z, rot)
    })

    const props: { id: 'bench' | 'mailbox'; x: number; z: number; rot: number; s?: number }[] = [
      // 长椅放北段拐角、信箱放南门口：都是人经过时会停一下的位置；
      // 信箱缩到 0.9，因为它是小件，原尺寸立在门口会挡住视线。
      { id: 'bench', x: -2.9, z: -15.4, rot: HALF_PI },
      { id: 'mailbox', x: 2.7, z: 17.0, rot: -HALF_PI, s: 0.9 },
    ]
    for (const p of props) {
      const g = createBuilding(p.id)
      g.position.set(p.x, 0, p.z)
      g.rotation.y = p.rot
      if (p.s) g.scale.setScalar(p.s)
      g.userData.streetProp=true
      this.root.add(g)
    }
  }

  /* ------------------------------------------------------ 六栋房子 */

  /**
   * 六栋房子：加载 GLB → 摆位 → 配入户路 / 台阶 / 花盆 / 后院，
   * 同时把室内房间建在同位置（默认隐藏，进屋时与外壳互换）。
   *
   * 所有依附房子的装饰都在这里派发，是因为它们要用模型量出来的
   * halfX / halfZ；将来换掉某栋房的 GLB，这些偏移会自动跟着走，
   * 不需要回来逐个改坐标。
   */
  private buildHouses(): Promise<LoadedHouse[]> {
    return loadHouses()
      .then((list) => {
        const firstProp=this.root.children.length
        for (const h of list) {
          // 房子本体只写房心坐标：朝向、贴地、居中都在 houses.ts 里归一化过了。
          h.group.position.x = h.def.x
          h.group.position.z = h.def.z
          this.root.add(h.group)
          this.addDoorPath(h)
          this.addDoorStep(h)
          this.addBackGarden(h)
          // 室内房间跟外壳同位置、同朝向，默认藏起来 ——
          // 进屋就是把外壳藏掉、把屋子亮出来（见 rooms.ts 顶部说明）
          this.rooms.set(
            h.def.id,
            buildRoom(h.def, h.halfX, this.interiors, h.group, {
              shelfLib: () => this.shelfLib,
              shelfStyle: () => this.shelfOverride?.[h.def.id] ?? SHELF_ORDER[0]!,
              tableLib: () => this.tableLib,
              tableStyle: () => this.tableOverride?.[h.def.id] ?? TABLE_ORDER[0]!,
            }),
          )
        }
        this.buildHouseBeds(list)
        // 以下三步都依赖「六栋房都在位」才能算：路尽头收尾、街边小物、
        // 沿路栅栏要按房子位置跳过门口，邻家房要 clone 已加载的模型。
        this.addEndPiece()
        this.addStreetProps()
        this.addRoadFences(list)
        this.addNeighbors(list)
        // 一次性登记街边摆件、斜栅栏、庭院植被、邻屋和门框。排除地面、发光标记和动态装饰。
        for(const obj of this.root.children.slice(firstProp)){
          if(obj.name.startsWith('entry-')){
            for(const m of obj.children){
              const b=bounds(m)
              if((b.h??0)>.16 && m.position.y<1.4)this.solids.push(b)
            }
          } else if(obj.name==='building-tree' || obj.name==='hazel' || obj.userData.streetProp){
            this.solids.push(footprint(obj))
          }
        }
        // 这六栋房连同小路、盆栽、后院、室内是一次性挂进来的，没有任何动画，
        // 阴影不会自己跟上 —— 必须在这一批结束时点名重画一次
        this.markShadow()
        return list
      })
      .catch((err: unknown) => {
        // 房子全军覆没也绝不 reject：返回空表，院子里还剩地面、植被和地块，
        // 玩法照样能推进；只是少了六栋房，比整局白屏强得多。
        console.warn('[houses] GLB 加载失败', err)
        return []
      })
  }

  /**
   * 门前小路：从门槛一直铺到村道，**只铺一条，不铺满**。
   *
   * v1.0 一开始是把墙根到路边整片都铺上石板，想着「不空」就好；
   * 结果六栋房前院一连，中间就成了一大块硬地 —— 一眼看过去还是广场。
   * 现在两边留草地，靠花坛、陶盆、矮栅栏把草填住，
   * 路上看过去是「一条路两边是院子」，而不是「一个广场中间有个花坛」。
   */
  private addDoorPath(h: LoadedHouse): void {
    const def = h.def
    const dx = Math.sin(def.rotY)
    const dz = Math.cos(def.rotY)
    const wall = new THREE.Vector3(def.x + dx * (h.halfX - 0.15), 0, def.z + dz * (h.halfX - 0.15))
    const near = this.nearestLane(wall.x, wall.z)
    const dir = new THREE.Vector3(wall.x - near.x, 0, wall.z - near.z)
    const len = dir.length()
    // 太短说明墙根已经贴着路缘（h6 这种大房子），再铺就是一块补丁，直接不铺。
    if (len < 0.5) return
    dir.normalize()

    // 往路面里压 0.7m：路是弯的，小路是直的，压得浅了弯道外侧会露草
    const reach = len - LANE_WIDTH / 2 + 0.7
    if (reach < 0.6) return
    // 宽度跟着房子走：门脸的宽度就是小路的宽度，再宽就像车道了
    const width = Math.min(2.8, h.halfZ * 2 + 0.2)
    const mid = wall.clone().addScaledVector(dir, -reach / 2)

    // 用石板而不是土：土色一整块从上帝视角看就是「一块裸地」，
    // 跟村道同一种石头，才读得出是「通向那扇门的小路」
    const mat = new THREE.MeshStandardMaterial({
      map: stoneMap(),
      color: 0xcdc3ad,
      roughness: 0.95,
    })
    // 跟村道同一块石头，就得同一套针脚（17 针/米）。
    // 这里踩过一个坑：整棵 root 自动补织用的是道具档（34 针/米），
    // 而地面在视线里几乎是掠射角 —— 屏幕上一个像素跨过的世界距离是立面的十几倍，
    // 针脚加密一倍就正好撞上防摩尔纹的淡出门限（fwidth×scale > 0.40），
    // 一两米外整条小路被淡成纯色块，看着就像根本没织。所以必须在这里显式指定地面档，
    // 显式织过的材质带 MARK，后面自动补织会跳过，不会被改回道具档。
    yarnify(mat, YARN_GROUND)
    const geo = new THREE.PlaneGeometry(width, reach)
    geo.rotateX(-Math.PI / 2)
    // 贴图按 2.1m 一格重排 UV：PlaneGeometry 默认把整张石板图铺满整条小路，
    // 路越长石板被拉得越长（4m 长的路变成 0.7m 一块的条石），跟村道上
    // 0.35m 的石板并排看就是两套石头。2.1 是村道 ribbon() 的 tile 口径。
    const uv = geo.attributes.uv as THREE.BufferAttribute
    const tu = width / 2.1
    const tv = reach / 2.1
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * tu, uv.getY(i) * tv)
    uv.needsUpdate = true
    const path = new THREE.Mesh(geo, mat)
    path.position.set(mid.x, 0.019, mid.z)
    path.rotation.y = Math.atan2(dir.x, dir.z)
    path.receiveShadow = true
    this.root.add(path)
  }

  /**
   * 把落在室内的装饰点推到屋外。
   *
   * 室内房间固定 5.2 × 4.4，有几栋房的外壳比它小 ——
   * 墙根那几盆花、房后那两丛灌木原本是贴着**外壳**墙根摆的，
   * 一进屋就发现它们从墙里长出到屋里来了（h6 紫顶小屋最明显）。
   *
   * 与其一棵一棵微调坐标，不如统一做一次推离：
   * 点落在房间盒子里，就沿最近的一边顶出去。
   */
  private clearRoom(h: LoadedHouse, x: number, z: number): [number, number] {
    const def = h.def
    const cos = Math.cos(def.rotY)
    const sin = Math.sin(def.rotY)
    const offZ = h.halfX - ROOM.d / 2
    const cx = def.x + offZ * sin
    const cz = def.z + offZ * cos

    const dx = x - cx
    const dz = z - cz
    let lx = dx * cos - dz * sin
    let lz = dx * sin + dz * cos

    // 房间盒子位于房子前半部（从墙根往里 ROOM.d），这里先把点换算到房子的本地坐标系。
    const hw = ROOM.w / 2 + ROOM.wall + 0.45
    const hd = ROOM.d / 2 + ROOM.wall + 0.45
    // 落在盒外原样返回；在盒里就沿较近的一条边顶出去 —— 走最短距离，装饰不会突然跳远。
    if (Math.abs(lx) >= hw || Math.abs(lz) >= hd) return [x, z]

    if (hw - Math.abs(lx) < hd - Math.abs(lz)) {
      lx = (lx < 0 ? -1 : 1) * hw
    } else {
      lz = (lz < 0 ? -1 : 1) * hd
    }
    return [cx + lx * cos + lz * sin, cz - lx * sin + lz * cos]
  }

  /**
   * 门口的花盆。
   *
   * 参考图里每家门口都蹲着几个陶盆 —— 这东西小得几乎看不见，
   * 但少了它，房子就像是从地里长出来的一块方块，
   * 而不是「有人住、有人天天浇水」的家。
   */
  private addPots(h: LoadedHouse): void {
    const def = h.def
    const dx = Math.sin(def.rotY)
    const dz = Math.cos(def.rotY)
    const px = -dz
    const pz = dx
    const potMat = new THREE.MeshStandardMaterial({ color: 0xb5714e, roughness: 0.9 })
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x6d9a4e, roughness: 1 })
    const bloomMat = new THREE.MeshStandardMaterial({ color: 0xe89bb4, roughness: 0.85 })
    const potGeo = new THREE.CylinderGeometry(0.19, 0.14, 0.34, 10)
    const leafGeo = new THREE.IcosahedronGeometry(0.26, 0)
    const bloomGeo = new THREE.SphereGeometry(0.075, 6, 4)

    // 三只盆的配置是「沿门脸偏移 / 离墙距离 / 缩放」：右一、左一、再往外一只小的，
    // 门口才像天天有人进出；等高摆一排就成了样板房。
    const spots: [number, number, number][] = [
      [1.15, 0.4, 1.0],
      [-1.25, 0.45, 0.9],
      [1.75, 0.85, 0.8],
    ]
    for (const [along, out, s] of spots) {
      const g = new THREE.Group()
      const pot = new THREE.Mesh(potGeo, potMat)
      pot.position.y = 0.17
      const leaf = new THREE.Mesh(leafGeo, leafMat)
      leaf.position.y = 0.47
      leaf.scale.set(1, 0.78, 1)
      g.add(pot, leaf)
      for (let i = 0; i < 3; i++) {
        const b = new THREE.Mesh(bloomGeo, bloomMat)
        const a = i * 2.1
        b.position.set(Math.cos(a) * 0.13, 0.55, Math.sin(a) * 0.13)
        g.add(b)
      }
      g.scale.setScalar(s)
      const [gx, gz] = this.clearRoom(
        h,
        def.x + dx * (h.halfX + out) + px * along,
        def.z + dz * (h.halfX + out) + pz * along,
      )
      g.position.set(gx, 0, gz)
      g.userData.streetProp=true
      g.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true
      })
      this.root.add(g)
    }
  }

  /**
   * 房子背后和侧面的绿化。
   *
   * 一条街上六栋房子，同侧两栋之间必然留下 5m 左右的空档 ——
   * 光靠花坛填不满，从路上斜看过去就是一片空草地。
   * 在这里种几棵树和灌木，视线一挡，空档就变成了「后院」。
   */
  private addBackGarden(h: LoadedHouse): void {
    const def = h.def
    const dx = Math.sin(def.rotY)
    const dz = Math.cos(def.rotY)
    const px = -dz
    const pz = dx

    // 门朝 +dir，房子背后是 -dir：树要种在背后偏侧，正好落进同侧两栋之间的空档
    // 四个参数是「沿门脸偏移 / 离墙距离 / 缩放」；back 越大越靠外，树冠从房缝里探出来。
    const specs: [number, number, number][] = [
      [3.4, 1.2, 0.95],
      [-3.4, 1.6, 0.88],
      [4.9, 2.1, 0.7],
      [-5.1, 2.3, 0.6],
    ]
    for (const [along, back, s] of specs) {
      // 云顶阁前的西侧支路穿过这两处后院，交叉口两侧都不种树。
      if ((def.id === 'h3' && along < 0) || (def.id === 'h5' && along > 0)) continue
      const t = gardenTree(def.z + along)
      t.scale.setScalar(s)
      const [tx, tz] = this.clearRoom(
        h,
        def.x - dx * (h.halfX + back) + px * along,
        def.z - dz * (h.halfX + back) + pz * along,
      )
      t.position.set(tx, 0, tz)
      t.rotation.y = along * 0.8
      this.root.add(t)
    }

    // 墙根两丛灌木，把房子和地面的接缝压住
    for (const [along, s] of [
      [2.7, 0.5],
      [-2.9, 0.42],
    ] as [number, number][]) {
      const b = gardenTree(along, true)
      const [bx, bz] = this.clearRoom(
        h,
        def.x - dx * (h.halfX + 0.5) + px * along,
        def.z - dz * (h.halfX + 0.5) + pz * along,
      )
      b.position.set(bx, 0, bz)
      b.scale.set(s * 1.2, s * 0.88, s * 1.2)
      b.castShadow = true
      this.root.add(b)
    }
  }

  /**
   * 路边的白色矮栅栏。
   *
   * 参考图里最抓眼的就是这个：房子前面一排没刷漆的白栏杆，
   * 把「路边」和「院子里」分开。没有它，路就是一块石板贴在草地上，
   * 两边的空地也各自散着。种一段跳一段，比全程拉满更像村里。
   */
  private addRoadFences(list: LoadedHouse[]): void {
    const postMat = new THREE.MeshStandardMaterial({ color: 0xfdfaf2, roughness: 0.85 })
    const railMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 })
    // 白栅栏是画面里最亮的一排东西，之前完全平滑，在一堆毛线里像塑料条。
    // 白色最能显针脚（明暗差全落在纯色上），所以对比度压到 0.30 就够。
    yarnify(postMat, YARN_FENCE)
    yarnify(railMat, YARN_FENCE)
    const postGeo = new THREE.BoxGeometry(0.09, 0.72, 0.09)
    postGeo.translate(0, 0.36, 0)

    // idx 是全局段计数：每 3 段跳 1 段，栅栏断断续续才像村里人手钉的；
    // 沿路 t 从 0.05 到 0.95、步长 0.062，两侧同时排，段距约 2.1m。
    let idx = 0
    for (const side of [1, -1]) {
      for (let t = 0.05; t < 0.95; t += 0.062) {
        idx++
        if (idx % 3 === 0) continue

        const p = this.laneCurve.getPointAt(t)
        const q = this.laneCurve.getPointAt(Math.min(1, t + 0.02))
        const tx = q.x - p.x
        const tz = q.z - p.z
        const len = Math.hypot(tx, tz) || 1
        const nx = tz / len
        const nz = -tx / len
        const off = LANE_WIDTH / 2 + 0.95
        const cx = p.x + nx * off * side
        const cz = p.z + nz * off * side

        // 房子门口不放栅栏 —— 那儿得留出入口
        const atDoor = list.some(
          (h) =>
            Math.abs(cz - h.def.z) < h.halfZ + 1.7 &&
            Math.sign(cx) === Math.sign(h.def.x),
        )
        if (atDoor || Math.abs(cz - (cx < 0 ? -2.1 : 3.6)) < 2.4) continue

        const g = new THREE.Group()
        const rot = Math.atan2(tx, tz)
        g.position.set(cx, 0, cz)
        g.rotation.y = rot

        g.userData.streetProp=true
        const seg = 2.1
        for (const px of [-seg / 2, 0, seg / 2]) {
          const post = new THREE.Mesh(postGeo, postMat)
          post.position.set(px, 0, 0)
          post.castShadow = true
          g.add(post)
        }
        for (const y of [0.24, 0.52]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(seg, 0.055, 0.035), railMat)
          rail.position.set(0, y, 0)
          rail.castShadow = true
          g.add(rail)
        }
        this.root.add(g)
      }
    }
  }

  /** 路尽头的收尾：两棵大树 + 一圈矮花，告诉玩家「到头了」 */
  // 两棵树分在路两侧、缩放差 1/4（1.2 / 0.92），挡住视线但不封死路；
  // 花坛放在两树之间偏北 1m，正好读成「路的终点」。
  private addEndPiece(): void {
    const end = this.laneCurve.getPointAt(1)
    const tree = createBuilding('tree')
    tree.scale.setScalar(1.2)
    // 左树再向外让开，避免树冠压进北端弯道的路肩；仍与右树构成两侧收尾。
    tree.position.set(end.x - 4.6, 0, end.z - 0.2)
    tree.userData.streetProp=true
    this.root.add(tree)
    const tree2 = gardenTree(1)
    tree2.scale.setScalar(0.92)
    tree2.position.set(end.x + 3.2, 0, end.z + 0.6)
    this.root.add(tree2)
    // 路尽头单独一个 key：它不在 ROAD_BEDS 里，用序号会跟那几处撞
    this.queueBedRound('road-end', end.x + 0.1, end.z - 1.0, 0.9)
  }

  /** 门口一块石台阶，把房子和入户小路接上 */
  // 1.7 × 0.7 的薄板比门略宽，进出时脚不会踩在草上；
  // 厚 0.1、抬高到 0.05，等于半埋进草里，正面看只有 5cm 的台沿。
  private addDoorStep(h: LoadedHouse): void {
    const def = h.def
    const dx = Math.sin(def.rotY)
    const dz = Math.cos(def.rotY)
    const mat = new THREE.MeshStandardMaterial({ map: stoneMap(), roughness: 0.95 })
    // 台阶是入户小路的一部分，同一套石头同一套针脚，别让它成了路中间那块光板
    yarnify(mat, YARN_GROUND)
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.1, 0.7), mat)
    step.position.set(
      def.x + dx * (h.halfX + 0.3),
      0.05,
      def.z + dz * (h.halfX + 0.3),
    )
    step.rotation.y = def.rotY
    step.receiveShadow = true
    this.root.add(step)
  }

  /** 镇外远处的两栋邻家：用已经加载好的模型 clone，共享几何体，几乎不花性能 */
  // 挑第 2、4 栋（i * 2 + 1）当邻家，造型跟院内六栋不撞脸；
  // clone(true) 共享几何体与材质，只多两个 draw call；y = -0.075 是镇外地面的高度。
  // 朝向统一用 atan2(-x, -z) 扭向院子，隔着矮栅栏看出去能看见它们的正面。
  private addNeighbors(list: LoadedHouse[]): void {
    const stone = new THREE.MeshStandardMaterial({map:stoneMap(),roughness:.96})
    for (const side of [-1,1]) {
      this.root.add(flat(1.65,34,stone,side*11.9,-4,.013))
      this.root.add(flat(11.9,1.6,stone,side*5.95,side<0?-2.1:3.6,.015))
    }
    this.root.add(flat(25.4,1.75,stone,0,-21,.016),flat(1.7,5,stone,0,-18.5,.014))
    const workshops = workshopSites.map(({name,x,z},i) => {
      return {...list[i]!.def,id:`shop${i}`,name,x,z:z-1.62,
        rotY:-Math.sign(x)*Math.PI/2,hx:2.25,hz:2.5,unlock:0}
    })
    for (const def of [...DISTRICT,...workshops]) {
      const {x,z,id,hx,hz} = def
      const shop = workshops.indexOf(def)
      if (id === 'n1' || id === 'n2') {
        const src = list[id==='n1'?1:3]!
        const clone = src.group.clone(true)
        clone.scale.multiplyScalar(hx / Math.max(src.halfX,src.halfZ))
        clone.position.set(x,0,z)
        clone.rotation.y += def.rotY-src.def.rotY
        clone.userData.streetProp=true
        this.root.add(clone)
      }
      const room = buildRoom(def,def.rotY===0?hz:hx,this.interiors,this.root,{
        shelfLib:()=>this.shelfLib, shelfStyle:()=>this.shelfOverride?.[id] ?? SHELF_ORDER[0]!,
        tableLib:()=>this.tableLib, tableStyle:()=>this.tableOverride?.[id] ?? TABLE_ORDER[0]!,
      })
      this.rooms.set(id,room)
      markEntry(this.root,room,shop)
      const door = room.door
      if (shop >= 0) this.root.add(flat(2.8,1.35,stone,Math.sign(x)*4.6,z,.018))
      else if (def.rotY) this.root.add(flat(Math.abs(door.x)-11.9,1.4,stone,(door.x+Math.sign(x)*11.9)/2,z,.018))
      else this.root.add(flat(1.45,2,stone,x,door.z+1,.018))
    }
  }

  /* ------------------------------------------------------ 花坛 */

  /**
   * 花坛：**全部换成四个 GLB 模型**（`src/assets/flowers/`），不再程序化拼花。
   *
   * 位置照旧：路边 6 个圆坛先定，房子门口 11 处等模型量完尺寸再算。
   * 但花坛本身要等 GLB 加载完才能摆，而且「相邻不重样」得看全局，
   * 所以这里只排队（`bedQueue`），房子都到位后一次性 `layoutBeds()`：
   *   1. 按 z 从南到北排，四款轮流分配；撞上 4.2m 内的邻居就换下一款，
   *      保证挨着的两处永远不是同一种花；
   *   2. 位置的长边够长（2m 出头）就并排摆两个同款，短的只摆一个；
   *      两个都会做 ±5% 的大小差和 ±5° 的转角，不然一眼看出是复制的；
   *   3. 顺手把碰撞盒记进 `bedBoxes` —— 花坛有 0.7m 高，能穿过去太出戏。
   */
  /**
   * 一处装饰（花坛 / 路灯）在场景里的运行时状态。
   *
   * 玩家站在跟前按 E 要能换款，所以每处都得有个稳定 id 和一份
   * 「重画我自己」的能力 —— 场景自带的 20 处和玩家买的 10 处走同一张表，
   * 检测时不用分两套逻辑。
   */
  readonly decorNodes = new Map<string, DecorNode>()

  /** 排队中的一处花坛。`id` 是存档 key，跨启动不变 */
  private bedQueue: QueuedBed[] = []
  /** 一处花坛一个容器，换款时整组清掉重摆 */
  private bedHolders = new Map<string, THREE.Group>()
  private flowerLib: Map<FlowerStyle, FlowerModel> | null = null
  /** 存档里指定的款式（优先于现算）。null = 完全按算法分 */
  private bedOverride: Record<string, FlowerStyle> | null = null
  /** 每条花坛一个碰撞盒，换款时改字段（TownGame 里 push 的是同一个对象） */
  private bedBoxById = new Map<string, BedBox>()
  /** 所有花坛的碰撞盒（世界坐标），TownGame 建完房子后并进障碍表 */
  readonly bedBoxes: BedBox[] = []
  /**
   * 现算出来的默认款式。
   *
   * 新档没有存档记录，只能按算法先摆一版；摆完把这份结果交出去，
   * store 收进 `beds` 落盘。之后一切以存档为准 —— 否则玩家换过款，
   * 一刷新又被算法覆盖回去。
   */
  readonly defaultBedStyles: Record<string, FlowerStyle> = {}

  /* ------------------------------------------------------ 路灯 */

  /** 街边那几盏自带的路灯（位置在 `addStreetProps` 里，按 key 排队） */
  private lampQueue: QueuedLamp[] = []
  private lampHolders = new Map<string, THREE.Group>()
  private lampLib: Map<LampStyle, LampModel> | null = null
  private lampOverride: Record<string, LampStyle> | null = null
  private lampBoxById = new Map<string, BedBox>()
  readonly lampBoxes: BedBox[] = []
  readonly defaultLampStyles: Record<string, LampStyle> = {}
  /** 路灯模型到齐（花坛那套之后） */
  readonly lampsReady: Promise<void>

  /* ------------------------------------------------------ 书架 */

  private shelfLib: Map<ShelfStyle, ShelfModel> | null = null
  /** 存档里每间屋用的是哪一款书架（房间建出来之前可能先到，所以单独存一份） */
  private shelfOverride: Record<string, ShelfStyle> | null = null
  /** 书架模型到齐（排在最后，屋里的事晚一步没人看得见） */
  readonly shelvesReady: Promise<void>

  /* ------------------------------------------------------ 桌子 */

  private tableLib: Map<TableStyle, TableModel> | null = null
  /** 存档里每间屋用的是哪一款桌子 */
  private tableOverride: Record<string, TableStyle> | null = null
  /** 桌子模型到齐（比书架还晚一步） */
  readonly tablesReady: Promise<void>

  /** 还没种东西的土：湿一点、深一点，跟花坛里的土分得开 */
  private readonly rawSoilMat = new THREE.MeshStandardMaterial({ color: 0x6b543f, roughness: 1 })
  private readonly curbMat = new THREE.MeshStandardMaterial({ color: 0xbdb4a2, roughness: 0.95 })

  /**
   * 排一个花坛位。
   *
   * `span` / `depth` 是**本地**尺寸（跟 `BoxGeometry(span, h, depth)` 一致），
   * 世界方向由 `rot` 决定：本地 X → 世界 (cos rot, -sin rot)。
   */
  private queueBedRect(
    id: string,
    cx: number,
    cz: number,
    span: number,
    depth: number,
    rot: number,
  ): void {
    const bed: QueuedBed = { id, x: cx, z: cz, span, depth, rot }
    this.bedQueue.push(bed)
  }

  /** 路边零散的圆花坛：直径当 span */
  private queueBedRound(id: string, cx: number, cz: number, r: number): void {
    this.queueBedRect(id, cx, cz, r * 2, r * 2, 0)
  }

  /** 路边零散的圆花坛（不依赖房子，先排） */
  // key 统一走 bedKey('road', '', 序号)，跟存档、decorNodes 用的是同一个 id。
  private buildRoadBeds(): void {
    ROAD_BEDS.forEach((rb, i) => {
      this.queueBedRound(bedKey('road', '', i), rb.x, rb.z, rb.r)
    })
  }

  /** 房子门口的花坛：按「墙根往外的距离」摆，所以必须等模型量完尺寸 */
  private buildHouseBeds(list: LoadedHouse[]): void {
    // seen 记每栋房已经排到第几处，key 才能稳定成 bed-h1-0 / bed-h1-1。
    // 不拿 BEDS 的全局下标当 key：以后在中间插一处，所有存档都会错位到别人家。
    const seen: Record<string, number> = {}
    for (const bed of BEDS) {
      const h = list.find((x) => x.def.id === bed.house)
      if (!h) continue
      const def = h.def
      const dx = Math.sin(def.rotY)
      const dz = Math.cos(def.rotY)
      const px = -dz
      const pz = dx
      const [cx, cz] = this.clearRoom(
        h,
        def.x + dx * (h.halfX + bed.out + bed.d / 2) + px * bed.along,
        def.z + dz * (h.halfX + bed.out + bed.d / 2) + pz * bed.along,
      )
      // 注意：`d` 是本地 X（沿街方向）、`w` 是本地 Z（进深）——
      // 跟 BedSpec 注释里写的正好相反，但摆出来的位置是对的，别顺手"修正"
      const n = seen[bed.house] ?? 0
      seen[bed.house] = n + 1
      this.queueBedRect(bedKey('house', bed.house, n), cx, cz, bed.d, bed.w, def.rotY)
    }
  }

  /** 花坛模型到齐后统一摆：分配款式 → 逐个 clone → 记碰撞盒 */
  private flushBeds(): Promise<void> {
    // 加载失败不 reject：这些位置先空着（门口和路边暂不长花），
    // 不影响房子、通行和后续建造；模型到了还能补种。
    return loadFlowers()
      .then((lib) => {
        this.flowerLib = lib
        this.layoutBeds()
        // 可购买的花坛位如果先于模型被种下，这里补一遍
        this.decorSpots.forEach((v) => {
          if (v.kind === 'flower' && v.built.children.length === 0) this.placeFlowerPiece(v)
        })
      })
      .catch((err: unknown) => {
        console.warn('[flowers] 花坛模型加载失败，这一批位置先空着', err)
      })
  }

  /**
   * 注入存档里的款式。可以晚于 `flushBeds` 调用 —— 迟到的覆盖会当场应用，
   * 不会等到下次进游戏。
   */
  setBedStyles(map: Record<string, FlowerStyle>): void {
    this.bedOverride = { ...map }
    if (!this.flowerLib) return
    for (const bed of this.bedQueue) {
      const want = this.bedOverride[bed.id]
      const node = this.decorNodes.get(bed.id)
      if (want && node && node.style !== want) this.paintBed(bed, want)
    }
  }

  /** 注入街边那几盏路灯的款式。跟花坛一样，迟到的覆盖当场应用 */
  setLampStyles(map: Record<string, LampStyle>): void {
    this.lampOverride = { ...map }
    if (!this.lampLib) return
    for (const lamp of this.lampQueue) {
      const want = this.lampOverride[lamp.id]
      const node = this.decorNodes.get(lamp.id)
      if (want && node && node.style !== want) this.paintLamp(lamp, want)
    }
  }

  /**
   * 屋里书架换成存档里那一款。
   *
   * 跟花坛 / 路灯不一样：书架不是街上「一处一个节点」，而是每间屋的家具位，
   * 所以直接让房间自己重摆，不经过 `decorNodes`。
   * 只重摆款式真的变了的那几间 —— 六间全重摆会让六面墙一起闪。
   */
  setShelfStyles(map: Record<string, ShelfStyle>): void {
    const prev = this.shelfOverride
    this.shelfOverride = { ...map }
    let changed = false
    for (const [id, room] of this.rooms) {
      if (prev && prev[id] === map[id]) continue
      if (room.furni.get('wall') === 'shelf') {
        room.refreshShelf()
        changed = true
      }
    }
    // 书架是整件换掉的，没有生长动画，换完影子要跟着换
    if (changed) this.markShadow()
  }

  /**
   * 屋里桌子换成存档里那一款。
   *
   * 跟 `setShelfStyles` 一模一样的路，只是换了个位子和款式表 ——
   * 只重摆款式真变了的那几间，六间全重摆会让六张桌子一起闪。
   */
  setTableStyles(map: Record<string, TableStyle>): void {
    const prev = this.tableOverride
    this.tableOverride = { ...map }
    let changed = false
    for (const [id, room] of this.rooms) {
      if (prev && prev[id] === map[id]) continue
      if (room.furni.get('main') === 'table') {
        room.refreshTable()
        changed = true
      }
    }
    if (changed) this.markShadow()
  }

  /**
   * 换一处的款式。玩家在面板上点了另一款之后由 TownGame 调。
   *
   * 花坛和路灯都从这里进 —— 节点自己知道该调 `paintBed` 还是 `paintLamp`。
   */
  setNodeStyle(id: string, style: DecorStyle): boolean {
    const node = this.decorNodes.get(id)
    if (!node) return false
    if (node.style === style) return true
    node.setStyle(style)
    return true
  }

  /**
   * 四款轮流 + 就近避让。
   *
   * 单纯按序轮转还不够：路边圆坛和门口花坛的 z 会交错，
   * 轮转排下来经常出现「斜对面两处同款」。所以每排一个都回头看一眼
   * 4.2m 内的邻居，撞了就顺延到下一款。四款里必有一款是空出来的。
   */
  private assignBedStyles(): Record<string, FlowerStyle> {
    return assignSpread(this.bedQueue, FLOWER_ORDER, FLOWER_SPREAD)
  }

  private layoutBeds(): void {
    if (!this.flowerLib) return
    // 先算一版默认分配并记进 defaultBedStyles（新档要拿它落盘），
    // 再逐处摆：存档里指定过就用存档的，否则用刚算的。
    // 顺序不能反 —— 先摆后算的话，落盘的默认值会变成「已经覆盖过的结果」。
    const auto = this.assignBedStyles()
    for (const bed of this.bedQueue) {
      const fallback = auto[bed.id] ?? FLOWER_ORDER[0]!
      this.defaultBedStyles[bed.id] = fallback
      this.paintBed(bed, this.bedOverride?.[bed.id] ?? fallback)
    }
  }

  /* ------------------------------------------------------ 路灯 */

  /** 把一盏灯排进队列。`rot` 的约定跟花坛一样：本地 +Z 朝村道 */
  private queueLamp(id: string, x: number, z: number, rot: number): void {
    this.lampQueue.push({ id, x, z, rot })
  }

  /** 路灯模型到齐后统一摆：分配款式 → 逐个 clone → 记碰撞盒 */
  private flushLamps(): Promise<void> {
    return loadLamps()
      .then((lib) => {
        this.lampLib = lib
        this.layoutLamps()
        /*
         * 玩家存档里的灯是**开局就摆**的（store 一进来就 syncDecor），
         * 那时模型还没下完，只能先用程序化的老灯顶着。模型到了必须整组重摆 ——
         * 不能只补「空的」，老灯已经把 built 塞满了，按空判断会永远留着兜底款。
         */
        this.decorSpots.forEach((v) => {
          if (v.kind === 'lamp') this.placeLampPiece(v, (v.style as LampStyle | null) ?? undefined)
        })
      })
      .catch((err: unknown) => {
        console.warn('[lamps] 路灯模型加载失败，这几处先用程序化的老灯顶着', err)
        // 模型挂了也得有灯 —— 老的程序化路灯留着当兜底，
        // 不然「花钱买了路灯结果不亮」比样式不对更难受
        this.decorSpots.forEach((v) => {
          if (v.kind === 'lamp' && v.built.children.length === 0) {
            this.placeLegacyLamp(v, (v.style as LampStyle | null) ?? LAMP_ORDER[0]!)
          }
        })
      })
  }

  private layoutLamps(): void {
    if (!this.lampLib) return
    // 跟 layoutBeds 同一套路：先算出默认款写进 defaultLampStyles，再让存档覆盖。
    // 路灯的 SPREAD 是 7.5m（花坛 4.2m）：灯比花坛大得多，站远了才看得出重样。
    const auto = assignSpread(this.lampQueue, LAMP_ORDER, LAMP_SPREAD)
    for (const lamp of this.lampQueue) {
      const fallback = auto[lamp.id] ?? LAMP_ORDER[0]!
      this.defaultLampStyles[lamp.id] = fallback
      this.paintLamp(lamp, this.lampOverride?.[lamp.id] ?? fallback)
    }
  }

  /**
   * 把一盏灯（重新）摆出来。
   *
   * 灯比花坛简单：没有「长位置并排两个」这回事，一处就一盏。
   * 但要挂两样东西 —— 灯头的点光源和地上那圈暖光，否则远处看就是根柱子。
   */
  private paintLamp(lamp: QueuedLamp, style: LampStyle): void {
    const lib = this.lampLib
    if (!lib) return
    const inst = instantiateLamp(lib, style)
    if (!inst) return

    let holder = this.lampHolders.get(lamp.id)
    if (!holder) {
      holder = new THREE.Group()
      holder.position.set(lamp.x, 0, lamp.z)
      holder.rotation.y = lamp.rot
      this.root.add(holder)
      this.lampHolders.set(lamp.id, holder)
    }
    holder.clear()

    const piece = inst.group
    piece.position.y = 0.02
    // 固定整数微抖：同一款在两处不会像复制品，但每次进游戏长得一样
    const seed = bedIndexSeed(lamp.id)
    piece.rotation.y = ((seed % 7) - 3) * 0.02
    // 起始 y 压到 0.02（几乎贴地）再交给 growing 拉高：播放的就是「从地里冒出来」那一下。
    piece.scale.set(1, 0.02, 1)
    holder.add(piece)
    this.growing.push({ obj: piece, t: 0 })
    holder.add(this.makeLampRig(inst))

    let node = this.decorNodes.get(lamp.id)
    if (!node) {
      node = {
        id: lamp.id,
        kind: 'lamp',
        x: lamp.x,
        z: lamp.z,
        style,
        setStyle: (s) => this.paintLamp(lamp, s as LampStyle),
      }
      this.decorNodes.set(lamp.id, node)
    }
    node.style = style

    this.writeLampBox(lamp, inst)
    Object.assign(this.lampBoxById.get(lamp.id)!,footprint(piece,true))
  }

  /**
   * 灯 + 地上那圈光。
   *
   * 单独拿出来是因为它跟款式走：弯臂灯的灯头偏在杆子侧面，
   * 光得挂在 `inst.head` 上，挂到杆顶就成「灯在顶上、光圈在脚边」。
   */
  private makeLampRig(inst: LampModel): THREE.Group {
    const rig = new THREE.Group()
    // 强度 5.5、半径 7m、衰减 1.8：只照亮灯脚一小圈，远处交给太阳；
    // 参数再大，几盏灯一起开就会把整条街照成夜景，跟白天对不上。
    const light = new THREE.PointLight(0xffcf94, 5.5, 7, 1.8)
    light.position.copy(inst.head)
    rig.add(light)

    /*
     * 地上那圈暖光 —— 这盏灯「有没有用」全看这一圈。
     * 白天太阳那么亮，光靠点光源照地面根本看不出变化，所以另外铺两层面片：
     * 大的一圈铺开范围、小的一圈把灯脚烧亮。
     * toneMapped 关掉，不然 ACES 会把这点暖色压回灰白。
     */
    const halo = (r: number, color: number, opacity: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(
        new THREE.CircleGeometry(r, 28),
        new THREE.MeshBasicMaterial({
          map: glowTexture(),
          color,
          transparent: true,
          opacity,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
          polygonOffset: true,
          polygonOffsetFactor: -6,
          polygonOffsetUnits: -6,
        }),
      )
      mesh.geometry.rotateX(-Math.PI / 2)
      mesh.position.y = 0.035
      mesh.renderOrder = 2
      return mesh
    }
    rig.add(halo(2.5, 0xffc074, 0.6), halo(1.1, 0xffe2b4, 0.4))
    return rig
  }

  /**
   * 一盏灯一个碰撞盒。
   *
   * 只认**底座**：弯臂灯的灯头伸在半空，按整体包围盒挡人的话
   * 会在离灯杆 0.4m 的地方撞上看不见的墙。
   */
  private writeLampBox(lamp: QueuedLamp, inst: LampModel): void {
    // 把底座矩形转到世界轴：|cos|·hw + |sin|·hd 就是旋转后在 X 上的半宽，Z 同理。
    // 碰撞表只认 AABB，这一步是把 OBB 包成最小 AABB 的标准做法。
    const cos = Math.abs(Math.cos(lamp.rot))
    const sin = Math.abs(Math.sin(lamp.rot))
    const hw = cos * inst.baseHalfX + sin * inst.baseHalfZ
    const hd = sin * inst.baseHalfX + cos * inst.baseHalfZ
    let box = this.lampBoxById.get(lamp.id)
    if (!box) {
      box = {
        minX: lamp.x - hw,
        maxX: lamp.x + hw,
        minZ: lamp.z - hd,
        maxZ: lamp.z + hd,
        h: 0.6,
      }
      this.lampBoxById.set(lamp.id, box)
      this.lampBoxes.push(box)
      return
    }
    box.minX = lamp.x - hw
    box.maxX = lamp.x + hw
    box.minZ = lamp.z - hd
    box.maxZ = lamp.z + hd
  }

  /**
   * 把一处花坛（重新）摆出来。
   *
   * 换款走的就是这条路：整组清掉、按新款 clone、从扁到立长起来。
   * 几何体和贴图是四份共享的（`instantiateFlower` 只 clone 节点），
   * 所以清掉的旧实例直接扔掉就行，不用 dispose —— dispose 会把共用的
   * 那份也拆了，剩下二十处花坛全变白模。
   */
  private paintBed(bed: QueuedBed, style: FlowerStyle): void {
    const lib = this.flowerLib
    const model = lib?.get(style)
    if (!lib || !model) return

    let holder = this.bedHolders.get(bed.id)
    if (!holder) {
      holder = new THREE.Group()
      holder.position.set(bed.x, 0, bed.z)
      this.root.add(holder)
      this.bedHolders.set(bed.id, holder)
    }
    holder.clear()

    let node = this.decorNodes.get(bed.id)
    if (!node) {
      node = {
        id: bed.id,
        kind: 'flower',
        x: bed.x,
        z: bed.z,
        style,
        setStyle: (s) => this.paintBed(bed, s as FlowerStyle),
      }
      this.decorNodes.set(bed.id, node)
    }
    node.style = style

    // 长边决定摆 1 个还是 2 个：一个模型宽 2·halfX + 0.12m 缝隙，
    // 长边够 1.5 个模型宽，四舍五入后就会并排两个，否则只摆一个。
    const long = Math.max(bed.span, bed.depth)
    const step = model.halfX * 2 + 0.12
    const count = Math.max(1, Math.min(2, Math.round(long / step)))
    // 长边在本地 X 上吗？（模型的宽也沿本地 X，对不上就转 90°）
    const along = bed.span >= bed.depth
    const cos = Math.cos(bed.rot)
    const sin = Math.sin(bed.rot)
    // 固定整数打散：同一处两个不能一模一样，但每次进游戏要长一样
    const seed = bedIndexSeed(bed.id)

    let halfX = 0
    let halfZ = 0
    // 并排的两个沿本地长边对称展开（t = ±step/2），转角、缩放各按 seed 微抖；
    // 循环里顺便累积实例实际占到的半宽 / 半深，最后一次性写进碰撞盒，不再二次测量。
    for (let k = 0; k < count; k += 1) {
      const inst = instantiateFlower(lib, style)
      if (!inst) continue
      const t = count === 1 ? 0 : (k - (count - 1) / 2) * step
      const lx = along ? t : 0
      const lz = along ? 0 : t
      // 相对 holder 的坐标（holder 已经站在 bed.x / bed.z 上了）
      const ox = lx * cos + lz * sin
      const oz = -lx * sin + lz * cos
      const j1 = ((seed * 37 + k * 11) % 9) - 4
      const j2 = (seed * 13 + k * 5) % 5
      const sc = 1 + j2 * 0.016
      inst.group.position.set(ox, 0.02, oz)
      inst.group.rotation.y = bed.rot + (along ? 0 : Math.PI / 2) + j1 * 0.012
      inst.group.scale.set(sc, sc * 0.02, sc)
      holder.add(inst.group)
      this.growing.push({ obj: inst.group, t: 0, rest: sc })

      const hw = (along ? inst.halfX : inst.halfZ) * sc
      const hd = (along ? inst.halfZ : inst.halfX) * sc
      const ac = Math.abs(cos)
      const as = Math.abs(sin)
      halfX = Math.max(halfX, Math.abs(ox) + (ac * hw + as * hd))
      halfZ = Math.max(halfZ, Math.abs(oz) + (as * hw + ac * hd))
    }
    this.writeBedBox(bed, halfX, halfZ)
  }

  /**
   * 一条花坛一个碰撞盒（长位置是两个实例，包在一起）。
   *
   * 换款时四款的宽度差得不小（1.0–1.5m），盒子必须跟着改 ——
   * 而且**改字段而不是换对象**：TownGame 已经把盒子的引用塞进障碍表了。
   */
  private writeBedBox(bed: QueuedBed, halfX: number, halfZ: number): void {
    const bx = halfX
    const bz = halfZ
    let box = this.bedBoxById.get(bed.id)
    if (!box) {
      box = {
        minX: bed.x - bx,
        maxX: bed.x + bx,
        minZ: bed.z - bz,
        maxZ: bed.z + bz,
        h: 0.8,
      }
      this.bedBoxById.set(bed.id, box)
      this.bedBoxes.push(box)
      return
    }
    box.minX = bed.x - bx
    box.maxX = bed.x + bx
    box.minZ = bed.z - bz
    box.maxZ = bed.z + bz
  }

  /* ------------------------------------------------------ 街边装饰位 */

  /**
   * 空地：一圈矮石沿 + 一池干土 + 三两块小石子。
   *
   * 一眼看不出「这里能买东西」会让人直接走过去。所以它得长得像个
   * **预留的花池** —— 已经砌好了边、翻了土，就等人来种。
   * 站近了按 E 才弹选项，路过的玩家看见石圈也会知道「这儿有东西」。
   */
  private makeDecorBase(): THREE.Group {
    const g = new THREE.Group()
    // 石沿做宽一点（0.10 宽）：以前只有 0.06 宽的一圈，从路上看就是一块
    // 光秃秃的土，像施工坑而不是"翻了土等人来种的花池"。
    // 土必须比石沿**高** 2cm —— 石圈是实心圆柱（有顶盖），土矮下去就被整个
    // 盖住，从高处看只剩一个灰盘子。
    const curb = new THREE.Mesh(new THREE.CylinderGeometry(0.68, EMPTY_CURB_RADIUS, 0.17, 22), this.curbMat)
    curb.position.y = 0.085
    curb.castShadow = true
    curb.receiveShadow = true
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.19, 20), this.rawSoilMat)
    soil.position.y = 0.095
    soil.receiveShadow = true
    g.add(curb, soil)

    const stoneGeo = new THREE.IcosahedronGeometry(0.07, 0)
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xb8b1a0, roughness: 1, flatShading: true })
    const spots: [number, number][] = [
      [0.26, 0.2],
      [-0.3, 0.12],
      [0.02, -0.34],
    ]
    spots.forEach(([x, z], i) => {
      const m = new THREE.Mesh(stoneGeo, stoneMat)
      m.position.set(x, 0.17, z)
      m.scale.set(1, 0.6, 0.9)
      m.rotation.y = i * 1.7
      m.castShadow = true
      g.add(m)
    })

    // 插一块小木牌。没有它，从上帝视角看这几个石圈像井盖；
    // 有个「待种」的牌子，一眼就知道是空着等人来种的地方。
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x8a6242, roughness: 0.92 })
    const boardMat = new THREE.MeshStandardMaterial({ color: 0xd8c8a4, roughness: 0.95 })
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.44, 0.035), woodMat)
    post.position.set(0.16, 0.24, -0.06)
    post.rotation.z = 0.07
    post.castShadow = true
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 0.022), boardMat)
    board.position.set(0.18, 0.44, -0.05)
    board.rotation.z = 0.07
    board.castShadow = true
    // 牌面上两道横线，远看像写了字
    const lineMat = new THREE.MeshStandardMaterial({ color: 0x8a7659, roughness: 1 })
    for (const ly of [0.46, 0.41]) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.014, 0.006), lineMat)
      line.position.set(0.18, ly, -0.036)
      line.rotation.z = 0.07
      g.add(line)
    }
    g.add(post, board)
    return g
  }

  /**
   * 种好的花坛：从库里 clone 一款 GLB 出来。
   *
   * 模型还没到（第一次进游戏那零点几秒）就先空着 —— `flushBeds` 之后会补。
   * 空着也不难看，因为 `base` 那圈「石圈 + 湿土 + 小木牌」还在原位。
   *
   * 换款也走这里：传 `style` 就是「换一款」，旧的那丛先摘掉。
   * 摘掉不 dispose —— 几何体是四份共享的，dispose 会把别处的花坛一起拆白。
   */
  private placeFlowerPiece(v: DecorVisual, style?: FlowerStyle): void {
    const lib = this.flowerLib
    const want = style ?? (v.style as FlowerStyle | null)
    if (!lib || !want) return
    v.style = want
    v.built.clear()

    const inst = instantiateFlower(lib, want)
    if (!inst) return
    const piece = inst.group
    // 0.19 = 空花池的土面高度，花直接种在翻好的土里，别蹲在坑底
    piece.position.y = 0.19
    piece.rotation.y = v.def.rot
    piece.scale.set(1, 0.02, 1)
    v.built.add(piece)
    const collider=this.spotBoxes.get(v.def.id)
    if(collider)Object.assign(collider,footprint(piece,true),{round:false})
    this.growing.push({ obj: piece, t: 0 })

    // 挂进统一的表：站在跟前按 E 才能查出「这是哪一处、现在哪一款」
    const id = v.def.id
    const existing = this.decorNodes.get(id)
    if (existing) {
      existing.style = want
      return
    }
    this.decorNodes.set(id, {
      id,
      kind: 'flower',
      x: v.def.x,
      z: v.def.z,
      style: want,
      setStyle: (s) => this.placeFlowerPiece(v, s as FlowerStyle),
    })
  }

  /**
   * 立一盏灯：从库里 clone 一款 GLB 出来，再挂上点光源和地上那圈光。
   *
   * 跟花坛一样，换款也走这里（传 `style` 就是换一款，旧的先摘掉）。
   * 摘掉不 dispose —— 几何体是四份共享的。
   */
  private placeLampPiece(v: DecorVisual, style?: LampStyle): void {
    const lib = this.lampLib
    const want = style ?? (v.style as LampStyle | null) ?? LAMP_ORDER[0]!
    v.style = want
    // 模型没加载出来（或加载失败）时退回程序化的老灯 —— 花钱买的灯不能凭空消失
    if (!lib) {
      this.placeLegacyLamp(v, want)
      return
    }
    v.built.clear()

    const inst = instantiateLamp(lib, want)
    if (!inst) return
    const piece = inst.group
    piece.position.y = 0.02
    piece.scale.set(1, 0.02, 1)
    v.built.add(piece)
    const collider=this.spotBoxes.get(v.def.id)
    if(collider)Object.assign(collider,footprint(piece,true),{round:false})
    this.growing.push({ obj: piece, t: 0 })
    v.built.add(this.makeLampRig(inst))

    const id = v.def.id
    const existing = this.decorNodes.get(id)
    if (existing) {
      existing.style = want
      return
    }
    this.decorNodes.set(id, {
      id,
      kind: 'lamp',
      x: v.def.x,
      z: v.def.z,
      style: want,
      setStyle: (s) => this.placeLampPiece(v, s as LampStyle),
    })
  }

  /**
   * 兜底：程序化的老路灯。
   *
   * 只在四个 GLB 没加载出来（或加载失败）时用。样式对不上无所谓 ——
   * 玩家花了 50 颗宝石，最不能接受的是「买了灯，地上什么都没有」。
   */
  private placeLegacyLamp(v: DecorVisual, style: LampStyle): void {
    const piece = this.makeDecorLamp()
    piece.scale.set(1, 0.02, 1)
    v.built.add(piece)
    const collider=this.spotBoxes.get(v.def.id)
    if(collider)Object.assign(collider,footprint(piece,true),{round:false})
    this.growing.push({ obj: piece, t: 0 })
    const id = v.def.id
    const existing = this.decorNodes.get(id)
    if (existing) {
      existing.style = style
      return
    }
    this.decorNodes.set(id, {
      id,
      kind: 'lamp',
      x: v.def.x,
      z: v.def.z,
      style,
      setStyle: (s) => this.placeLampPiece(v, s as LampStyle),
    })
  }

  /**
   * 点好的路灯（程序化兜底）。
   *
   * 关键是**它得真的照亮脚下**：只有灯泡自发光的话，白天看是一块发白的方块，
   * 晚上（以后要是做了）也不会有任何反应 —— 摆一盏灯却什么也没照亮，
   * 玩家会觉得白花了 50 颗宝石。所以灯泡之外还有一盏点光源和地上一圈光晕。
   */
  private makeDecorLamp(): THREE.Group {
    const g = new THREE.Group()
    // 自下而上：石墩 → 铁箍 → 细杆 → 灯头，顶端落在 3.02m：
    // 再高比房檐还抢眼，再矮又不像一盏街灯。
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.3, 0.32, 14), this.curbMat)
    foot.position.y = 0.16
    foot.castShadow = true
    foot.receiveShadow = true
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 0.1, 14), this.metalMat)
    collar.position.y = 0.36
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.068, 2.16, 10), this.metalMat)
    pole.position.y = 1.45
    pole.castShadow = true
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 12), this.metalMat)
    ring.position.y = 2.55

    // 灯罩用自发光暖色方块（emissiveIntensity 1.3）：白天也看得出「亮着」，
    // 不用真去调一盏只在夜里才开的灯。
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.4, 0.32),
      new THREE.MeshStandardMaterial({
        color: 0xfff0c8,
        emissive: 0xffc978,
        emissiveIntensity: 1.3,
        roughness: 0.45,
        metalness: 0,
      }),
    )
    glass.position.y = 2.56

    // 灯罩外面裹一层铁棂：不透光的方块会像一张白纸，
    // 有棂才读得出是「罩子里点着一盏灯」
    const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.05, 12), this.metalMat)
    tray.position.y = 2.34
    g.add(tray)
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.42, 0.028), this.metalMat)
        bar.position.set(sx * 0.162, 2.56, sz * 0.162)
        g.add(bar)
      }
    }
    for (const by of [2.36, 2.76]) {
      const hoop = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.026, 0.35), this.metalMat)
      hoop.position.y = by
      g.add(hoop)
    }

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.24, 4), this.metalMat)
    cap.rotation.y = Math.PI / 4
    cap.position.y = 2.88
    cap.castShadow = true
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), this.metalMat)
    tip.position.y = 3.02

    g.add(foot, collar, pole, ring, glass, cap, tip)

    // 兜底灯的光比 GLB 款略强（强度 7 对 5.5、半径 8m 对 7m）：
    // 它没有灯罩的聚光结构，得靠参数补回一点存在感。
    const light = new THREE.PointLight(0xffcf94, 7, 8, 1.8)
    light.position.y = 2.52
    g.add(light)

    /*
     * 地上那圈暖光 —— 这盏灯「有没有用」全看这一圈。
     *
     * 白天太阳那么亮，光靠点光源照地面根本看不出变化，所以另外铺两层面片：
     * 大的一圈铺开范围、小的一圈把灯脚烧亮。
     * toneMapped 关掉，不然 ACES 会把这点暖色压回灰白。
     */
    const haloLayer = (r: number, color: number, opacity: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(
        new THREE.CircleGeometry(r, 28),
        new THREE.MeshBasicMaterial({
          map: glowTexture(),
          color,
          transparent: true,
          opacity,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
          polygonOffset: true,
          polygonOffsetFactor: -6,
          polygonOffsetUnits: -6,
        }),
      )
      mesh.geometry.rotateX(-Math.PI / 2)
      mesh.position.y = 0.035
      mesh.renderOrder = 2
      return mesh
    }
    g.add(haloLayer(2.6, 0xffc074, 0.62), haloLayer(1.15, 0xffe2b4, 0.4))
    return g
  }

  /** 村道边十处空地的静态部分：容器 + 空花池 + 空的 built 组 */
  private buildDecorSpots(): void {
    // 十处全部先立「空花池」：use 只决定购买面板默认推荐哪种，
    // 实际种什么由 placeDecor 决定，所以这里不按 use 分流。
    DECOR_SPOTS.forEach((spot) => {
      const holder = new THREE.Group()
      holder.position.set(spot.x, 0, spot.z)
      holder.rotation.y = spot.rot
      const base = this.makeDecorBase()
      const built = new THREE.Group()
      built.name = `decor-${spot.id}`
      holder.add(base, built)
      this.root.add(holder)
      this.decorSpots.set(spot.id, { def: spot, holder, base, built, kind: null, style: null })
    })
  }

  /**
   * 在空地上种花坛或立路灯。已经建过的不动（不重复收费也不重复建）。
   *
   * 两款都要指定款式 —— 都是玩家在购买面板里挑的，
   * 没给就兜底第一款（旧存档迁移时走这条路）。
   */
  placeDecor(id: string, kind: DecorKind, style: DecorStyle | null = null): void {
    const v = this.decorSpots.get(id)
    if (!v || v.kind) return
    v.kind = kind
    v.base.visible = false
    if (kind === 'lamp') {
      this.placeLampPiece(v, (style as LampStyle | null) ?? LAMP_ORDER[0]!)
      return
    }
    v.style = (style as FlowerStyle | null) ?? 'tuft'
    this.placeFlowerPiece(v)
  }

  /* ------------------------------------------------------ 远景 */

  private readonly breeze = { value: 0 }
  private readonly cloudMap = cloudTexture()
  readonly weather = { value: 0 }
  readonly nightMix = { value: 0 }
  sunDisc!: THREE.Sprite
  private buildScenery(): void {
    mountainValley(this.root)
    const trees: [number, number, number][] = [
      [-19, 22, 1.0], [-24, 12, 0.9], [-22, 1, 1.1], [-25, -10, 1.0],
      [19, 24, 0.95], [24, 14, 1.05], [23, 6, 0.95], [26, -8, 1.1],
      [-18, -22, 1.0], [18, -21, 1.05], [-13, 24, 0.85], [13, 26, 0.9],
      [-30, -24, 1.2], [32, -24, 1.2], [-33, 16, 1.25], [34, 18, 1.2],
      [-11, -30, 1.15], [13, -31, 1.1], [-28, 32, 1.2], [30, 33, 1.15],
      [-44, -6, 1.3], [46, 4, 1.3], [-10,43,1.2],[10,43,1.1],[-10,49,1.3],[10,49,1.4],[-10,55,1.1],[10,55,1.2],[-6,58,1.3],[0,58,1.2],[6,58,1.4], [5, -40, 1.25],
    ]
    trees.forEach(([x, z, s]) => {
      const t = gardenTree(x + z * 7)
      t.scale.setScalar(s)
      t.position.set(x, -0.08, z)
      t.rotation.y = x * 0.73 + z * 0.31
      this.root.add(t)
    })
  }

  /* ------------------------------------------------------ 植被 */

  private buildNatureLayer(): void {
    // 把村道采样点交给 scatter 做避让；它内部是模块级变量，所以这一步必须
    // 在 laneSamples 算好之后、任何其他世界实例建立之前。
    buildNature(this.root, { laneSamples: this.laneSamples, beds: ROAD_BEDS, clock: this.breeze })
  }

  /* ------------------------------------------------------ 指引光斑 */

  /**
   * 指引光斑：地面暖光 + 细光环 + 悬空小晶体，只出现在「下一块该建的地」。
   *
   * 刻意不用竖光柱：远处看它是一根白柱子，比任何东西都抢眼，抬头时会戳到画面上沿。
   * 贴地光斑在视野下方，看房子、看路都不挡；静态零件在这里搭好，
   * 呼吸和浮动留给 update 每帧算。
   */
  private buildBeacon(): THREE.Group {
    const g = new THREE.Group()

    const glowGeo = new THREE.PlaneGeometry(7.4, 7.4)
    // 7.4m 见方：比 plotSize 4.4 大一圈，光晕漫到格子外的草地上，边界才不生硬。
    glowGeo.rotateX(-Math.PI / 2)
    this.beaconGlow = new THREE.Mesh(
      glowGeo,
      new THREE.MeshBasicMaterial({
        map: glowTexture(),
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    )
    this.beaconGlow.position.y = 0.08

    // 细环内径 2.0 / 外径 2.26：正好圈住地块本体。不画实心光圈，
    // 是为了不盖住地块底图的土色，也让「地块」和「待建」两种信息分得开。
    const ringGeo = new THREE.RingGeometry(2.0, 2.26, 40)
    ringGeo.rotateX(-Math.PI / 2)
    this.beaconRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffcb84,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -5,
      }),
    )
    this.beaconRing.position.y = 0.09

    // 悬空的小晶体是视线焦点：正午的强光下，纯贴地光斑很容易被看漏。
    this.beaconMark = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.34, 0),
      new THREE.MeshStandardMaterial({
        color: 0xfff0c8,
        emissive: 0xffb64a,
        emissiveIntensity: 1.6,
        roughness: 0.4,
        metalness: 0.1,
      }),
    )
    this.beaconMark.position.y = 1.6

    g.add(this.beaconGlow, this.beaconRing, this.beaconMark)
    g.visible = false
    this.root.add(g)
    return g
  }

  /** 点亮某块地的指引；传 null 关闭 */
  // null 或查不到 id 都直接藏起来 —— 调用方不用自己校验，传什么进来都安全。
  setBeacon(plotId: string | null): void {
    if (!plotId) {
      this.beacon.visible = false
      return
    }
    const def = PLOTS.find((p) => p.id === plotId)
    if (!def) {
      this.beacon.visible = false
      return
    }
    this.beacon.position.set(def.x, 0, def.z)
    this.beacon.visible = true
  }

  /** 每帧的细小动态：指引光斑的呼吸 + 花坛路灯长出来的那一下 */
  update(dt: number): void {
    this.breeze.value += dt
    this.clock += dt
    this.updateGrowing(dt)
    if (!this.beacon.visible) return
    const k = 0.5 + 0.5 * Math.sin(this.clock * 2.2)
    this.beaconRing.scale.setScalar(0.94 + k * 0.12)
    ;(this.beaconRing.material as THREE.MeshBasicMaterial).opacity = 0.34 + k * 0.34
    ;(this.beaconGlow.material as THREE.MeshBasicMaterial).opacity = 0.3 + k * 0.26
    this.beaconMark.rotation.y = this.clock * 1.1
    this.beaconMark.position.y = 1.4 + k * 0.55
  }

  /** 推动「长出来」的动画；统一 0.7s，结束时把缩放写死成目标值 */
  // 只让 Y 走 easeOutBack、X/Z 直接给 rest：观感上是「纵向弹起」，
  // 整体等比放大反而像充气。动画结束即出列，不在数组里留空转。
  private updateGrowing(dt: number): void {
    if (this.growing.length === 0) return
    // 有东西在弹，影子就得跟着变 —— 动画期间逐帧允许重画阴影
    this.markShadow()
    for (let i = this.growing.length - 1; i >= 0; i--) {
      const g = this.growing[i]
      if (!g) continue
      const rest = g.rest ?? 1
      g.t += dt / 0.7
      if (g.t >= 1) {
        g.obj.scale.set(rest, rest, rest)
        this.growing.splice(i, 1)
      } else {
        g.obj.scale.set(rest, Math.max(0.02, easeOutBack(g.t) * rest), rest)
      }
    }
  }

  /* ------------------------------------------------------ 地块 */

  /**
   * 一块待建设施地的静态零件：羽化土色底 + 四角木桩 + 待建暖光填充 + 散碎石 + 拾取盘。
   *
   * 底图尺寸取 plotSize + 0.9：羽化边要落在格子外，四角木桩才不会戳在色块正中。
   * 木桩只在「轮到你建」时显示，建成后连底图一起淡掉；tuft 那几块小石子
   * 让空地看着像翻过土的地，而不是一块干净的色板。
   */
  private buildPlot(def: PlotDef): void {
    const zone = ZONE_BY_ID[def.zone]
    const size = TOWN.plotSize

    const padMat = new THREE.MeshStandardMaterial({
      map: plotPadMap(),
      color: zone.pad,
      roughness: 1,
      metalness: 0,
      transparent: true,
      opacity: 0.76,
      // 0.76 让地皮色和草地纹理都透出来一点，压太实就成了贴在地上的一块色板；
      // polygonOffset -2 把它稳稳压在地面之上，避免与草地共面闪烁。
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
    const geo = plotGeometries(size)
    const pad = new THREE.Mesh(geo.pad, padMat)
    pad.position.y = 0.016
    pad.receiveShadow = true

    const postMat = new THREE.MeshStandardMaterial({ color: 0xb08a60, roughness: 0.95 })
    const outline = new THREE.Group()
    const capMat = new THREE.MeshStandardMaterial({ color: 0xe0c69c, roughness: 0.9 })
    const corner = size / 2 - 0.1
    // 四根桩各往里收 0.1m，桩脚才贴在地块边上；再往外就悬在草地上了。
    ;[
      [-corner, -corner],
      [corner, -corner],
      [-corner, corner],
      [corner, corner],
    ].forEach(([x, z]) => {
      const p = new THREE.Mesh(geo.post, postMat)
      p.position.set(x ?? 0, 0, z ?? 0)
      p.castShadow = true
      outline.add(p)
      const cap = new THREE.Mesh(geo.cap, capMat)
      cap.position.set(x ?? 0, 0.35, z ?? 0)
      outline.add(cap)
    })

    // fill 是「轮到你建」时的暖色高亮层，平时 opacity = 0，调用方通过 fillMat 改它。
    const fillMat = new THREE.MeshBasicMaterial({
      map: plotPadMap(),
      color: 0xfff0cf,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
    const fill = new THREE.Mesh(geo.pad, fillMat)
    fill.position.y = 0.052

    const tuft = new THREE.Group()
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xb8b1a0,
      roughness: 1,
      metalness: 0,
      flatShading: true,
    })
    // 6 块碎石的位置是手写的：避开四角木桩和正中，免得挡住宿主要盖的那栋建筑。
    const spots: [number, number, number][] = [
      [-1.3, -1.0, 1.0], [1.1, -1.3, 0.85], [-1.2, 1.1, 0.9],
      [1.3, 1.2, 0.75], [0.2, -0.3, 0.8], [-0.6, 1.5, 0.7],
    ]
    spots.forEach(([x, z, s]) => {
      const m = new THREE.Mesh(geo.stone, stoneMat)
      m.position.set(x, 0.05 * s, z)
      m.scale.set(s, s * 0.55, s * 0.85)
      m.rotation.set(s * 0.3, x * 2.1 + z * 0.7, z * 0.2)
      m.castShadow = true
      tuft.add(m)
    })

    // 拾取盘半径 2.5，比地块半宽 2.2 大一圈：点在格子外一点也能选中；
    // opacity 0 只是看不见，射线检测照样命中，plotId 借此反查是哪块地。
    const pick = new THREE.Mesh(
      geo.pick,
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    )
    pick.position.y = 0.07
    pick.userData.plotId = def.id
    this.pickMeshes.push(pick)

    const holder = new THREE.Group()
    holder.position.set(def.x, 0, def.z)
    holder.add(pad, outline, fill, tuft, pick)
    this.root.add(holder)

    this.plots.set(def.id, {
      def,
      pad,
      padMat,
      outline,
      fill,
      fillMat,
      tuft,
      pick,
      built: null,
    })
  }

  /**
   * 当前可建的地块亮着，其他地块压暗，一眼看清现在该建哪儿。
   *
   * 还没轮到的那几块不完全隐藏：留一层很淡的草土印，
   * 让玩家知道「这条路后面还有几处要建」。
   *
   * 每帧都会被调，所以先在门口比一次指纹：状态没变就整段跳过。
   */
  setHighlight(plotId: string | null, activeIds: string[]): void {
    const key = `${plotId ?? '-'}|${activeIds.join(',')}`
    if (key === this.highlightKey) return
    this.highlightKey = key

    this.plots.forEach((v, id) => {
      const isActive = activeIds.includes(id)

      // 三档：已建成 0.34（淡痕，说明这里曾是地块）、轮到它 0.42 配暖色、
      // 还没轮到 0.14 —— 要淡到不抢视线，又得让玩家看见「后面还有几处」。
      v.pad.visible = true
      v.padMat.opacity = v.built ? 0.34 : isActive ? 0.42 : 0.14
      v.padMat.color.setHex(v.built ? 0xcdc8ac : isActive ? 0xd9d5b2 : 0xcbd0ad)

      if (v.built) {
        v.outline.visible = false
        v.fill.visible = false
        return
      }
      v.outline.visible = isActive
      if (id === plotId) {
        v.fillMat.color.setHex(0xffd79a)
        v.fillMat.opacity = 0.38
      } else {
        v.fillMat.opacity = 0
      }
    })
  }

  /** 建成：摆上建筑，收起木桩、暖光与碎石 */
  // 已经建过就直接返回 null —— 同一块地不能建两栋，调用方靠 null 判断「这次没建成」。
  showBuilding(plotId: string, buildingId: BuildingId): THREE.Group | null {
    const v = this.plots.get(plotId)
    if (!v || v.built) return null
    const g = createBuilding(buildingId)
    g.position.set(v.def.x, 0, v.def.z)
    g.rotation.y = v.def.rotY
    this.root.add(g)
    v.built = g
    v.outline.visible = false
    v.fill.visible = false
    v.tuft.visible = false
    // 高亮指纹失效：这一块的挡位从「轮到它」变成「已建成」，
    // 下一帧 setHighlight 必须重算，不能因为 id 列表没变就跳过。
    this.highlightKey = ''
    // 房子可能是「立刻出现」的（读档进来不播生长动画），影子要跟上
    this.markShadow()
    return g
  }
}
