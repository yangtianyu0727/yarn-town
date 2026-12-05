/**
 * 程序化低多边形小物件：信箱 / 路灯 / 长椅 / 小树 / 花坛 + 门口纺车
 *
 * 房子全部换成了外来的 GLB（见 houses.ts），这里只剩「小镇家具」——
 * 全是几何体拼的，不放任何外部素材，玩家花的宝石买的就是这几样。
 *
 * 为什么这些不也做 GLB：它们要能随手改尺寸配色（换个颜色就是一个新款），
 * 而且单件面数才几十 —— 拼几何体比再压一个 GLB 划算得多，
 * 还省掉一次异步加载（买完当场就能长出来）。
 *
 * 所有函数都按「先拼一个 Group、最后 finish() 统一开阴影」的套路写，
 * 单位一律是米，坐标是物件自己的本地坐标（原点在脚下地面）。
 */
import * as THREE from 'three'
import type { BuildingId } from '../design'
import { yarnify, YARN_PROP } from './yarn'

// 全镇家具共用的调色板。集中在这里是为了「一眼看上去是一套东西」——
// 木头只有深浅两档、石头只有明暗两档，混着随手写 0x 色值的话
// 十几件家具会各说各话。改色调只动这张表，不用逐个函数翻。
const C = {
  wood: 0xb98a5e,
  woodDark: 0x8a6242,
  stone: 0xcfc7b8,
  stoneDark: 0xa9a08f,
  cream: 0xf3ecdd,
  glass: 0xbfdae4,
  leaf: 0x74a154,
  leaf2: 0x8dba68,
  soil: 0x5b4636,
  metal: 0x6f7885,
  red: 0xbf5140,
  pink: 0xe08a9a,
  sun: 0xf2d585,
}

/** 材质的可选覆盖项。默认值见 mat()：高粗糙、不金属、不发光 */
interface MatOpts {
  rough?: number
  metal?: number
  emissive?: number
  emissiveIntensity?: number
}

/**
 * 统一的材质工厂。
 *
 * roughness 默认 0.94 而不是 three 的 0.5：镇上没有环境贴图，
 * 半光滑的表面会反出一层假的灰白，看着像塑料。只有灯罩、窗玻璃
 * 这类需要自己发亮的物件才通过 MatOpts 改。
 */
function mat(color: number, o: MatOpts = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color,
    roughness: o.rough ?? 0.94,
    metalness: o.metal ?? 0,
    emissive: o.emissive ?? 0x000000,
    emissiveIntensity: o.emissiveIntensity ?? 1,
  })
  // 小物件全是纯色几何体，不加织物着色就是一排塑料模型。针脚按 58/m 走 ——
  // 它们最高 2.8m（路灯），凑到一米内看针脚是一两厘米，正好是手织的粗细。
  // 单件只有几百面，多一次图案求值换来的质感相当划算。
  yarnify(m, YARN_PROP)
  return m
}

/**
 * 方块。w/h/d 是尺寸（米），x/y/z 是中心点 —— 注意 y 是中心不是底面，
 * 所以一块 0.07 厚的板要摆在 0.46 的高度上，得自己写 y=0.46 而不是 0.425。
 * 这个「中心点」约定在拼长椅那种多层板的时候最省事。
 */
function box(
  w: number,
  h: number,
  d: number,
  color: number,
  x = 0,
  y = 0,
  z = 0,
  o: MatOpts = {},
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, o))
  m.position.set(x, y, z)
  return m
}

/**
 * 圆柱 / 圆台。rTop 与 rBottom 不同就是锥台，树干、花坛外圈都用它。
 * seg 默认 10 是低多边形的分寸：8 段看得出棱，12 段在小镇上就白费面了。
 */
function cyl(
  rTop: number,
  rBottom: number,
  h: number,
  color: number,
  x = 0,
  y = 0,
  z = 0,
  seg = 10,
  o: MatOpts = {},
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), mat(color, o))
  m.position.set(x, y, z)
  return m
}

/**
 * 四棱锥（屋顶）。用 4 边的圆锥转 45° 得到 —— 这样底面正方形的边正好
 * 平行于本地 X/Z 轴，扣在方块房顶上不会露出三角尖。
 */
function pyramid(r: number, h: number, color: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 4), mat(color))
  m.rotation.y = Math.PI / 4
  m.position.set(x, y, z)
  return m
}

/**
 * 球（二十面体）。detail 默认 0 是最粗的 20 面体 —— 树冠和花朵都要
 * 保留一点棱角才像低多边形风格，detail 一高就滑成了塑料球。
 */
