/**
 * 四款桌子 GLB：加载、归一化、克隆。
 *
 * 跟花坛（`flowers.ts`）、路灯（`lamps.ts`）、书架（`shelves.ts`）走同一条路 ——
 * 读 data URI → parse → 量包围盒 → 归一化，只是归一化的落脚点不同。
 *
 * 三个要点：
 *   · **按高度归一化**（四款一律 0.75m）。原件的原始高度都是 0.98，
 *     所以这一步其实就是「统一缩 0.765 倍」，胖瘦各随模型的本来比例 ——
 *     要的是四张桌子摆在一间屋里桌面齐平，不是四个一样宽。
 *   · **正面转到本地 +Z**。「后墙」位的 rot 是 0，本地 +Z 朝屋里（背对后墙）——
 *     转正之后背板自然贴墙、抽屉朝屋子。
 *   · **底面贴地**、水平居中。桌子左右对称，包围盒中心就是轴心。
 *
 * 跟书架不一样的地方：**进深不是「背板贴墙」而是「桌子居中」**。
 * 桌子是摆在屋子当中的大件，不贴墙 —— 见 `rooms.ts` 的 `placeFurni`。
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { TABLES, TABLE_ORDER, type TableStyle } from '../design'
import { readGltf } from './houses'
import { yarnify, YARN_PROP } from './yarn'

import urlDesk from '@/assets/tables/desk.glb?url'
import urlNightstand from '@/assets/tables/nightstand.glb?url'
import urlNightstand2 from '@/assets/tables/nightstand2.glb?url'
import urlRound from '@/assets/tables/round.glb?url'

const URLS: Record<TableStyle, string> = {
  desk: urlDesk,
  nightstand: urlNightstand,
  bedside: urlNightstand2,
  round: urlRound,
}

/**
 * 把正面转到本地 +Z。
 *
 * 四个原件的宽面都朝 ±Z（宽 0.60–0.86、深 0.28–0.66），正面在 +X 那一侧 ——
 * `tableviews.html?only=0..3` 四向并排逐个看过：转 -90° 那一格正对镜头
 * （书桌看得见三个格子、两个柜子看得见抽屉、圆桌无所谓正反）。
 */
const TABLE_YAW: Record<TableStyle, number> = {
  desk: -Math.PI / 2,
  nightstand: -Math.PI / 2,
  bedside: -Math.PI / 2,
  round: -Math.PI / 2,
}

export interface TableModel {
  style: TableStyle
  /** 已归一化：底面贴地、水平居中、**正面朝 +Z** */
  group: THREE.Group
  /** 沿墙方向的半宽（米） */
  halfX: number
  /** 进深的一半（米） */
  halfZ: number
  height: number
}

let pending: Promise<Map<TableStyle, TableModel>> | null = null

export function loadTables(): Promise<Map<TableStyle, TableModel>> {
  pending ??= buildAll()
  return pending
}

let maxAniso = 4

/** 由 TownGame 构造时按显卡能力灌进来，跟房子、花坛、路灯、书架保持一致 */
export function setTableAnisotropy(n: number): void {
  maxAniso = Math.max(1, n)
}

/** 四款桌子逐个串行加载，理由同花坛：避免贴图同时解包占双倍峰值内存 */
async function buildAll(): Promise<Map<TableStyle, TableModel>> {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const out = new Map<TableStyle, TableModel>()
  for (const style of TABLE_ORDER) {
    out.set(style, await build(loader, style))
  }
  return out
}

/**
 * 解包一款桌子并归一化。
 *
 *   1. 按 `TABLE_YAW` 把正面转到 +Z，抽屉/格子朝屋子；
 *   2. 按**高度**缩放（0.75m）—— 四张桌子摆一间屋桌面要齐平，
 *      宽窄各随原比例，绝不能按宽度归一（会被拉成两米半的衣柜）；
 *   3. 包围盒中心即轴心（左右对称），底面贴地。
 */
async function build(loader: GLTFLoader, style: TableStyle): Promise<TableModel> {
  const def = TABLES[style]
  const gltf = await readGltf(loader, URLS[style])

  const inner = new THREE.Group()
  inner.add(gltf.scene)
  inner.rotation.y = TABLE_YAW[style]
  inner.updateMatrixWorld(true)

  const raw = new THREE.Box3().setFromObject(inner).getSize(new THREE.Vector3())
  const k = def.height / Math.max(0.001, raw.y)
  inner.scale.setScalar(k)
  inner.updateMatrixWorld(true)

  const box = new THREE.Box3().setFromObject(inner)
  const size = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())
  // 底面贴地、水平居中；y 只抬到 0，别把桌脚埋进地板
  inner.position.set(-center.x, -box.min.y, -center.z)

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
      // 跟书架同一个理由：AIGC 出来的老木头带高金属度，在屋里灯下一照像上了清漆的塑料
      std.metalness = Math.min(std.metalness, 0.1)
      std.roughness = Math.max(std.roughness, 0.6)
      std.envMapIntensity = 0.5
      // 桌子同上；桌面是平的，针脚在平光下最容易被看穿，这里靠 bump 撑住
      yarnify(std, YARN_PROP)
      for (const tex of [std.map, std.normalMap, std.roughnessMap, std.emissiveMap]) {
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
  group.name = `table-${style}`
  group.add(inner)
  group.updateMatrixWorld(true)

  if (import.meta.env.DEV) {
    console.info(
      `[table] ${style} ${def.name} · ${Math.round(tris)} 面 · ` +
        `${size.x.toFixed(2)}×${size.y.toFixed(2)}×${size.z.toFixed(2)} m`,
    )
  }

  return {
    style,
    group,
    halfX: size.x / 2,
    halfZ: size.z / 2,
    height: size.y,
  }
}

/**
 * 克隆一张可以独立摆放的桌子。
 *
 * 跟花坛、路灯、书架一样：`clone(true)` 只复制节点树，geometry / material 共享，
 * 六间屋摆六张也只吃四份几何体。
 */
export function instantiateTable(
  lib: Map<TableStyle, TableModel>,
  style: TableStyle,
): TableModel | null {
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
