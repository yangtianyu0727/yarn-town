/**
 * 屋里能买的家具。
 *
 * 全部是程序化几何体拼的，跟镇上的小物件一套做法 —— 零外部素材，
 * 木色跟着房间的地板墙裙走（松木屋的桌子就是松木色），摆进去才不像
 * 「网上买来的塑料家具塞进木屋」。
 *
 * 约定：每件家具都以**落地中心**为原点，正面朝本地 +Z。
 * 摆放时由 rooms.ts 决定位置和朝向，这里只管把自己长得像回事。
 */
import * as THREE from 'three'
import { lcg } from './rng'
import type { FurniId } from '../design'
import { yarnify, yarnifyAuto, YARN_PROP } from './yarn'

export interface FurniPalette {
  /** 主体木色 */
  wood: number
  /** 深色木（腿、框、把手底） */
  woodDark: number
  /** 布色（坐垫、地毯） */
  cloth: number
}

/** 毛线色板，书脊、线球、地毯都用它，跟关卡里的线球同一套颜色 */
const YARN = [0xdf7a6a, 0xe6b355, 0x82b06a, 0x6aa8d2, 0xc98bb8, 0xb98a6a]

// 固定种子让书脊的宽度/颜色、线球排布每次生成都一致 ——
// 同一件家具反复进出屋不该每次换一副长相（实现见 rng.ts）。
interface MatOpts {
  rough?: number
  metal?: number
  emissive?: number
  emissiveIntensity?: number
  side?: THREE.Side
}

/** 造材质：粗糙度、金属度、自发光、正反面都有默认值，调用处只传要改的几项 */
function mat(color: number, o: MatOpts = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color,
    roughness: o.rough ?? 0.86,
    metalness: o.metal ?? 0,
    emissive: o.emissive ?? 0x000000,
    emissiveIntensity: o.emissiveIntensity ?? 1,
    side: o.side ?? THREE.FrontSide,
  })
  // 室内家具（衣架、花架、坐垫这些）也裹毛线。这里是唯一一处造材质的入口，
  // 挂在这儿等于整间屋子的软装一次到位，不用在二十几个 new Mesh 后面补。
  yarnify(m, YARN_PROP)
  return m
}

/** 长方体：家具的板、腿、桌面全靠它拼，宽高深 + 颜色 + 位置 + 材质参数 */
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

/**
 * 圆柱 / 圆台：上下半径分开传，所以既能做直筒（腿、罐身），
 * 也能做上大下小的锥台（灯罩、陶盆、筐身）。
 */
function cyl(
  rTop: number,
  rBottom: number,
  h: number,
  color: number,
  x = 0,
  y = 0,
  z = 0,
  seg = 14,
  o: MatOpts = {},
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), mat(color, o))
  m.position.set(x, y, z)
  return m
}

/** 低面数二十面体球：线球、果实、灯泡都用它，比 UV 球省面、也更圆润随意 */
function ball(r: number, color: number, x = 0, y = 0, z = 0, o: MatOpts = {}): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat(color, o))
  m.position.set(x, y, z)
  return m
}

/** 统一给整棵子树打开投影/接影，回传给调用方——家具最后一步都过它一遍 */
function finish(g: THREE.Group): THREE.Group {
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true
      o.receiveShadow = true
    }
  })
  // 家具除了走 mat() 那条正路，还有几件是自己单独造材质的：地毯毯面（贴图）、
  // 包边、流苏、落地灯的灯罩、盆栽的叶子。它们绕过了 mat()，所以这里补一遍。
  // 地毯本来就有斜织贴图，再叠一层针脚出来的是「毛线毯上还有花纹」，不是重复；
  // 落地灯的灯罩自发光 0.95 也会织（布料罩子该有织纹），灯泡 2.4 自动跳过。
  yarnifyAuto(g, YARN_PROP)
  return g
}

/* ------------------------------------------------------------ 地毯纹理 */

