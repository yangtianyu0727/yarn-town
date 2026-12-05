/**
 * 六栋房子：GLB 加载与归一化。
 *
 * 六个模型都是 Tripo 那一路 AIGC 出的，原文件 2.8–4.1MB / 每栋约 8 万顶点，
 * 已经用 gltf-transform 压到 220–270KB（网格简化 + meshopt + 512 贴图）。
 * 六个加起来 1.4MB，单文件打进去还扛得住。
 *
 * 这里只做四件事：
 *   1. 按 `def.door` 把模型的门转到 +Z（跟镇里 rotY=0 朝南的约定对齐）
 *   2. 归一化到 def.height
 *   3. 底面对齐 y=0、水平居中
 *   4. 量出旋转后的占地半宽半深，给碰撞盒用
 *
 * `door: 'px' | 'nx'` 说的是**原始 GLB 里门开在哪根轴上**：`px` = 本地 +X，
 * `nx` = 本地 -X。六栋房出自不同次生成，门的朝向不统一，只能一栋栋标。
 * 注意它和 `rotY` 是两件事，先后顺序不能换：
 *   先在 inner 上把门转到 +Z（door 决定 ±90°），
 *   再在 outer group 上套 rotY（决定这栋房沿街摆的角度）。
 * 如果反过来，rotY 会连「门朝哪」一起转走，碰撞盒的宽深也对不上。
 *
 * 量尺寸必须量两次：第一次量原始模型定缩放比，缩放后矩阵变了，
 * 得再量一次才有真实的 min.y / center —— 只量一次的话底面会浮空。
 */
import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { HOUSES, type HouseDef } from '../design'
import { yarnify, yarnifyAuto, YARN_HOUSE } from './yarn'

import urlA from '@/assets/houses/house-a.glb?url'
import urlB from '@/assets/houses/house-b.glb?url'
import urlC from '@/assets/houses/house-c.glb?url'
import urlD from '@/assets/houses/house-d.glb?url'
import urlE from '@/assets/houses/house-e.glb?url'
import urlF from '@/assets/houses/house-f.glb?url'

// 设计表里只存字母（a–f），真实的打包 URL 在这一层才对上号。
// 这样 design.ts 不用 import 任何 .glb，纯数据表可以随便在测试里跑。
const URLS: Record<HouseDef['file'], string> = {
  a: urlA,
  b: urlB,
  c: urlC,
  d: urlD,
  e: urlE,
  f: urlF,
}

export interface LoadedHouse {
  def: HouseDef
  /** 已经摆好朝向、底面贴地的一组；调用方只需要 setPosition */
  group: THREE.Group
  /** 旋转后的占地半宽（世界 X） */
  halfX: number
  /** 旋转后的占地半深（世界 Z） */
  halfZ: number
  tris: number
}

// 单例缓存：整个应用只加载一次六栋房。
// 重进小镇、切关卡都不会再走一遍解压 + 解析，切场景只花摆对象的钱。
let pending: Promise<LoadedHouse[]> | null = null

/**
 * 各向异性过滤等级，由 TownGame 在构造时按显卡能力灌进来。
 *
 * 为什么会糊：每栋房只有一张 1024 的贴图（以前是 512），屋顶、地面、墙面
 * 大都是斜着看的，各向同性过滤在这种角度会按最差方向取 mipmap，
 * 于是几米外的瓦片糊成一片。开到 16 之后斜面的清晰度基本等于正对着看。
 */
let maxAniso = 4

/**
 * 灌入各向异性等级。参数是显卡上限（renderer.capabilities.getMaxAnisotropy()），
 * 下面夹到 1 是为了防某些驱动返回 0 或负数把过滤直接关掉。
 */
export function setMaxAnisotropy(n: number): void {
  maxAniso = Math.max(1, n)
}

/** 取六栋房（首次调用才真正加载，之后都拿同一份 Promise） */
export function loadHouses(): Promise<LoadedHouse[]> {
  pending ??= buildAll()
  return pending
}

/**
 * 把 data: URI 自己解成 ArrayBuffer。
 *
 * 单文件版靠 `assetsInlineLimit` 把 GLB 内联成 `data:application/octet-stream;base64,...`，
 * 但预览面板 / iframe 这类环境常常带 `connect-src 'self'` 的 CSP ——
 * `fetch('data:...')` 会被直接拒掉。GLTFLoader 内部走的就是 fetch，
 * 于是六栋房全部静默失败，画面里只剩门、栅栏、树、花坛（全是程序化几何体），
 * 一栋房子都没有，而且控制台一声不响。用户看到的就是这个。
 *
 * 自己解码再 `loader.parse()`，全程零网络请求，CSP 管不着。
 */
function dataUriToBuffer(url: string): ArrayBuffer {
  const comma = url.indexOf(',')
  if (comma < 0) throw new Error('不是合法的 data URI')
  const body = url.slice(comma + 1).replace(/\s/g, '')
  const bin = atob(body)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
  return bytes.buffer
}

