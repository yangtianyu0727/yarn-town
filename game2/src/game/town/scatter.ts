/**
 * 自然散布：草丛 / 野花 / 石头 / 灌木 / 地面色斑
 * 全部用 InstancedMesh，几百个物件也只占几个 draw call。
 * 固定随机种子 → 每次进游戏地形一样，截图也好对比。
 *
 * 避让规则是这套东西唯一的难点：村道、六栋房子、地块、门口花坛、
 * 门口的纺车都不能长草。硬编码一个个坐标会跟布局数据脱节，
 * 所以这里全部从 design.ts 的 HOUSES / PLOTS / LANE 反推。
 *
 * 汇总入口是 `buildNature`，顺序从远到近：田野 → 林线 → 地面色斑 → 野花 →
 * 石头 → 灌木。大色块先落地，小物件后撒，同一帧里看起来才是「自然长出来的」，
 * 而不是一层层贴上去。每一类物件各压成一个 InstancedMesh，
 * 整个植被层只花个位数 draw call。
 */
import * as THREE from 'three'
import { HOUSES, LANE_WIDTH, PLOTS, TOWN } from '../design'
import { grassBladeTexture } from './textures'
import { yarnify, YARN_GROUND, YARN_PROP } from './yarn'

/** 线性同余随机，固定种子 */
// 种子写死在各个 build 函数里：同一个种子永久对应同一片草地，
// 这样截图前后能对比，调布局时也能确定「变化是我改的还是随机抖的」。
function makeRng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

const HALF_X = TOWN.halfX
const HALF_Z = TOWN.halfZ
/** 镇子是窄长条，散布范围按椭圆拉长，别让草坪只在中间一圈 */
const STRETCH = HALF_Z / HALF_X

/** 镇内草地 y=0，镇外那层大地低 7cm，物件要跟着落地 */
// -0.075 比 world 里镇外大地面（-0.08）高 5mm：贴着放会闪面，抬高一点就稳定；
// 判定用 0.9m 的余量，避免刚好压在草地边缘的物件一脚踩空。
function groundY(x: number, z: number): number {
  return Math.abs(x) > HALF_X + 0.9 || Math.abs(z) > HALF_Z + 0.9 ? -0.075 : 0
}

/** 到村道中心线的距离（用采样点近似，间距约 0.3m，够准） */
let LANE_PTS: THREE.Vector3[] = []

// 逐点比平方距离取最小值，最后才开方。采样约 0.3m 一个点，
// 用来做「别种到路上」的避让已经够准；每个物件只算一次，O(n·m) 只在建场景时发生。
function distToLane(x: number, z: number): number {
  let best = Infinity
  for (let i = 0; i < LANE_PTS.length; i++) {
    const p = LANE_PTS[i]!
    const d = (p.x - x) ** 2 + (p.z - z) ** 2
    if (d < best) best = d
  }
  return Math.sqrt(best)
}

/** 门口的纺车 */
// 坐标必须和 world.ts 摆纺车的位置、TownGame 里那块纺车碰撞盒对齐；
// r = 1.7 只是本文件的避让半径，比模型外沿再放大半米，防止草长进轮辐里。
const WHEEL = { x: 5.0, z: 15.0, r: 1.7 }

/** 村道 / 房子 / 地块 / 纺车这些地方不种东西 */
// `pad` 是调用方额外加的余量：草簇允许 -0.3（草叶可以探到路缘上），
// 石头要 0.45、灌木要 1.1（它们体积大，得离墙根远些）。
// 房子取 3.6 半边长：房体沿街占 4.2～4.6m（半宽 2.1～2.3），再留出屋檐和墙根的余量；
// 地块取 2.9，比 plotSize/2 多留 0.7 给四角木桩和拾取范围。
function blocked(x: number, z: number, pad: number): boolean {
  // 村道 + 两侧留白（路边圆花坛也在这条带里，一并避开）
  if (distToLane(x, z) < LANE_WIDTH / 2 + 2.4 + pad) return true

  for (const h of HOUSES) {
    if (Math.abs(x - h.x) < 3.6 + pad && Math.abs(z - h.z) < 3.6 + pad) return true
  }
  for (const p of PLOTS) {
    if (Math.abs(x - p.x) < 2.9 + pad && Math.abs(z - p.z) < 2.9 + pad) return true
  }
  if (Math.hypot(x - WHEEL.x, z - WHEEL.z) < WHEEL.r + pad) return true
  return false
}

