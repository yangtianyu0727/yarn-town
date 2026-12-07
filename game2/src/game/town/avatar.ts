/**
 * 玩家角色：从「人物.fbx」转出来的那个丸子头小女孩。
 *
 * 第一人称时玩家是个看不见的视点，改第三人称就得先有一个身体。
 * 这个文件只管「长什么样、怎么动」，不含任何相机或输入逻辑 ——
 * 位置和朝向由 Player 算好，每帧从这里读一下就行。
 *
 * 模型来源与处理（源文件在 E:/2025-2026第二学期/角色绑定/…/人物.fbx）：
 *   ① FBX 3.9MB 直接内联会把单文件版顶到 17MB，所以在浏览器里用
 *      FBXLoader + GLTFExporter 转了一次 GLB，顶点焊接 43536 → 29185；
 *   ② 材质只有一个 aiStandardSurface1，BaseColor 是 4096² 的 PNG，
 *      缩到 1024 转 JPEG（988KB → 110KB）再塞回 GLB；
 *   ③ 原文件带 234 根骨骼，其中 144 根是 Advanced Skeleton 的 IK/FK 控制器，
 *      只留下蒙皮真正用到的 90 根；
 *   ④ gltfpack 量化一遍，最终 930KB。
 * 转换脚本没有入库（一次性），这份 GLB 就是成品。
 *
 * 为什么不用模型自带的 Take 001：
 * 那段 20 秒动画的 187 条 track 全是 Maya 里 FK/IK 控制器的通道，
 * 靠约束驱动，three 读 FBX 时不跑约束 —— 采样过，5 秒时 234 根骨骼一根没动。
 * 所以走路动画和原来的程序化小人一样，是代码直接摆骨骼摆出来的。
 *
 * 尺寸：模型原始 112 单位高，按 1.18m 归一化。这不是随手定的 ——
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
import urlGirl from '@/assets/avatar/girl.glb?url'
import { makeLoader, readGltf } from './glb-kit'

/** 步频：2.7 m/s 时约 6.2 rad/s ≈ 每秒一步多，和原来的镜头起伏同一套手感 */
const FREQ = 6.2

/**
 * 各关节的摆幅。
 *
 * 模型的骨骼是 Maya 那套 joint orient，局部轴不是「X 前后、Y 上下」的直觉约定。
 * 实测（把骨骼转 0.6 rad 看踝关节世界坐标移动）：大腿和膝盖的**前后**摆
 * 走的是局部 Z 轴，Y 轴是左右张开，X 轴几乎是纯扭转 —— 所以下面迈步都用 z。
 */
const HIP_SWING = 0.42
const KNEE_BEND = 0.62
const ARM_SWING = 0.34
const ARM_OUT = 0.1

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

export class Avatar {
  /** 根节点。position 是**脚底**（y = 地面），rotation.y = 朝向 */
  readonly group = new THREE.Group()
  /** 身体子树：走路时整体上下弹，模型挂在这上面 */
  private readonly body = new THREE.Group()
  private readonly shadow: THREE.Mesh
  /** GLB 装好之前 update 照跑，等它出现就自动开始动 */
  readonly ready: Promise<void>

  private model: THREE.Object3D | null = null
  /** 骨骼按名字索引；同名只可能有一根，名字全来自 Maya 那套命名 */
  private readonly bones = new Map<string, THREE.Bone>()
  /** 每根骨骼的绑定姿态，摆动画时都在这个基础上加减，绝不直接覆写 */
  private readonly rest = new Map<string, THREE.Euler>()
  /** 要跟着淡出的材质。GLB 里只有一个，但接口按多个写 */
  private readonly mats: THREE.MeshStandardMaterial[] = []

  /** 步频相位 */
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
    const shadowGeo = new THREE.CircleGeometry(0.42, 24)
    shadowGeo.rotateX(-Math.PI / 2)
    this.shadow = new THREE.Mesh(shadowGeo, shadowMat)
    this.shadow.position.y = 0.015
    this.group.add(this.shadow)

    this.ready = this.build().catch((err) => {
      // 角色是装饰性的：读失败就退回「只有一团影子」，不该让整局游戏挂掉
      console.warn('[avatar] 模型装载失败', err)
    })
  }

  private async build(): Promise<void> {
    const gltf = await readGltf(makeLoader(), urlGirl)
    const root = gltf.scene
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        // 角色不进阴影通道（见文件头），视锥也别剔 —— 蒙皮包围盒不随骨骼更新，
        // 走到墙角被剔掉会整只消失
        o.castShadow = false
        o.receiveShadow = false
        o.frustumCulled = false
        const list = Array.isArray(o.material) ? o.material : [o.material]
        for (const raw of list) {
          const m = raw as THREE.MeshStandardMaterial
          // 始终留在透明队列：淡出只改 opacity，不用在运行中切 transparent
          // （那次切换要重新编译材质，走路贴墙时会顿一下）
          m.transparent = true
          m.opacity = 1
          // 原模型是 Arnold 的 PBR，太亮；压到布料的粗糙度才和镇上的毛线
          // 在同一个光照下不打架
          m.roughness = 0.84
          m.metalness = 0
          if (m.map) m.map.anisotropy = 4
          this.mats.push(m)
        }
      }
      if (o instanceof THREE.Bone) {
        this.bones.set(o.name, o)
        this.rest.set(o.name, o.rotation.clone())
      }
    })
    this.body.add(root)
    this.model = root
  }

  /**
   * 在某根骨骼的绑定姿态上叠加一个欧拉增量。
   *
   * 找不到就静默跳过 —— 骨骼名是外部资产的约定，哪天换个模型也只丢一个关节，
   * 不该整只角色不动。
   */
  private pose(name: string, x: number, y: number, z: number): void {
    const bone = this.bones.get(name)
    const rest = this.rest.get(name)
    if (!bone || !rest) return
    bone.rotation.set(rest.x + x, rest.y + y, rest.z + z)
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
    this.phase += dt * FREQ * moving

    const swing = Math.sin(this.phase)

    /* 腿反相摆，臂与同侧腿反相 —— 这一条就能读成「在走路」。
       膝盖只往后弯（小腿不能反折），所以取「后摆那条腿」的正值 */
    this.pose('Hip_L', 0, 0, swing * HIP_SWING * moving)
    this.pose('Hip_R', 0, 0, -swing * HIP_SWING * moving)
    this.pose('Knee_L', 0, 0, -Math.max(0, -swing) * KNEE_BEND * moving)
    this.pose('Knee_R', 0, 0, -Math.max(0, swing) * KNEE_BEND * moving)

    /* 手臂：肩关节的前后轴是局部 X（实测），z 是外张。
       站着时也留一点外张，不然阔腿裤两侧会穿模 */
    const out = ARM_OUT + 0.03 * moving
    this.pose('Shoulder_L', -swing * ARM_SWING * moving, 0, out)
    this.pose('Shoulder_R', swing * ARM_SWING * moving, 0, -out)

    /* 躯干：走动时上身轻微反向扭一点，重心才不像一根杆子。
       站立时换成幅度更小的呼吸，配合下面的整体起伏 */
    const breath = Math.sin(this.time * 0.9)
    this.pose('Spine1_M', breath * 0.012 * (1 - moving), 0, -swing * 0.04 * moving)

    // 身体上下弹：每半步一次，落地那下最重
    this.body.position.y =
      Math.abs(Math.sin(this.phase)) * 0.03 * moving + breath * 0.004 * (1 - moving)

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
