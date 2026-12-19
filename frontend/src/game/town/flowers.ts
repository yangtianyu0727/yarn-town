/**
 * 四个花坛 GLB：加载、归一化、克隆。
 *
 * 和房子（`houses.ts`）同一套路数：
 *   · 走 `readGltf` 自己解 data URI，单文件版里不会撞 CSP；
 *   · 按**宽度**归一化（长条花坛按高度归一化会横着捅出去半米）；
 *   · 底面对齐 y=0、水平居中，调用方只要 setPosition。
 *
 * 另外这里多做一件房子不需要的事：**把长边转到 X 轴**。
 * 这四个模型里有的沿 Z 拉长、有的沿 X，混着放的话「rot 传入 ±90°」
 * 在一半模型上是错的。统一转成「长边沿本地 X」，rot 的语义就固定了。
 */
import * as THREE from 'three'
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { FLOWERS, FLOWER_ORDER, type FlowerStyle } from '../design'
import { yarnify, YARN_PROP } from './yarn'
import {
  cloneModel,
  dressMeshes,
  fitScale,
  groundCenter,
  loadLibrary,
  readGltf,
} from './glb-kit'

import urlTuft from '@/assets/flowers/tuft.glb?url'
import urlBorder from '@/assets/flowers/border.glb?url'
import urlDaisy from '@/assets/flowers/daisy.glb?url'
import urlBush from '@/assets/flowers/bush.glb?url'

const URLS: Record<FlowerStyle, string> = {
  tuft: urlTuft,
  border: urlBorder,
  daisy: urlDaisy,
  bush: urlBush,
}

export interface FlowerModel {
  style: FlowerStyle
  /** 已归一化：底面贴地、水平居中、长边沿本地 X。直接 clone 就能摆 */
  group: THREE.Group
  /** 占地半宽 / 半深（米，未旋转） */
  halfX: number
  halfZ: number
  /** 高度（米） */
  height: number
}

let pending: Promise<Map<FlowerStyle, FlowerModel>> | null = null

export function loadFlowers(): Promise<Map<FlowerStyle, FlowerModel>> {
  pending ??= buildAll().catch(error => {
    pending = null
    throw error
  })
  return pending
}

let maxAniso = 4

/** 由 TownGame 构造时按显卡能力灌进来，跟房子保持一致 */
export function setFlowerAnisotropy(n: number): void {
  maxAniso = Math.max(1, n)
}

/**
 * 四款花坛并行装载，结果按 FLOWER_ORDER 排好。
 *
 * 并行是给线上用的：每款一张贴图、一次网络往返，串行等于把四次延迟叠起来；
 * 贴图解码的峰值内存多出来的一点，换取首屏少等一轮。
 */
async function buildAll(): Promise<Map<FlowerStyle, FlowerModel>> {
  return loadLibrary(FLOWER_ORDER, build)
}

/**
 * 解包一款花坛并归一化。
 *
 * 三个动作按顺序做，顺序错了尺寸就全拧：
 *   1. 先转正（长边到 X）—— 之后的包围盒才是「宽/深」正确的；
 *   2. 再按**宽度**缩放（`def.width`）—— 长条花坛按高会横捅出去；
 *   3. 最后居中贴地（`-c.x / -box.min.y / -c.z`），调用方只管 setPosition。
 */
async function build(loader: GLTFLoader, style: FlowerStyle): Promise<FlowerModel> {
  const def = FLOWERS[style]
  const gltf = await readGltf(loader, URLS[style])

  const inner = new THREE.Group()
  inner.add(gltf.scene)

  // 长边转到本地 X：量之前先转，后面所有尺寸都是转完的
  const pre = new THREE.Box3().setFromObject(inner).getSize(new THREE.Vector3())
  if (pre.z > pre.x * 1.04) inner.rotation.y = Math.PI / 2
  inner.updateMatrixWorld(true)

  // 按宽度归一：长条花坛按高度归一会横着捅出去半米
  fitScale(inner, 'x', def.width)
  // 底面贴地、水平居中：调用方只管 setPosition
  const { size } = groundCenter(inner)

  const { tris } = dressMeshes(inner, {
    aniso: maxAniso,
    tune: (std) => {
      // 花瓣是半透明的那套参数在这个模型上没有，统一压高光就行
      std.metalness = Math.min(std.metalness, 0.02)
      std.roughness = Math.max(std.roughness, 0.82)
      std.envMapIntensity = 0.3
      // 花坛也裹一层毛线：它摆在院子正中、玩家会贴着看，光压高光还是塑料花
      yarnify(std, YARN_PROP)
    },
  })

  const group = new THREE.Group()
  group.name = `flower-${style}`
  group.add(inner)
  group.updateMatrixWorld(true)

  if (import.meta.env.DEV) {
    console.info(
      `[flower] ${style} ${def.name} · ${Math.round(tris)} 面 · ` +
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
 * 克隆一棵可以独立摆放的花坛。
 *
 * `Object3D.clone()` 只复制节点树，geometry / material 仍然是共享引用 ——
 * 二十多个花坛共用四份几何体，显存和 draw call 都不会炸。
 */
export function instantiateFlower(
  lib: Map<FlowerStyle, FlowerModel>,
  style: FlowerStyle,
): FlowerModel | null {
  return cloneModel(lib, style)
}
