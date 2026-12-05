/**
 * 程序化低多边形小物件：信箱 / 路灯 / 长椅 / 小树 / 花坛 + 门口纺车
 *
 * 房子全部换成了外来的 GLB（见 houses.ts），这里只剩「小镇家具」——
 * 全是几何体拼的，不放任何外部素材，玩家花的宝石买的就是这几样。
 */
import * as THREE from 'three'
import type { BuildingId } from '../design'

const C = {
  wood: 0xb98a5e,
  woodDark: 0x8a6242,
  stone: 0xcfc7b8,
  stoneDark: 0xa9a08f,
  cream: 0xf3ecdd,
  glass: 0xbfdae4,
  leaf: 0x74a154,
  leaf2: 0x8dba68,
  soil: 0x5b4636,
  metal: 0x6f7885,
  red: 0xbf5140,
  pink: 0xe08a9a,
  sun: 0xf2d585,
}

interface MatOpts {
  rough?: number
  metal?: number
  emissive?: number
  emissiveIntensity?: number
}

function mat(color: number, o: MatOpts = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: o.rough ?? 0.94,
    metalness: o.metal ?? 0,
    emissive: o.emissive ?? 0x000000,
    emissiveIntensity: o.emissiveIntensity ?? 1,
  })
}

function box(
  w: number,
  h: number,
  d: number,
  color: number,
  x = 0,
  y = 0,
  z = 0,
  o: MatOpts = {},
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, o))
  m.position.set(x, y, z)
  return m
}

function cyl(
  rTop: number,
  rBottom: number,
  h: number,
  color: number,
  x = 0,
  y = 0,
  z = 0,
  seg = 10,
  o: MatOpts = {},
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), mat(color, o))
  m.position.set(x, y, z)
  return m
}

function pyramid(r: number, h: number, color: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 4), mat(color))
  m.rotation.y = Math.PI / 4
  m.position.set(x, y, z)
  return m
}

function ball(r: number, color: number, x = 0, y = 0, z = 0, detail = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, detail), mat(color))
  m.position.set(x, y, z)
  return m
}

function finish(g: THREE.Group): THREE.Group {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true
      o.receiveShadow = true
    }
  })
  return g
}

/* ------------------------------------------------------------ 小物件 */

function mailbox(): THREE.Group {
  const g = new THREE.Group()
  g.add(cyl(0.07, 0.08, 1.15, C.woodDark, 0, 0.58, 0, 8))
  g.add(box(0.46, 0.36, 0.34, C.red, 0, 1.34, 0))
  g.add(box(0.5, 0.06, 0.38, C.cream, 0, 1.55, 0))
  g.add(box(0.04, 0.26, 0.02, C.cream, 0.25, 1.42, 0.1))
  g.add(box(0.34, 0.02, 0.02, C.woodDark, 0, 1.3, 0.18))
  return finish(g)
}

function lamp(): THREE.Group {
  const g = new THREE.Group()
  g.add(cyl(0.16, 0.2, 0.16, C.stoneDark, 0, 0.08, 0, 8))
  g.add(cyl(0.06, 0.07, 2.5, C.metal, 0, 1.33, 0, 8))
  g.add(box(0.24, 0.05, 0.24, C.metal, 0, 2.58, 0))
  g.add(
    new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.4, 0.34),
      mat(0xfff3d0, { emissive: 0xffd27a, emissiveIntensity: 0.85 }),
    ).translateY(2.36),
  )
  g.add(pyramid(0.34, 0.24, C.metal, 0, 2.68, 0))
  return finish(g)
}

function bench(): THREE.Group {
  const g = new THREE.Group()
  const plank = (w: number, x: number, y: number, z: number, rot = 0) => {
    const m = box(w, 0.07, 0.16, C.wood, x, y, z)
    m.rotation.x = rot
    return m
  }
  g.add(plank(1.7, 0, 0.46, 0.14))
  g.add(plank(1.7, 0, 0.46, -0.04))
  g.add(plank(1.7, 0, 0.46, -0.22))
  const back = box(1.7, 0.42, 0.07, C.wood, 0, 0.72, -0.34)
  back.rotation.x = -0.14
  g.add(back)
  for (const sx of [-0.72, 0.72]) {
    g.add(box(0.09, 0.46, 0.09, C.woodDark, sx, 0.23, 0.12))
    g.add(box(0.09, 0.86, 0.09, C.woodDark, sx, 0.43, -0.3))
  }
  return finish(g)
}