/**
 * 编织纹：两根纬线压一根经线，一格一格错开 ——
 * 平铺一层纯色看着像塑料地垫，必须有这条纹路才读得出「线织的」。
 */
function weaveTexture(a: number, b: number, stripe: boolean): THREE.Texture {
  const S = 256
  const canvas = document.createElement('canvas')
  canvas.width = S
  canvas.height = S
  const g = canvas.getContext('2d')
  if (!g) return new THREE.Texture()

  const ca = new THREE.Color(a)
  const cb = new THREE.Color(b)
  g.fillStyle = `#${ca.getHexString()}`
  g.fillRect(0, 0, S, S)

  const cell = 32
  // 8 格宽，分成 4 条 —— 条宽必须整除格子数，
  // 不然 3 条撒在 8 格里会宽窄不一，远看像砖墙不像条纹
  const bands = 4
  for (let y = 0; y < S; y += cell) {
    for (let x = 0; x < S; x += cell) {
      const odd = ((x / cell) | 0) % 2 === ((y / cell) | 0) % 2
      const col = new THREE.Color()
      if (stripe) {
        col.copy(Math.floor((x / S) * bands) % 2 === 0 ? ca : cb)
      } else {
        // 素色毯：横竖交错，深浅只差一点
        col.copy(ca).multiplyScalar(odd ? 1 : 0.93)
      }
      g.fillStyle = `#${col.getHexString()}`
      g.fillRect(x, y, cell, cell)
      // 织线的高光
      g.fillStyle = `rgba(255, 246, 226, ${odd ? 0.11 : 0.05})`
      g.fillRect(x, y, cell, 3)
    }
  }

  // 包边不画在贴图里：贴图是平铺的，包边会被复制到地毯中间去。
  // 交给 makeRug 用一块稍大的底板露一圈边。

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/* ------------------------------------------------------------ 椅子腿之类 */

function leg(h: number, t: number, color: number, x: number, z: number): THREE.Mesh {
  return box(t, h, t, color, x, h / 2, z)
}

/**
 * 一把餐椅：座面 0.45m 高（标准坐高）、四条腿内收、靠背留空。
 *
 * 靠背用两根立柱 + 两条横档而不是整块板，是为了从背后看也有层次；
 * 位置 `(x, z)` 和 `rotY` 由调用它的套装决定，椅子自身以落地中心为原点。
 */
function chair(p: FurniPalette, x: number, z: number, rotY: number): THREE.Group {
  const g = new THREE.Group()
  const seatH = 0.45
  const w = 0.44
  const d = 0.42
  // 座面 + 一圈坐垫
  g.add(box(w, 0.06, d, p.wood, 0, seatH, 0))
  g.add(box(w - 0.06, 0.05, d - 0.06, p.cloth, 0, seatH + 0.055, 0, { rough: 1 }))
  // 四条腿
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(leg(seatH, 0.05, p.woodDark, sx * (w / 2 - 0.04), sz * (d / 2 - 0.04)))
    }
  }
  // 靠背：两根立柱 + 两条横档（中间留空，比一整块板轻）
  const backZ = -d / 2 + 0.03
  for (const sx of [-1, 1]) {
    g.add(box(0.05, 0.52, 0.05, p.woodDark, sx * (w / 2 - 0.04), seatH + 0.28, backZ))
  }
  g.add(box(w - 0.05, 0.09, 0.04, p.wood, 0, seatH + 0.46, backZ))
  g.add(box(w - 0.12, 0.06, 0.035, p.wood, 0, seatH + 0.32, backZ))
  g.position.set(x, 0, z)
  g.rotation.y = rotY
  return g
}

/* ------------------------------------------------------------ 家具 */

/**
 * 方桌两椅：0.94m 见方、桌面 0.73m 高，桌上一只陶罐 + 两本叠书。
 *
 * 两把椅子分贴前后两侧、各自略偏一点角度（0.94π / 1.06π），
 * 看着像刚有人起身，不是摆拍的两把一模一样对称椅。
 */
