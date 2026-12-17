/**
 * 程序化纹理：草地 / 石板 / 泥土
 * 用 Canvas 现画，不依赖任何外部图片，打包体积为零。
 * 关键点：所有斑点都画 3×3 偏移，保证平铺时接缝不可见。
 *
 * 这些图由 world.ts 统一取用：草地 / 石板 / 土路分别铺院子、村道与路肩，
 * 光斑（glow）兼做「待建地块」的暖光和路灯脚下那圈光晕，
 * 木牌只给程序化兜底门楼刻字。贴图在内存里只生成一遍、多处共用，
 * 所以风格一律走「低饱和 + 大块柔斑」，避免近看单调、远看花。
 */
import * as THREE from 'three'
import { lcg as makeRng } from './rng'

// 一次生成六层平铺噪声，远景通过 mipmap 过滤细节。
export function cloudTexture(): THREE.DataTexture {
  const n = 512
  const rand = makeRng(415)
  const sum = new Float32Array(n * n)
  const fade = (v: number) => v * v * (3 - 2 * v)
  let weight = 1, total = 0
  for (let m = 12; m <= 384; m *= 2) {
    const grid = Float32Array.from({ length: m * m }, () => rand())
    for (let y = 0; y < n; y++) {
      const v = y * m / n, j = Math.floor(v), t = fade(v - j)
      const row = j * m, next = ((j + 1) % m) * m
      for (let x = 0; x < n; x++) {
        const u = x * m / n, i = Math.floor(u), s = fade(u - i), k = (i + 1) % m
        const a = (1 - s) * grid[row + i]! + s * grid[row + k]!
        const b = (1 - s) * grid[next + i]! + s * grid[next + k]!
        const idx = y * n + x
        sum[idx] = sum[idx]! + weight * (a + (b - a) * t)
      }
    }
    total += weight
    weight *= .62
  }
  const data = Uint8Array.from(sum, v => Math.round(255 * v / total))
  const map = new THREE.DataTexture(data, n, n, THREE.RedFormat)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

/*
 * 随机数用固定种子的 LCG（见 rng.ts）：同一个 seed 每次画出同一片斑。
 * 纹理虽然只生成一次，这条约束也保证了将来改成按需重建时，
 * 草地不会「每刷新一次换一张脸」。这里留个别名，下面几百行调用不用改名。
 */

/** 建一张 size × size 的离屏画布；拿不到 2D 上下文直接抛错，不静默返回黑图 */
function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('无法创建 2D 画布')
  return [c, ctx]
}

/** 画一个跨边界也连续的圆点 */
// 3×3 偏移是平铺纹理的关键：压在边上的半颗点会从对边补回来，接缝处才不留残点；
// 椭圆横向压到 r × 0.82，是碎叶/土粒的手感，正圆看着像圆规画的。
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

/**
 * 统一收尾：转成 three 纹理并设好平铺参数。
 *
 * RepeatWrapping 是地面材质的前提（world 里按米数把 UV 放大好几倍）；
 * colorSpace 必须标 sRGB，漏了整张图会发灰；各向异性 8 是斜看草地 / 路面时
 * 「清晰度 vs 采样开销」的折中，低于 4 斜看就糊成一片。
 */
