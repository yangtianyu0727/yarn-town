/**
 * 小镇场景：天空 / 地面 / 村道 / 栅栏 / 六栋房子 / 花坛 / 植被 / 地块
 *
 * v1.0 是一条村道穿过镇子：南门进来一条弯曲的路通到北头，
 * 六栋房子左右错落挂在路两边，房子之间的空隙全部用来种花。
 * 没有广场，没有十字路 —— 路本身就是小镇的骨架。
 */
import * as THREE from 'three'
import {
  DECOR_SPOTS,
  FLOWERS,
  FLOWER_ORDER,
  FLOWER_SPREAD,
  HOUSES,
  LAMPS,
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
} from './textures'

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

/**
 * 铺一块水平面。tile = 一张纹理铺多少米，按世界尺度缩放 UV，
 * 这样同一张纹理铺在 3m 的小路和 41m 的草地上，颗粒大小是一样的。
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
 */
const ROAD_BEDS: { x: number; z: number; r: number }[] = [
  { x: 2.9, z: 12.4, r: 0.75 },
  { x: -3.1, z: 6.6, r: 0.7 },
  { x: 3.2, z: -6.0, r: 0.72 },
  { x: -3.2, z: -11.0, r: 0.75 },
  { x: 3.1, z: -16.2, r: 0.7 },
]

const HALF_PI = Math.PI / 2

/** 村道边一处空地的运行时状态 */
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

export class TownWorld {
  readonly root = new THREE.Group()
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

  /** 南门的花园拱门（异步加载完才有；读不出来时保持 null，用程序化木牌坊） */
  private gate: LoadedGate | null = null
  private disposed = false

  /** 场景销毁：拦住还在飞的异步回调，别往已经拆掉的 root 上挂东西 */
  dispose(): void {
    this.disposed = true
    this.gate = null
  }

  private laneCurve: THREE.CatmullRomCurve3
  private laneSamples: THREE.Vector3[] = []
  /** 「下一块该建的地」上的光斑与光圈 */
  private beacon = new THREE.Group()
  private beaconGlow!: THREE.Mesh
  private beaconRing!: THREE.Mesh
  private beaconMark!: THREE.Mesh
  private clock = 0

  constructor(scene: THREE.Scene) {
    scene.add(this.root)

    this.laneCurve = new THREE.CatmullRomCurve3(
      LANE.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    )
    this.laneCurve.curveType = 'centripetal'
    this.laneSamples = this.laneCurve.getSpacedPoints(160)

    this.buildSky(scene)
    this.buildGround()
    this.buildFence()
    this.gateReady = this.buildGate()
    this.buildScenery()
    this.buildNatureLayer()
    this.buildRoadBeds()
    this.buildDecorSpots()
    this.housesReady = this.buildHouses()
    this.bedsReady = this.housesReady.then(() => this.flushBeds())
    // 路灯排在花坛之后：两批模型各 1MB 出头，同时解会把首帧拖长
    this.lampsReady = this.bedsReady.then(() => this.flushLamps())
    // 两个书架 1MB 不到，排在最后：屋里的东西要等房子建出来才有地方放
    const shelvesLoading = loadShelves()
    shelvesLoading.then((lib) => {
      this.shelfLib = lib
    })
    this.shelvesReady = this.housesReady.then(() => shelvesLoading).then((lib) => {
      this.shelfLib = lib
      this.rooms.forEach((r) => r.refreshShelf())
    })
    // 桌子（四款 GLB）排在最末：屋里那件大件，晚一秒看不见
    const tablesLoading = loadTables()
    tablesLoading.then((lib) => {
      this.tableLib = lib
    })
    this.tablesReady = this.housesReady.then(() => tablesLoading).then((lib) => {
      this.tableLib = lib
      this.rooms.forEach((r) => r.refreshTable())
    })
    PLOTS.forEach((p) => this.buildPlot(p))
    this.beacon = this.buildBeacon()
  }

  /** 把玩家放到村道上：t=0 是南门，t=1 是北头 */
  lanePointAt(t: number): THREE.Vector3 {
    return this.laneCurve.getPointAt(Math.min(1, Math.max(0, t)))
  }

  /** 离给定点最近的村道中心点 —— 入户小路要连到路上 */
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

