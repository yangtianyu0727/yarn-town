/**
 * 室内房间。
 *
 * 六个 GLB 都是封闭外壳：内部没有地面、没有内墙，材质还是单面的，
 * 把相机直接塞进去只会看穿墙皮、看见外面的草地。
 *
 * 所以「进屋」的做法是 —— 在房子原来的位置搭一间屋子，
 * 进屋的一瞬间把外壳藏掉、把屋子（连同里面的灯）亮出来。
 * 位置就在原地，于是从窗子望出去看见的是**真正的村道**，不是贴图。
 *
 * 六间共用一套骨架（尺寸、门窗位置、吊灯全一样，房间 5.2 × 4.4 × 2.72），
 * 只有木地板色、墙裙色、地垫色不同 —— 按房子各自的气质配。
 */
import * as THREE from 'three'
import { lcg } from './rng'
import type { FurniId, FurniSlot, HouseDef, ShelfStyle, TableStyle } from '../design'
import { FURNI, SLOT_ORDER } from '../design'
import { createFurni, type FurniPalette } from './furniture'
import { instantiateShelf, type ShelfModel } from './shelves'
import { instantiateTable, type TableModel } from './tables'
import type { AABB } from './player'
import { yarnify, yarnifyAuto, YARN_ROOM } from './yarn'

/** 室内尺寸（米）。门永远开在本地 +Z 那一面 */
export const ROOM = {
  /** 面宽（沿本地 X） */
  w: 5.2,
  /** 进深（沿本地 Z） */
  d: 4.4,
  /** 层高 */
  h: 2.72,
  /** 门洞宽 / 高 */
  doorW: 1.1,
  doorH: 2.05,
  /** 墙厚 */
  wall: 0.16,
  /** 墙裙高度 */
  dado: 1.0,
  /** 地板顶面标高：镇子的草地铺在 y≈0，室内地板必须抬起来才不会闪面 */
  floorY: 0.05,
  /** 窗台高 / 窗高 / 窗宽（窗台必须高过墙裙，不然窗子下半截会被墙裙吃掉） */
  winY: 1.06,
  winH: 1.0,
  winW: 1.0,
}

export interface RoomStyle {
  /** 木色名，进屋时显示在房名下面 */
  name: string
  floor: number
  dado: number
  wall: number
  /** 门口地垫 */
  mat: number
}

const STYLES: Record<HouseDef['file'], RoomStyle> = {
  a: { name: '胡桃木', floor: 0x8a5a3a, dado: 0x6b452c, wall: 0xf3e9d8, mat: 0x8d3f34 },
  b: { name: '灰木', floor: 0x9a9081, dado: 0x6e685c, wall: 0xefeadd, mat: 0x4f6b57 },
  c: { name: '松木', floor: 0xc9a877, dado: 0x8e6b48, wall: 0xf6eedd, mat: 0xa8553f },
  d: { name: '樱桃木', floor: 0xb87a56, dado: 0x8a5137, wall: 0xf4e7e0, mat: 0xc07b93 },
  e: { name: '橡木', floor: 0xb98c5f, dado: 0x7c5636, wall: 0xf5eddd, mat: 0x9c5a3c },
  f: { name: '深胡桃', floor: 0x6f4a3b, dado: 0x4f3229, wall: 0xf0e6dc, mat: 0x6b4a72 },
}

/** 按房子的风格取这套木色；六栋房各有一套，索引键就是文件名 */
export function roomStyleOf(def: HouseDef): RoomStyle {
  return STYLES[def.file]
}