function tree(): THREE.Group {
  const g = new THREE.Group()
  g.add(cyl(0.16, 0.24, 1.3, C.woodDark, 0, 0.65, 0, 8))
  g.add(ball(1.05, C.leaf, 0, 1.95, 0, 0))
  g.add(ball(0.72, C.leaf2, 0.55, 2.45, 0.3, 0))
  g.add(ball(0.6, C.leaf2, -0.5, 2.2, -0.35, 0))
  return finish(g)
}

function flowerbed(): THREE.Group {
  const g = new THREE.Group()
  g.add(cyl(1.3, 1.35, 0.4, C.stone, 0, 0.2, 0, 14))
  g.add(cyl(1.14, 1.14, 0.06, C.soil, 0, 0.4, 0, 14))
  const spots: [number, number, number][] = [
    [0.55, 0.75, 0.3],
    [-0.5, 0.7, -0.45],
    [0.05, 0.62, -0.6],
    [-0.72, 0.66, 0.35],
    [0.35, 0.6, 0.7],
    [-0.2, 0.68, 0.15],
  ]
  spots.forEach(([x, z, s], i) => {
    g.add(cyl(0.03, 0.03, 0.34, C.leaf, x, 0.55, z, 5))
    g.add(ball(0.13 * (0.8 + s), i % 2 === 0 ? C.pink : C.sun, x, 0.74, z, 0))
  })
  return finish(g)
}

/* ------------------------------------------------------------ 门口纺车 */

/** 进门右手边那台纺车 —— 毛线小镇的招牌，转起来才对味 */
export function spinningWheel(): THREE.Group {
  const g = new THREE.Group()
  g.add(box(1.5, 0.16, 0.9, C.wood, 0, 0.08, 0))
  g.add(box(0.12, 0.62, 0.12, C.woodDark, -0.55, 0.47, 0))
  g.add(box(0.12, 0.62, 0.12, C.woodDark, -0.55, 0.47, 0.5))
  // 轮子坐在底座上（半径 0.55 + 底座 0.16 = 0.71），别悬在半空
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.055, 8, 24), mat(C.woodDark))
  wheel.position.set(-0.5, 0.72, 0.25)
  g.add(wheel)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    const spoke = box(0.04, 1.04, 0.04, C.wood)
    spoke.position.set(-0.5, 0.72, 0.25)
    spoke.rotation.z = a
    g.add(spoke)
  }
  g.add(cyl(0.14, 0.14, 0.5, C.wood, 0.55, 0.55, 0.25, 8).rotateX(Math.PI / 2))
  g.add(ball(0.2, 0xe0685f, 0.55, 0.55, 0.5, 0))
  g.add(box(0.5, 0.06, 0.06, C.woodDark, 0.55, 0.2, 0.25))
  return finish(g)
}

/* ------------------------------------------------------------ 出口 */

const BUILDERS: Record<BuildingId, () => THREE.Group> = {
  mailbox,
  lamp,
  bench,
  tree,
  flowerbed,
}

export function createBuilding(id: BuildingId): THREE.Group {
  const make = BUILDERS[id]
  const g = make()
  g.name = `building-${id}`
  return g
}

/** 各类小物件的碰撞尺寸（半宽 / 半深），比视觉 footprint 略小，方便玩家走近 */
export const BUILDING_FOOTPRINT: Record<BuildingId, { hw: number; hd: number }> = {
  mailbox: { hw: 0.3, hd: 0.3 },
  lamp: { hw: 0.2, hd: 0.2 },
  bench: { hw: 0.9, hd: 0.4 },
  tree: { hw: 0.45, hd: 0.45 },
  flowerbed: { hw: 1.3, hd: 1.3 },
}
