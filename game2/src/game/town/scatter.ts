/**
 * 自然散布：草丛 / 野花 / 石头 / 灌木 / 地面色斑
 * 全部用 InstancedMesh，几百个物件也只占几个 draw call。
 * 固定随机种子 → 每次进游戏地形一样，截图也好对比。
 *
 * 避让规则是这套东西唯一的难点：村道、六栋房子、地块、门口花坛、
 * 门口的纺车都不能长草。硬编码一个个坐标会跟布局数据脱节，
 * 所以这里全部从 design.ts 的 HOUSES / PLOTS / LANE 反推。
 */
import * as THREE from 'three'
import { HOUSES, LANE_WIDTH, PLOTS, TOWN } from '../design'
import { grassBladeTexture } from './textures'

/** 线性同余随机，固定种子 */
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
function groundY(x: number, z: number): number {
  return Math.abs(x) > HALF_X + 0.9 || Math.abs(z) > HALF_Z + 0.9 ? -0.075 : 0
}

/** 到村道中心线的距离（用采样点近似，间距约 0.3m，够准） */
let LANE_PTS: THREE.Vector3[] = []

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
const WHEEL = { x: 5.0, z: 15.0, r: 1.7 }

/** 村道 / 房子 / 地块 / 纺车这些地方不种东西 */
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

function randPosInRing(rng: () => number, rMin: number, rMax: number): [number, number] {
  const a = rng() * Math.PI * 2
  const r = rMin + Math.sqrt(rng()) * (rMax - rMin)
  return [Math.cos(a) * r, Math.sin(a) * r * STRETCH]
}

/* ------------------------------------------------------------ 地面色斑 */

/** 大块的明暗色斑，打散整片草地的「平板绿」 */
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

export function buildGrassTufts(root: THREE.Object3D): void {
  const rng = makeRng(44711)
  const material = new THREE.MeshStandardMaterial({
    map: grassBladeTexture(),
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 1,
    metalness: 0,
  })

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

export function buildRocks(root: THREE.Object3D): void {
  const rng = makeRng(778211)
  const geo = new THREE.IcosahedronGeometry(0.34, 0)
  const material = new THREE.MeshStandardMaterial({
    roughness: 1,
    metalness: 0,
    flatShading: true,
  })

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

export function buildBushes(root: THREE.Object3D): void {
  const rng = makeRng(55123)
  const geo = new THREE.IcosahedronGeometry(1, 1)
  const material = new THREE.MeshStandardMaterial({
    roughness: 1,
    metalness: 0,
    flatShading: true,
  })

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
export function buildTreeLine(root: THREE.Object3D): void {
  const rng = makeRng(30291)
  const geo = new THREE.ConeGeometry(1, 1, 6)
  geo.translate(0, 0.5, 0)
  const material = new THREE.MeshStandardMaterial({
    roughness: 1,
    metalness: 0,
    flatShading: true,
  })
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
