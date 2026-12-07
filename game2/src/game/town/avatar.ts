/**
 * 玩家角色：一只会走路的线团娃娃。
 *
 * 第一人称时玩家是个看不见的视点，改第三人称就得先有一个身体。
 * 这个文件只管「长什么样、怎么动」，不含任何相机或输入逻辑 ——
 * 位置和朝向由 Player 算好，每帧从这里读一下就行。
 *
 * 尺寸的由来：1.18m 高，比 2.05m 的门洞矮一大截。这不是随手定的 ——
 * 原来的眼高 1.25m 就是按「小孩站在门口、门显得高大」这个绘本比例
 * 调出来的（见 player.ts 里 eyeHeight 的注释），角色必须延续同一套比例，
 * 不然切成第三人称的一瞬间，整个世界会显得矮一截。
 *
 * 影子为什么不投真阴影：
 * 镇的阴影贴图是冻结的（静态院子只画一次，995 → 511 draw call）。
 * 角色一直在走，让它进阴影通道就得每帧重画整张 2048² 贴图，
 * 把之前省下的全吐回去。所以脚下贴一张软圆片（blob shadow）——
 * 治愈风的斜俯视角下，几乎看不出它是假的，代价是零。
 */
import * as THREE from 'three'
import { yarnify, YARN_PROP } from './yarn'

/**
 * 站立总高 1.18m（头顶 = 头心 0.96 + 头半径 0.2 × 0.96 扁比）。
 * 下面所有尺寸都是照着这个总高配的，改一处就要连带核对其余几处。
 */
/** 髋关节高度：腿从这里往下摆 */
const HIP = 0.3
/** 肩关节高度 */
const SHOULDER = 0.72
/** 头半径。头身比约 1 : 2.8，大圆头是绘本感的关键 */
const HEAD_R = 0.2

/** 主体奶白、围巾暖橘、线球浅驼。三个颜色，别再加 —— 小镇本身已经很花了 */
const C_BODY = 0xf7f0e4
const C_SCARF = 0xd4764f
const C_BALL = 0xe0b070
const C_EYE = 0x3a2b20

/**
 * 脚下的软圆影：64px 的径向渐变，中心不透明、边缘全透明。
 *
 * 用贴图而不是纯色圆片，是因为硬边圆片在草地上像一块贴纸；
 * 渐变到边缘就「化」进地面了，这是所有游戏都用 blob shadow 的原因。
 */
function shadowTexture(): THREE.Texture {
  const size = 64
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('无法创建 2D 画布')
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.55, 'rgba(255,255,255,0.62)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  return new THREE.CanvasTexture(c)
}

/** 一个关节：绕枢轴转，网格挂在枢轴下方（几何体自己不用改锚点） */
interface Limb {
  pivot: THREE.Group
  mesh: THREE.Mesh
}

export class Avatar {
  /** 根节点。position 是**脚底**（y = 地面），rotation.y = 朝向 */
  readonly group = new THREE.Group()
  /** 身体子树：走路时整体上下弹、左右侧倾，腿和臂另算 */
  private readonly body = new THREE.Group()
  private readonly legL: Limb
  private readonly legR: Limb
  private readonly armL: Limb
  private readonly armR: Limb
  private readonly torso: THREE.Mesh
  private readonly head: THREE.Mesh
  private readonly scarf: THREE.Mesh
  private readonly ball: THREE.Mesh
  private readonly shadow: THREE.Mesh
  /** 所有要跟着淡出的材质（影子单独算，它有自己的透明度） */
  private readonly mats: THREE.MeshStandardMaterial[] = []

  /** 步频相位。走多快摆多快，跟 player.bob 用的是同一套系数 */
  private phase = 0
  /** 呼吸用的真时间，站着不动也走 */
  private time = 0
  /** 当前淡出系数 0~1 */
  private fade = 1
  /** 模式层面藏起来（第一人称） */
  private hidden = false

