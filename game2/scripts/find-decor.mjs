/**
 * 沿村道两侧，算出能放花坛和路灯的点位。
 *
 * 手算靠不住 —— 房子、地块、门口小路、已栽的路边花坛、长椅、信箱、纺车，
 * 每个都占一小块地方，光凭记忆排，十个点有八个会长到石板上。
 *
 * 而且路是弯的：中段往东摆到 x=1.8，那一段东侧的草坪被压得很窄。
 * 所以不能按固定 x 扫，得先求出每个 z 处路缘在哪，再从路缘往外让出净空。
 *
 * 最后一步是贪心排点：从南往北扫，够空就放一个，然后跳过 2.7m
 * （花坛直径 1.24 + 一个能走过去的口子），这样花坛和路灯不会挤成一窝。
 *
 * 验什么：在房子/地块/门口小路/长条花坛/长椅/信箱/拱门等占位物之间，
 *   沿弯道两侧算出可摆放花坛与路灯的坐标点，并保证两点间距足够。
 * 怎么跑：node scripts/find-decor.mjs，纯计算，不依赖浏览器与 dev server。
 * 断言什么：无断言；每个点打印「序号 东/西 x z」，末尾报总点数。
 * 依赖：three（用 CatmullRomCurve3 采样村道中心线）。
 * 产物：只有终端清单，坐标抄进 world.ts / 关卡数据。
 */
import * as THREE from 'three'

const LANE = [
  [0, 18],
  [-0.9, 14.4],
  [-1.7, 10.4],
  [-1.5, 6.6],
  [0.4, 2.2],
  [1.6, -2.0],
  [1.8, -6.6],
  [0.6, -10.6],
  [-1.2, -14.0],
  [-1.5, -15.6],
  [-1.0, -16.6],
]

const curve = new THREE.CatmullRomCurve3(LANE.map(([x, z]) => new THREE.Vector3(x, 0, z)))
curve.curveType = 'centripetal'
const samples = curve.getSpacedPoints(900)

const HOUSE_Z = [15.0, 9.3, 3.6, -2.1, -7.8, -13.5]
const HOUSE_SIDE = [-1, 1, -1, 1, -1, 1]
const PLOT_Z = [9.3, 3.6, -2.1, -7.8, -13.6]
const PLOT_SIDE = [-1, 1, -1, 1, -1]

const box = (minX, maxX, minZ, maxZ, tag) => ({ type: 'box', minX, maxX, minZ, maxZ, tag })
const circle = (x, z, r, tag) => ({ type: 'circle', x, z, r, tag })

const blockers = []

HOUSE_Z.forEach((z, i) => {
  const x = HOUSE_SIDE[i] * 7.0
  blockers.push(box(x - 2.5, x + 2.5, z - 2.5, z + 2.5, `house${i + 1}`))
  // 门口石板小路 + 路口缓冲：装饰不能长在人家门口正对面
  const inner = HOUSE_SIDE[i] * 1.0
  blockers.push(box(Math.min(inner, x), Math.max(inner, x), z - 1.5, z + 1.5, `path${i + 1}`))
})

PLOT_Z.forEach((z, i) => {
  const x = PLOT_SIDE[i] * 5.25
  blockers.push(box(x - 2.35, x + 2.35, z - 2.35, z + 2.35, `plot${i + 1}`))
})

