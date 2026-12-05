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
 */
import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { HOUSES, type HouseDef } from '../design'

import urlA from '@/assets/houses/house-a.glb?url'
import urlB from '@/assets/houses/house-b.glb?url'
import urlC from '@/assets/houses/house-c.glb?url'
import urlD from '@/assets/houses/house-d.glb?url'
import urlE from '@/assets/houses/house-e.glb?url'
import urlF from '@/assets/houses/house-f.glb?url'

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

let pending: Promise<LoadedHouse[]> | null = null

/**
 * 各向异性过滤等级，由 TownGame 在构造时按显卡能力灌进来。
 *
 * 为什么会糊：每栋房只有一张 1024 的贴图（以前是 512），屋顶、地面、墙面
 * 大都是斜着看的，各向同性过滤在这种角度会按最差方向取 mipmap，
 * 于是几米外的瓦片糊成一片。开到 16 之后斜面的清晰度基本等于正对着看。
 */
let maxAniso = 4

export function setMaxAnisotropy(n: number): void {
  maxAniso = Math.max(1, n)
}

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

async function buildAll(): Promise<LoadedHouse[]> {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const out: LoadedHouse[] = []
  for (const def of HOUSES) {
    try {
      out.push(await build(loader, def))
    } catch (err) {
      // 一栋挂了也要保住另外五栋 —— 整批 catch 会把整个镇子清空
      console.error(`[houses] ${def.id} ${def.name} 加载失败，先拿简易小屋顶上`, err)
      out.push(fallbackHouse(def))
    }
  }
  return out
}

async function build(loader: GLTFLoader, def: HouseDef): Promise<LoadedHouse> {
  const gltf = await readGltf(loader, URLS[def.file])

  // 门转向 +Z：门朝 +X 的模型绕 Y 转 -90°，门朝 -X 的转 +90°
  const inner = new THREE.Group()
  inner.add(gltf.scene)
  inner.rotation.y = def.door === 'px' ? -Math.PI / 2 : Math.PI / 2
  inner.updateMatrixWorld(true)

  const raw = new THREE.Box3().setFromObject(inner)
  const size = raw.getSize(new THREE.Vector3())
  const k = def.height / Math.max(0.001, size.y)
  inner.scale.setScalar(k)
  inner.updateMatrixWorld(true)

  const scaled = new THREE.Box3().setFromObject(inner)
  const center = scaled.getCenter(new THREE.Vector3())
  inner.position.set(-center.x, -scaled.min.y, -center.z)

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
      }
    }
    const geo = mesh.geometry
    tris += geo.index ? geo.index.count / 3 : (geo.attributes.position?.count ?? 0) / 3
  })

  const group = new THREE.Group()
  group.name = `house-${def.id}`
  group.add(inner)
  group.rotation.y = def.rotY
  // 抬高 2cm：模型自带一小片草地底盘，贴地会跟镇里的草地闪面
  group.position.y = 0.02
  group.updateMatrixWorld(true)

  const box = new THREE.Box3().setFromObject(group)
  const boxSize = box.getSize(new THREE.Vector3())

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
    emissiveIntensity: 0.45,
    roughness: 0.7,
  })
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
