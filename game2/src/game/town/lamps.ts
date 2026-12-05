/**
 * 四个路灯 GLB：加载、归一化、克隆。
 *
 * 跟花坛（`flowers.ts`）共用同一套「读 data URI → parse」的路子，
 * 但归一化方向正好相反 —— 这里按**高度**统一：
 * 灯是要在路边站成一排的，四盏高矮不一会一眼看出是拼凑的。
 * 花坛按宽度、灯按高度，两边都是为了「一排东西看着像一套」。
 *
 * 另外多做两件花坛不需要的事：
 *   · **以底座为中心**，不是包围盒中心。两款灯带弯臂，重心偏在灯头那一侧，
 *     按包围盒居中会把杆子从点位上推开半米，从路上看就是「灯歪着站的」。
 *   · **把弯臂转到本地 +Z**。村里所有点位的 `rot` 都是「本地 +Z 朝村道」，
 *     统一之后 `rotation.y = rot` 就能让灯头伸向路面。
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { LAMPS, LAMP_ORDER, type LampStyle } from '../design'
import { readGltf } from './houses'
import { yarnify, YARN_PROP } from './yarn'

import urlStreet from '@/assets/lamps/street.glb?url'
import urlCurl from '@/assets/lamps/curl.glb?url'
import urlStone from '@/assets/lamps/stone.glb?url'
import urlLantern from '@/assets/lamps/lantern.glb?url'

const URLS: Record<LampStyle, string> = {
  street: urlStreet,
  curl: urlCurl,
  stone: urlStone,
  lantern: urlLantern,
}

/**
 * 把「灯头在哪一侧」转正。
 *
 * 原模型里 `curl` 的臂伸向本地 -X、`stone` 伸向 +X（`scripts/probe-glb.py`
 * 量出来的：y 55%–90% 那几层的 X 跨度偏向一边），转 90° 之后都朝 +Z。
 * 对称的两款不用转。
 */
const ARM_YAW: Record<LampStyle, number> = {
  street: 0,
  curl: Math.PI / 2,
  stone: -Math.PI / 2,
  lantern: 0,
}

/**
 * 灯头发光点的位置（比例，乘总高），以及弯臂款横向偏出去多少。
 *
 * 数值来自原模型的分层直方图：灯罩那一截顶点的 y 落在 70%–95%，
 * 弯臂款横向伸出 0.25–0.3m（归一化后）。点光源和光晕挂在这里，
 * 挂错位置就是「灯在杆顶、光圈在地上中间」。
 */
const HEAD: Record<LampStyle, { y: number; z: number }> = {
  street: { y: 0.79, z: 0 },
  curl: { y: 0.58, z: 0.3 },
  stone: { y: 0.56, z: 0.35 },
  lantern: { y: 0.84, z: 0 },
}

export interface LampModel {
  style: LampStyle
  /** 已归一化：底面贴地、**底座中心**在原点、灯臂朝 +Z */
  group: THREE.Group
  /** 整个模型的占地半宽 / 半深（米，未旋转） */
  halfX: number
  halfZ: number
  /** 底座（离地 14% 以内那一段）的半宽 / 半深 —— 碰撞盒用这个，
   *  不然人会被伸在半空的灯臂挡住 */
  baseHalfX: number
  baseHalfZ: number
  /** 高度（米） */
  height: number
  /** 灯头（发光点）的位置 */
  head: THREE.Vector3
}

let pending: Promise<Map<LampStyle, LampModel>> | null = null

export function loadLamps(): Promise<Map<LampStyle, LampModel>> {
  pending ??= buildAll()
  return pending
}

let maxAniso = 4

/** 由 TownGame 构造时按显卡能力灌进来，跟房子、花坛保持一致 */
export function setLampAnisotropy(n: number): void {
  maxAniso = Math.max(1, n)
}

/**
 * 四款路灯逐个串行加载，理由同花坛：避免四份贴图同时解包顶高显存峰值。
 */
async function buildAll(): Promise<Map<LampStyle, LampModel>> {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  // 跟花坛同理：四款并行读，别把 4 次往返排成一串
  const list = await Promise.all(LAMP_ORDER.map((style) => build(loader, style)))
  const out = new Map<LampStyle, LampModel>()
  LAMP_ORDER.forEach((style, i) => out.set(style, list[i]!))
  return out
}

/**
 * 解包一款路灯并归一化。
 *
 * 跟花坛的区别都在「落脚点」上：
 *   1. 先按 `ARM_YAW` 把弯臂转到 +Z —— 之后所有测量都在统一朝向下做；
 *   2. 按**高度**缩放（不是宽度）—— 一排灯要高矮一致；
 *   3. 轴心取**底座中心**（`baseInfo` 量的）而不是包围盒中心 ——
 *      弯臂会把包围盒撑偏，用它会让人斜穿柱子/灯歪着站。
 */
