/**
 * 桌子面板的四张小图（临时工具页，不进游戏）。
 *
 * 跟花坛、路灯、书架那三套一样：四个模型在同一盏灯、同一个机位下拍，
 * 拼出来才像「同一套家具的四种做法」。
 *
 * 机位比书架低得多 —— 桌子才 0.75m 高，用书架那个 2.35m 的高度俯下去
 * 只能看见一片桌面，看不出腿和抽屉。这里退到 2.7m 外、抬到 1.05m，
 * 3/4 侧看，桌腿和桌下的空间都留得出来。
 *
 * 渲染完把 webp 的 dataURL 挂到 window.__thumbs，外部脚本取走写文件，
 * 由 `scripts/make-table-thumbs.mjs` 生成 `src/components/tableThumbs.ts`。
 */
import * as THREE from 'three'
import { TABLE_ORDER } from '@/game/design'
import { instantiateTable, loadTables } from '@/game/town/tables'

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
  const lib = await loadTables()
  const out: Record<string, string> = {}

  for (const style of TABLE_ORDER) {
    const inst = instantiateTable(lib, style)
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
     * 机位：右前方 3/4，退到约 1.9m、抬到 0.95m。
     * fov 34° 下画幅高度 ≈ 0.61 × 距离 = 1.17m —— 桌子 0.75m 加桌面上的摆件
     * （灯、书、羽毛笔）正好占到六成，四周留一圈边。
     * 俯角太大会把桌面拍成一块板，退太远（第一版 2.9m）会缩成一个小玩具。
     */
    camera.position.set(1.15, 0.95, 1.2)
    camera.lookAt(0, 0.38, 0)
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
