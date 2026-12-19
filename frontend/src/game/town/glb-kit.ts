/**
 * GLB 通用装配件：读文件、并行装载、按轴归一化、贴地居中、材质统一调参、克隆实例。
 *
 * 花坛 / 路灯 / 书架 / 桌子四套模型走的是同一条流水线 —— 只有
 * 「转多少度、按宽还是按高归一、轴心取包围盒中心还是底座中心」这三处不同。
 * 以前四份文件各抄一遍，改一处过滤参数要改四次，还容易漏。
 *
 * 这里只提供零件，不提供「一键装完」的整机：每套模型的处理顺序
 * （先转正再量、缩放完必须重量）本身带含义，留在各自的 build() 里更清楚。
 */
import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

/** 带 meshopt 解码器的 loader：六套模型都用它压过，少了这个解码器会直接读失败 */
export function makeLoader(): GLTFLoader {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  return loader
}

// 只对网络资源重试；离线内联数据不重复解码。
export async function retryAsset<T>(url: string, load: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await load() }
    catch (error) {
      if (attempt >= 2 || url.startsWith('data:')) throw error
      await new Promise(resolve => setTimeout(resolve, 350 * 3 ** attempt))
    }
  }
}

/**
 * 把 data: URI 自己解成 ArrayBuffer。
 *
 * 单文件版靠 `assetsInlineLimit` 把 GLB 内联成 `data:application/octet-stream;base64,...`，
 * 但预览面板 / iframe 这类环境常常带 `connect-src 'self'` 的 CSP ——
 * `fetch('data:...')` 会被直接拒掉。GLTFLoader 内部走的就是 fetch，
 * 于是模型全部静默失败，画面里只剩程序化几何体，控制台一声不响。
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
 * 房子、拱门、花坛、路灯、书架、桌子全部复用这一个入口 ——
 * 六类资源都是内联 GLB，同样会遇到 fetch(data:) 被 CSP 拦掉的问题。
 */
export function readGltf(loader: GLTFLoader, url: string): Promise<GLTF> {
  if (!url.startsWith('data:')) return retryAsset(url, () => loader.loadAsync(url))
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
 * 并行装载一批同族模型，结果按 `order` 的顺序放进 Map。
 *
 * 并行不是为了快多少 CPU，而是别把 N 次网络往返叠起来 —— 线上每个 GLB
 * 都要走一次请求，串行等于把延迟累加，弱网下模型会一个一个往外蹦。
 * 顺序单独按 order 重排，这样哪一款先回来都不影响存档 key 的顺序。
 */
export async function loadLibrary<S extends string, M>(
  order: readonly S[],
  build: (loader: GLTFLoader, style: S) => Promise<M>,
): Promise<Map<S, M>> {
  const loader = makeLoader()
  const list = await Promise.all(order.map((style) => build(loader, style)))
  const out = new Map<S, M>()
  order.forEach((style, i) => out.set(style, list[i]!))
  return out
}

/**
 * 按某一轴的包围盒尺寸等比缩放到目标值。
 *
 * 花坛按宽度（`x`）、灯 / 书架 / 桌子 / 房子按高度（`y`）。
 * 缩放后必须 `updateMatrixWorld` —— 后面量的盒子才带新比例。
 */
export function fitScale(inner: THREE.Object3D, axis: 'x' | 'y', target: number): void {
  const size = new THREE.Box3().setFromObject(inner).getSize(new THREE.Vector3())
  const k = target / Math.max(0.001, size[axis])
  inner.scale.setScalar(k)
  inner.updateMatrixWorld(true)
}

/**
 * 底面贴地、水平居中，返回量好的盒子和尺寸。
 *
 * `pivot` 给了就按它居中（路灯用底座中心，弯臂会把包围盒撑偏），
 * 没给就用包围盒中心 —— 花坛、书架、桌子都是左右对称的，两者等价。
 * y 只抬到 0，别把底座埋进地板。
 */
export function groundCenter(
  inner: THREE.Object3D,
  pivot?: { x: number; z: number },
): { box: THREE.Box3; size: THREE.Vector3 } {
  const box = new THREE.Box3().setFromObject(inner)
  const size = box.getSize(new THREE.Vector3())
  const c = box.getCenter(new THREE.Vector3())
  inner.position.set(-(pivot?.x ?? c.x), -box.min.y, -(pivot?.z ?? c.z))
  return { box, size }
}

/** 材质统一调参的入参。tune 管「这套模型特有的那几行」，通用项在这里 */
export interface DressOpts {
  /** 各向异性等级，来自 renderer.capabilities.getMaxAnisotropy() */
  aniso: number
  /** 这套模型特有的金属度 / 粗糙度 / 自发光 / 织物预设 */
  tune?: (std: THREE.MeshStandardMaterial) => void
  /**
   * 是否连自发光贴图一起提高各向异性。
   * 只有路灯（灯罩）和书架 / 桌子（柜门玻璃）带自发光贴图；
   * 房子和花坛没有这一槽，多设一次虽然无害，但默认不动它们。
   */
  withEmissive?: boolean
}

/**
 * 整棵子树过一遍：开投影、按需调材质、统一贴图过滤，返回面数与网格数。
 *
 * 一处遍历办完五件事，是为了不在五个文件里各写一遍 `traverse`：
 * 将来加一项「所有模型都要」的处理，只改这里。
 */
export function dressMeshes(
  root: THREE.Object3D,
  opts: DressOpts,
): { tris: number; meshes: number } {
  let tris = 0
  let meshes = 0
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    meshes += 1
    mesh.castShadow = true
    mesh.receiveShadow = true
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial
      if (!std.isMeshStandardMaterial) continue
      opts.tune?.(std)
      const slots = opts.withEmissive
        ? [std.map, std.normalMap, std.roughnessMap, std.emissiveMap]
        : [std.map, std.normalMap, std.roughnessMap]
      for (const tex of slots) {
        if (tex) {
          tex.anisotropy = opts.aniso
          tex.needsUpdate = true
        }
      }
    }
    tris += triangles(mesh.geometry)
  })
  return { tris, meshes }
}

/** 一份几何体的三角面数：有索引按索引算，没索引按顶点数算 */
export function triangles(geo: THREE.BufferGeometry): number {
  return geo.index ? geo.index.count / 3 : (geo.attributes.position?.count ?? 0) / 3
}

/**
 * 克隆一个可以独立摆放的实例。
 *
 * `Object3D.clone()` 只复制节点树，geometry / material 仍是共享引用 ——
 * 二十多个花坛共用四份几何体，显存和 draw call 都不会炸。
 */
export function cloneModel<S extends string, M extends { style: S; group: THREE.Group }>(
  lib: Map<S, M>,
  style: S,
): M | null {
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
