/**
 * 程序化纹理：草地 / 石板 / 泥土
 * 用 Canvas 现画，不依赖任何外部图片，打包体积为零。
 * 关键点：所有斑点都画 3×3 偏移，保证平铺时接缝不可见。
 */
import * as THREE from 'three'

function makeRng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('无法创建 2D 画布')
  return [c, ctx]
}

/** 画一个跨边界也连续的圆点 */
function wrapDot(
  ctx: CanvasRenderingContext2D,
  size: number,
  x: number,
  y: number,
  r: number,
  fill: string,
): void {
  ctx.fillStyle = fill
  for (let ox = -1; ox <= 1; ox++) {
    for (let oy = -1; oy <= 1; oy++) {
      const px = x + ox * size
      const py = y + oy * size
      if (px + r < 0 || px - r > size || py + r < 0 || py - r > size) continue
      ctx.beginPath()
      ctx.ellipse(px, py, r, r * 0.82, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

function finish(canvas: HTMLCanvasElement): THREE.Texture {
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** 草地：大块柔和的明暗斑，避免整片纯色 */
export function grassTexture(): THREE.Texture {
  const size = 512
  const [c, ctx] = createCanvas(size)
  const rng = makeRng(3301)

  ctx.fillStyle = '#a0c06e'
  ctx.fillRect(0, 0, size, size)

  // 大尺度渐变斑：草地因此有「起伏」和「不同草种」的感觉
  const blobTones = ['#93b662', '#abd07c', '#8bae58', '#b3d68a', '#9cbe69']
  for (let i = 0; i < 26; i++) {
    const x = rng() * size
    const y = rng() * size
    const r = 46 + rng() * 100
    const tone = blobTones[Math.floor(rng() * blobTones.length)] ?? '#9cbe69'
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const px = x + ox * size
        const py = y + oy * size
        if (px + r < 0 || px - r > size || py + r < 0 || py - r > size) continue
        const g = ctx.createRadialGradient(px, py, 0, px, py, r)
        g.addColorStop(0, `${tone}bb`)
        g.addColorStop(1, `${tone}00`)
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(px, py, r, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  const tones = ['#94b662', '#a5c877', '#8fb15b', '#abcc7e', '#99bb69']
  for (let i = 0; i < 700; i++) {
    wrapDot(
      ctx,
      size,
      rng() * size,
      rng() * size,
      2 + rng() * 8,
      tones[Math.floor(rng() * tones.length)] ?? '#9dbe6b',
    )
  }
  // 细碎的短草丝
  for (let i = 0; i < 2600; i++) {
    const x = rng() * size
    const y = rng() * size
    ctx.strokeStyle = rng() > 0.5 ? 'rgba(116,158,74,0.26)' : 'rgba(200,226,160,0.24)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + (rng() - 0.5) * 4, y - 2 - rng() * 6)
    ctx.stroke()
  }
  return finish(c)
}

/** 广场石板：错缝铺装 */
export function stoneTexture(): THREE.Texture {
  const size = 256
  const [c, ctx] = createCanvas(size)
  const rng = makeRng(8821)

  ctx.fillStyle = '#b9b0a0'
  ctx.fillRect(0, 0, size, size)

  const rows = 6
  const h = size / rows
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (h / 2)
    for (let col = -1; col < 7; col++) {
      const w = h * (0.9 + rng() * 0.25)
      const x = col * h + offset
      const y = r * h
      const tone = 200 + Math.floor(rng() * 26)
      ctx.fillStyle = `rgb(${tone},${tone - 6},${tone - 22})`
      ctx.beginPath()
      ctx.roundRect(x + 1.5, y + 1.5, w - 3, h - 3, 4)
      ctx.fill()
      // 每块石板一点高光
      ctx.fillStyle = 'rgba(255,255,255,0.09)'
      ctx.beginPath()
      ctx.roundRect(x + 4, y + 3, w - 8, h * 0.4, 3)
      ctx.fill()
    }
  }
  return finish(c)
}

/** 土路：碎石与踩实的土 */
export function dirtTexture(): THREE.Texture {
  const size = 128
  const [c, ctx] = createCanvas(size)
  const rng = makeRng(6612)

  ctx.fillStyle = '#d2c6ac'
  ctx.fillRect(0, 0, size, size)
  const tones = ['#c6b99e', '#dbd0b8', '#bfb296', '#cfc2a6']
  for (let i = 0; i < 420; i++) {
    wrapDot(
      ctx,
      size,
      rng() * size,
      rng() * size,
      1.5 + rng() * 5,
      tones[Math.floor(rng() * tones.length)] ?? '#c6b99e',
    )
  }
  return finish(c)
}

/**
 * 草叶贴图：白底透明，形状决定 alpha，颜色交给实例色去调制。
 * 用贴图面片而不是几何锥体，远看才像草而不是一排小尖刺。
 */export function grassBladeTexture(): THREE.Texture {
  const size = 256
  const [c, ctx] = createCanvas(size)
  const rng = makeRng(9123)

  ctx.clearRect(0, 0, size, size)
  ctx.lineCap = 'round'
  ctx.strokeStyle = '#ffffff'
  ctx.fillStyle = '#ffffff'

  for (let i = 0; i < 15; i++) {
    const baseX = 10 + i * 16 + rng() * 10
    const hgt = 100 + rng() * 130
    const lean = (rng() - 0.5) * 72
    ctx.lineWidth = 3 + rng() * 4
    ctx.beginPath()
    ctx.moveTo(baseX, size)
    ctx.quadraticCurveTo(
      baseX + lean * 0.3,
      size - hgt * 0.62,
      baseX + lean,
      size - hgt,
    )
    ctx.stroke()
  }

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/**
 * 地块底图：圆角矩形 + 羽化边缘的浅色「被踩秃的土」，颜色由材质 color 调制。
 * 不用硬边方块，就不会出现「停车场」那种一排排灰格子。
 */
export function plotPadTexture(): THREE.Texture {
  const size = 256
  const [c, ctx] = createCanvas(size)
  const rng = makeRng(4242)

  // 边缘羽化：一圈圈往里画，越往里越不透明
  const margin = 18
  const round = 66
  ctx.fillStyle = '#ffffff'
  for (let i = 0; i < 9; i++) {
    const inset = margin + i * 2.4
    ctx.globalAlpha = 0.23
    ctx.beginPath()
    ctx.roundRect(
      inset,
      inset,
      size - inset * 2,
      size - inset * 2,
      Math.max(8, round - i * 3.4),
    )
    ctx.fill()
  }
  ctx.globalAlpha = 1

  // 只在内部画斑驳，避免脏到透明的边缘
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(margin + 8, margin + 8, size - (margin + 8) * 2, size - (margin + 8) * 2, round - 10)
  ctx.clip()
  const tones = ['#eee7d7', '#e6dece', '#f4eee1', '#e0d8c6']
  for (let i = 0; i < 620; i++) {
    wrapDot(
      ctx,
      size,
      rng() * size,
      rng() * size,
      1.2 + rng() * 4,
      tones[Math.floor(rng() * tones.length)] ?? '#eee7d7',
    )
  }
  // 几道极浅的耙痕
  ctx.strokeStyle = 'rgba(206,196,174,0.22)'
  ctx.lineWidth = 1.2
  for (let i = 0; i < 7; i++) {
    const y = margin + 24 + rng() * (size - margin * 2 - 48)
    ctx.beginPath()
    ctx.moveTo(margin + 18, y)
    ctx.lineTo(size - margin - 18, y + (rng() - 0.5) * 8)
    ctx.stroke()
  }
  ctx.restore()

  const tex = finish(c)
  return tex
}

/**
 * 地面光斑：中心亮、边缘透明的一团暖光。
 * 标「这块地该建了」用它比竖光柱好 —— 光柱在远处是一根白柱子，很碍眼。
 */
export function glowTexture(): THREE.Texture {
  const size = 256
  const [c, ctx] = createCanvas(size)
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, 'rgba(255,224,168,0.62)')
  g.addColorStop(0.42, 'rgba(255,198,118,0.3)')
  g.addColorStop(0.72, 'rgba(255,186,102,0.1)')
  g.addColorStop(1, 'rgba(255,180,96,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * 烟团贴图：三团软边白球叠在一张图上，边缘是渐变到全透明。
 *
 * 用贴图而不用球体几何：球体在逆光下能看出硬边和明暗，一堆小球飘上去
 * 像一串珠子；软边面片才有「烟」的蓬松感，而且只用几个像素就能画完。
 */
export function smokeTexture(): THREE.Texture {
  const size = 128
  const [c, ctx] = createCanvas(size)
  const blobs: [number, number, number][] = [
    [64, 66, 40],
    [46, 54, 26],
    [82, 58, 24],
  ]
  for (const [bx, by, br] of blobs) {
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, br)
    g.addColorStop(0, 'rgba(255,255,255,0.95)')
    g.addColorStop(0.45, 'rgba(252,250,246,0.55)')
    g.addColorStop(0.78, 'rgba(246,244,240,0.16)')
    g.addColorStop(1, 'rgba(244,242,238,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * 木牌：把字直接烘进贴图，挂在镇门口和自家门上。
 * 这些字要长在木头里，不是浮在画面上的 UI 文字，所以走 canvas 纹理这条路。
 */
export function signTexture(text: string): THREE.Texture {
  const w = 512
  const h = 176
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('无法创建 2D 画布')
  const rng = makeRng(text.length * 977 + 31)

  // 木底
  const g = ctx.createLinearGradient(0, 0, w * 0.4, h)
  g.addColorStop(0, '#d9b487')
  g.addColorStop(0.52, '#c99c6b')
  g.addColorStop(1, '#b5875a')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)

  // 木纹
  for (let i = 0; i < 30; i++) {
    ctx.strokeStyle = `rgba(138,102,66,${0.05 + rng() * 0.11})`
    ctx.lineWidth = 1 + rng() * 2.2
    const y = rng() * h
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.bezierCurveTo(w * 0.3, y + (rng() - 0.5) * 14, w * 0.7, y + (rng() - 0.5) * 14, w, y)
    ctx.stroke()
  }

  // 内框
  ctx.strokeStyle = 'rgba(96,66,38,0.4)'
  ctx.lineWidth = h * 0.035
  ctx.strokeRect(h * 0.1, h * 0.1, w - h * 0.2, h - h * 0.2)

  // 字：先压一层浅色当「刻痕高光」，再压深色，看着像刻进木头
  const size = Math.round(h * 0.5)
  ctx.font = `700 ${size}px "PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(255,244,224,0.5)'
  ctx.fillText(text, w / 2, h * 0.55)
  ctx.fillStyle = '#553a21'
  ctx.fillText(text, w / 2, h * 0.52)

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.anisotropy = 8
  return tex
}