function tableSet(p: FurniPalette): THREE.Group {
  const g = new THREE.Group()
  const top = 0.73
  const w = 0.94
  const d = 0.94
  g.add(box(w, 0.07, d, p.wood, 0, top, 0))
  // 桌面下的围板，让桌沿有厚度
  g.add(box(w - 0.16, 0.09, d - 0.16, p.woodDark, 0, top - 0.08, 0))
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(leg(top - 0.02, 0.075, p.woodDark, sx * (w / 2 - 0.09), sz * (d / 2 - 0.09)))
    }
  }
  // 桌上：一个粗陶小罐 + 两本叠着的书
  g.add(cyl(0.075, 0.06, 0.14, 0xc9b79a, 0.16, top + 0.11, -0.1, 12))
  g.add(box(0.22, 0.035, 0.16, YARN[0]!, -0.2, top + 0.055, 0.14))
  g.add(box(0.2, 0.03, 0.15, YARN[3]!, -0.19, top + 0.088, 0.15))

  g.add(chair(p, -0.62, 0.72, Math.PI * 0.94))
  g.add(chair(p, 0.62, 0.72, Math.PI * 1.06))
  return finish(g)
}

/** 长桌两椅：1.62×0.82 的长条桌，桌上长盘托三颗果，两把椅子同侧并排 */
function longSet(p: FurniPalette): THREE.Group {
  const g = new THREE.Group()
  const top = 0.75
  const w = 1.62
  const d = 0.82
  g.add(box(w, 0.075, d, p.wood, 0, top, 0))
  g.add(box(w - 0.2, 0.1, d - 0.18, p.woodDark, 0, top - 0.085, 0))
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(leg(top - 0.02, 0.08, p.woodDark, sx * (w / 2 - 0.1), sz * (d / 2 - 0.1)))
    }
  }
  // 桌上一只长盘和三颗果
  g.add(box(0.5, 0.05, 0.24, 0xd9c7a8, 0, top + 0.06, 0))
  for (let i = 0; i < 3; i++) {
    g.add(ball(0.055, YARN[i % 3]!, -0.14 + i * 0.14, top + 0.12, 0.02))
  }
  g.add(chair(p, -0.46, 0.74, Math.PI * 1.0))
  g.add(chair(p, 0.46, 0.74, Math.PI * 1.0))
  return finish(g)
}

/**
 * 三只圆凳：0.44m 高、三条腿（比四条更像手工木凳），凳面垫一圈毛线色。
 *
 * 三只不并排、按三角散开，中间留出走动的空当，像围着一张矮几闲坐。
 */
function stools(p: FurniPalette): THREE.Group {
  const g = new THREE.Group()
  const spots: [number, number][] = [
    [0, -0.3],
    [-0.33, 0.24],
    [0.33, 0.24],
  ]
  spots.forEach(([x, z], i) => {
    const h = 0.44
    g.add(cyl(0.2, 0.2, 0.07, p.wood, x, h, z, 14))
    g.add(cyl(0.145, 0.145, 0.02, YARN[i % 3]!, x, h + 0.045, z, 14, { rough: 1 }))
    for (let n = 0; n < 3; n++) {
      const a = (n / 3) * Math.PI * 2 + 0.5
      g.add(cyl(0.028, 0.034, h, p.woodDark, x + Math.cos(a) * 0.13, h / 2, z + Math.sin(a) * 0.13, 8))
    }
  })
  return finish(g)
}

/**
 * 程序化书架（1.58 宽 × 0.34 深 × 1.92 高），四层隔板、每层随机书脊。
 *
 * 这是 GLB 书架没下完时的**兜底**：尺寸刻意做得和 GLB 款接近，
 * 等 `refreshShelf()` 换上真模型时位置不会跳。书脊宽窄/颜色由固定种子生成。
 */