export interface BuiltRoom {
  def: HouseDef
  /** 屋子本体，默认隐藏 */
  group: THREE.Group
  /** 房子外壳，进屋时要藏起来 */
  shell: THREE.Object3D
  /** 四面墙的碰撞盒（世界坐标） */
  boxes: AABB[]
  /** 门的世界坐标与朝外法线，用来判断玩家是不是站在门口 */
  door: { x: number; z: number; fx: number; fz: number }
  /** 进屋落点（门内 1.1m，面朝屋里） */
  inside: { x: number; z: number; yaw: number }
  /** 出门落点（门外 1.8m，刚走出房檐，面朝街道） */
  outside: { x: number; z: number; yaw: number }
  /** 木色名 */
  wood: string
  /** 四个家具位现在摆的是什么（没摆就不在这个 Map 里） */
  readonly furni: Map<FurniSlot, FurniId>
  /** 家具的碰撞盒（世界坐标，按位）。地毯不挡路，不出盒 */
  readonly furniBoxes: Map<FurniSlot, AABB>
  arrange(layout:import('../neighborhood').Layout):void
  piece(id:FurniId):THREE.Group
  /** 现在摆着的书架是哪一款（没摆书架就是 null） */
  readonly shelfStyleNow: () => ShelfStyle | null
  /** 现在摆着的桌子是哪一款（没摆桌子就是 null） */
  readonly tableStyleNow: () => TableStyle | null
  /** 往某个位摆一件家具；传 null 就是清空这个位 */
  placeFurni(slot: FurniSlot, id: FurniId | null): void
  /**
   * 书架模型晚到时把墙上那个重摆一遍。
   *
   * 存档里的书架在屋子建出来那一刻就摆了，那时两个 GLB 还没下完，
   * 只能先拿程序化的老书架顶着。模型到了必须整间重摆 ——
   * 按「位子空着才补」判断的话，兜底书架已经把位子占住了，永远换不上。
   */
  refreshShelf(): void
  /** 桌子模型晚到时把屋里那张重摆一遍（跟 `refreshShelf` 同一个道理） */
  refreshTable(): void
  /** 墙体盒 + 家具盒，进房间后玩家按这一组碰撞 */
  allBoxes(): AABB[]
}

/** 房间要从外面借的两样东西（都做成闭包，读的是调用那一刻的世界状态） */
export interface RoomDeps {
  /** 书架模型库；还没下完就是 null */
  shelfLib: () => Map<ShelfStyle, ShelfModel> | null
  /** 这间屋现在该用哪一款书架（来自存档） */
  shelfStyle: () => ShelfStyle
  /** 桌子模型库；还没下完就是 null */
  tableLib: () => Map<TableStyle, TableModel> | null
  /** 这间屋现在该用哪一款桌子（来自存档） */
  tableStyle: () => TableStyle
}


/* ------------------------------------------------------ 家具位 */

/**
 * 四个家具位的锚点（房间本地坐标：房间中心为原点，门在 +Z）。
 *
 * 位置是照着一间屋子实走一圈定的：门口到窗前要留出过道，
 * 所以大件全贴着后墙和左墙、地毯铺在过道旁边而不是正中央、
 * 屋角那一块留给灯。站门口一眼看过去，三面都有东西，中间还走得开人。
 */
const SLOT_ANCHOR: Record<FurniSlot, { x: number; z: number; rot: number }> = {
  main: { x: -1.02, z: -1.32, rot: 0 },
  wall: { x: -2.16, z: 0.55, rot: Math.PI / 2 },
  floor: { x: 0.45, z: 0.55, rot: 0 },
  corner: { x: 2.02, z: -1.48, rot: -2.2 },
}

/**
 * 「靠墙」位离左墙内皮的远近（米）。
 *
 * `wall` 的锚点在 x = -2.16，左墙内皮在 -2.60，中间正好 0.44。
 * 书架换成了 GLB，进深每款不一样（0.56 / 0.87），不能再像程序化那款一样
 * 傻站在锚点上 —— 得按自己的进深往前推，让**背板贴着墙**，
 * 不然展示柜会在离墙 20cm 的空中悬着。
 */
const WALL_GAP = ROOM.w / 2 - Math.abs(SLOT_ANCHOR.wall.x)

/**
 * 桌子后沿离后墙多远（米）。
 *
 * 四款进深差一倍（床头柜 0.22、书桌 0.49），不能都怼在锚点上 ——
 * 浅的会退到屋子当中、深的会顶穿墙皮。按**后沿对齐**往前推，
 * 桌子之间背面在一条线上，前面参差是应该的。
 * 留 0.45 是给桌子背后那点空隙，不贴死墙皮。
 */
const MAIN_GAP = 0.45

/** 「后墙」位的锚点到后墙内皮有多远（米）。桌子按这个算出该退多少 */
const MAIN_WALL = ROOM.d / 2 - Math.abs(SLOT_ANCHOR.main.z)