async function build(loader: GLTFLoader, style: LampStyle): Promise<LampModel> {
  const def = LAMPS[style]
  const gltf = await readGltf(loader, URLS[style])

  const inner = new THREE.Group()
  inner.add(gltf.scene)
  inner.rotation.y = ARM_YAW[style]
  inner.updateMatrixWorld(true)

  const raw = new THREE.Box3().setFromObject(inner).getSize(new THREE.Vector3())
  const k = def.height / Math.max(0.001, raw.y)
  inner.scale.setScalar(k)
  inner.updateMatrixWorld(true)

  // 底座中心：只取最底那一圈顶点。灯座一般是圆的，取平均就是轴心
  const base = baseInfo(inner, def.height * 0.14)
  const scaled = new THREE.Box3().setFromObject(inner)
  inner.position.set(-base.x, -scaled.min.y, -base.z)

  let tris = 0
  inner.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial
      if (!std.isMeshStandardMaterial) continue
      // 灯是金属+玻璃：铁件保留一点金属感，玻璃那层本来就糙，别一起搓平
      std.metalness = Math.min(std.metalness, 0.55)
      std.roughness = Math.max(std.roughness, 0.42)
      std.envMapIntensity = 0.45
      // 玻璃罩在 AIGC 模型里常常是自发光贴图，压掉的话白天是一块死白；
      // 这里只补一点，别把整盏灯烧成一团光
      if (std.emissive && std.emissiveIntensity > 0 && std.emissiveMap) {
        std.emissiveIntensity = Math.min(1.6, std.emissiveIntensity * 1.2)
      }
      // 铁件也要裹毛线：整条街就剩这几根灯杆还光着，凑近看像塑料管。
      // 带自发光贴图的玻璃罩跳过 —— 给会发光的罩子织针脚，等于在灯上糊一层纱
      if (!(std.emissiveMap && std.emissiveIntensity > 0)) {
        yarnify(std, YARN_PROP)
      }
      for (const tex of [std.map, std.emissiveMap, std.normalMap, std.roughnessMap]) {
        if (tex) {
          tex.anisotropy = maxAniso
          tex.needsUpdate = true
        }
      }
    }
    const geo = mesh.geometry
    tris += geo.index ? geo.index.count / 3 : (geo.attributes.position?.count ?? 0) / 3
  })

  const group = new THREE.Group()
  group.name = `lamp-${style}`
  group.add(inner)
  group.updateMatrixWorld(true)

  const box = new THREE.Box3().setFromObject(group)
  const size = box.getSize(new THREE.Vector3())
  const headSpec = HEAD[style]

  if (import.meta.env.DEV) {
    console.info(
      `[lamp] ${style} ${def.name} · ${Math.round(tris)} 面 · ` +
        `${size.x.toFixed(2)}×${size.y.toFixed(2)}×${size.z.toFixed(2)} m`,
    )
  }

  return {
    style,
    group,
    halfX: size.x / 2,
    halfZ: size.z / 2,
    baseHalfX: base.halfX,
    baseHalfZ: base.halfZ,
    height: size.y,
    head: new THREE.Vector3(0, def.height * headSpec.y, def.height * headSpec.z),
  }
}

/**
 * 最底那一圈顶点的水平中心与半宽。
 *
 * 为什么不用 `Box3.getCenter()`：弯臂灯的整体包围盒被灯头撑偏了，
 * 用它居中会让灯杆站不到点位上。顺带把底座尺寸也量出来 ——
 * 碰撞盒只认底座，人可以从灯臂底下走过去。
 */
function baseInfo(
  root: THREE.Object3D,
  cut: number,
): { x: number; z: number; halfX: number; halfZ: number } {
  const v = new THREE.Vector3()
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  let found = false
  root.updateMatrixWorld(true)
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const pos = mesh.geometry.attributes.position
    if (!pos) return
    for (let i = 0; i < pos.count; i += 1) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
      if (v.y > cut) continue
      found = true
      if (v.x < minX) minX = v.x
      if (v.x > maxX) maxX = v.x
      if (v.z < minZ) minZ = v.z
      if (v.z > maxZ) maxZ = v.z
    }
  })
  if (!found) return { x: 0, z: 0, halfX: 0.1, halfZ: 0.1 }
  return {
    x: (minX + maxX) / 2,
    z: (minZ + maxZ) / 2,
    halfX: (maxX - minX) / 2,
    halfZ: (maxZ - minZ) / 2,
  }
}

/**
 * 克隆一盏可以独立摆放的灯。
 *
 * 跟花坛一样：`clone(true)` 只复制节点树，geometry / material 共享，
 * 七盏灯只吃四份几何体。
 */
export function instantiateLamp(
  lib: Map<LampStyle, LampModel>,
  style: LampStyle,
): LampModel | null {
  const src = lib.get(style)
  if (!src) return null
  const group = src.group.clone(true)
  group.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh) {
      m.castShadow = true
      m.receiveShadow = true
    }
  })
  return { ...src, group }
}