/**
 * 在椭圆环（rMin～rMax）里取一点。
 *
 * 半径用 sqrt(rng) 修正：直接 rng 取半径会让点往圆心挤，开方后面积才均匀。
 * Z 再乘 STRETCH（HALF_Z / HALF_X ≈ 1.55），把圆摊成跟院子一样的窄长椭圆，
 * 否则草地会在东西两侧先铺满、南北两头还是空的。
 */
function randPosInRing(rng: () => number, rMin: number, rMax: number): [number, number] {
  const a = rng() * Math.PI * 2
  const r = rMin + Math.sqrt(rng()) * (rMax - rMin)
  return [Math.cos(a) * r, Math.sin(a) * r * STRETCH]
}

/* ------------------------------------------------------------ 地面色斑 */

/** 大块的明暗色斑，打散整片草地的「平板绿」 */
// 42 块直径约 5～14m 的暗色圆片（sx / sz 各取 2.6～7），透明度只有 0.18，
// 叠在草贴图上做低频起伏。三个细节缺一不可：depthWrite 关掉（半透明叠层不写深度）、
// polygonOffset -2（跟草地共面时防闪面）、每块 y 再加 i*0.00002
// （互相之间也错开一点，避免圆片交叠处闪烁）。
export function buildGroundPatches(root: THREE.Object3D): void {
  const rng = makeRng(9137)
  const count = 42
  const geo = new THREE.CircleGeometry(1, 9)
  geo.rotateX(-Math.PI / 2)
  const material = new THREE.MeshStandardMaterial({
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  // 这一层故意不织：它是 18% 透明的贴地染色片，铺在草地之上。
  // 织了等于把草地那层针脚再叠一遍 —— 两层频率相同只是变深，频率稍有差就是脏；
  // 两种结果都不如「它只负责改颜色」。地面本体在 world.buildGround 里已经织过了
  const mesh = new THREE.InstancedMesh(geo, material, count)
  mesh.receiveShadow = true

  const matrix = new THREE.Matrix4()
  const quat = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  const pos = new THREE.Vector3()
  const color = new THREE.Color()

  const palette = [0x9cc068, 0xa7ca76, 0x96ba62, 0xadcf7e]

  for (let i = 0; i < count; i++) {
    const [x, z] = randPosInRing(rng, 0, HALF_X * 1.9)
    const sx = 2.6 + rng() * 4.4
    const sz = 2.6 + rng() * 4.4
    pos.set(x, groundY(x, z) + 0.004 + i * 0.00002, z)
    quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2)
    scale.set(sx, 1, sz)
    matrix.compose(pos, quat, scale)
    mesh.setMatrixAt(i, matrix)
    color.setHex(palette[Math.floor(rng() * palette.length)] ?? 0x9ac067)
    mesh.setColorAt(i, color)
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  root.add(mesh)
}

/* ------------------------------------------------------------ 草丛 */

/** 三个交叉面片拼成一簇草，配合草叶贴图，远看是绒绒的一片 */
// 每片 0.4×0.22、绕 Y 每 60° 转一片，从任何角度看都有面朝着玩家。
// PlaneGeometry 各自带缓冲，这里手动合并成一份几何：InstancedMesh 只能吃一个
// geometry，不合并就得开三个 mesh，几百个实例的 draw call 立刻翻三倍。
export function grassClusterGeometry(): THREE.BufferGeometry {
  const planes: THREE.PlaneGeometry[] = []
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(0.4, 0.22)
    p.translate(0, 0.11, 0)
    p.rotateY((i * Math.PI) / 3)
    planes.push(p)
  }

  let vCount = 0
  let iCount = 0
  planes.forEach((p) => {
    vCount += p.attributes.position?.count ?? 0
    iCount += p.index?.count ?? 0
  })

  const pos = new Float32Array(vCount * 3)
  const nor = new Float32Array(vCount * 3)
  const uv = new Float32Array(vCount * 2)
  const idx = new Uint16Array(iCount)

  let vo = 0
  let io = 0
  planes.forEach((p) => {
    const pp = p.attributes.position
    const pn = p.attributes.normal
    const pu = p.attributes.uv
    const pi = p.index
    if (!pp || !pn || !pu || !pi) return
    pos.set(pp.array as Float32Array, vo * 3)
    nor.set(pn.array as Float32Array, vo * 3)
    uv.set(pu.array as Float32Array, vo * 2)
    for (let i = 0; i < pi.count; i++) idx[io + i] = (pi.getX(i) ?? 0) + vo
    vo += pp.count
    io += pi.count
  })

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geo.setIndex(new THREE.BufferAttribute(idx, 1))
  return geo
}

/**
 * 草簇：46 丛 × 每丛 5 株，整批一个 InstancedMesh。
 *
 * 先取丛心、再在丛心 1.5m 见方里撒 5 株，比纯随机散点更容易长出「一小片一小片」的
 * 自然分布，而不是均匀铺满。被 blocked 挡掉的丛把 5 个名额一起跳过，
 * 差额最后统一塞到 y=-50（镜头外），实例数才不用动态改。
 *
 * alphaTest 0.38 与贴图配合切出草叶轮廓：阈值低了边缘会留一圈白毛，
 * 高了草叶被啃秃，0.38 是两种毛病之间的位置。
 */
export function buildGrassTufts(root: THREE.Object3D): void {
  const rng = makeRng(44711)
  const material = new THREE.MeshStandardMaterial({
    map: grassBladeTexture(),
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 1,
    metalness: 0,
  })
  // 草叶也要有织物感：整片草是 InstancedMesh，材质只有一份，织一次就够。
  // 针脚与世界坐标对齐，所以和草地那层是同一张布，不会看出两套图案
  yarnify(material, YARN_PROP)

  const clusters = 46
  const perCluster = 5
  const count = clusters * perCluster
  const mesh = new THREE.InstancedMesh(grassClusterGeometry(), material, count)

  const matrix = new THREE.Matrix4()
  const quat = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  const pos = new THREE.Vector3()
  const color = new THREE.Color()
  const axis = new THREE.Vector3(0, 1, 0)

  const palette = [0xa4c876, 0xaccf80, 0x9bc069, 0xb4d688]

  let i = 0
  for (let c = 0; c < clusters; c++) {
    const [cx, cz] = randPosInRing(rng, 3.5, HALF_X * 1.7)
    if (blocked(cx, cz, 0)) {
      i += perCluster
      continue
    }
    for (let k = 0; k < perCluster && i < count; k++) {
      const ox = cx + (rng() - 0.5) * 1.5
      const oz = cz + (rng() - 0.5) * 1.5
      if (blocked(ox, oz, -0.3)) {
        i++
        continue
      }
      const s = 0.7 + rng() * 0.75
      pos.set(ox, groundY(ox, oz), oz)
      quat.setFromAxisAngle(axis, rng() * Math.PI * 2)
      // 宽 0.85～1.25、高 0.75～1.35 各自抖动：一丛里高矮不齐才像真草，
      // 统一等比缩放会露出「同一个模型复制五份」。
      scale.set(s * (0.85 + rng() * 0.4), s * (0.75 + rng() * 0.6), s)
      matrix.compose(pos, quat, scale)
      mesh.setMatrixAt(i, matrix)
      color.setHex(palette[Math.floor(rng() * palette.length)] ?? 0x8fb860)
      mesh.setColorAt(i, color)
      i++
    }
  }
  for (; i < count; i++) {
    matrix.makeTranslation(0, -50, 0)
    mesh.setMatrixAt(i, matrix)
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  root.add(mesh)
}

/* ------------------------------------------------------------ 野花 */

/**
 * 野花：240 朵小花头，一朵一个二十面体（半径 6cm）。
 *
 * 只做花头、不做茎叶 —— 花头离地 0.11m，草簇本身会托住它，从路上看就是
 * 「草里冒出几点颜色」；真做茎会多一倍顶点，近看才有区别。
 * emissive 给一点极弱的粉光（0.07），让花在房子阴影里也不至于发黑。
 * 花头是五色实例色，同一批共享一个材质。
 */
export function buildWildFlowers(root: THREE.Object3D): void {
  const rng = makeRng(20202)
  const head = new THREE.IcosahedronGeometry(0.062, 0)
  head.translate(0, 0.11, 0)
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.85,
    metalness: 0,
    emissive: 0x442233,
    emissiveIntensity: 0.07,
  })
  // 野花的自发光只有 0.07，压不暗针脚，照样织
  yarnify(material, YARN_PROP)

  const count = 240
  const mesh = new THREE.InstancedMesh(head, material, count)
  const matrix = new THREE.Matrix4()
  const quat = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  const pos = new THREE.Vector3()
  const color = new THREE.Color()

  const palette = [0xfff4dc, 0xffe08a, 0xf2a8b8, 0xe6dcff, 0xffd6a0]

  let i = 0
  while (i < count) {
    const [x, z] = randPosInRing(rng, 3, HALF_X * 1.68)
    if (blocked(x, z, 0.1)) continue
    const s = 0.75 + rng() * 0.85
    pos.set(x, groundY(x, z), z)
    quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2)
    scale.set(s, s * (0.8 + rng() * 0.6), s)
    matrix.compose(pos, quat, scale)
    mesh.setMatrixAt(i, matrix)
    color.setHex(palette[Math.floor(rng() * palette.length)] ?? 0xfff4dc)
    mesh.setColorAt(i, color)
    i++
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  root.add(mesh)
}