/**
 * 递归释放一棵子树的几何与材质。
 *
 * 只对**一次性**的程序化对象安全：几何 / 材质是这棵树独占的。
 * GLB 克隆（书架、桌子）的几何材质和模型库共享，绝不能走这里 ——
 * 一 dispose，别处几十个还站着的实例会当场变白模。所以 placeFurni
 * 换款时对 GLB 子节点要额外小心（见调用处）。
 */
function disposeTree(o: THREE.Object3D): void {
  o.traverse((n) => {
    if (n instanceof THREE.Mesh) {
      n.geometry.dispose()
      const m = n.material
      if (Array.isArray(m)) m.forEach((x) => x.dispose())
      else m.dispose()
    }
  })
}

/* ------------------------------------------------------------ 木地板 */

// 固定种子而不是 `Math.random`：每块木地板的花纹每次生成都一致，
// 不然同一间屋每次进出的板子深浅都变，像换了个地板（实现见 rng.ts）。
/**
 * 木地板纹理：一张 512² 代表 1.4m × 1.4m，横铺 10 条 0.14m 的板。
 *
 * 只画底色会像塑料地板，所以每条板要有三样东西：
 * 色差（同一种木头的板子深浅不一）、木纹（沿板长方向的细波浪线）、
 * 板缝与错开 的板端接缝。这三样一起才读得出「木地板」。
 */