  constructor() {
    this.group.name = 'avatar'
    this.group.add(this.body)

    // 三份材质：主体、围巾、线球。它们**不能**和镇上的材质共用 ——
    // 淡出要改 opacity，共用会把整条街一起改透明。
    const bodyMat = this.ownMat(C_BODY, 0.86, 0.02)
    const scarfMat = this.ownMat(C_SCARF, 0.92, 0.01)
    const ballMat = this.ownMat(C_BALL, 0.9, 0.01)
    const eyeMat = new THREE.MeshStandardMaterial({ color: C_EYE, roughness: 0.5 })

    /* 躯干：胶囊，下端 0.30、上端 0.86 —— 上端要塞进头里 10cm，
       不然围巾下面会露出一圈「断头」的缝 */
    const torsoGeo = new THREE.CapsuleGeometry(0.185, 0.22, 6, 18)
    this.torso = new THREE.Mesh(torsoGeo, bodyMat)
    this.torso.position.y = HIP + 0.28
    this.torso.castShadow = false
    this.body.add(this.torso)

    /* 头：稍扁的球，像一颗线团 */
    const headGeo = new THREE.SphereGeometry(HEAD_R, 24, 18)
    this.head = new THREE.Mesh(headGeo, bodyMat)
    this.head.position.y = 0.96
    this.head.scale.set(1, 0.96, 1)
    this.body.add(this.head)

    /* 两只眼睛：两个小球，朝 -Z（和全镇的朝向约定一致） */
    const eyeGeo = new THREE.SphereGeometry(0.019, 10, 8)
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat)
      eye.position.set(sx * 0.068, 0.99, -0.176)
      this.head.add(eye)
    }

    /* 围巾：一个横放的圆环，卡在脖子上，是角色身上唯一的彩色 */
    const scarfGeo = new THREE.TorusGeometry(0.155, 0.042, 6, 18)
    scarfGeo.rotateX(Math.PI / 2)
    this.scarf = new THREE.Mesh(scarfGeo, scarfMat)
    this.scarf.position.y = 0.775
    this.body.add(this.scarf)

    /* 线球挂件：系在背后的腰侧，呼应「缠毛线」这件事 */
    const ballGeo = new THREE.SphereGeometry(0.085, 16, 12)
    this.ball = new THREE.Mesh(ballGeo, ballMat)
    this.ball.position.set(0.14, 0.42, 0.17)
    this.body.add(this.ball)

    /* 四肢：枢轴在关节处，网格整体下移半个长度 —— 转枢轴就是绕着关节摆 */
    const legGeo = new THREE.CapsuleGeometry(0.062, 0.176, 4, 12)
    const armGeo = new THREE.CapsuleGeometry(0.052, 0.14, 4, 12)
    this.legL = this.limb(legGeo, bodyMat, -0.1, HIP, -0.15)
    this.legR = this.limb(legGeo, bodyMat, 0.1, HIP, -0.15)
    this.armL = this.limb(armGeo, bodyMat, -0.2, SHOULDER, -0.12)
    this.armR = this.limb(armGeo, bodyMat, 0.2, SHOULDER, -0.12)

    /* 脚：两个压扁的小球，跟着腿一起摆，落地才有「踩」的感觉 */
    const footGeo = new THREE.SphereGeometry(0.075, 12, 8)
    for (const [limb, sx] of [
      [this.legL, -1],
      [this.legR, 1],
    ] as [Limb, number][]) {
      const foot = new THREE.Mesh(footGeo, bodyMat)
      foot.position.set(sx * 0.014, -0.32, -0.03)
      foot.scale.set(1, 0.55, 1.35)
      limb.pivot.add(foot)
    }

    /* 脚底软影：不投影，纯贴片。深度写关闭 + 偏移，压在草地/石板上不闪面 */
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTexture(),
      color: 0x241f16,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
    const shadowGeo = new THREE.CircleGeometry(0.5, 24)
    shadowGeo.rotateX(-Math.PI / 2)
    this.shadow = new THREE.Mesh(shadowGeo, shadowMat)
    this.shadow.position.y = 0.015
    this.group.add(this.shadow)
  }

  /**
   * 造一份只属于角色的材质。
   *
   * 针脚用道具档（34 针/米）：角色只有 1.18m 高，房子是 26–30 针/米，
   * 同样密度放在小人身上会显得粗；34 针刚好让近看是毛线、远看是一个色块。
   */
  private ownMat(color: number, roughness: number, metalness: number): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      // 始终留在透明队列：淡出只改 opacity，不用在运行中切 transparent
      // （那次切换要重新编译材质，走路贴墙时会顿一下）
      transparent: true,
    })
    yarnify(m, YARN_PROP)
    this.mats.push(m)
    return m
  }

  private limb(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    meshY: number,
  ): Limb {
    const pivot = new THREE.Group()
    pivot.position.set(x, y, 0)
    const mesh = new THREE.Mesh(geo, mat)
    mesh.position.y = meshY
    mesh.castShadow = false
    pivot.add(mesh)
    this.body.add(pivot)
    return { pivot, mesh }
  }

  /**
   * 每帧推进。
   *
   * @param dt      秒（调用方已 clamp 在 0.05 以内）
   * @param speed01 水平速度 / 2.7，0 是站住、1 是常速、1.7 是跑
   */
  update(dt: number, speed01: number): void {
    const moving = Math.min(1, Math.max(0, speed01))
    this.time += dt
    // 2.7 m/s 时相位约 6.5 rad/s ≈ 每秒一步多，和原来的镜头起伏同一套手感
    this.phase += dt * 6.5 * moving

    const swing = Math.sin(this.phase)
    // 腿反相摆，臂与同侧腿反相 —— 这一条就能读成「在走路」
    this.legL.pivot.rotation.x = swing * 0.42 * moving
    this.legR.pivot.rotation.x = -swing * 0.42 * moving
    this.armL.pivot.rotation.x = -swing * 0.32 * moving
    this.armR.pivot.rotation.x = swing * 0.32 * moving
    // 站着时手臂微微张开，不然贴着身体像两根棍
    this.armL.pivot.rotation.z = 0.07 + 0.04 * moving
    this.armR.pivot.rotation.z = -0.07 - 0.04 * moving

    // 身体：走路时每半步上下弹一次、左右轻摆；站着时只剩呼吸
    this.body.position.y = Math.abs(Math.sin(this.phase)) * 0.028 * moving
    this.body.rotation.z = swing * 0.035 * moving
    const breath = 1 + Math.sin(this.time * 0.9) * 0.008 * (1 - moving)
    this.torso.scale.set(breath, 1, breath)
    // 头比身体慢半拍，转身和走动时有点「跟不上」的松弛感
    this.head.rotation.z = -swing * 0.02 * moving

    // 影子贴着脚底：group.y 已经是地面标高（室内地板会抬 5cm），
    // 所以这里只用固定的 1.5cm 抬起来防闪面
    this.shadow.position.y = 0.015
    ;(this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.38 * this.fade
    this.shadow.visible = !this.hidden && this.fade > 0.02
  }

  /**
   * 相机贴太近时把角色淡掉。
   *
   * 撞墙收缩到 0.9m 时，后脑勺会糊满半个屏幕 —— 玩家看不到路，也很难受。
   * 1 是完全不透明，0 是彻底消失。
   */
  setFade(k: number): void {
    const v = Math.max(0, Math.min(1, k))
    if (Math.abs(v - this.fade) < 0.002) return
    this.fade = v
    for (const m of this.mats) m.opacity = v
    this.group.visible = !this.hidden && v > 0.02
  }

  /**
   * 整只藏起来（第一人称下相机在它脑袋里）。
   *
   * 和 setFade 分成两个开关：一个是「模式不需要看见它」，一个是「相机太近」，
   * 两者取与才是最终可见性 —— 合成一个变量的话，第一人称下走过墙边
   * 会把角色又淡出来。
   */
  setHidden(on: boolean): void {
    if (this.hidden === on) return
    this.hidden = on
    this.group.visible = !on && this.fade > 0.02
  }
}
