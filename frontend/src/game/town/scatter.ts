/**
 * 自然散布：草丛 / 野花 / 石头 / 灌木 / 地面色斑
 * 全部用 InstancedMesh，几百个物件也只占几个 draw call。
 * 固定随机种子 → 每次进游戏地形一样，截图也好对比。
 *
 * 避让规则是这套东西唯一的难点：村道、六栋房子、地块、门口花坛、
 * 门口的纺车都不能长草。硬编码一个个坐标会跟布局数据脱节，
 * 所以这里全部从 design.ts 的 HOUSES / PLOTS / LANE 反推。
 *
 * 远山和林线由 landscape 生成，这里负责地表、草丛与野花的避让。
 */
import * as THREE from 'three'
import { lcg as makeRng } from './rng'
import { DECOR_SPOTS, HOUSES, LANE_WIDTH, PLOTS, TOWN } from '../design'
import { meadow } from './landscape'
import { yarnify, YARN_GROUND, YARN_PROP } from './yarn'

// 种子写死在各个 build 函数里：同一个种子永久对应同一片草地，
// 这样截图前后能对比，调布局时也能确定「变化是我改的还是随机抖的」。
const HALF_X = TOWN.halfX
const HALF_Z = TOWN.halfZ
/** 镇子是窄长条，散布范围按椭圆拉长，别让草坪只在中间一圈 */
const STRETCH = HALF_Z / HALF_X

/** 镇内草地 y=0，镇外那层大地低 7cm，物件要跟着落地 */
// -0.075 比 world 里镇外大地面（-0.08）高 5mm：贴着放会闪面，抬高一点就稳定；
// 判定用 0.9m 的余量，避免刚好压在草地边缘的物件一脚踩空。
function groundY(x: number, z: number): number {
  return Math.abs(x) > TOWN.outerX + .8 || z < TOWN.north - .8 || z > HALF_Z + .8 ? -.075 : 0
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
  if (Math.abs(x) < TOWN.outerX && z >= TOWN.north && z <= TOWN.halfZ && (Math.abs(x) > 10 || z < -17)) return true
  if (z > 18.8 && Math.abs(x) < 12.5) return true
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

export function buildRocks(root: THREE.Object3D): void {
  const rng = makeRng(778211)
  const geo = new THREE.IcosahedronGeometry(0.34, 1)
  geo.name = 'solid-rocks'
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
    const [x, z] = randPosInRing(rng, 5, TOWN.outerX * 1.3)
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
 */
export function buildNature(
  root: THREE.Object3D,
  opts: { laneSamples: THREE.Vector3[]; beds: {x:number; z:number}[]; clock: {value:number} },
): void {
  LANE_PTS = opts.laneSamples
  buildFields(root)
  buildGroundPatches(root)
  buildRocks(root)
  const reserves = [...DECOR_SPOTS, ...opts.beds]
  meadow(root, (x,z) => {
    if (Math.abs(x) < 2.3 && z > HALF_Z - 1) return false
    if (reserves.some(p => Math.hypot(p.x-x,p.z-z) < 1.04)) return false
    if (HOUSES.some(h => Math.abs(z-h.z)<1.28 && x*h.x>0 && Math.abs(x)<10)) return false
    if (PLOTS.some(p => Math.abs(x-p.x)<2.65 && Math.abs(z-p.z)<2.65)) return false
    if (Math.hypot(x-WHEEL.x,z-WHEEL.z)<WHEEL.r) return false
    return distToLane(x,z)>LANE_WIDTH/2+.45 && !HOUSES.some(h => Math.abs(x-h.x)<3.15 && Math.abs(z-h.z)<3.15)
  }, groundY, opts.clock)
}