function shelf(p: FurniPalette): THREE.Group {
  const g = new THREE.Group()
  const w = 1.58
  const d = 0.34
  const h = 1.92
  const t = 0.045
  // 左右侧板 + 背板 + 顶底
  for (const sx of [-1, 1]) {
    g.add(box(t, h, d, p.woodDark, sx * (w / 2 - t / 2), h / 2, 0))
  }
  g.add(box(w, 0.05, d, p.wood, 0, h - 0.025, 0))
  g.add(box(w, 0.06, d, p.wood, 0, 0.03, 0))
  g.add(box(w - t * 2, h - 0.1, 0.025, p.woodDark, 0, h / 2, -d / 2 + 0.012))
  // 四层隔板 + 每层的书
  const levels = [0.42, 0.82, 1.22, 1.6]
  const rnd = lcg(0x5eed42)
  levels.forEach((y, li) => {
    g.add(box(w - t * 2, 0.04, d - 0.04, p.wood, 0, y, 0))
    let bx = -w / 2 + 0.09
    while (bx < w / 2 - 0.12) {
      const bw = 0.035 + rnd() * 0.04
      const bh = 0.19 + rnd() * 0.1
      const color = YARN[(li + Math.floor(rnd() * 6)) % YARN.length]!
      g.add(box(bw, bh, 0.19 + rnd() * 0.05, color, bx + bw / 2, y + 0.02 + bh / 2, 0.02))
      bx += bw + 0.006
    }
  })
  return finish(g)
}

/** 双门矮柜（1.12 宽 × 0.42 深 × 1.56 高）：两扇门 + 门缝 + 金属把手，柜顶摆两只罐 */
function cupboard(p: FurniPalette): THREE.Group {
  const g = new THREE.Group()
  const w = 1.12
  const d = 0.42
  const h = 1.56
  // 柜体
  g.add(box(w, h - 0.12, d - 0.04, p.wood, 0, (h - 0.12) / 2 + 0.12, 0))
  // 顶板（略出檐）+ 四条小腿
  g.add(box(w + 0.09, 0.07, d + 0.06, p.woodDark, 0, h - 0.035, 0))
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(leg(0.13, 0.06, p.woodDark, sx * (w / 2 - 0.08), sz * (d / 2 - 0.08)))
    }
  }
  // 两扇门 + 门缝 + 把手
  const dw = w / 2 - 0.055
  for (const sx of [-1, 1]) {
    g.add(box(dw, h - 0.3, 0.035, p.wood, sx * (w / 4 + 0.006), (h - 0.3) / 2 + 0.18, d / 2 - 0.02))
    g.add(box(dw - 0.12, h - 0.52, 0.02, p.woodDark, sx * (w / 4 + 0.006), (h - 0.3) / 2 + 0.18, d / 2 + 0.002))
    g.add(
      cyl(0.022, 0.022, 0.06, 0xd9b15e, sx * 0.07, h / 2, d / 2 + 0.05, 8, {
        rough: 0.4,
        metal: 0.5,
      }).rotateX(Math.PI / 2),
    )
  }
  // 柜顶摆两只罐
  g.add(cyl(0.08, 0.07, 0.2, 0xc9b79a, -0.3, h + 0.1, 0, 12))
  g.add(cyl(0.06, 0.075, 0.16, YARN[2]!, 0.28, h + 0.08, 0.02, 12))
  return finish(g)
}

/** 素色地毯：横竖交错、只差一点深浅的编织纹，靠纹理读「线织的」而非靠颜色 */
function rugPlain(p: FurniPalette): THREE.Group {
  return makeRug(p, false)
}

/** 条纹地毯：在素毯的编织底上叠竖条，条色由屋里的布色兑亚麻底调出来 */
function rugStripe(p: FurniPalette): THREE.Group {
  return makeRug(p, true)
}

/**
 * 铺一张 2.5 × 1.8 的地毯：编织纹理面 + 稍大一圈的底板当包边 + 两端流苏。
 *
 * 包边**不画进贴图**：贴图会平铺，包边会被复制到毯子中间去，
 * 所以交给一块略大的底板露出那一圈。流苏也是真几何（22 根短线头），不是贴图。
 */