// 每栋房门口那两三个长条花坛（world.ts 的 BEDS），一个都不能压
const BEDS = [
  [0, -1.9, 0.55, 2.2, 1.3],
  [0, 1.9, 0.7, 1.3, 1.2],
  [1, 1.7, 0.45, 3.0, 1.2],
  [1, -1.9, 0.6, 1.4, 1.4],
  [2, 1.6, 0.5, 2.4, 1.2],
  [2, -1.8, 0.65, 1.5, 1.3],
  [3, 0.9, 0.5, 1.6, 1.1],
  [3, -1.9, 0.45, 1.7, 1.3],
  [4, 1.9, 0.5, 1.5, 1.1],
  [4, -1.5, 0.6, 2.6, 1.2],
  [5, -2.1, 0.5, 2.0, 1.5],
]
const HALF_X = 2.3
for (const [hi, along, out, w, d] of BEDS) {
  const rot = HOUSE_SIDE[hi] < 0 ? Math.PI / 2 : -Math.PI / 2
  const dx = Math.sin(rot)
  const dz = Math.cos(rot)
  const px = -dz
  const pz = dx
  const cx = HOUSE_SIDE[hi] * 7.0 + dx * (HALF_X + out + d / 2) + px * along
  const cz = HOUSE_Z[hi] + dz * (HALF_X + out + d / 2) + pz * along
  // 房子都是 ±90°，所以 w 落在 z 轴上、d 落在 x 轴上
  blockers.push(box(cx - d / 2, cx + d / 2, cz - w / 2, cz + w / 2, `bed${hi}`))
}

blockers.push(box(3.4, 6.6, 13.7, 16.3, 'wheel'))
blockers.push(circle(2.85, 5.6, 0.5, 'lamp-a'))
blockers.push(circle(-2.95, -5.0, 0.5, 'lamp-b'))
blockers.push(circle(2.8, -13.0, 0.5, 'lamp-c'))
blockers.push(box(-3.95, -1.85, -15.95, -14.85, 'bench'))
blockers.push(box(2.35, 3.05, 16.6, 17.4, 'mailbox'))
// 南门的花园拱门：3.67 宽 × 4.22 深，中心在 z = halfZ
blockers.push(box(-2.0, 2.0, 15.8, 20.2, 'gate'))
// 路尽头那组摆件（两棵树 + 一个圆花坛）
blockers.push(circle(-4.1, -16.8, 0.6, 'tree1'))
blockers.push(circle(2.2, -16.0, 0.5, 'tree2'))
blockers.push(circle(-0.9, -17.6, 0.9, 'endbed'))
for (const [x, z] of [
  [2.9, 12.4],
  [-3.1, 6.6],
  [3.2, -6.0],
  [-3.2, -11.0],
  [3.1, -16.2],
]) {
  blockers.push(circle(x, z, 0.85, 'bed'))
}

function laneXAt(z) {
  let best = samples[0]
  let bestD = Infinity
  for (const p of samples) {
    const d = Math.abs(p.z - z)
    if (d < bestD) {
      bestD = d
      best = p
    }
  }
  return best.x
}

/** 花坛半径 0.62，从路缘再让出 0.7 —— 摆出来是「贴着路边但不压石板」 */
const CLEAR = 0.7

function usable(x, z) {
  for (const b of blockers) {
    if (b.type === 'box') {
      if (x > b.minX - CLEAR && x < b.maxX + CLEAR && z > b.minZ - CLEAR && z < b.maxZ + CLEAR) {
        return b.tag
      }
    } else if (Math.hypot(x - b.x, z - b.z) < b.r + CLEAR) {
      return b.tag
    }
  }
  if (Math.abs(x) > 4.2) return 'too-wide'
  return null
}

const picked = []

for (const side of [-1, 1]) {
  // 从 z=17 往北扫到 -17，步长 0.1；last-z < 1.95 就跳过（间距约束），
  // 否则取该 z 处路心再往外让 1.5+0.7，usable 返回非空就换下一个 z。
  const zs = []
  for (let z = 17.0; z >= -17.0; z -= 0.1) zs.push(Math.round(z * 10) / 10)
  let last = 99
  for (const z of zs) {
    if (last - z < 1.95) continue
    const x = +(laneXAt(z) + side * (1.5 + CLEAR)).toFixed(2)
    if (usable(x, z)) continue
    picked.push({ z, x, side })
    last = z
  }
}

picked.sort((a, b) => b.z - a.z)
picked.forEach((p, i) => {
  console.log(`${String(i + 1).padStart(2)}  ${p.side < 0 ? '西' : '东'}  x=${p.x.toFixed(2)}  z=${p.z.toFixed(1)}`)
})
console.log(`\n共 ${picked.length} 个点`)