function plankTexture(base: number): THREE.Texture {
  const S = 512
  const canvas = document.createElement('canvas')
  canvas.width = S
  canvas.height = S
  const g = canvas.getContext('2d')
  if (!g) return new THREE.Texture()

  const col = new THREE.Color(base)
  const rnd = lcg(0x5eed + base)

  g.fillStyle = `#${col.clone().multiplyScalar(0.94).getHexString()}`
  g.fillRect(0, 0, S, S)

  const rows = 10
  const rh = S / rows
  for (let i = 0; i < rows; i += 1) {
    const y = i * rh
    const shade = 0.9 + rnd() * 0.2
    g.fillStyle = `#${col.clone().multiplyScalar(shade).getHexString()}`
    g.fillRect(0, y + 1, S, rh - 1)

    // 木纹：沿板长方向的细波浪
    for (let n = 0; n < 7; n += 1) {
      const gy = y + 2 + rnd() * (rh - 4)
      g.strokeStyle = `rgba(60, 34, 16, ${(0.05 + rnd() * 0.09).toFixed(3)})`
      g.lineWidth = 0.8 + rnd() * 1.4
      g.beginPath()
      g.moveTo(0, gy)
      for (let x = 0; x <= S; x += 24) {
        g.lineTo(x, gy + Math.sin(x * 0.018 + i * 1.7) * 1.6 + (rnd() - 0.5) * 1.8)
      }
      g.stroke()
    }

    // 板缝
    g.strokeStyle = 'rgba(48, 26, 12, 0.26)'
    g.lineWidth = 1.4
    g.beginPath()
    g.moveTo(0, y)
    g.lineTo(S, y)
    g.stroke()

    // 板端接缝（错缝）
    const cut = rnd() * S
    g.strokeStyle = 'rgba(48, 26, 12, 0.2)'
    g.lineWidth = 1.2
    g.beginPath()
    g.moveTo(cut, y + 1)
    g.lineTo(cut, y + rh)
    g.stroke()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/* ------------------------------------------------------------ 小工具 */

/** 一块长方体（宽高深 + 材质 + 位置），房间的墙、梁、家具底座都靠它拼 */
function box(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
  m.position.set(x, y, z)
  return m
}

interface Hole {
  /** 洞中心（沿墙长方向） */
  c: number
  w: number
  y0: number
  y1: number
}

/**
 * 一面挖了洞的墙：用上下左右四块拼，凑出一个真正的洞口。
 *
 * 为什么不用贴图假装有窗：玩家要能从窗里看见**外面真实的街道**，
 * 那就必须真的把墙挖穿，中间只留一片几乎透明的玻璃。
 * 墙沿着本地 X 铺，厚沿 Z，要装到侧面就整体绕 Y 转 90°。
 */
function wallWithWindow(
  len: number,
  height: number,
  t: number,
  hole: Hole,
  wallMat: THREE.Material,
  frameMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group()
  const leftW = hole.c - hole.w / 2 + len / 2
  const rightW = len / 2 - (hole.c + hole.w / 2)
  if (leftW > 0.001) g.add(box(leftW, height, t, wallMat, -len / 2 + leftW / 2, height / 2, 0))
  if (rightW > 0.001) g.add(box(rightW, height, t, wallMat, len / 2 - rightW / 2, height / 2, 0))
  if (hole.y0 > 0.001) g.add(box(hole.w, hole.y0, t, wallMat, hole.c, hole.y0 / 2, 0))
  g.add(box(hole.w, height - hole.y1, t, wallMat, hole.c, (height + hole.y1) / 2, 0))

  const fr = 0.055
  const midY = (hole.y0 + hole.y1) / 2
  // 窗框
  g.add(box(hole.w + fr * 2, fr, t * 0.8, frameMat, hole.c, hole.y1, 0))
  g.add(box(hole.w + fr * 2, fr, t * 0.8, frameMat, hole.c, hole.y0, 0))
  g.add(box(fr, hole.y1 - hole.y0, t * 0.8, frameMat, hole.c - hole.w / 2, midY, 0))
  g.add(box(fr, hole.y1 - hole.y0, t * 0.8, frameMat, hole.c + hole.w / 2, midY, 0))
  // 十字窗格
  g.add(box(fr * 0.65, hole.y1 - hole.y0, t * 0.5, frameMat, hole.c, midY, 0))
  g.add(box(hole.w, fr * 0.65, t * 0.5, frameMat, hole.c, midY, 0))

  // 玻璃：几乎全透，只留一层很淡的反光
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(hole.w, hole.y1 - hole.y0),
    new THREE.MeshStandardMaterial({
      color: 0xd8e9f2,
      transparent: true,
      opacity: 0.14,
      roughness: 0.08,
      metalness: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  )
  glass.position.set(hole.c, midY, 0)
  g.add(glass)
  return g
}

/**
 * 门那一面墙：中间挖一个门洞，装门框、门槛，再挂一扇半开的门。
 *
 * 门是「开着的」——你都推门进来了，回头看见一扇关死的门会很怪。
 */
function wallWithDoor(
  len: number,
  height: number,
  t: number,
  wallMat: THREE.Material,
  frameMat: THREE.Material,
  doorMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group()
  const dw = ROOM.doorW
  const dh = ROOM.doorH
  const side = (len - dw) / 2
  g.add(box(side, height, t, wallMat, -(dw / 2 + side / 2), height / 2, 0))
  g.add(box(side, height, t, wallMat, dw / 2 + side / 2, height / 2, 0))
  g.add(box(dw, height - dh, t, wallMat, 0, (height + dh) / 2, 0))

  const fw = 0.09
  g.add(box(fw, dh + fw, t * 1.25, frameMat, -dw / 2 - fw / 2, (dh + fw) / 2, 0))
  g.add(box(fw, dh + fw, t * 1.25, frameMat, dw / 2 + fw / 2, (dh + fw) / 2, 0))
  g.add(box(dw + fw * 2, fw, t * 1.25, frameMat, 0, dh + fw / 2, 0))

  // 门槛
  g.add(box(dw + 0.16, 0.07, t * 1.6, frameMat, 0, 0.035, 0))

  // 门扇：挂在左门柱上，往屋里开 60°
  const hinge = new THREE.Group()
  hinge.position.set(-dw / 2 + 0.02, 0, 0)
  hinge.rotation.y = 1.62
  const leafW = dw - 0.06
  const leaf = box(leafW, dh - 0.05, 0.05, doorMat, leafW / 2, (dh - 0.05) / 2, 0)
  hinge.add(leaf)
  const knob = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xd9b15e, roughness: 0.35, metalness: 0.55 }),
  )
  knob.position.set(leafW - 0.16, 1.02, 0.06)
  hinge.add(knob)
  g.add(hinge)

  return g
}

/* ------------------------------------------------------------ 房间 */

/**
 * 搭一间屋子并摆到房子原位。
 *
 * `halfX` 是房子外壳沿「正面方向」的半深，用它把室内门框和门口石阶对齐 ——
 * 不对齐的话，出门会落在离石阶半米远的草地上。
 */