/* ------------------------------------------------------------ 石头 */

/**
 * 石头：42 块扁平二十面体，压在草里当点缀。
 *
 * 半径 34cm、再压扁到 0.45～0.75 倍高：埋进地面一半，露出的部分才像
 * 从土里长出来的石头，而不是随手丢在地上的球。flatShading 让每个面
 * 各自受光，棱角分明，跟圆润的灌木拉开质感。
 */
export function buildRocks(root: THREE.Object3D): void {
  const rng = makeRng(778211)
  const geo = new THREE.IcosahedronGeometry(0.34, 0)
  const material = new THREE.MeshStandardMaterial({
    roughness: 1,
    metalness: 0,
    flatShading: true,
  })
  // 石头 / 灌木 / 远处林线：三处共用同一段材质参数，用 prop 那一档针脚
  // （34 针/米）。林线离得远，会被防摩尔纹淡掉，不会变成一片噪点
  yarnify(material, YARN_PROP)

  const count = 42
  const mesh = new THREE.InstancedMesh(geo, material, count)
  mesh.castShadow = true
  mesh.receiveShadow = true

  const matrix = new THREE.Matrix4()
  const quat = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  const pos = new THREE.Vector3()
  const color = new THREE.Color()
  const palette = [0xb6b0a2, 0xa8a294, 0xc2bcae, 0x9d9889]

  let i = 0
  while (i < count) {
    const [x, z] = randPosInRing(rng, 5, HALF_X * 1.65)
    if (blocked(x, z, 0.45)) continue
    const s = 0.5 + rng() * 1.1
    pos.set(x, groundY(x, z) + 0.06 * s, z)
    quat.setFromEuler(
      new THREE.Euler(rng() * 0.5, rng() * Math.PI * 2, rng() * 0.5),
    )
    scale.set(s, s * (0.45 + rng() * 0.3), s * (0.8 + rng() * 0.4))
    matrix.compose(pos, quat, scale)
    mesh.setMatrixAt(i, matrix)
    color.setHex(palette[Math.floor(rng() * palette.length)] ?? 0xb6b0a2)
    mesh.setColorAt(i, color)
    i++
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  root.add(mesh)
}

/* ------------------------------------------------------------ 灌木 */

/**
 * 灌木：54 丛压扁的二十面体，从中圈（半径 8m）往外撒。
 *
 * 院子里已经交给草、花和花坛了；灌木再撒进院中会跟门口花坛抢视线，
 * 体积又大，很容易挡住入户小路。8m 起撒、再经 blocked 剔除，
 * 剩下的大多落在墙根内外两圈，正好把院墙压住。
 * scale 横向 1.15、纵向 0.9，团成一坨而不是正球。
 */
export function buildBushes(root: THREE.Object3D): void {
  const rng = makeRng(55123)
  const geo = new THREE.IcosahedronGeometry(1, 1)
  const material = new THREE.MeshStandardMaterial({
    roughness: 1,
    metalness: 0,
    flatShading: true,
  })
  // 石头 / 灌木 / 远处林线：三处共用同一段材质参数，用 prop 那一档针脚
  // （34 针/米）。林线离得远，会被防摩尔纹淡掉，不会变成一片噪点
  yarnify(material, YARN_PROP)

  const count = 54
  const mesh = new THREE.InstancedMesh(geo, material, count)
  mesh.castShadow = true
  mesh.receiveShadow = true

  const matrix = new THREE.Matrix4()
  const quat = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  const pos = new THREE.Vector3()
  const color = new THREE.Color()
  const palette = [0x6f9a4c, 0x7fae59, 0x62904a, 0x8cbb64]

  let i = 0
  while (i < count) {
    const [x, z] = randPosInRing(rng, 8, HALF_X * 1.6)
    if (blocked(x, z, 1.1)) continue
    const s = 0.34 + rng() * 0.38
    pos.set(x, groundY(x, z) + s * 0.62, z)
    quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2)
    scale.set(s * 1.15, s * 0.9, s * 1.15)
    matrix.compose(pos, quat, scale)
    mesh.setMatrixAt(i, matrix)
    color.setHex(palette[Math.floor(rng() * palette.length)] ?? 0x7fae59)
    mesh.setColorAt(i, color)
    i++
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  root.add(mesh)
}

/* ------------------------------------------------------------ 远景树线 */

/** 镇子外面一圈深色森林轮廓，把地平线从「折纸山」变成有层次的林线 */
// 560 棵六棱锥，半径 64m 起一直铺到 184m。rng^0.6 会把随机值往上推，
// 点略偏外圈：近处是房子和院墙，树要退到它们后面当背景，不能挤在墙根。
// 锥体底部 y 放到 -0.5 埋进地里，山丘有起伏时才不会看到锥底的悬空边。
// 不投/不接收阴影 —— 它们本来就在雾里，投影只会白白增加开销。
export function buildTreeLine(root: THREE.Object3D): void {
  const rng = makeRng(30291)
  const geo = new THREE.ConeGeometry(1, 1, 6)
  geo.translate(0, 0.5, 0)
  const material = new THREE.MeshStandardMaterial({
    roughness: 1,
    metalness: 0,
    flatShading: true,
  })
  // 石头 / 灌木 / 远处林线：三处共用同一段材质参数，用 prop 那一档针脚
  // （34 针/米）。林线离得远，会被防摩尔纹淡掉，不会变成一片噪点
  yarnify(material, YARN_PROP)
  const count = 560
  const mesh = new THREE.InstancedMesh(geo, material, count)

  const matrix = new THREE.Matrix4()
  const quat = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  const pos = new THREE.Vector3()
  const color = new THREE.Color()
  const axis = new THREE.Vector3(0, 1, 0)
  const palette = [0x5c7f49, 0x6b8f55, 0x77995c, 0x537744, 0x648a4f]

  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2
    const r = 64 + Math.pow(rng(), 0.6) * 120
    const x = Math.cos(a) * r
    const z = Math.sin(a) * r
    const h = 3.6 + rng() * 7
    const w = 1.5 + rng() * 2
    pos.set(x, -0.5, z)
    quat.setFromAxisAngle(axis, rng() * Math.PI * 2)
    scale.set(w, h, w)
    matrix.compose(pos, quat, scale)
    mesh.setMatrixAt(i, matrix)
    color.setHex(palette[Math.floor(rng() * palette.length)] ?? 0x648a4f)
    mesh.setColorAt(i, color)
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  root.add(mesh)
}

/* ------------------------------------------------------------ 镇外田野 */

/** 镇外的田野色块，让远景不是一整片同色的绿 */
// 52 块 7～23m 的椭圆色块，半径 36～131m，透明度 0.62 半叠着画：
// 田埂本来就该一块压着一块，边缘重叠处颜色自然变深，省得逐块描边。
// y 比镇外大地面高 1.2cm（-0.068），加 i*0.00002 让块与块之间再错开。
export function buildFields(root: THREE.Object3D): void {
  const rng = makeRng(8123)
  const count = 52
  const geo = new THREE.CircleGeometry(1, 12)
  geo.rotateX(-Math.PI / 2)
  const material = new THREE.MeshStandardMaterial({
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  // 田地和草地叠在同一片地面上，**必须用同一个尺度**（YARN_GROUND）：
  // 世界坐标 + 同尺度 = 图案完全重合，只是把那一层加深一点；
  // 换成 34 针/米就是两套频率不同的针脚打架，远看一片脏
  yarnify(material, YARN_GROUND)
  const mesh = new THREE.InstancedMesh(geo, material, count)
  mesh.receiveShadow = true

  const matrix = new THREE.Matrix4()
  const quat = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  const pos = new THREE.Vector3()
  const color = new THREE.Color()
  const axis = new THREE.Vector3(0, 1, 0)
  const palette = [0xa8c470, 0xc6d08c, 0x8fb862, 0xbdd08c, 0x9dc06a, 0xd0d99a, 0x86ad58]

  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2
    const r = 36 + Math.pow(rng(), 0.7) * 95
    const x = Math.cos(a) * r
    const z = Math.sin(a) * r
    const sx = 7 + rng() * 16
    const sz = 7 + rng() * 16
    pos.set(x, -0.068 + i * 0.00002, z)
    quat.setFromAxisAngle(axis, rng() * Math.PI * 2)
    scale.set(sx, 1, sz)
    matrix.compose(pos, quat, scale)
    mesh.setMatrixAt(i, matrix)
    color.setHex(palette[Math.floor(rng() * palette.length)] ?? 0xa8c470)
    mesh.setColorAt(i, color)
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  root.add(mesh)
}

/* ------------------------------------------------------------ 汇总 */

/**
 * 植被层总装。
 *
 * `laneSamples` 必须由 world 在构造村道之后传进来 —— 避让全靠它，
 * 传空数组的话所有花草都会长到路上。LANE_PTS 是模块级状态，
 * 所以这套实现只支持同时存在一个小镇（当前也确实只有一个）。
 * 注意顺序：buildFields / buildTreeLine 先铺远景，再铺院内细节。
 */
export function buildNature(
  root: THREE.Object3D,
  opts: { laneSamples: THREE.Vector3[] },
): void {
  LANE_PTS = opts.laneSamples
  buildFields(root)
  buildTreeLine(root)
  buildGroundPatches(root)
  buildWildFlowers(root)
  buildRocks(root)
  buildBushes(root)
}
