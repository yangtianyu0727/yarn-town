/**
 * 四款书架模型的临时预览页（不进游戏）。
 *
 * 用途：Tripo 出的模型朝向不统一，正面到底朝 ±X 还是 ±Z 得眼睛看。
 * 这里把每款转四个角度并排摆，机位固定站在 +Z 往 -Z 看 ——
 * **哪一格正对着你、能看见柜门/格子，那一格的 yaw 就是 SHELF_YAW**。
 *
 * `?gap=` 调间距，`?close=1` 拉近看细节。
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { readGltf } from '@/game/town/glb-kit'

import urlAntique from '@/assets/shelves/antique.glb?url'
import urlCabinet from '@/assets/shelves/cabinet.glb?url'
import urlWood from '@/assets/shelves/wood.glb?url'
import urlVitrine from '@/assets/shelves/vitrine.glb?url'

const params = new URLSearchParams(location.search)
const gap = Number(params.get('gap') ?? 1.0)
const close = params.get('close') === '1'
/** 只渲一排（0 古董书架 / 1 展示柜 / 2 木制书架 / 3 木质展柜）—— 多排一起看会互相挡 */
const only = params.get('only')

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(1)
renderer.setSize(window.innerWidth, window.innerHeight, false)
renderer.setClearColor(0xeef0e6, 1)
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.05
renderer.shadowMap.enabled = true
document.body.appendChild(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color(0xeef0e6)
scene.add(new THREE.HemisphereLight(0xffffff, 0xbfb6a2, 2.1))
const key = new THREE.DirectionalLight(0xfff4e0, 2.0)
key.position.set(3, 6, 7)
key.castShadow = true
key.shadow.mapSize.set(1024, 1024)
scene.add(key)
const fill = new THREE.DirectionalLight(0xd8e4ff, 0.7)
fill.position.set(-5, 4, -3)
scene.add(fill)

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(60, 60),
  new THREE.MeshStandardMaterial({ color: 0xcdd3bb, roughness: 1 }),
)
ground.rotation.x = -Math.PI / 2
ground.receiveShadow = true
scene.add(ground)

const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.05, 200)

const YAWS = [0, -Math.PI / 2, Math.PI, Math.PI / 2]

async function main(): Promise<void> {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const urls = [urlAntique, urlCabinet, urlWood, urlVitrine]
  const rows = await Promise.all(urls.map((u) => readGltf(loader, u)))

  const info: unknown[] = []
  rows.forEach((gltf, row) => {
    if (only !== null && Number(only) !== row) return
    const inner = gltf.scene
    const size = new THREE.Box3().setFromObject(inner).getSize(new THREE.Vector3())
    info.push({ row, size: [size.x, size.y, size.z] })
    const k = 1.9 / Math.max(0.001, size.y)
    YAWS.forEach((yaw, col) => {
      const g = new THREE.Group()
      const clone = inner.clone(true)
      g.add(clone)
      g.rotation.y = yaw
      g.scale.setScalar(k)
      g.position.set((col - 1.5) * gap, 0, 0)
      g.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh) {
          m.castShadow = true
          m.receiveShadow = true
        }
      })
      scene.add(g)
    })
  })

  if (close) {
    camera.position.set(0.2, 1.15, 2.5)
    camera.lookAt(0, 0.95, 0)
  } else {
    camera.position.set(0.2, 1.7, 6.2)
    camera.lookAt(0, 0.9, 0)
  }
  camera.updateProjectionMatrix()

  renderer.render(scene, camera)
  ;(window as unknown as { __views: unknown }).__views = { size: info, done: true }
}

main().catch((err) => {
  console.error(err)
  ;(window as unknown as { __views_error: string }).__views_error = String(err)
})