function ball(r: number, color: number, x = 0, y = 0, z = 0, detail = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, detail), mat(color))
  m.position.set(x, y, z)
  return m
}

/**
 * 收尾：把组里所有 Mesh 打开投影和受影，然后原样返回这个组。
 * 每个小物件最后都调它一次，省得在二十几个 new Mesh 后面各写两行。
 */
function finish(g: THREE.Group): THREE.Group {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true
      o.receiveShadow = true
    }
  })
  return g
}

/* ------------------------------------------------------------ 小物件 */

/**
 * 信箱：一根木柱顶一只红漆箱，箱上一块奶油色盖板，右侧挑出一面小旗。
 * 总高约 1.6m —— 正好在 1.25m 眼高的斜上方，走过去能扫到，
 * 又不会挡住它背后的房子。
 */
function mailbox(): THREE.Group {
  const g = new THREE.Group()
  g.add(cyl(0.07, 0.08, 1.15, C.woodDark, 0, 0.58, 0, 8))
  g.add(box(0.46, 0.36, 0.34, C.red, 0, 1.34, 0))
  g.add(box(0.5, 0.06, 0.38, C.cream, 0, 1.55, 0))
  g.add(box(0.04, 0.26, 0.02, C.cream, 0.25, 1.42, 0.1))
  g.add(box(0.34, 0.02, 0.02, C.woodDark, 0, 1.3, 0.18))
  return finish(g)
}

/**
 * 路灯：石头墩子 + 2.5m 铁杆 + 发光灯罩 + 小尖顶，总高 2.8m。
 * 灯罩自发光 0.85 是「傍晚已经点上了」的亮度。再亮会在脚下烘出一块
 * 假光斑 —— 这里只有自发光，没有真的点光源，地面并不会被照亮。
 */
function lamp(): THREE.Group {
  const g = new THREE.Group()
  g.add(cyl(0.16, 0.2, 0.16, C.stoneDark, 0, 0.08, 0, 8))
  g.add(cyl(0.06, 0.07, 2.5, C.metal, 0, 1.33, 0, 8))
  g.add(box(0.24, 0.05, 0.24, C.metal, 0, 2.58, 0))
  g.add(
    new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.4, 0.34),
      mat(0xfff3d0, { emissive: 0xffd27a, emissiveIntensity: 0.85 }),
    ).translateY(2.36),
  )
  g.add(pyramid(0.34, 0.24, C.metal, 0, 2.68, 0))
  return finish(g)
}

/**
 * 长椅：三条木板拼座面、一条靠背略后仰，前后各两条腿。
 * 座面板之间留 2cm 缝是长椅最容易被认出来的特征 ——
 * 拼成一整块厚板，远看就是一个木箱。
 */
function bench(): THREE.Group {
  const g = new THREE.Group()
  // 座面板的统一规格：1.7m 长、7cm 厚、16cm 宽，只有 z 在挪
  const plank = (w: number, x: number, y: number, z: number, rot = 0) => {
    const m = box(w, 0.07, 0.16, C.wood, x, y, z)
    m.rotation.x = rot
    return m
  }
  g.add(plank(1.7, 0, 0.46, 0.14))
  g.add(plank(1.7, 0, 0.46, -0.04))
  g.add(plank(1.7, 0, 0.46, -0.22))
  const back = box(1.7, 0.42, 0.07, C.wood, 0, 0.72, -0.34)
  back.rotation.x = -0.14
  g.add(back)
  for (const sx of [-0.72, 0.72]) {
    g.add(box(0.09, 0.46, 0.09, C.woodDark, sx, 0.23, 0.12))
    g.add(box(0.09, 0.86, 0.09, C.woodDark, sx, 0.43, -0.3))
  }
  return finish(g)
}

/**
 * 小树：一根锥台树干加三团叶球，冠顶到 3m 左右。
 * 三团球的半径和位置都错开，正面看是不规则的冠幅 —— 六棵树摆在
 * 街边不会显得是同一个模子刻出来的（镇上树多，这点很重要）。
 */
function tree(): THREE.Group {
  const g = new THREE.Group()
  g.add(cyl(0.16, 0.24, 1.3, C.woodDark, 0, 0.65, 0, 8))
  g.add(ball(1.05, C.leaf, 0, 1.95, 0, 0))
  g.add(ball(0.72, C.leaf2, 0.55, 2.45, 0.3, 0))
  g.add(ball(0.6, C.leaf2, -0.5, 2.2, -0.35, 0))
  return finish(g)
}

