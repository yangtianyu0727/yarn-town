/**
 * 六个房屋 GLB 的四视图对照页（临时调试用，不进游戏）
 *
 * 为什么要它：这 6 个模型是同一批 AIGC 出的，门朝哪一面并不统一。
 * 摆进镇子之前必须先看清楚「正面」在 +X / -X / +Z / -Z 的哪一侧，
 * 否则会出现门对着墙、后背板朝路的尴尬。
 *
 * 渲染完 window.__views_done = true，外部用无头浏览器截图。
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

import urlA from '@/assets/houses/house-a.glb?url'
import urlB from '@/assets/houses/house-b.glb?url'
import urlC from '@/assets/houses/house-c.glb?url'
import urlD from '@/assets/houses/house-d.glb?url'
import urlE from '@/assets/houses/house-e.glb?url'
import urlF from '@/assets/houses/house-f.glb?url'
import urlG from '@/assets/gate/gate.glb?url'

const MODELS: [string, string][] = [
  ['A 小屋3d模型', urlA],
  ['B 无名.glb', urlB],
  ['C 森林小屋', urlC],
  ['D 童话小屋', urlD],
  ['E 乡村小屋', urlE],
  ['F 1.glb', urlF],
  ['G 花园拱门', urlG],
]

/** 每个方向的名字：相机站在哪一侧看向房子 */
const DIRS: [string, number][] = [
  ['从 +Z 看', 0],
  ['从 +X 看', Math.PI / 2],
  ['从 -Z 看', Math.PI],
  ['从 -X 看', -Math.PI / 2],
]

const CELL = 300
const COLS = 4

const groupArg = Number(new URLSearchParams(location.search).get('group') ?? '1')
const slice = MODELS.slice((groupArg - 1) * 2, groupArg * 2)

const ROWS = slice.length
const W = CELL * COLS
const H = CELL * ROWS

const stage = document.getElementById('stage') as HTMLDivElement
stage.style.width = `${W}px`
stage.style.height = `${H}px`

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(1)
renderer.setSize(W, H, false)
renderer.setClearColor(0xeceae4, 1)
renderer.shadowMap.enabled = false
stage.appendChild(renderer.domElement)
renderer.domElement.style.width = `${W}px`
renderer.domElement.style.height = `${H}px`

const scene = new THREE.Scene()
scene.background = new THREE.Color(0xeceae4)

scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a2, 2.4))
const key = new THREE.DirectionalLight(0xfff4e0, 2.0)
key.position.set(3, 5, 4)
scene.add(key)
const fill = new THREE.DirectionalLight(0xd8e4ff, 0.9)
fill.position.set(-4, 3, -3)
scene.add(fill)

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(1.4, 32).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0xd8d3c4, roughness: 1 }),
)
ground.position.y = -0.002
scene.add(ground)

const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 60)

const loader = new GLTFLoader()
loader.setMeshoptDecoder(MeshoptDecoder)

async function normalize(url: string): Promise<THREE.Group> {
  const gltf = await loader.loadAsync(url)
  const inner = new THREE.Group()
  inner.add(gltf.scene)

  const raw = new THREE.Box3().setFromObject(inner)
  const size = raw.getSize(new THREE.Vector3())
  const k = 1 / size.y
  inner.scale.setScalar(k)
  inner.updateMatrixWorld(true)

  const scaled = new THREE.Box3().setFromObject(inner)
  const center = scaled.getCenter(new THREE.Vector3())
  inner.position.set(-center.x, -scaled.min.y, -center.z)

  const group = new THREE.Group()
  group.add(inner)
  return group
}

function tag(text: string, cls: string, left: number, top: number): void {
  const el = document.createElement('div')
  el.className = `tag ${cls}`
  el.textContent = text
  el.style.left = `${left}px`
  el.style.top = `${top}px`
  stage.appendChild(el)
}

async function main(): Promise<void> {
  for (let row = 0; row < ROWS; row++) {
    const [name, url] = slice[row]!
    const group = await normalize(url)
    scene.add(group)

    tag(name, 'name', 2, row * CELL + 2)

    for (let col = 0; col < COLS; col++) {
      const [label, azimuth] = DIRS[col]!
      const dist = 2.35
      const lift = 0.95
      camera.position.set(
        Math.sin(azimuth) * dist,
        0.55 + lift * 0.5,
        Math.cos(azimuth) * dist,
      )
      camera.lookAt(0, 0.46, 0)
      camera.updateProjectionMatrix()

      const sx = col * CELL
      const sy = H - (row + 1) * CELL
      renderer.setViewport(sx, sy, CELL, CELL)
      renderer.setScissor(sx, sy, CELL, CELL)
      renderer.setScissorTest(true)
      renderer.render(scene, camera)

      tag(label, '', sx + 4, row * CELL + CELL - 18)
    }

    scene.remove(group)
    group.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.geometry.dispose()
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      mats.forEach((mm) => mm.dispose())
    })
  }
  ;(window as unknown as { __views_done: boolean }).__views_done = true
}

main().catch((err) => {
  console.error(err)
  ;(window as unknown as { __views_error: string }).__views_error = String(err)
})