/**
 * 读一个 GLB：data: URI 走自己解码（绕开 CSP），普通 URL 交给 loader。
 *
 * 门（gate.ts）也复用这个函数 —— 它同样是内联进来的 GLB，
 * 同样会遇到 fetch(data:) 被 CSP 拦掉的问题。
 */
export function readGltf(loader: GLTFLoader, url: string): Promise<GLTF> {
  if (!url.startsWith('data:')) return loader.loadAsync(url)
  return new Promise<GLTF>((resolve, reject) => {
    let buf: ArrayBuffer
    try {
      buf = dataUriToBuffer(url)
    } catch (err) {
      reject(err)
      return
    }
    // 第二个参数是资源根路径，单文件里没有任何外部资源，空串就行
    loader.parse(buf, '', resolve, reject)
  })
}

/**
 * 逐栋加载。一栋一个 try，不让单栋失败拖垮整批。
 *
 * 这里的 `await` 是串行的，不是并行 —— 六栋房同时解析会在低端机上卡住
 * 主线程一秒多，串行反而让第一栋更快出现在画面上。
 */
async function buildAll(): Promise<LoadedHouse[]> {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  // 六栋房**并行**读，不再一栋等一栋。
  //
  // 串行是上一版的做法（注释里写的理由是「避免多栋同时解析把首帧拖长」），
  // 但那是在本地 dev 上得出的结论：六个文件都在内存里，串并行没差。
  // 线上不一样 —— 每栋 220–270KB 要各自走一次网络往返，串行等于把 6 次
  // 延迟叠起来，弱网下房子就一栋一栋往外蹦；这时候加载遮罩已经撤了，
  // 玩家看到的就是「房子不出现、一直在闪」。并行只多花解析的 CPU，
  // 而这段时间画面本来就压在遮罩下面，看不出来。
  //
  // 每栋各自 try/catch：一栋挂了只影响自己，不会把整批 Promise.all 打穿。
  return Promise.all(
    HOUSES.map(async (def) => {
      try {
        return await build(loader, def)
      } catch (err) {
        // 一栋挂了也要保住另外五栋 —— 整批 catch 会把整个镇子清空
        console.error(`[houses] ${def.id} ${def.name} 加载失败，先拿简易小屋顶上`, err)
        return fallbackHouse(def)
      }
    }),
  )
}

/**
 * 一栋房的完整处理链：转门向 → 缩到 def.height → 居中贴地 → 套 rotY → 量占地。
 *
 * 内层 inner 只管「门朝 +Z、底面在 y=0」这套本地坐标；
 * 外层 group 才负责这栋房在世界里的位置角度（rotY）。分两层是为了
 * 让 rotY 之后的包围盒能直接当碰撞盒用 —— 量出来的 halfX / halfZ
 * 已经是世界轴方向的了。
 */
async function build(loader: GLTFLoader, def: HouseDef): Promise<LoadedHouse> {
  const gltf = await readGltf(loader, URLS[def.file])

  // 门转向 +Z：门朝 +X 的模型绕 Y 转 -90°，门朝 -X 的转 +90°
  const inner = new THREE.Group()
  inner.add(gltf.scene)
  inner.rotation.y = def.door === 'px' ? -Math.PI / 2 : Math.PI / 2
  inner.updateMatrixWorld(true)

  const raw = new THREE.Box3().setFromObject(inner)
  const size = raw.getSize(new THREE.Vector3())
  // 按高度归一：所有房子统一到设计表里那一档，人眼才有一致的尺度感
  const k = def.height / Math.max(0.001, size.y)
  inner.scale.setScalar(k)
  inner.updateMatrixWorld(true)

  // 缩放过之后必须重新量：raw 是缩放前的盒子，拿它算贴地会浮空/陷地
  const scaled = new THREE.Box3().setFromObject(inner)
  const center = scaled.getCenter(new THREE.Vector3())
  // 水平居中 + 底面贴 y=0。不抬 2cm，抬高放在外层 group 上统一做（见下）
  inner.position.set(-center.x, -scaled.min.y, -center.z)

  // 顺手统计面数和网格数，开发模式下打日志，方便对比压缩前后的模型
  let tris = 0
  let meshes = 0
  inner.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    meshes += 1
    mesh.castShadow = true
    mesh.receiveShadow = true
    // 镇上没有环境贴图，压一压高光，免得屋顶像塑料
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial
      if (std.isMeshStandardMaterial) {
        std.metalness = Math.min(std.metalness, 0.05)
        std.roughness = Math.max(std.roughness, 0.78)
        std.envMapIntensity = 0.32
        // 各向异性：斜着看屋顶/墙面时不再一片糊
        for (const tex of [std.map, std.normalMap, std.roughnessMap]) {
          if (tex) {
            tex.anisotropy = maxAniso
            tex.needsUpdate = true
          }
        }
        // 毛线质感：贴图管「这面墙是什么颜色花样的」，着色器管「它是织出来的」。
        // 两者叠加而不是替换 —— 房子上的门窗、瓦片、砖缝全靠贴图认，
        // 换成程序化图案会立刻变成一坨没有细节的布。
        yarnify(std, YARN_HOUSE)
      }
    }
    const geo = mesh.geometry
    tris += geo.index ? geo.index.count / 3 : (geo.attributes.position?.count ?? 0) / 3
  })

  const group = new THREE.Group()
  group.name = `house-${def.id}`
  group.add(inner)
  // rotY 只在这一层转 —— 内层已经把门摆到 +Z，这里才是「这栋房沿街朝哪」
  group.rotation.y = def.rotY
  // 抬高 2cm：模型自带一小片草地底盘，贴地会跟镇里的草地闪面
  group.position.y = 0.02
  group.updateMatrixWorld(true)

  const box = new THREE.Box3().setFromObject(group)
  const boxSize = box.getSize(new THREE.Vector3())
  // 这份尺寸已经是「套完 rotY 的世界尺寸」，所以 halfX / halfZ 可以直接当碰撞盒用，
  // 调用方不用再按角度换算宽深（buildings 那边的 addObstacle 才需要换）

  if (import.meta.env.DEV) {
    console.info(
      `[house] ${def.id} ${def.name} · ${meshes} mesh / ${Math.round(tris)} 面 / ` +
        `${boxSize.x.toFixed(2)}×${boxSize.y.toFixed(2)}×${boxSize.z.toFixed(2)} m`,
    )
  }

  return {
    def,
    group,
    halfX: boxSize.x / 2,
    halfZ: boxSize.z / 2,
    tris,
  }
}