function makeRug(p: FurniPalette, stripe: boolean): THREE.Group {
  const g = new THREE.Group()
  const w = 2.5
  const d = 1.8
  // 底色统一用亚麻米色 —— 六间屋都照屋里的布色走会各成一块艳色，
  // 地毯是压场子的东西，安静一点，让条纹毯去承担「闹」的那一份
  const base = 0xcbb894
  // 条纹的第二种色：把屋里的布色往亚麻底上兑掉一半，
  // 直接拿布色当条会像沙滩巾 —— 条纹毯要「有花纹」，不是「有荧光」
  const accent = stripe
    ? new THREE.Color(base).lerp(new THREE.Color(p.cloth), 0.46).getHex()
    : 0x9b8467
  const tex = weaveTexture(base, accent, stripe)
  // 整数次平铺：条宽必须能整除毯宽，不然边上会留半条，接缝一眼就看见
  tex.repeat.set(3, 3)
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 }),
  )
  m.geometry.rotateX(-Math.PI / 2)
  m.position.y = 0.012
  m.receiveShadow = true

  // 底板比毯面大一圈，露出来的那一道就是包边
  const rim = new THREE.Mesh(
    new THREE.PlaneGeometry(w + 0.13, d + 0.13),
    new THREE.MeshStandardMaterial({ color: accent, roughness: 1 }),
  )
  rim.geometry.rotateX(-Math.PI / 2)
  rim.position.y = 0.006
  rim.receiveShadow = true
  g.add(rim, m)
  // 流苏：短边各一排小线头
  const fringeMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 1 })
  for (const sz of [-1, 1]) {
    for (let i = 0; i < 22; i++) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 0.06), fringeMat)
      f.position.set(-w / 2 + 0.07 + i * ((w - 0.14) / 21), 0.011, sz * (d / 2 + 0.03))
      g.add(f)
    }
  }
  return finish(g)
}

/**
 * 线球藤筐：上大下小的筐身 + 三圈深色藤条 + 露出半截的五颗毛线球，筐沿搭一根线头。
 *
 * 这是整间屋里最点题的一件 —— 跟关卡里缠的线球同一套色，把人拉回玩法。
 */
function basket(p: FurniPalette): THREE.Group {
  const g = new THREE.Group()
  const h = 0.34
  // 筐身：上大下小，外面缠一圈深色藤条
  g.add(cyl(0.25, 0.2, h, 0xc6a171, 0, h / 2, 0, 16, { rough: 1 }))
  for (let i = 0; i < 3; i++) {
    const y = 0.07 + i * 0.1
    const r = 0.225 - i * 0.017
    g.add(cyl(r + 0.012, r + 0.012, 0.026, 0xa8814f, 0, y, 0, 16, { rough: 1 }))
  }
  // 里面堆的线球：露出半截
  const spots: [number, number, number, number][] = [
    [-0.07, 0.34, 0.05, 0],
    [0.08, 0.35, -0.04, 1],
    [0.0, 0.4, 0.09, 2],
    [-0.1, 0.38, -0.09, 3],
    [0.11, 0.33, 0.08, 4],
  ]
  spots.forEach(([x, y, z, ci]) => {
    g.add(ball(0.085, YARN[ci % YARN.length]!, x, y, z))
  })
  // 搭在筐沿上的一根线头
  g.add(box(0.02, 0.012, 0.3, YARN[0]!, 0.2, 0.36, 0.12))
  void p
  return finish(g)
}

/**
 * 落地灯：配重底座 + 1.42m 灯杆 + 下开口锥台灯罩 + 一盏暖点光源。
 *
 * 灯罩和灯泡都带自发光，白天看也是「亮着的」；点光源范围只 5.2m，
 * 只把屋角照亮，不外溢到整间屋。
 */