function finish(canvas: HTMLCanvasElement): THREE.Texture {
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** 草地：大块柔和的明暗斑，避免整片纯色 */
// 512px 配 world 里 3.6m 的 tile：约合 7 像素/厘米，草丝刚好看得出来，
// 又不会因为一张图太大拖慢首帧（草地是唯一铺满全院的材质）。
export function grassTexture(): THREE.Texture {
  const size = 512
  const [c, ctx] = createCanvas(size)
  const rng = makeRng(3301)

  ctx.fillStyle = '#a0c06e'
  ctx.fillRect(0, 0, size, size)

  // 大尺度渐变斑：草地因此有「起伏」和「不同草种」的感觉
  // 26 团、半径 46～146px，比 tile 大得多，平铺后就是低频色块；
  // 色标 0.73 起淡出，接缝两侧的浓度差不多，看不出重复的边界。
  const blobTones = ['#91b55a', '#b6d45f', '#80aa60', '#ced97a', '#a7c354']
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

  const tones = ['#9dbb58', '#afcb68', '#94b658', '#b4ce70', '#a4c362']
  // 700 个中等斑点补「一撮一撮的草皮」，半径 2～10px；全用 wrapDot 画，
  // 所以跨边界也不会断。这一步之后草地才不是几团大色块糊出来的。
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
// 名字里的「广场」是旧版本的叫法，现在镇上没有广场，这张图只铺村道和门前小路。
// 同一行共享分缝坐标；跨边界的石板复用同一组颜色和圆角。
export function stoneTexture(): THREE.Texture {
  const size = 512
  const [c, ctx] = createCanvas(size)
  const rng = makeRng(8821)
  ctx.fillStyle = '#b59f84'
  ctx.fillRect(0, 0, size, size)
  const h = size / 6
  for (let row = 0; row < 6; row++) {
    const y = row * h, offset = row % 2 * h * .5
    let left = offset
    for (let col = 1; col <= 6; col++) {
      const right = offset + col*h + (col === 6 ? 0 : (rng()-.5)*h*.34)
      const tone = 209 + Math.floor(rng()*23), radius = 9 + rng()*9
      const wash = ctx.createLinearGradient(0,y,0,y+h)
      wash.addColorStop(0, '#fff2ce')
      wash.addColorStop(.12, `rgb(${tone+7},${tone},${tone-16})`)
      wash.addColorStop(.86, `rgb(${tone},${tone-10},${tone-26})`)
      wash.addColorStop(1, '#b69879')
      for (const x of [left,left-size]) {
        ctx.fillStyle = wash
        ctx.beginPath()
        ctx.roundRect(x+2,y+2,right-left-4,h-4,radius)
        ctx.fill()
      }
      left = right
    }
  }
  for(let i=0;i<1550;i++) wrapDot(ctx,size,rng()*size,rng()*size,.5+rng()*1.8,i%2?'#fff6db42':'#9264401a')
  return finish(c)
}

/** 土路：碎石与踩实的土 */
// 128px 就够：土路只是底色，路肩那层半透明叠层和 scatter 里的石头会补上细节，
// 画得再细也会被 0.55 的透明度盖掉一半。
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

// 15 根草丝从底边向上弯，高 100～230px、粗细 3～7px，压满整张 256 画布：
// scatter 里一簇草只有 0.4m 宽，贴图上的空隙会被 alphaTest 直接切掉，
// 所以底部必须密、顶部才允许稀。颜色一律纯白，饱和度交给实例色。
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
 *
 * 羽化不是模糊滤镜，而是 9 层内缩圆角矩形叠出来的（每层 alpha 0.23、圆角逐层收小），
 * 越往中心越实、往边越透；内部斑驳用 clip 限制在中心区域，
 * 免得脏点跑到透明边缘上，远看像一圈毛刺。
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
 *
 * 四段色标从暖黄 0.62 一路降到全透明，配合材质上的 AdditiveBlending：
 * 叠在草地上只提亮、不遮挡底下的草纹理，所以光斑再大也不会像一块黄补丁。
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
 *
 * 三团球错开叠放（主团 40px、两团 24～26px）是「一坨烟」的最小配置：
 * 单团就是个圆点，再多的团在 128px 里也糊成一团，浪费采样。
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
 *
 * 512×176 是匾额的长宽比，字高取一半（88px）；木纹的随机种子由 `text.length`
 * 推出来，同一句话每次进游戏的纹理走向固定，换字才会换纹路。
 * 平铺方式设成 ClampToEdge，避免匾面采样时把边缘像素卷回来。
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