  private buildSky(scene: THREE.Scene): void {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(420, 32, 20),
      new THREE.ShaderMaterial({
        uniforms: {
          topColor: { value: new THREE.Color(0x7fb6e4) },
          midColor: { value: new THREE.Color(0xc4e0f0) },
          bottomColor: { value: new THREE.Color(0xfaf0d8) },
        },
        vertexShader: `
          varying vec3 vPos;
          void main() {
            vPos = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 topColor;
          uniform vec3 midColor;
          uniform vec3 bottomColor;
          varying vec3 vPos;
          void main() {
            float h = normalize(vPos).y;
            vec3 c = mix(bottomColor, midColor, smoothstep(-0.06, 0.26, h));
            c = mix(c, topColor, smoothstep(0.18, 0.85, h));
            gl_FragColor = vec4(c, 1.0);
          }
        `,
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
    scene.add(sunSprite)

    scene.fog = new THREE.Fog(0xe4eedd, 85, 380)
  }

  /* ------------------------------------------------------ 地面与村道 */

  private buildGround(): void {
    const farMat = new THREE.MeshStandardMaterial({ color: 0x86a957, roughness: 1 })
    this.root.add(flat(2400, 2400, farMat, 0, 0, -0.08))

    const grass = new THREE.MeshStandardMaterial({
      map: grassMap(),
      color: 0xffffff,
      roughness: 1,
      metalness: 0,
    })
    this.root.add(
      flat(
        TOWN.halfX * 2 + 1.6,
        TOWN.halfZ * 2 + 1.6,
        grass,
        0,
        0,
        0.002,
        3.6,
      ),
    )

    // 村道：一条完整的带状路面，从南门通到北头
    const roadMat = new THREE.MeshStandardMaterial({
      map: stoneTexture(),
      color: 0xd9cfba,
      roughness: 0.95,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
    const road = new THREE.Mesh(ribbon(this.laneCurve, LANE_WIDTH, 120, 2.1), roadMat)
    road.position.y = 0.024
    road.receiveShadow = true
    this.root.add(road)

    // 路肩：路面两侧再铺一层淡土色，硬边就不会像一条贴纸切在草地上
    const shoulder = new THREE.Mesh(
      ribbon(this.laneCurve, LANE_WIDTH + 1.7, 120, 2.6),
      new THREE.MeshStandardMaterial({
        map: dirtTexture(),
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
    this.root.add(
      flat(
        3.4,
        13,
        new THREE.MeshStandardMaterial({ map: dirtTexture(), color: 0xcbbfa6, roughness: 1 }),
        0,
        TOWN.halfZ + 4.6,
        0.004,
        1.6,
      ),
    )
  }

  /* ------------------------------------------------------ 栅栏 */

  private buildFence(): void {
    const hx = TOWN.halfX
    const hz = TOWN.halfZ
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xc09468, roughness: 0.95 })
    const darkMat = new THREE.MeshStandardMaterial({ color: 0xa87c52, roughness: 0.95 })

    const rail = (w: number, d: number, x: number, z: number, y: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), woodMat)
      m.position.set(x, y, z)
      m.castShadow = true
      this.root.add(m)
    }
    ;[0.38, 0.74].forEach((y) => {
      rail(hx * 2, 0.1, 0, -hz, y)
      rail(hx - 2.2, 0.1, -(hx + 2.2) / 2, hz, y)
      rail(hx - 2.2, 0.1, (hx + 2.2) / 2, hz, y)
      rail(0.1, hz * 2, -hx, 0, y)
      rail(0.1, hz * 2, hx, 0, y)
    })

    const posts: [number, number, number][] = []
    const step = 2.6
    for (let v = -hx; v <= hx + 0.01; v += step) {
      posts.push([v, -hz, 0.98])
      // 南面留出门洞
      if (Math.abs(v) > 2.2) posts.push([v, hz, 0.98])
    }
    for (let v = -hz; v <= hz + 0.01; v += step) {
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
    const wheel = spinningWheel()
    wheel.position.set(5.0, 0, 15.0)
    wheel.scale.setScalar(0.95)
    wheel.rotation.y = -0.35
    this.root.add(wheel)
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
      this.gate = gate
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
      new THREE.MeshStandardMaterial({ map: signTexture('毛线小镇'), roughness: 0.92 }),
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
    const LAMPS_AT: [number, number, number][] = [
      [2.85, 5.6, -HALF_PI],
      [-2.95, -5.0, HALF_PI],
      [2.8, -13.0, -HALF_PI],
    ]
    LAMPS_AT.forEach(([x, z, rot], i) => {
      this.queueLamp(lampKey(i), x, z, rot)
    })

    const props: { id: 'bench' | 'mailbox'; x: number; z: number; rot: number; s?: number }[] = [
      { id: 'bench', x: -2.9, z: -15.4, rot: HALF_PI },
      { id: 'mailbox', x: 2.7, z: 17.0, rot: -HALF_PI, s: 0.9 },
    ]
    for (const p of props) {
      const g = createBuilding(p.id)
      g.position.set(p.x, 0, p.z)
      g.rotation.y = p.rot
      if (p.s) g.scale.setScalar(p.s)
      this.root.add(g)
    }
  }

  /* ------------------------------------------------------ 六栋房子 */

  private buildHouses(): Promise<LoadedHouse[]> {
    return loadHouses()
      .then((list) => {
        for (const h of list) {
          h.group.position.x = h.def.x
          h.group.position.z = h.def.z
          this.root.add(h.group)
          this.addDoorPath(h)
          this.addDoorStep(h)
          this.addPots(h)
          this.addBackGarden(h)
          // 室内房间跟外壳同位置、同朝向，默认藏起来 ——
          // 进屋就是把外壳藏掉、把屋子亮出来（见 rooms.ts 顶部说明）
          this.rooms.set(
            h.def.id,
            buildRoom(h.def, h.halfX, this.root, h.group, {
              shelfLib: () => this.shelfLib,
              shelfStyle: () => this.shelfOverride?.[h.def.id] ?? SHELF_ORDER[0]!,
              tableLib: () => this.tableLib,
              tableStyle: () => this.tableOverride?.[h.def.id] ?? TABLE_ORDER[0]!,
            }),
          )
        }
        this.buildHouseBeds(list)
        this.addEndPiece()
        this.addStreetProps()
        this.addRoadFences(list)
        this.addNeighbors(list)
        return list
      })
      .catch((err: unknown) => {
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
      map: stoneTexture(),
      color: 0xcdc3ad,
      roughness: 0.95,
    })
    const geo = new THREE.PlaneGeometry(width, reach)
    geo.rotateX(-Math.PI / 2)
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

    const hw = ROOM.w / 2 + ROOM.wall + 0.45
    const hd = ROOM.d / 2 + ROOM.wall + 0.45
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
    const specs: [number, number, number][] = [
      [3.4, 1.2, 0.95],
      [-3.4, 1.6, 0.88],
      [4.9, 2.1, 0.7],
      [-5.1, 2.3, 0.6],
    ]
    for (const [along, back, s] of specs) {
      const t = createBuilding('tree')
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
    const bushGeo = new THREE.IcosahedronGeometry(1, 1)
    const bushMat = new THREE.MeshStandardMaterial({
      color: 0x6f9a4c,
      roughness: 1,
      flatShading: true,
    })
    for (const [along, s] of [
      [2.7, 0.5],
      [-2.9, 0.42],
    ] as [number, number][]) {
      const b = new THREE.Mesh(bushGeo, bushMat)
      const [bx, bz] = this.clearRoom(
        h,
        def.x - dx * (h.halfX + 0.5) + px * along,
        def.z - dz * (h.halfX + 0.5) + pz * along,
      )
      b.position.set(bx, s * 0.55, bz)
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
    const postGeo = new THREE.BoxGeometry(0.09, 0.72, 0.09)
    postGeo.translate(0, 0.36, 0)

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
        if (atDoor) continue

        const g = new THREE.Group()
        const rot = Math.atan2(tx, tz)
        g.position.set(cx, 0, cz)
        g.rotation.y = rot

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
  private addEndPiece(): void {
    const end = this.laneCurve.getPointAt(1)
    const tree = createBuilding('tree')
    tree.scale.setScalar(1.2)
    tree.position.set(end.x - 3.1, 0, end.z - 0.2)
    this.root.add(tree)
    const tree2 = createBuilding('tree')
    tree2.scale.setScalar(0.92)
    tree2.position.set(end.x + 3.2, 0, end.z + 0.6)
    this.root.add(tree2)
    // 路尽头单独一个 key：它不在 ROAD_BEDS 里，用序号会跟那几处撞
    this.queueBedRound('road-end', end.x + 0.1, end.z - 1.0, 0.9)
  }

  /** 门口一块石台阶，把房子和入户小路接上 */
  private addDoorStep(h: LoadedHouse): void {
    const def = h.def
    const dx = Math.sin(def.rotY)
    const dz = Math.cos(def.rotY)
    const mat = new THREE.MeshStandardMaterial({ map: stoneTexture(), roughness: 0.95 })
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
  private addNeighbors(list: LoadedHouse[]): void {
    const picks: [number, number, number][] = [
      [-30, 12, 0.9],
      [31, -14, -0.86],
    ]
    picks.forEach(([x, z, s], i) => {
      const src = list[(i * 2 + 1) % list.length]
      if (!src) return
      const clone = src.group.clone(true)
      clone.scale.setScalar(s)
      clone.position.set(x, -0.075, z)
      clone.rotation.y = Math.atan2(-x, -z)
      this.root.add(clone)
    })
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
  private buildRoadBeds(): void {
    ROAD_BEDS.forEach((rb, i) => {
      this.queueBedRound(bedKey('road', '', i), rb.x, rb.z, rb.r)
    })
  }

  /** 房子门口的花坛：按「墙根往外的距离」摆，所以必须等模型量完尺寸 */
  private buildHouseBeds(list: LoadedHouse[]): void {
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
    for (const [id, room] of this.rooms) {
      if (prev && prev[id] === map[id]) continue
      if (room.furni.get('wall') === 'shelf') room.refreshShelf()
    }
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
    for (const [id, room] of this.rooms) {
      if (prev && prev[id] === map[id]) continue
      if (room.furni.get('main') === 'table') room.refreshTable()
    }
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
  }

  /**
   * 灯 + 地上那圈光。
   *
   * 单独拿出来是因为它跟款式走：弯臂灯的灯头偏在杆子侧面，
   * 光得挂在 `inst.head` 上，挂到杆顶就成「灯在顶上、光圈在脚边」。
   */
  private makeLampRig(inst: LampModel): THREE.Group {
    const rig = new THREE.Group()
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
    const bx = halfX * 0.86
    const bz = halfZ * 0.86
    let box = this.bedBoxById.get(bed.id)
    if (!box) {
      box = {
        minX: bed.x - bx,
        maxX: bed.x + bx,
        minZ: bed.z - bz,
        maxZ: bed.z + bz,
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
    const curb = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 0.17, 22), this.curbMat)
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

  private buildDecorSpots(): void {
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

  private buildScenery(): void {
    const hillGeo = (r: number, hgt: number): THREE.SphereGeometry => {
      const geo = new THREE.SphereGeometry(r, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2)
      const pos = geo.attributes.position
      if (!pos) return geo
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i)
        const y = pos.getY(i)
        const z = pos.getZ(i)
        const n = 1 + 0.09 * Math.sin(x * 0.11 + z * 0.17) + 0.06 * Math.cos(z * 0.23 - x * 0.07)
        pos.setXYZ(i, x * n, y * n, z * n)
      }
      geo.scale(1, hgt / r, 1)
      geo.computeVertexNormals()
      return geo
    }

    const hillsFar: [number, number, number, number, number][] = [
      [-210, -380, 150, 50, 0x8fa87c],
      [180, -430, 175, 60, 0x93ab7f],
      [330, -120, 145, 44, 0x96ae82],
      [-340, -70, 155, 46, 0x93ab7f],
      [30, -480, 205, 68, 0x8ca677],
      [-100, 310, 175, 50, 0x99b086],
      [290, 290, 145, 40, 0x9ab388],
    ]
    hillsFar.forEach(([x, z, r, hgt, color]) => {
      const m = new THREE.Mesh(
        hillGeo(r, hgt),
        new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true }),
      )
      m.position.set(x, -4, z)
      this.root.add(m)
    })

    const hillsNear: [number, number, number, number][] = [
      [-32, -34, 24, 4.0],
      [34, -30, 22, 3.6],
      [-34, 22, 20, 3.2],
      [36, 18, 21, 3.4],
    ]
    hillsNear.forEach(([x, z, r, hgt]) => {
      const m = new THREE.Mesh(
        hillGeo(r, hgt),
        new THREE.MeshStandardMaterial({ color: 0x8fb768, roughness: 1, flatShading: true }),
      )
      m.position.set(x, -1, z)
      this.root.add(m)
    })

    // 院墙外的树林：把镇子围起来，从路上看出去不会是一整片空草地
    const trees: [number, number, number][] = [
      [-19, 22, 1.0], [-24, 12, 0.9], [-20, 2, 1.1], [-25, -10, 1.0],
      [19, 24, 0.95], [24, 14, 1.05], [20, 2, 0.95], [26, -8, 1.1],
      [-18, -22, 1.0], [18, -21, 1.05], [-9, 24, 0.85], [9, 26, 0.9],
      [-30, -24, 1.2], [32, -24, 1.2], [-33, 16, 1.25], [34, 18, 1.2],
      [-11, -30, 1.15], [13, -31, 1.1], [-28, 32, 1.2], [30, 33, 1.15],
      [-44, -6, 1.3], [46, 4, 1.3], [0, 36, 1.2], [5, -40, 1.25],
    ]
    trees.forEach(([x, z, s]) => {
      const t = createBuilding('tree')
      t.scale.setScalar(s)
      t.position.set(x, 0, z)
      t.rotation.y = x * 0.73 + z * 0.31
      this.root.add(t)
    })

    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1,
      flatShading: true,
      emissive: 0xffffff,
      emissiveIntensity: 0.34,
    })
    const clouds: [number, number, number, number][] = [
      [-70, 46, -120, 1.5], [40, 52, -150, 1.2], [130, 40, -40, 1.3],
      [-130, 44, 30, 1.1], [10, 56, 140, 1.4], [-40, 48, 120, 1.0],
      [90, 50, 90, 1.15],
    ]
    clouds.forEach(([x, y, z, s]) => {
      const c = new THREE.Group()
      const puffs: [number, number, number, number][] = [
        [0, 0, 0, 7],
        [7.5, -1.4, 1.2, 5],
        [-7, -1.8, -0.8, 4.4],
        [3, 2.2, -1, 4.6],
        [-3.2, 2.6, 1.4, 3.6],
      ]
      puffs.forEach(([px, py, pz, pr]) => {
        const g = new THREE.IcosahedronGeometry(pr * s, 1)
        const mm = new THREE.Mesh(g, cloudMat)
        mm.position.set(px * s, py * s * 0.6, pz * s)
        mm.scale.set(1, 0.74, 1)
        c.add(mm)
      })
      c.position.set(x, y, z)
      this.root.add(c)
    })
  }

  /* ------------------------------------------------------ 植被 */

  private buildNatureLayer(): void {
    buildNature(this.root, { laneSamples: this.laneSamples })
  }

  /* ------------------------------------------------------ 指引光斑 */

  private buildBeacon(): THREE.Group {
    const g = new THREE.Group()

    const glowGeo = new THREE.PlaneGeometry(7.4, 7.4)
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

  private updateGrowing(dt: number): void {
    if (this.growing.length === 0) return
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
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
    const padGeo = new THREE.PlaneGeometry(size + 0.9, size + 0.9)
    padGeo.rotateX(-Math.PI / 2)
    const pad = new THREE.Mesh(padGeo, padMat)
    pad.position.y = 0.016
    pad.receiveShadow = true

    const postMat = new THREE.MeshStandardMaterial({ color: 0xb08a60, roughness: 0.95 })
    const outline = new THREE.Group()
    const postGeo = new THREE.BoxGeometry(0.12, 0.34, 0.12)
    postGeo.translate(0, 0.17, 0)
    const capMat = new THREE.MeshStandardMaterial({ color: 0xe0c69c, roughness: 0.9 })
    const corner = size / 2 - 0.1
    ;[
      [-corner, -corner],
      [corner, -corner],
      [-corner, corner],
      [corner, corner],
    ].forEach(([x, z]) => {
      const p = new THREE.Mesh(postGeo, postMat)
      p.position.set(x ?? 0, 0, z ?? 0)
      p.castShadow = true
      outline.add(p)
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.16), capMat)
      cap.position.set(x ?? 0, 0.35, z ?? 0)
      outline.add(cap)
    })

    const fillMat = new THREE.MeshBasicMaterial({
      map: plotPadMap(),
      color: 0xfff0cf,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
    const fill = new THREE.Mesh(padGeo.clone(), fillMat)
    fill.position.y = 0.052

    const tuft = new THREE.Group()
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0xb8b1a0,
      roughness: 1,
      metalness: 0,
      flatShading: true,
    })
    const stoneGeo = new THREE.IcosahedronGeometry(0.11, 0)
    const spots: [number, number, number][] = [
      [-1.3, -1.0, 1.0], [1.1, -1.3, 0.85], [-1.2, 1.1, 0.9],
      [1.3, 1.2, 0.75], [0.2, -0.3, 0.8], [-0.6, 1.5, 0.7],
    ]
    spots.forEach(([x, z, s]) => {
      const m = new THREE.Mesh(stoneGeo, stoneMat)
      m.position.set(x, 0.05 * s, z)
      m.scale.set(s, s * 0.55, s * 0.85)
      m.rotation.set(s * 0.3, x * 2.1 + z * 0.7, z * 0.2)
      m.castShadow = true
      tuft.add(m)
    })

    const pick = new THREE.Mesh(
      new THREE.CircleGeometry(2.5, 18),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    )
    pick.geometry.rotateX(-Math.PI / 2)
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
   */
  setHighlight(plotId: string | null, activeIds: string[]): void {
    this.plots.forEach((v, id) => {
      const isActive = activeIds.includes(id)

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
    return g
  }
}
