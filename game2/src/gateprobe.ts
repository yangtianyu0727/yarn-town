/**
 * 拱门探测页（临时调试用，不进游戏）
 *
 * 换新拱门时必须先量三件事：
 *   1) 世界坐标下的宽 / 高 / 深（原始 bbox 是 accessor 的，没算节点变换）
 *   2) 门洞在哪个方向 —— 从 +Z 往 -Z 打一条射线，能穿过去的 x 就是洞
 *   3) 哪个高度起是拱（洞宽随高度收窄）
 *
 * 渲染完把数据挂到 window.__probe 上，外部用无头浏览器读取 + 截图。
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

import urlNew from '@/assets/gate/gate.glb?url'

const CELL = 620
const stage = document.getElementById('stage') as HTMLDivElement
stage.style.width = `${CELL * 2}px`

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(1)
renderer.setSize(CELL * 2, CELL, false)
renderer.setClearColor(0xeceae4, 1)
stage.appendChild(renderer.domElement)
renderer.domElement.style.width = `${CELL * 2}px`
renderer.domElement.style.height = `${CELL}px`

const scene = new THREE.Scene()
scene.background = new THREE.Color(0xeceae4)
scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a2, 2.2))
const key = new THREE.DirectionalLight(0xfff4e0, 2.1)
key.position.set(3, 5, 6)
scene.add(key)
const fill = new THREE.DirectionalLight(0xd8e4ff, 0.8)
fill.position.set(-4, 3, -5)
scene.add(fill)

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(6, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0xd8d3c4, roughness: 1 }),
)
ground.position.y = -0.002
scene.add(ground)

const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 80)
const loader = new GLTFLoader()

async function main(): Promise<void> {
  const gltf = await loader.loadAsync(urlNew)
  const inner = new THREE.Group()
  inner.add(gltf.scene)
  inner.updateMatrixWorld(true)

  const rawBox = new THREE.Box3().setFromObject(inner)
  const rawSize = rawBox.getSize(new THREE.Vector3())

  // 立面宽度在哪根轴上 —— 新模型门洞朝 ±X，宽在 Z 上，要转 90° 让洞朝 +Z
  const widthAlongZ = rawSize.z > rawSize.x
  if (widthAlongZ) inner.rotation.y = Math.PI / 2
  inner.updateMatrixWorld(true)

  const H = 3.4
  const box0 = new THREE.Box3().setFromObject(inner)
  const k = H / (box0.max.y - box0.min.y)
  inner.scale.setScalar(k)
  inner.updateMatrixWorld(true)

  const box = new THREE.Box3().setFromObject(inner)
  const c = box.getCenter(new THREE.Vector3())
  inner.position.set(-c.x, -box.min.y, -c.z)
  inner.updateMatrixWorld(true)

  const world = new THREE.Box3().setFromObject(inner)
  const size = world.getSize(new THREE.Vector3())
  scene.add(inner)

  /* ---- 门洞扫描：从 z=+4 往 -Z 打，穿过整座门才算「洞」 ---- */
  // AIGC 模型的法线经常是反的，正面的三角形会被背面剔除挡掉 → 射线全部打空。
  // 探测前统一改成双面，这不是最终渲染设置，只是让射线能命中。
  inner.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const mats = Array.isArray(m.material) ? m.material : [m.material]
    for (const mm of mats) mm.side = THREE.DoubleSide
  })
  const ray = new THREE.Raycaster()
  const dir = new THREE.Vector3(0, 0, -1)
  const rows: { y: number; lo: number; hi: number; w: number }[] = []
  const step = 0.05
  const halfX = size.x / 2

  const passable = (x: number, y: number): boolean => {
    ray.set(new THREE.Vector3(x, y, 4), dir)
    ray.far = 14
    const hit = ray.intersectObject(inner, true)[0]
    // 打空 → 通；打到门后面（z < -0.9）→ 也算通（穿过了整条门洞）
    return !hit || hit.point.z < -0.9
  }

  for (let r = 1; r <= 17; r++) {
    const y = (H * r) / 18
    // 从中线往两边走，撞到柱子就停 —— 这才是「洞」的边界
    let lo = 0
    let hi = 0
    for (let x = 0; x <= halfX; x += step) {
      if (!passable(x, y)) break
      hi = x
    }
    for (let x = 0; x >= -halfX; x -= step) {
      if (!passable(x, y)) break
      lo = x
    }
    // 中线本身就不通（比如有横梁/垂藤），宽度记 0
    if (!passable(0, y)) {
      hi = 0
      lo = 0
    }
    rows.push({ y: +y.toFixed(2), lo: +lo.toFixed(2), hi: +hi.toFixed(2), w: +(hi - lo).toFixed(2) })
  }

  const probe = {
    rawSize: [+rawSize.x.toFixed(3), +rawSize.y.toFixed(3), +rawSize.z.toFixed(3)],
    worldSize: [+size.x.toFixed(2), +size.y.toFixed(2), +size.z.toFixed(2)],
    rotated: widthAlongZ,
    opening: rows,
  }
  ;(window as unknown as { __probe: unknown }).__probe = probe

  /* ---- 两个面各拍一张，带 0.5m 刻度线，可以直接读门洞尺寸 ---- */
  // 刻度线：竖直每 0.5m 一根（数 x），水平每 0.5m 一根（数 y）
  const grid = new THREE.Group()
  const mat = new THREE.LineBasicMaterial({ color: 0x3b6fd4, transparent: true, opacity: 0.45 })
  const span = 3.0
  for (let v = -span; v <= span + 0.001; v += 0.5) {
    // 竖线
    const gv = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(v, 0, 0),
      new THREE.Vector3(v, 4, 0),
    ])
    grid.add(new THREE.Line(gv, mat))
    // 横线
    const gh = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-span, v, 0),
      new THREE.Vector3(span, v, 0),
    ])
    if (v >= 0) grid.add(new THREE.Line(gh, mat))
  }
  scene.add(grid)

  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 40)
  const viewH = 4.4
  const viewW = (viewH * CELL) / CELL
  cam.top = viewH / 2
  cam.bottom = -viewH / 2 - 0.2
  cam.left = -viewW / 2
  cam.right = viewW / 2
  cam.updateProjectionMatrix()

  const shots: [string, number][] = [
    ['+Z 面（正交）', 1],
    ['-Z 面（正交）', -1],
  ]
  for (let i = 0; i < shots.length; i++) {
    const [label, sign] = shots[i]!
    cam.position.set(0, viewH / 2 - 0.2, sign * 12)
    cam.lookAt(0, viewH / 2 - 0.2, 0)
    cam.updateProjectionMatrix()
    grid.position.z = sign * 0.9
    renderer.setViewport(i * CELL, 0, CELL, CELL)
    renderer.setScissor(i * CELL, 0, CELL, CELL)
    renderer.setScissorTest(true)
    renderer.render(scene, cam)

    const el = document.createElement('div')
    el.className = 'tag'
    el.textContent = `${label} · 每格 0.5m · 视野高 ${viewH}m`
    el.style.left = `${i * CELL + 6}px`
    el.style.top = '6px'
    stage.appendChild(el)
  }

  ;(window as unknown as { __probe_done: boolean }).__probe_done = true
}

main().catch((err) => {
  console.error(err)
  ;(window as unknown as { __probe_error: string }).__probe_error = String(err)
})
