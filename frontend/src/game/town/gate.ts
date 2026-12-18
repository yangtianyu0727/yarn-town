/**
 * 小镇南门：石造花园拱门（GLB）。
 *
 * 形态和上一版完全不同：这是一片**薄墙式的门楼** —— 石砌拱洞 + 绿色木瓦
 * 卷棚顶，宽 4.19 × 高 3.4 × 深 1.39m，不是上一版那种前后两榀、中间四米
 * 深隧道的门廊。
 *
 * 模型本体门洞朝 ±X（它的「宽」在 Z 轴上），所以要在 y 轴转 -90° 才能让
 * 洞口对着 +Z。转完以后：
 *   +Z 面 = 灰色石砌拱券（朝外，从土路进镇第一眼看到的就是这面）
 *   -Z 面 = 木头拱圈 + 奶油色抹灰（朝里，出镇子回头看到的那面）
 *
 * 门洞尺寸是量出来的，不是猜的：总高 3.4m 时净宽 1.55m、起拱约 1.6m、
 * 拱顶 2.2m。比上一版的 1.24m 宽一截，进门不用再对位。
 * 量法见 `gateprobe.html`（正交正视图 + 0.5m 刻度 + 射线扫洞）。
 *
 * 原文件 3.0MB / 2.9 万面 / 4096 贴图，压到 442KB
 * （simplify 0.55 / error 0.004 / 1024 贴图）。它是村口第一眼看到的东西，
 * 贴图留得跟房子同档，靠各向异性过滤补斜看时的清晰度。
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { readGltf } from './glb-kit'
import { yarnify, YARN_GATE } from './yarn'

import urlGate from '@/assets/gate/gate.glb?url'

/** 拱门总高（米）。3.4m 是玩家 1.7m 的两倍，抬头有仪式感又不压人 */
const GATE_HEIGHT = 3.4

/**
 * 门洞净宽的一半，占模型总高的比例。
 * 实测（总高 3.4m 时）：石拱内侧在本地 x = -0.80 / +0.75，
 * 即净宽 1.55m = 总高的 0.456。这是**比例**，改 GATE_HEIGHT 时会跟着缩放。
 */
const OPENING_HALF_RATIO = 0.22

export interface LoadedGate {
  group: THREE.Group
  /** 占地半宽 / 半深（世界轴），给碰撞盒用 */
  halfX: number
  halfZ: number
  /** 门洞内净宽（半值），玩家能走的部分 */
  halfOpening: number
}

let pending: Promise<LoadedGate | null> | null = null

/**
 * 加载大门模型的唯一入口。
 *
 * 用 `pending ??= build()` 做单例：整个镇子只会解包一次 GLB，
 * 多个调用方（碰撞、装饰、调试）拿到的是同一个 Promise，省掉重复解析 3MB 显存。
 */
export function loadGate(): Promise<LoadedGate | null> {
  pending ??= build()
  return pending
}

/**
 * 真正干活的那一步：解 GLB → 转向 → 按总高缩放 → 居中贴地 → 压材质。
 *
 * 归一化的顺序不能颠倒：先转 -90° 再量包围盒，否则「宽 / 高」会量反，
 * 整套比例都会拧。缩放只认总高（3.4m），门洞宽度是用比例倒推的。
 */
async function build(): Promise<LoadedGate | null> {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)

  let gltf
  try {
    gltf = await readGltf(loader, urlGate)
  } catch (err) {
    // 读不出来就返回 null，world 那边会退回程序化木牌坊 —— 门口绝不能空
    console.error('[gate] 花园拱门加载失败，退回木牌坊', err)
    return null
  }

  const inner = new THREE.Group()
  inner.add(gltf.scene)
  // 模型门洞朝 ±X（宽在 Z 轴上），转 -90° 让石拱那面正对 +Z
  inner.rotation.y = -Math.PI / 2

  const raw = new THREE.Box3().setFromObject(inner)
  const size = raw.getSize(new THREE.Vector3())
  const k = GATE_HEIGHT / Math.max(0.001, size.y)
  inner.scale.setScalar(k)
  inner.updateMatrixWorld(true)

  const scaled = new THREE.Box3().setFromObject(inner)
  const center = scaled.getCenter(new THREE.Vector3())
  // 水平居中、底面贴地。抬 2cm 是因为模型底部带一小圈草地底盘，
  // 直接贴地会跟镇里的草地闪面（跟六栋房一个处理）
  inner.position.set(-center.x, -scaled.min.y + 0.02, -center.z)

  inner.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial
      if (std.isMeshStandardMaterial) {
        // 镇上没有环境贴图，压高光，免得白柱子看着像塑料管
        std.metalness = Math.min(std.metalness, 0.05)
        std.roughness = Math.max(std.roughness, 0.8)
        std.envMapIntensity = 0.32
        // 必须双面。模型的面板是朝外的，玩家站在门洞里抬头时
        // 三角顶的底面会被背面剔除掉 —— 直接看穿到天上的空洞。
        // 这个模型只有 2.4 万面，双面渲染的代价可以忽略。
        std.side = THREE.DoubleSide
        // 斜着看柱子/藤蔓时各向异性过滤才不糊（8 是保守值，低于所有显卡的上限）
        for (const tex of [std.map, std.normalMap, std.roughnessMap]) {
          if (tex) {
            tex.anisotropy = 8
            tex.needsUpdate = true
          }
        }
        // 门楼是「毛线小镇」的招牌，针脚比房子疏一档（scale 26）：它离眼睛
        // 最近、又占满整个画面，针脚太密会像一张细网罩在石头上
        yarnify(std, YARN_GATE)
      }
    }
  })

  const group = new THREE.Group()
  group.name = 'town-gate'
  group.add(inner)
  group.updateMatrixWorld(true)

  const boxSize = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3())

  // 门洞内净宽按总高比例算，改 GATE_HEIGHT 时自动跟着走
  const halfOpening = boxSize.y * OPENING_HALF_RATIO

  if (import.meta.env.DEV) {
    console.info(
      `[gate] 花园拱门 · ${boxSize.x.toFixed(2)}×${boxSize.y.toFixed(2)}×${boxSize.z.toFixed(2)} m` +
        ` / 门洞净宽约 ${(halfOpening * 2).toFixed(2)} m`,
    )
  }

  return {
    group,
    halfX: boxSize.x / 2,
    halfZ: boxSize.z / 2,
    halfOpening,
  }
}
