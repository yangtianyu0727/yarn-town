/**
 * 花坛购买面板的四张小图（临时工具页，不进游戏）。
 *
 * 为什么不用模型截图拼图：四个模型要在同一盏灯、同一个机位下拍，
 * 拼出来才像「同一套的四款」而不是「四张图」。
 *
 * 渲染完把四张 webp 的 dataURL 挂到 window.__thumbs，外部脚本取走写文件，
 * 再由 `scripts/make-flower-thumbs.mjs` 生成 `src/components/flowerThumbs.ts`。
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { FLOWERS, FLOWER_ORDER, type FlowerStyle } from '@/game/design'
import { readGltf } from '@/game/town/glb-kit'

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

const SIZE = 256
const BG = 0xf3efe4

const stage = document.getElementById('stage') as HTMLDivElement

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(1)
renderer.setSize(SIZE, SIZE, false)
renderer.setClearColor(BG, 1)
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.06
stage.appendChild(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color(BG)

// 跟镇子里同一个光比：半球光 + 暖阳 + 冷补光，不然卡片里的花会偏色
scene.add(new THREE.HemisphereLight(0xffffff, 0xbfb6a2, 2.0))
const key = new THREE.DirectionalLight(0xfff4e0, 2.2)
key.position.set(3, 5, 4)
scene.add(key)
const fill = new THREE.DirectionalLight(0xd8e4ff, 0.8)
fill.position.set(-4, 3, -3)
scene.add(fill)

const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 60)

const loader = new GLTFLoader()
loader.setMeshoptDecoder(MeshoptDecoder)

async function main(): Promise<void> {
  const out: Record<string, string> = {}

  for (const style of FLOWER_ORDER) {
    const gltf = await readGltf(loader, URLS[style])
    const inner = new THREE.Group()
    inner.add(gltf.scene)

    // 跟 flowers.ts 同一套归一化：长边转 X、按宽度缩放、底面贴地
    const pre = new THREE.Box3().setFromObject(inner).getSize(new THREE.Vector3())
    if (pre.z > pre.x * 1.04) inner.rotation.y = Math.PI / 2
    inner.updateMatrixWorld(true)
    const raw = new THREE.Box3().setFromObject(inner).getSize(new THREE.Vector3())
    inner.scale.setScalar(FLOWERS[style].width / Math.max(0.001, raw.x))
    inner.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(inner)
    const c = box.getCenter(new THREE.Vector3())
    inner.position.set(-c.x, -box.min.y, -c.z)
    inner.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) {
        m.castShadow = false
        m.receiveShadow = false
      }
    })
    scene.add(inner)

    // 右前上方 3/4 视角：既看得见花的高度，也看得见它有多宽。
    // 机位退到 2.05m 是因为最宽那款（庭院花坛 1.5m）在 1.9m 处会切边
    camera.position.set(1.7, 1.12, 1.95)
    camera.lookAt(0, 0.3, 0)
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
    out[style] = renderer.domElement.toDataURL('image/webp', 0.92)

    scene.remove(inner)
    inner.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.geometry.dispose()
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      mats.forEach((mm) => mm.dispose())
    })
  }

  ;(window as unknown as { __thumbs: Record<string, string> }).__thumbs = out
  ;(window as unknown as { __thumbs_done: boolean }).__thumbs_done = true
}

main().catch((err) => {
  console.error(err)
  ;(window as unknown as { __thumbs_error: string }).__thumbs_error = String(err)
})