function floorLamp(p: FurniPalette): THREE.Group {
  const g = new THREE.Group()
  // 配重底座
  g.add(cyl(0.22, 0.24, 0.05, p.woodDark, 0, 0.025, 0, 16))
  g.add(cyl(0.028, 0.034, 1.42, p.woodDark, 0, 0.75, 0, 10))
  // 灯罩：下开口的锥台
  const shadeMat = new THREE.MeshStandardMaterial({
    color: 0xf6e8c6,
    roughness: 0.62,
    emissive: 0xffd9a0,
    emissiveIntensity: 0.95,
    side: THREE.DoubleSide,
  })
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.24, 0.26, 18, 1, true), shadeMat)
  shade.position.y = 1.56
  g.add(shade)
  // 灯泡：灯罩里那一点最亮的东西
  g.add(
    ball(0.055, 0xfff2d0, 0, 1.5, 0, {
      emissive: 0xffd489,
      emissiveIntensity: 2.4,
      rough: 0.5,
    }),
  )
  // 灯罩顶的收口
  g.add(cyl(0.03, 0.05, 0.05, p.wood, 0, 1.71, 0, 10))

  const light = new THREE.PointLight(0xffd2a0, 3.6, 5.2, 1.8)
  light.position.set(0, 1.48, 0)
  g.add(light)
  return finish(g)
}

/**
 * 盆栽：外翻盆沿的陶盆 + 七片扁叶 + 两朵毛线色小花。
 *
 * 叶子按 7 等分绕盆口散开、每片各自扭转，避免「一束一样角度的塑料草」；
 * 花用线球色，跟屋里的毛线主题呼应。
 */
function planter(p: FurniPalette): THREE.Group {
  const g = new THREE.Group()
  // 陶盆（上大下小，盆沿外翻）
  g.add(cyl(0.2, 0.15, 0.28, 0xb5714e, 0, 0.14, 0, 14))
  g.add(cyl(0.215, 0.205, 0.05, 0xc27f58, 0, 0.28, 0, 14))
  g.add(cyl(0.18, 0.18, 0.02, 0x5b4636, 0, 0.3, 0, 14))
  // 植株：几片扁叶 + 两朵小花
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x6d9a4e, roughness: 1, side: THREE.DoubleSide })
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3
    const len = 0.3 + (i % 3) * 0.06
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.075, len, 0.02), leafMat)
    leaf.position.set(Math.cos(a) * 0.07, 0.3 + len / 2 - 0.04, Math.sin(a) * 0.07)
    leaf.rotation.set(Math.sin(a) * 0.42, -a, Math.cos(a) * 0.42)
    leaf.castShadow = true
    g.add(leaf)
  }
  for (const [x, z, c] of [
    [0.06, 0.04, YARN[4]!],
    [-0.07, -0.05, YARN[1]!],
  ] as [number, number, number][]) {
    g.add(ball(0.045, c, x, 0.56, z))
  }
  void p
  return finish(g)
}

/* ------------------------------------------------------------ 出口 */

import { bedInstance } from './bedframes'

const BUILDERS: Record<FurniId, (p: FurniPalette) => THREE.Group> = {
  bedWheat: () => bedInstance('bedWheat'),
  bedRose: () => bedInstance('bedRose'),
  bedAcorn: () => bedInstance('bedAcorn'),
  bedLaurel: () => bedInstance('bedLaurel'),
  // 桌子的四款是 GLB，这里只做兜底 —— 模型没下完的那零点几秒，
  // 后墙正中先摆一对方桌配椅，等 `refreshTable()` 换掉。名字会变成 furni-table。
  table: tableSet,
  tableSet,
  longSet,
  stools,
  shelf,
  cupboard,
  rugPlain,
  rugStripe,
  basket,
  floorLamp,
  planter,
}

/**
 * 家具总出口：按 id 找到对应的构建函数，造出来后统一打上 `furni-<id>` 名字。
 *
 * 名字是给调试和「按 id 找节点」用的（比如截图脚本、换款前的清理）。
 */
export function createFurni(id: FurniId, palette: FurniPalette): THREE.Group {
  const make = BUILDERS[id]
  const g = make(palette)
  g.name = `furni-${id}`
  return g
}
