/**
 * 画面调色的后处理管线（全项目唯一一处）：主场景 → 提亮部 → 模糊 → 合成调色。
 *
 * 为什么不用 three 的 EffectComposer：那套要额外引入 5～6 个 addon 模块，
 * 打进来二十多 KB，而我们只要「一层光晕 + 一遍调色」，自己串四个 pass
 * 反而更短、更好读，也不用记 Composer 和 OutputPass 谁管色彩空间。
 *
 * 三个必须留意的坑，都在这里处理掉了：
 *
 *  1. **色调映射不能开两遍**。three 只在直接渲到屏幕（renderTarget === null）
 *     时才在材质里做色调映射，渲到贴图时不做（见 WebGLRenderer 的
 *     `_currentRenderTarget === null` 判断）。所以场景进 HDR 贴图时是线性光，
 *     色调映射由最后那遍 GRADE 自己按 ACES 做 —— 用的是 three 内部同一套实现，
 *     保证「调色关掉」和改之前逐像素一致。
 *  2. **抗锯齿会丢**。MSAA 是针对默认帧缓冲的，一旦改渲到贴图就没了。
 *     所以场景那张贴图要显式开 `samples: 4`（WebGL2 的 multisampled render target），
 *     否则屋檐、栅栏全是一层楼梯。
 *  3. **sRGB 编码只做一次**。最后一遍输出的是已经编码成 sRGB 的值，
 *     而 ShaderMaterial 不会被 three 自动追加 colorspace 转换（后处理惯例如此，
 *     所以 EffectComposer 才要单独一个 OutputPass），于是不会二次编码。
 */
import * as THREE from 'three'
import { BLUR_FRAG, BRIGHT_FRAG, GRADE_FRAG, QUAD_VERT } from './shaders'

/**
 * 光晕就从这里开始亮：1.0 是「刚好到纯白」。天空地平线那一段的辐射亮度有 3 左右，
 * 阈值低于 1.2 会把整条地平线都点着，浅色墙面跟着糊成一层奶白 —— 1.3 只挑
 * 阳光直射的屋脊、灯笼和太阳本体，白墙反而更干净。
 */
const BLOOM_THRESHOLD = 1.3
/** 阈值软化的宽度，见 BRIGHT_FRAG 的注释 */
const BLOOM_KNEE = 0.7
/** 光晕强度。0.26 是「感觉到光在散」，再高就像镜头脏了 */
const BLOOM_STRENGTH = 0.26

/** 全局饱和度（微调，主靠下面的 vibrance 按像素分配） */
const SATURATION = 0.09
/** 鲜而不艳：饱和度低的地方加得多，已经艳的地方几乎不加 */
const VIBRANCE = 0.38
/** S 曲线对比度，0 是原样。这个镇子本来偏柔，给 0.12 刚好有层次又不硬 */
const CONTRAST_SOFT = 0.12
/** 抬暗部（0.03 左右）：暖光下阴影带一点米色，比死黑温柔 */
const LIFT = 0.032
/** 分离色调：高光偏暖多少、暗部偏冷多少。再大会把天空染成黄昏 */
const WARM = 0.018
const COOL = 0.026
/** 暗角强度。0.1 大约边缘暗 6%，只用来收视线 */
const VIGNETTE = 0.1

/**
 * 复用一个全屏四边形：四个 pass 共用同一个几何和相机，只换材质。
 * 顶点着色器直接把 (position.xy) 当裁剪坐标，所以相机是「摆设」——
 * 但 three 的 render() 要一个相机参数，给一个正交相机最省事。
 */
const QUAD_GEO = new THREE.PlaneGeometry(2, 2)