/**
 * 花坛：石头圆坛（半径 1.3–1.35m、高 0.4m）+ 一层深色土面 + 六株花。
 *
 * 六株花的坐标是写死的表，不是随机 —— 随机的话每次换款重建都会
 * 变一次花的位置，玩家会觉得花坛「抖」了一下。第三个数 s 只用来
 * 让花球大小错开一点，等高会像一排塑料花。
 */
function flowerbed(): THREE.Group {
  const g = new THREE.Group()
  g.add(cyl(1.3, 1.35, 0.4, C.stone, 0, 0.2, 0, 14))
  g.add(cyl(1.14, 1.14, 0.06, C.soil, 0, 0.4, 0, 14))
  const spots: [number, number, number][] = [
    [0.55, 0.75, 0.3],
    [-0.5, 0.7, -0.45],
    [0.05, 0.62, -0.6],
    [-0.72, 0.66, 0.35],
    [0.35, 0.6, 0.7],
    [-0.2, 0.68, 0.15],
  ]
  // 每株花 = 一根 0.34m 的茎 + 一个花球；花球半径随 s 微变，粉黄交替，
  // 保证相邻两株不撞色（六株刚好三粉三黄）
  spots.forEach(([x, z, s], i) => {
    g.add(cyl(0.03, 0.03, 0.34, C.leaf, x, 0.55, z, 5))
    g.add(ball(0.13 * (0.8 + s), i % 2 === 0 ? C.pink : C.sun, x, 0.74, z, 0))
  })
  return finish(g)
}

/* ------------------------------------------------------------ 门口纺车 */

/** 进门右手边那台纺车 —— 毛线小镇的招牌，转起来才对味 */
export function spinningWheel(): THREE.Group {
  const g = new THREE.Group()
  g.add(box(1.5, 0.16, 0.9, C.wood, 0, 0.08, 0))
  g.add(box(0.12, 0.62, 0.12, C.woodDark, -0.55, 0.47, 0))
  g.add(box(0.12, 0.62, 0.12, C.woodDark, -0.55, 0.47, 0.5))
  // 轮子坐在底座上（半径 0.55 + 底座 0.16 = 0.71），别悬在半空
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.055, 8, 24), mat(C.woodDark))
  wheel.position.set(-0.5, 0.72, 0.25)
  g.add(wheel)
  // 六根辐条共用一个中心、各绕 Z 转 6 等分角，静态摆好就是一张轮辐。
  // 转动是 world 那边按时间做的，这里只管几何
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    const spoke = box(0.04, 1.04, 0.04, C.wood)
    spoke.position.set(-0.5, 0.72, 0.25)
    spoke.rotation.z = a
    g.add(spoke)
  }
  g.add(cyl(0.14, 0.14, 0.5, C.wood, 0.55, 0.55, 0.25, 8).rotateX(Math.PI / 2))
  g.add(ball(0.2, 0xe0685f, 0.55, 0.55, 0.5, 0))
  g.add(box(0.5, 0.06, 0.06, C.woodDark, 0.55, 0.2, 0.25))
  return finish(g)
}

/* ------------------------------------------------------------ 出口 */

// id → 构造函数。设计表（design.ts）里只有 id，这里才认得怎么把它拼出来。
// 加新家具就是加一行，Record 的键类型会强制它跟 BuildingId 对齐。
const BUILDERS: Record<BuildingId, () => THREE.Group> = {
  mailbox,
  lamp,
  bench,
  tree,
  flowerbed,
}

/**
 * 按 id 造一件家具，返回的 Group 原点在脚下、朝 +Z。
 * 位置由调用方（world.showBuilding）设，这里不碰世界坐标。
 * 名字带上 `building-` 前缀，方便在调试器里一眼认出层级。
 */
export function createBuilding(id: BuildingId): THREE.Group {
  const make = BUILDERS[id]
  const g = make()
  g.name = `building-${id}`
  return g
}

/** 各类小物件的碰撞尺寸（半宽 / 半深），比视觉 footprint 略小，方便玩家走近 */
// 取值的规律：花坛 1.3 跟坛体半径一样（它是个大圆，绕不过去），
// 长椅 0.9×0.4 是 1.7m 座面砍掉两头 —— 从侧面能贴着扶手走过去。
// 一律比视觉小一圈，因为玩家宁可蹭进花里，也不愿意隔半米就被空气墙顶住。
export const BUILDING_FOOTPRINT: Record<BuildingId, { hw: number; hd: number }> = {
  mailbox: { hw: 0.3, hd: 0.3 },
  lamp: { hw: 0.2, hd: 0.2 },
  bench: { hw: 0.9, hd: 0.4 },
  tree: { hw: 0.45, hd: 0.45 },
  flowerbed: { hw: 1.3, hd: 1.3 },
}