/* ------------------------------------------------------- 兜底小屋 */

/**
 * GLB 实在读不出来时用的简易小屋。
 *
 * 为什么要有：用户对「空」极其敏感 —— 六栋房一起消失，镇子立刻变成一个
 * 空院子，只剩门和栅栏，人根本不知道该往哪走。宁可拿一个粗糙的方块房顶上，
 * 也不能让画面空着。真实模型加载成功时这段代码一次都不会跑到。
 */
function fallbackHouse(def: HouseDef): LoadedHouse {
  // 尺寸照真房的中位数取：3.9m 面宽刚好排下一扇门加两扇窗，
  // 3.2m 进深跟镇上真房的碰撞盒深度接近，摆上去不会跟邻居穿模。
  // 高度按 def.height 六四开 —— 六成墙体四成屋顶，跟 GLB 房的比例对得上，
  // 所以兜底房和真房混在一起时，天际线不会突然塌下去。
  const W = 3.9 // 沿街面宽（模型本地 X）
  const D = 3.2 // 进深（模型本地 Z）
  const bodyH = def.height * 0.6
  const roofH = def.height * 0.4

  const inner = new THREE.Group()

  const wall = new THREE.Mesh(
    new THREE.BoxGeometry(W, bodyH, D),
    new THREE.MeshStandardMaterial({ color: 0xeadfc6, roughness: 0.96 }),
  )
  wall.position.y = bodyH / 2
  inner.add(wall)

  // 四棱锥屋顶：4 边的 Cone 绕 Y 转 45° 就是一个规规矩矩的坡顶
  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(Math.max(W, D) * 0.8, roofH, 4),
    new THREE.MeshStandardMaterial({ color: 0xb85f52, roughness: 0.9, flatShading: true }),
  )
  roof.rotation.y = Math.PI / 4
  roof.position.y = bodyH + roofH / 2 - 0.02
  inner.add(roof)

  // 门开在本地 +Z（跟真模型转完之后一致）
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 1.5, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x7b4b2e, roughness: 0.92 }),
  )
  door.position.set(0, 0.75, D / 2 + 0.03)
  inner.add(door)

  const winMat = new THREE.MeshStandardMaterial({
    color: 0xf6e2b0,
    emissive: 0xf0c97a,
    // 自发光 0.45：白天看只是暖黄色，但比墙体亮一档，读起来像「屋里有人」
    emissiveIntensity: 0.45,
    roughness: 0.7,
  })
  // 门两边各一扇，间距 ±1.15m —— 3.9m 的面宽下这个位置不会顶到门框
  for (const sx of [-1, 1]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.1), winMat)
    win.position.set(sx * 1.15, bodyH * 0.62, D / 2 + 0.02)
    inner.add(win)
  }

  inner.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true
  })
  // 兜底房子也得是毛线做的：GLB 读不出来时它是玩家唯一能看到的房子，
  // 一身光滑塑料比"没有房子"更出戏。两扇自发光窗（intensity 0.45）照织，
  // 那种亮度只是暖黄，压不暗针脚
  yarnifyAuto(inner, YARN_HOUSE)

  const group = new THREE.Group()
  group.name = `house-${def.id}-fallback`
  group.add(inner)
  group.rotation.y = def.rotY
  group.position.y = 0.02
  group.updateMatrixWorld(true)

  const boxSize = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3())

  return {
    def,
    group,
    halfX: boxSize.x / 2,
    halfZ: boxSize.z / 2,
    tris: 0,
  }
}
