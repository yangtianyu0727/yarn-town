/**
 * 书架面板的四张小图（临时工具页，不进游戏）。
 *
 * 跟花坛、路灯那两套一样：四个模型在同一盏灯、同一个机位下拍，
 * 拼出来才像「同一套家具的四种做法」。
 *
 * 机位比路灯近一点、低一点 —— 书架是贴墙站的，从上往下俯会把格子看扁；
 * 平视略高一点（y 1.15 → 看 0.95）最像站在屋里看它。
 *
 * 渲染完把 webp 的 dataURL 挂到 window.__thumbs，外部脚本取走写文件，
 * 由 `scripts/make-shelf-thumbs.mjs` 生成 `src/components/shelfThumbs.ts`。
 */
import * as THREE from 'three'
import { SHELF_ORDER } from '@/game/design'
import { instantiateShelf, loadShelves } from '@/game/town/shelves'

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

// 跟屋里同一个光比：吊灯的暖光 + 窗口的天光
scene.add(new THREE.HemisphereLight(0xfff6e6, 0xc4b79c, 2.0))
const key = new THREE.DirectionalLight(0xffe9c8, 2.3)
key.position.set(2.4, 3.2, 4)
scene.add(key)
const fill = new THREE.DirectionalLight(0xdfefff, 0.9)
fill.position.set(-3.4, 2.4, 2.2)
scene.add(fill)

const camera = new THREE.PerspectiveCamera(34, 1, 0.05, 60)

async function main(): Promise<void> {
  const lib = await loadShelves()
  const out: Record<string, string> = {}

  for (const style of SHELF_ORDER) {
    const inst = instantiateShelf(lib, style)
    if (!inst) continue
    const g = inst.group
    g.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) {
        m.castShadow = false
        m.receiveShadow = false
      }
    })
    scene.add(g)

    /*
     * 机位：右前方 3/4，退到 3.9m。
     * fov 34° 下画幅高度 ≈ 0.61 × 距离 = 2.4m，书架高 1.95m 正好留一圈边；
     * 稍微侧一点才看得出进深，正对着拍会像一张贴图。
     */
    camera.position.set(2.5, 2.35, 3.0)
    camera.lookAt(0, 0.95, 0)
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
    out[style] = renderer.domElement.toDataURL('image/webp', 0.92)

    scene.remove(g)
  }

  ;(window as unknown as { __thumbs: Record<string, string> }).__thumbs = out
  ;(window as unknown as { __thumbs_done: boolean }).__thumbs_done = true
}

main().catch((err) => {
  console.error(err)
  ;(window as unknown as { __thumbs_error: string }).__thumbs_error = String(err)
})