export function buildRoom(
  def: HouseDef,
  halfX: number,
  root: THREE.Object3D,
  shell: THREE.Object3D,
  deps: RoomDeps,
): BuiltRoom {
  const style = roomStyleOf(def)
  const { h, wall, doorW, dado, floorY } = ROOM

  // 六间同骨架：尺寸一律用 ROOM，不跟着外壳缩放。
  // 跟着缩会出问题 —— 每栋房进深不同，房间一挤，站在门内抬头就是一面墙。
  // 外壳外面贴太近的装饰（盆栽、花坛）统一在 world 里让开，见 ensureRoomClearance()。
  const w = ROOM.w
  const d = ROOM.d

  const wallMat = new THREE.MeshStandardMaterial({ color: style.wall, roughness: 0.96 })
  wallMat.name = 'resident-wall'
  const dadoMat = new THREE.MeshStandardMaterial({ color: style.dado, roughness: 0.82 })
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0xf8efdc, roughness: 0.97 })
  const beamMat = new THREE.MeshStandardMaterial({ color: 0x8a6244, roughness: 0.86 })
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x7a5133, roughness: 0.8 })
  const doorMat = new THREE.MeshStandardMaterial({ color: style.dado, roughness: 0.78 })
  const matMat = new THREE.MeshStandardMaterial({ color: style.mat, roughness: 1 })

  const group = new THREE.Group()
  group.name = `room-${def.id}`

  // 家具的木色就是这间屋子的地板色 —— 松木屋摆松木桌、深胡桃屋摆深胡桃桌。
  // 别在这一步提亮：颜色是线性空间插的，提 12% 换到 sRGB 就白了一大截，
  // 深胡桃的桌子会被照成一盘奶油。
  const palette: FurniPalette = {
    wood: style.floor,
    woodDark: style.dado,
    cloth: style.mat,
  }

  /* 地板：横铺，条纹沿面宽方向 */
  const tex = plankTexture(style.floor)
  tex.repeat.set(w / 1.4, d / 1.4)
  const floorMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72 })

  // 屋内所有大面（墙、墙裙、顶、门、地板、地垫）一起裹毛线。
  // 不裹的话，院子里是织物、推门进屋突然变成光滑乳胶漆墙，那一下特别跳。
  // 家具、书架、桌子各自的 loader 已经在自己的入口处理了，这里只管建筑面。
  //
  // 必须写在 floorMat 之后：地板材质是这行上面才声明的，
  // 早一行引用就是 TDZ（ReferenceError: Cannot access before initialization）。
  for (const m of [wallMat, dadoMat, ceilMat, doorMat, floorMat, matMat]) {
    yarnify(m, YARN_ROOM)
  }
  group.add(box(w + wall * 2, 0.12, d + wall * 2, floorMat, 0, floorY - 0.06, 0))

  /* 墙：三面开窗（正对门那面居中、两侧错开），前墙开门 */
  const backWin = wallWithWindow(
    w + wall * 2,
    h,
    wall,
    { c: 0, w: 1.3, y0: 1.12, y1: 2.02 },
    wallMat,
    frameMat,
  )
  backWin.position.set(0, 0, -d / 2 - wall / 2)
  group.add(backWin)

  const winHole: Hole = { c: -0.75, w: ROOM.winW, y0: ROOM.winY, y1: ROOM.winY + ROOM.winH }
  const leftWall = wallWithWindow(d, h, wall, winHole, wallMat, frameMat)
  leftWall.rotation.y = Math.PI / 2
  leftWall.position.set(-w / 2 - wall / 2, 0, 0)
  group.add(leftWall)

  const rightWall = wallWithWindow(d, h, wall, winHole, wallMat, frameMat)
  rightWall.rotation.y = -Math.PI / 2
  rightWall.position.set(w / 2 + wall / 2, 0, 0)
  group.add(rightWall)

  const front = wallWithDoor(w + wall * 2, h, wall, wallMat, frameMat, doorMat)
  front.position.set(0, 0, d / 2 + wall / 2)
  group.add(front)

  /* 墙裙：贴墙的薄板，避开门洞 */
  const dt = 0.05
  group.add(box(w, dado, dt, dadoMat, 0, dado / 2, -d / 2 + dt / 2))
  group.add(box(dt, dado, d, dadoMat, -w / 2 + dt / 2, dado / 2, 0))
  group.add(box(dt, dado, d, dadoMat, w / 2 - dt / 2, dado / 2, 0))
  const sideDado = (w - doorW) / 2
  group.add(box(sideDado, dado, dt, dadoMat, -(doorW / 2 + sideDado / 2), dado / 2, d / 2 - dt / 2))
  group.add(box(sideDado, dado, dt, dadoMat, doorW / 2 + sideDado / 2, dado / 2, d / 2 - dt / 2))

  /* 踢脚线：墙裙和地板硬碰硬太生硬，一条深色压边把两者分开 */
  const kickMat = new THREE.MeshStandardMaterial({ color: 0x5c3f2a, roughness: 0.8 })
  const kt = 0.03
  group.add(box(w, 0.12, kt, kickMat, 0, floorY + 0.06, -d / 2 + dt + kt / 2))
  group.add(box(kt, 0.12, d, kickMat, -w / 2 + dt + kt / 2, floorY + 0.06, 0))
  group.add(box(kt, 0.12, d, kickMat, w / 2 - dt - kt / 2, floorY + 0.06, 0))
  group.add(
    box(sideDado, 0.12, kt, kickMat, -(doorW / 2 + sideDado / 2), floorY + 0.06, d / 2 - dt - kt / 2),
  )
  group.add(
    box(sideDado, 0.12, kt, kickMat, doorW / 2 + sideDado / 2, floorY + 0.06, d / 2 - dt - kt / 2),
  )

  /* 天花板 + 三根木梁 */
  group.add(box(w + wall * 2, 0.14, d + wall * 2, ceilMat, 0, h + 0.07, 0))
  for (const bx of [-1.6, 0, 1.6]) {
    group.add(box(0.16, 0.19, d + wall * 2, beamMat, bx, h - 0.095, 0))
  }

  /* 门口地垫 */
  group.add(box(1.0, 0.02, 0.62, matMat, 0, floorY + 0.011, d / 2 - 0.46))

  /* 吊灯 + 灯光 */
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x3b2f24, roughness: 0.9 })
  const shadeMat = new THREE.MeshStandardMaterial({
    color: 0xf3e6c8,
    roughness: 0.55,
    emissive: 0x6b5326,
    emissiveIntensity: 0.4,
    side: THREE.DoubleSide,
  })
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.72, 6), cableMat)
  cable.position.set(-w * 0.17, h - 0.36, -0.4)
  group.add(cable)

  const shade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.22, 0.2, 16, 1, true),
    shadeMat,
  )
  shade.position.set(-w * 0.17, h - 0.82, -0.4)
  group.add(shade)

  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 10, 8),
    new THREE.MeshStandardMaterial({
      color: 0xfff0c8,
      emissive: 0xffd489,
      emissiveIntensity: 2.2,
      roughness: 0.6,
    }),
  )
  bulb.position.set(-w * 0.17, h - 0.88, -0.4)
  group.add(bulb)

  // 吊灯是室内的主光。屋子有天花板，外面的太阳照不进来，
  // 没有这盏灯整个房间就是黑的。
  const lamp = new THREE.PointLight(0xffd9a3, 6.5, 10, 1.7)
  lamp.position.set(-w * 0.17, h - 0.95, -0.4)
  group.add(lamp)

  // 补底光：只照亮屋内（这盏灯的父级不可见时不会被渲染器收集，
  // 所以站在屋外时它不会影响镇子的光照）
  group.add(new THREE.AmbientLight(0xffeedd, 0.42))

  // 窗光：模拟天光从窗口漫进来，不然窗边一圈死黑
  for (const sx of [-1, 1]) {
    const winLight = new THREE.PointLight(0xdfefff, 1.6, 5.5, 2)
    winLight.position.set(sx * (w / 2 - 0.6), 1.45, -0.75)
    group.add(winLight)
  }

  /* 家具位：四个空 Group 先摆好位置，买了什么就往里塞什么 */
  const holders = new Map<FurniSlot, THREE.Group>()
  for (const key of SLOT_ORDER) {
    const a = SLOT_ANCHOR[key]
    const h = new THREE.Group()
    h.name = `slot-${def.id}-${key}`
    h.position.set(a.x, floorY, a.z)
    h.rotation.y = a.rot
    group.add(h)
    holders.set(key, h)
  }

  /* 摆到房子原位：门和外壳的门对齐 */
  // 房间结构里还散着一批上面那行 for 没覆盖的材质：窗框、门框、门槛、房梁、
  // 踢脚线、吊灯线、灯罩 —— 它们在 451–538 才一个个 new 出来，所以整组再扫一遍。
  // 玻璃（透明 0.14）和灯泡（自发光 2.2）会被 yarnifyAuto 的判据跳过，不用单列；
  // 门把手照织，毛线把手反而更像手作。
  yarnifyAuto(group, YARN_ROOM)

  const offsetZ = halfX - d / 2
  const cos = Math.cos(def.rotY)
  const sin = Math.sin(def.rotY)
  const cx = def.x + offsetZ * sin
  const cz = def.z + offsetZ * cos

  group.position.set(cx, 0, cz)
  group.rotation.y = def.rotY
  group.visible = false
  root.add(group)
  group.updateMatrixWorld(true)

  /* 世界坐标：本地 → 世界 */
  const toWorld = (lx: number, lz: number): { x: number; z: number } => ({
    x: cx + lx * cos + lz * sin,
    z: cz - lx * sin + lz * cos,
  })

  const absC = Math.abs(cos)
  const absS = Math.abs(sin)
  const wallBox = (bx: number, bz: number, hw: number, hd: number): AABB => {
    const p = toWorld(bx, bz)
    return {
      minX: p.x - (hw * absC + hd * absS),
      maxX: p.x + (hw * absC + hd * absS),
      minZ: p.z - (hw * absS + hd * absC),
      maxZ: p.z + (hw * absS + hd * absC),
    }
  }

  const boxes: AABB[] = [
    wallBox(0, -d / 2 - wall / 2, w / 2 + wall, wall / 2),
    wallBox(-w / 2 - wall / 2, 0, wall / 2, d / 2),
    wallBox(w / 2 + wall / 2, 0, wall / 2, d / 2),
    wallBox(0, d / 2 + wall / 2, w / 2 + wall, wall / 2),
  ]

  const doorLocal = toWorld(0, d / 2)
  // 进屋落点：门内 1.9m，接近房间正中。原来站在门内 1.1m（刚跨进门），
  // 第三人称的固定机位挂着门墙看进去，角色正好在镜头脚下 —— 挪到中间才有构图
  const inLocal = toWorld(0, d / 2 - 1.9)
  const outLocal = toWorld(0, d / 2 + (def.id === 'h6' ? .95 : 1.8))

  const furni = new Map<FurniSlot, FurniId>()
  const furniBoxes = new Map<FurniSlot, AABB>()
  let shelfNow: ShelfStyle | null = null
  let tableNow: TableStyle | null = null

  /**
   * 往某个位摆一件家具。
   *
   * 先拆旧的再摆新的：同一个位只放一件，换款式就是把旧的扔掉。
   * 碰撞盒跟着一起算 —— 书架两米高，人能从书里穿过去就太出戏了；
   * 地毯按 hw/hd = 0 处理，压根不出盒，踩上去是应该的。
   *
   * 书架是唯一走 GLB 的家具：模型没下完时先摆程序化那款顶着，
   * 等 `refreshShelf()` 把它们换掉。
   */
  const placeFurni = (slot: FurniSlot, id: FurniId | null): void => {
    const holder = holders.get(slot)
    if (!holder) return
    for (const child of [...holder.children]) {
      holder.remove(child)
      if (!child.userData.sharedModel) disposeTree(child)
    }
    furniBoxes.delete(slot)
    furni.delete(slot)
    shelfNow = null
    tableNow = null
    if (!id) return

    const fd = FURNI[id]
    if (!fd) return

    // 书架：从库里克隆一款，背板推到墙皮上
    if (id === 'shelf') {
      const lib = deps.shelfLib()
      const style = deps.shelfStyle()
      const inst = lib ? instantiateShelf(lib, style) : null
      if (inst) {
        const backZ = -WALL_GAP + inst.halfZ
        inst.group.position.z = backZ
        holder.add(inst.group)
        furni.set(slot, id)
        shelfNow = style
        writeBox(slot, inst.halfX, inst.halfZ, backZ)
        return
      }
    }

    // 桌子：从库里克隆一款，后沿对到离后墙 0.45m 那条线上
    if (id === 'table') {
      const lib = deps.tableLib()
      const style = deps.tableStyle()
      const inst = lib ? instantiateTable(lib, style) : null
      if (inst) {
        // 注意这是**锚点本地的偏移**，不是房间坐标 ——
        // 锚点在 (x, -1.32)，直接写房间坐标的话桌子会被推到墙外面去。
        const backZ = inst.halfZ - (MAIN_WALL - MAIN_GAP)
        inst.group.position.z = backZ
        holder.add(inst.group)
        furni.set(slot, id)
        tableNow = style
        writeBox(slot, inst.halfX, inst.halfZ, backZ)
        return
      }
    }

    holder.add(createFurni(id, palette))
    furni.set(slot, id)
    if (fd.hw <= 0 || fd.hd <= 0) return
    writeBox(slot, fd.hw, fd.hd, 0)
  }

  /**
   * 算这个位的碰撞盒（世界坐标）。
   *
   * `hw/hd` 是**本地**的半宽 / 半深，`oz` 是本地 Z 上的偏移（书架要贴墙，
   * 中心被推到了锚点前面）。位子本身转了 `a.rot`，房间又整体转了 `def.rotY`，
   * 两层都要投过去，不然斜着摆的屋角家具会有一圈撞不到的空气墙。
   */
  const writeBox = (slot: FurniSlot, hw: number, hd: number, oz: number): void => {
    const a = SLOT_ANCHOR[slot]
    const p = toWorld(a.x, a.z + oz)
    const ex = hw * Math.abs(Math.cos(a.rot)) + hd * Math.abs(Math.sin(a.rot))
    const ez = hw * Math.abs(Math.sin(a.rot)) + hd * Math.abs(Math.cos(a.rot))
    const wx = ex * absC + ez * absS
    const wz = ex * absS + ez * absC
    furniBoxes.set(slot, {
      minX: p.x - wx,
      maxX: p.x + wx,
      minZ: p.z - wz,
      maxZ: p.z + wz,
    })
  }

  const loose = new THREE.Group()
  loose.name='placed-items'
  group.add(loose)
  let placed:AABB[]=[]
  function piece(id:FurniId){
    const shelf=deps.shelfLib(), table=deps.tableLib()
    const model=id==='shelf' && shelf ? instantiateShelf(shelf,deps.shelfStyle())?.group :
      id==='table' && table ? instantiateTable(table,deps.tableStyle())?.group : null
    const obj=model ?? createFurni(id,palette)
    if (model) obj.userData.sharedModel = true
    const center=new THREE.Box3().setFromObject(obj,true).getCenter(new THREE.Vector3())
    obj.position.x-=center.x;obj.position.z-=center.z
    const pivot=new THREE.Group();pivot.add(obj);pivot.name=id
    pivot.userData.sharedModel = obj.userData.sharedModel
    return pivot
  }
  function arrange(layout:import('../neighborhood').Layout){
    holders.forEach(h=>h.visible=false)
    for (const child of [...loose.children]) {
      loose.remove(child)
      if (!child.userData.sharedModel) disposeTree(child)
    }
    placed=[]
    for(const [key,pos] of Object.entries(layout)){
      const id=key as FurniId
      if(!FURNI[id])continue
      const obj=piece(id)
      obj.position.set(pos.x,floorY,pos.z);obj.rotation.y=pos.turn*Math.PI/2
      loose.add(obj)
      if(FURNI[id].slot==='floor')continue
      obj.updateWorldMatrix(true,true)
      const {min,max}=new THREE.Box3().setFromObject(obj,true)
      placed.push({minX:min.x,maxX:max.x,minZ:min.z,maxZ:max.z})
    }
  }
  const refreshShelf = (): void => {
    if (furni.get('wall') === 'shelf') placeFurni('wall', 'shelf')
  }

  const refreshTable = (): void => {
    if (furni.get('main') === 'table') placeFurni('main', 'table')
  }

  return {
    def,
    group,
    shell,
    boxes,
    door: { x: doorLocal.x, z: doorLocal.z, fx: sin, fz: cos },
    inside: { x: inLocal.x, z: inLocal.z, yaw: def.rotY },
    outside: { x: outLocal.x, z: outLocal.z, yaw: def.rotY + Math.PI },
    wood: style.name,
    furni,
    furniBoxes,
    shelfStyleNow: () => shelfNow,
    tableStyleNow: () => tableNow,
    placeFurni,
    refreshShelf,
    refreshTable,
    piece, arrange,
    allBoxes: () => [...boxes, ...(holders.get('main')!.visible ? furniBoxes.values() : placed)],
  }
}