export class ColorGrade {
  private readonly rtScene: THREE.WebGLRenderTarget
  private readonly rtBloomA: THREE.WebGLRenderTarget
  private readonly rtBloomB: THREE.WebGLRenderTarget
  private readonly quadScene = new THREE.Scene()
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly quad: THREE.Mesh
  private readonly brightMat: THREE.ShaderMaterial
  private readonly blurMat: THREE.ShaderMaterial
  private readonly gradeMat: THREE.ShaderMaterial
  private width = 1
  private height = 1

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    // 场景贴图必须半浮点：线性光的高光远超 1.0，8 位贴图会把屋顶直接截成死白，
    // 后面的光晕也就无从"增量"了。depthBuffer 给景深用，samples 是 MSAA。
    this.rtScene = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 4,
    })
    // 光晕两张图纯做模糊中转，不需要深度，也不需要 MSAA（它本来就是糊的）
    const bloomOpts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
    }
    this.rtBloomA = new THREE.WebGLRenderTarget(1, 1, bloomOpts)
    this.rtBloomB = new THREE.WebGLRenderTarget(1, 1, bloomOpts)

    this.brightMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: BRIGHT_FRAG,
      uniforms: {
        tScene: { value: this.rtScene.texture },
        threshold: { value: BLOOM_THRESHOLD },
        knee: { value: BLOOM_KNEE },
      },
      depthTest: false,
      depthWrite: false,
    })
    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: BLUR_FRAG,
      uniforms: {
        tSrc: { value: null },
        texel: { value: new THREE.Vector2(1, 1) },
        dir: { value: new THREE.Vector2(1, 0) },
      },
      depthTest: false,
      depthWrite: false,
    })
    this.gradeMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: GRADE_FRAG,
      uniforms: {
        tScene: { value: this.rtScene.texture },
        tBloom: { value: this.rtBloomA.texture },
        texel: { value: new THREE.Vector2(1, 1) },
        resolution: { value: new THREE.Vector2(1, 1) },
        // 从渲染器上取，改 renderer.toneMappingExposure 时画面亮度会跟着走
        exposure: { value: renderer.toneMappingExposure },
        bloomStrength: { value: BLOOM_STRENGTH },
        vibrance: { value: VIBRANCE },
        saturation: { value: SATURATION },
        contrastSoft: { value: CONTRAST_SOFT },
        lift: { value: LIFT },
        warm: { value: WARM },
        cool: { value: COOL },
        vignette: { value: VIGNETTE },
      },
      depthTest: false,
      depthWrite: false,
    })

    this.quad = new THREE.Mesh(QUAD_GEO, this.gradeMat)
    this.quad.frustumCulled = false
    this.quadScene.add(this.quad)
  }

  /**
   * 跟着画布走。传进来的是 CSS 尺寸，贴图要按**物理像素**开
   * （devicePixelRatio 已由 renderer 记住），否则高分屏上等于自己降了采样。
   */
  setSize(cssWidth: number, cssHeight: number): void {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2())
    const w = Math.max(1, Math.floor(size.x || cssWidth))
    const h = Math.max(1, Math.floor(size.y || cssHeight))
    if (w === this.width && h === this.height) return
    this.width = w
    this.height = h
    this.rtScene.setSize(w, h)
    // 光晕走半分辨率：模糊半径按像素算，半分辨率等于效果半径翻倍，
    // 而且四次采样都省一半以上 —— 肉眼分辨不出这层雾的清晰度
    const bw = Math.max(1, Math.floor(w / 2))
    const bh = Math.max(1, Math.floor(h / 2))
    this.rtBloomA.setSize(bw, bh)
    this.rtBloomB.setSize(bw, bh)
    this.blurMat.uniforms.texel!.value.set(1 / bw, 1 / bh)
    this.gradeMat.uniforms.texel!.value.set(1 / w, 1 / h)
    this.gradeMat.uniforms.resolution!.value.set(w, h)
  }

  /** 渲一帧：scene/camera 是主场景，其余四个 pass 都是全屏四边形 */
  render(scene: THREE.Scene, camera: THREE.Camera): void {
    const r = this.renderer

    // 1) 主场景 → HDR 贴图（这一遍 three 不做色调映射，也不做 sRGB 编码）
    r.setRenderTarget(this.rtScene)
    r.render(scene, camera)

    // 2) 提亮部
    this.quad.material = this.brightMat
    r.setRenderTarget(this.rtBloomA)
    r.render(this.quadScene, this.quadCam)

    // 3+4) 先横后纵两趟模糊（A → B → A），9 抽头的高斯
    this.quad.material = this.blurMat
    this.blurMat.uniforms.tSrc!.value = this.rtBloomA.texture
    this.blurMat.uniforms.dir!.value.set(1, 0)
    r.setRenderTarget(this.rtBloomB)
    r.render(this.quadScene, this.quadCam)

    this.blurMat.uniforms.tSrc!.value = this.rtBloomB.texture
    this.blurMat.uniforms.dir!.value.set(0, 1)
    r.setRenderTarget(this.rtBloomA)
    r.render(this.quadScene, this.quadCam)

    // 5) 合成 + 调色 → 屏幕
    this.gradeMat.uniforms.exposure!.value = r.toneMappingExposure
    this.quad.material = this.gradeMat
    r.setRenderTarget(null)
    r.render(this.quadScene, this.quadCam)
  }

  dispose(): void {
    this.rtScene.dispose()
    this.rtBloomA.dispose()
    this.rtBloomB.dispose()
    this.brightMat.dispose()
    this.blurMat.dispose()
    this.gradeMat.dispose()
    // QUAD_GEO 是模块级共享的，别在这里 dispose —— 这个类重建（换关卡/重进场）
    // 时几何还要继续用，dispose 掉会让下一个实例画不出东西
  }
}
