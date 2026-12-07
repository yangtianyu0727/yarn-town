/**
 * 四款书架 GLB：加载、归一化、克隆。
 *
 * 跟花坛（`flowers.ts`）、路灯（`lamps.ts`）走同一条路 ——
 * 读 data URI → parse → 量包围盒 → 归一化，只是归一化的方向和落脚点不同。
 *
 * 三个要点：
 *   · **按高度归一化**。四个原件都是 0.98m 高，缩到 1.95m 之后还是一样高，
 *     六间屋各摆一个不会一高一矮。按宽度归一化反而会让窄柜矮一截
 *     （wood / vitrine 只有 0.47 宽，antique 有 0.51）。
 *   · **正面转到本地 +Z**。屋里的「靠墙」位是 rotY = π/2，本地 +Z 朝屋里 ——
 *     转正之后 `rotation.y` 一给，背板自然贴墙、门朝屋子。
 *   · **底面贴地**、水平居中。书架对称，包围盒中心就是轴心，不用像弯臂路灯那样
 *     单独量底座。
 */
import * as THREE from 'three'
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { SHELVES, SHELF_ORDER, type ShelfStyle } from '../design'
import { yarnify, YARN_PROP } from './yarn'
import {
  cloneModel,
  dressMeshes,
  fitScale,
  groundCenter,
  loadLibrary,
  readGltf,
} from './glb-kit'

import urlAntique from '@/assets/shelves/antique.glb?url'
import urlCabinet from '@/assets/shelves/cabinet.glb?url'
import urlWood from '@/assets/shelves/wood.glb?url'
import urlVitrine from '@/assets/shelves/vitrine.glb?url'

const URLS: Record<ShelfStyle, string> = {
  antique: urlAntique,
  cabinet: urlCabinet,
  wood: urlWood,
  vitrine: urlVitrine,
}

/**
 * 把门转到本地 +Z。
 *
 * 四个原件的宽面都朝 ±Z、门都在 +X 那一侧 —— `shelfviews.html` 四向并排逐个看过：
 * 每一款都是转 -90° 那一格正对镜头（古董书架看得见格子、展示柜和玻璃展柜看得见门、
 * 红木书柜看得见六层书）。四款一致纯属运气好，换模型还得重新看。
 */
const SHELF_YAW: Record<ShelfStyle, number> = {
  antique: -Math.PI / 2,
  cabinet: -Math.PI / 2,
  wood: -Math.PI / 2,
  vitrine: -Math.PI / 2,
}

export interface ShelfModel {
  style: ShelfStyle
  /** 已归一化：底面贴地、水平居中、**门朝 +Z** */
  group: THREE.Group
  /** 沿墙方向的半宽（米） */
  halfX: number
  /** 进深的一半（米） */
  halfZ: number
  height: number
}

let pending: Promise<Map<ShelfStyle, ShelfModel>> | null = null

export function loadShelves(): Promise<Map<ShelfStyle, ShelfModel>> {
  pending ??= buildAll()
  return pending
}

let maxAniso = 4

/** 由 TownGame 构造时按显卡能力灌进来，跟房子、花坛、路灯保持一致 */
export function setShelfAnisotropy(n: number): void {
  maxAniso = Math.max(1, n)
}

/**
 * 四款书架并行装载，结果按 SHELF_ORDER 排好。
 *
 * 以前是串行（理由是「四份贴图同时解包会顶高显存峰值」），但线上每款
 * 都要走一次网络往返，串行等于把四次延迟叠起来 —— 而书架是进屋才看见的
 * 东西，它拖慢的是整批异步链的最后一段。并行后峰值内存多几十 MB，
 * 换首屏少等一轮，值。
 */
async function buildAll(): Promise<Map<ShelfStyle, ShelfModel>> {
  return loadLibrary(SHELF_ORDER, URLS, (loader, style) => build(loader, style))
}

/**
 * 解包一款书架并归一化。
 *
 *   1. 按 `SHELF_YAW` 把正面（门）转到 +Z，背板自然贴 -Z 那面；
 *   2. 按**高度**缩放（1.95m）—— 六间屋摆六个不会一高一矮；
 *   3. 包围盒中心就是轴心（书架左右对称），底面贴地。
 * 进深差异留给 rooms.ts 按「背板贴墙」去处理，这里只保证模型自身干净。
 */
async function build(loader: GLTFLoader, style: ShelfStyle): Promise<ShelfModel> {
  const def = SHELVES[style]
  const gltf = await readGltf(loader, URLS[style])

  const inner = new THREE.Group()
  inner.add(gltf.scene)
  inner.rotation.y = SHELF_YAW[style]
  inner.updateMatrixWorld(true)

  // 按**高度**缩放（1.95m）—— 六间屋摆六个不会一高一矮
  fitScale(inner, 'y', def.height)
  // 书架左右对称，包围盒中心就是轴心：底面贴地、水平居中
  const { size } = groundCenter(inner)

  const { tris } = dressMeshes(inner, {
    aniso: maxAniso,
    withEmissive: true,
    tune: (std) => {
      // AIGC 出来的老木头常常带 0.9 的金属度，在屋里灯下一照像上了清漆的塑料。
      // 木头压到 0.1 以内、粗糙度提到 0.6，才是「上过蜡的旧木头」。
      std.metalness = Math.min(std.metalness, 0.1)
      std.roughness = Math.max(std.roughness, 0.6)
      std.envMapIntensity = 0.5
      // 书架是屋里最常凑近看的东西，针脚必须跟墙一致，不然像搬进来一件真家具
      yarnify(std, YARN_PROP)
    },
  })

  const group = new THREE.Group()
  group.name = `shelf-${style}`
  group.add(inner)
  group.updateMatrixWorld(true)

  if (import.meta.env.DEV) {
    console.info(
      `[shelf] ${style} ${def.name} · ${Math.round(tris)} 面 · ` +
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
 * 克隆一个可以独立摆放的书架。
 *
 * 跟花坛、路灯一样：`clone(true)` 只复制节点树，geometry / material 共享，
 * 六间屋摆六个也只吃两份几何体。
 */
export function instantiateShelf(
  lib: Map<ShelfStyle, ShelfModel>,
  style: ShelfStyle,
): ShelfModel | null {
  return cloneModel(lib, style)
}
