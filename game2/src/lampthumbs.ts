/**
 * 路灯购买面板的四张小图（临时工具页，不进游戏）。
 *
 * 跟花坛那套（`flowerthumbs.ts`）一样：四个模型在同一盏灯、同一个机位下拍，
 * 拼出来才像「同一套的四款」。差别只有机位 —— 灯是竖的，
 * 相机得退远一点、抬头看，四盏才不会有一半被裁掉。
 *
 * 渲染完把四张 webp 的 dataURL 挂到 window.__thumbs，外部脚本取走写文件，
 * 由 `scripts/make-lamp-thumbs.mjs` 生成 `src/components/lampThumbs.ts`。
 */
import * as THREE from 'three'
import { LAMP_ORDER } from '@/game/design'
import { instantiateLamp, loadLamps } from '@/game/town/lamps'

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

// 跟镇子里同一个光比：半球光 + 暖阳 + 冷补光
scene.add(new THREE.HemisphereLight(0xffffff, 0xbfb6a2, 2.0))
const key = new THREE.DirectionalLight(0xfff4e0, 2.2)
key.position.set(3, 5, 4)
scene.add(key)
const fill = new THREE.DirectionalLight(0xd8e4ff, 0.8)
fill.position.set(-4, 3, -3)
scene.add(fill)

const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 60)

async function main(): Promise<void> {
  const lib = await loadLamps()
  const out: Record<string, string> = {}

  for (const style of LAMP_ORDER) {
    const inst = instantiateLamp(lib, style)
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
     * 机位：右前上方 3/4 视角，退到 4.6m。
     * 0.57 × 距离 ≈ 画幅高度（fov 32°），4.6m 大约 2.6m ——
     * 最高的六角路灯 2.4m，刚好留一圈边。
     */
    camera.position.set(2.9, 1.55, 3.5)
    camera.lookAt(0, 1.05, 0)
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
