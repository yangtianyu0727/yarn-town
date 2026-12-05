/**
 * 路灯四款的临时预览页（不进游戏）。
 *
 * 用途只有一个：把四盏灯按**游戏里的真实尺寸**摆成一排，亲眼确认
 * 高度、粗细、灯头朝向对不对 —— 归一化参数都是量出来的，
 * 量对了不等于摆出来好看。
 *
 * `?view=row` 一排（默认）、`?view=side` 从侧面看弯臂朝哪边。
 */
import * as THREE from 'three'
import { LAMPS, LAMP_ORDER } from '@/game/design'
import { loadLamps, setLampAnisotropy } from '@/game/town/lamps'

const params = new URLSearchParams(location.search)
const view = params.get('view') ?? 'row'

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(1)
renderer.setSize(window.innerWidth, window.innerHeight, false)
renderer.setClearColor(0xeef0e6, 1)
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.06
renderer.shadowMap.enabled = true
document.body.appendChild(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color(0xeef0e6)

scene.add(new THREE.HemisphereLight(0xffffff, 0xbfb6a2, 2.0))
const key = new THREE.DirectionalLight(0xfff4e0, 2.2)
key.position.set(4, 7, 5)
key.castShadow = true
key.shadow.mapSize.set(1024, 1024)
scene.add(key)
const fill = new THREE.DirectionalLight(0xd8e4ff, 0.8)
fill.position.set(-5, 4, -4)
scene.add(fill)

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(40, 40),
  new THREE.MeshStandardMaterial({ color: 0xcdd3bb, roughness: 1 }),
)
ground.rotation.x = -Math.PI / 2
ground.receiveShadow = true
scene.add(ground)

const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.05, 200)

function resize(): void {
  renderer.setSize(window.innerWidth, window.innerHeight, false)
  camera.aspect = window.innerWidth / Math.max(1, window.innerHeight)
  camera.updateProjectionMatrix()
}
window.addEventListener('resize', resize)

async function main(): Promise<void> {
  setLampAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()))
  const lib = await loadLamps()

  const gap = view === 'side' ? 1.5 : 1.7
  LAMP_ORDER.forEach((style, i) => {
    const inst = lib.get(style)
    if (!inst) return
    const g = inst.group.clone(true)
    if (view === 'side') {
      // 侧面看弯臂：灯沿 Z 排开，机位站到 +X 一侧，臂朝哪边一眼看得出
      g.position.set(0, 0, (i - (LAMP_ORDER.length - 1) / 2) * gap)
    } else {
      g.position.set((i - (LAMP_ORDER.length - 1) / 2) * gap, 0, 0)
    }
    scene.add(g)
  })

  if (view === 'side') {
    camera.position.set(7.4, 2.4, 0)
    camera.lookAt(0, 1.15, 0)
  } else {
    camera.position.set(1.2, 3.0, 8.6)
    camera.lookAt(0, 1.05, 0)
  }
  camera.updateProjectionMatrix()

  renderer.render(scene, camera)
  ;(window as unknown as { __views: { sizes: unknown; done: boolean } }).__views = {
    sizes: LAMP_ORDER.map((s) => ({
      style: s,
      name: LAMPS[s].name,
      h: LAMPS[s].height,
      halfX: lib.get(s)?.halfX,
      halfZ: lib.get(s)?.halfZ,
    })),
    done: true,
  }
}

main().catch((err) => {
  console.error(err)
  ;(window as unknown as { __views_error: string }).__views_error = String(err)
})
