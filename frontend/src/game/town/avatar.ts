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
 * 所以走路是代码摆出来的。
 *
 * 走路为什么不是「大腿摆正弦」：
 * 上一版就是那样，结果脚在地上倒着滑 —— 腿迈 0.4m、人往前走 1.37m（当时
 * 速度 2.7m/s），脚在地上搓了将近一米，看着像踩在冰面上。
 * 现在换成**脚掌钉地 + 两骨 IK**：
 *   - 相位跟**走过的距离**走，不跟时间走（脚才可能真的不动）；
 *   - 支撑相里脚的世界坐标写死，身体从它上方碾过去，这就是「摩擦」；
 *   - 摆动相把脚从上一个落点抬起来、挪到下一个落点，落地那一刻再钉住；
 *   - 髋/膝的旋转每一帧由 IK 算出来，所以腿的朝向永远对着脚，不会穿地。
 * 换算关系：一步的距离 = STRIDE，步频 = 速度 / STRIDE，钉地时长 = DUTY×STRIDE/速度。
 *
 * 尺寸：模型原始 112 单位高，按 1.18m 归一化。这不是随手定的 ——
 * 原来的眼高 1.25m 就是按「小孩站在门口、门显得高大」这个绘本比例
 * 调出来的（见 player.ts 里 eyeHeight 的注释），角色必须延续同一套比例，
 * 不然切成第三人称的一瞬间，整个世界会显得矮一截。
 * 也是这 1.18m 决定了速度上限：髋到踝只有 0.325m，见 player.ts 的 WALK_SPEED。
 *
 * 影子为什么不投真阴影：
 * 镇的阴影贴图是冻结的（静态院子只画一次，995 → 511 draw call）。
 * 角色一直在走，让它进阴影通道就得每帧重画整张 2048² 贴图，
 * 把之前省下的全吐回去。所以脚下贴一张软圆片（blob shadow）——
 * 治愈风的斜俯视角下，几乎看不出它是假的，代价是零。
 */
import * as THREE from 'three'
import { characterModel } from './characters'
import { characterGait } from './characterGait'
import urlGirl from '@/assets/avatar/girl.glb?url'
import { makeLoader, readGltf } from './glb-kit'
import { RUN_SPEED, WALK_SPEED } from './player'

/**
 * 步幅不是调出来的，是这条腿逼出来的 —— 下面这几个数全都是同一套几何推出来的。
 *
 * 量出来的骨架：髋在 0.389m、踝在 0.078m（垂直差 0.311m），
 * 髋→膝 0.171m + 膝→踝 0.154m = 0.325m 的骨长。
 * 也就是说**站着的时候腿已经伸直了**（0.323 对 0.325），脚只要再往前挪一点，
 * 这条腿就够不着地面 —— 上一版脚在地上倒滑、又被拽得离地，根因都在这。
 *
 * 唯一能腾出来的空间是「往下蹲一点」：髋每降 1cm，脚就能多挪出去约 5cm
 * （因为够得着的范围是个球面，垂直方向省下来的长度全给水平方向）。
 * 取蹲 4.5cm，脚就能以髋为心、前后各挪约 0.17m —— 见下面的 measureReach。
 *
 * 于是支撑相（脚钉在地上不动）身体正好走过 2×0.17 = 0.34m，而支撑相占一个
 * **步周期**的 duty，一个周期是两步 —— 所以：
 *
 *     一步 = stepReach / duty        步频 = 速度 / 一步
 *
 * 走路 duty 0.55 → 一步 0.32m、1.15m/s 时步频 3.6 步/秒。
 * 这个步频比真人快，但这副身子只有 0.325m 的腿（占身高 28%，真人是一半），
 * 想让脚一点不滑，就只能靠步频换。速度再往上就会落到「跑」那一档：duty 收到
 * 0.31，出现 37% 的腾空，步频 4.2 —— 那是几何允许的唯一解，不是参数没调好。
 */
const CROUCH = 0.045
/** 起伏幅度：单脚支撑最高、双脚着地最低。比蹲浅，腿才不会一会儿伸直一会儿弯 */
const BOB = 0.019

/** 支撑相占比（占一个步周期）。走路 0.55（双脚同着地 10%），跑 0.4 */
const DUTY_WALK = 0.55
const DUTY_RUN = 0.4

/**
 * 步频上限（步/秒）。防止速度被调高时靠「腿抽筋」来维持锁脚 ——
 * 到了这个上限，支撑比会自动变短（腾空变长），而不是让脚滑
 */
const MAX_CADENCE = 4.2

/** 摆动相抬脚高度（米）。走路 7.5cm 刚好不拖地，跑起来抬到 11cm 才不拌脚 */
const LIFT_WALK = 0.051
const LIFT_RUN = 0.11

/** 落脚冲击：每踩一下身体往下沉这么多，22/s 衰减掉，就是那声「顿」 */
const IMPACT = 0.004

const ARM_SWING = 0.44

/**
 * 站立时手臂离身体的角度（弧度，约 12°）。
 *
 * 这个数不是随手挑的：再小，手就缩进那条宽松工装裤里看不见了（量过，8° 时
 * 腕子在 ±0.103m，裤腰已经有 0.11m 宽）；再大，正面看就是「叉着胳膊」走路。
 * 手臂的实际角度由 squareShoulders 按这个目标值摆，不吃绑定姿态那套歪的。
 */
const ARM_SPLAY = 0.21

/** 扬尘槽位数。一次落脚放 2 片，走路 3.4 步/秒，6 步的就够循环了 */
const PUFF_N = 12

/**
 * 扬尘：一张 32px 的径向渐变贴图，12 片一起走一个 InstancedMesh（1 个 draw call）。
 *
 * 用叠加混合 —— 每片的浓度直接写进 instanceColor，颜色变暗就是消失，
 * 这样不用给每片单独开材质（透明物体没法共享带 opacity 的材质）。
 */
function puffTexture(): THREE.Texture {
  const size = 32
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('无法创建 2D 画布')
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, 'rgba(255,255,255,0.85)')
  g.addColorStop(0.5, 'rgba(255,255,255,0.34)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  return new THREE.CanvasTexture(c)
}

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

/** 一条腿的静态数据：骨、骨长、静止时脚落在哪 */
interface LegData {
  /** -1 左、+1 右。只用来算摆动相错开半个周期 */
  side: number
  hip: THREE.Bone
  knee: THREE.Bone
  ankle: THREE.Bone
  /** 髋→膝、膝→踝 的长度（米），IK 用 */
  l1: number
  l2: number
  /** 静止姿态下踝关节的横向 / 前后（角色局部坐标）与离地高度 */
  footX: number
  footZ: number
  ankleY: number
  /** 髋关节的局部坐标。脚的前后摆幅要以**髋**为心，不是以静止时的脚为心 */
  hipX: number
  hipY: number
  hipZ: number
  /** 静止时踝关节的世界朝向，用来把脚掌端平 */
  restQuat: THREE.Quaternion
  /** 三根骨的绑定姿态四元数，每帧先复位再让 IK 覆盖 */
  hipRest: THREE.Quaternion
  kneeRest: THREE.Quaternion
  ankleRest: THREE.Quaternion
  /** 上一帧这条腿的相位，用来越过「刚落地」这个瞬间 */
  prevP: number
  /** 这条腿当前钉在世界上的落点 —— 支撑相就是它，所以脚不会滑 */
  readonly anchor: THREE.Vector3
  /** 摆动相起点的**身体坐标**。抬起那一刻记一次，用来吃掉整帧量化带来的那一下跳 */
  swingZ: number
}

interface Puff {
  x: number
  y: number
  z: number
  vx: number
  vz: number
  size: number
  /** 剩余寿命（秒），<= 0 就是空槽 */
  life: number
  max: number
  spin: number
}

const UP = new THREE.Vector3(0, 1, 0)

export class Avatar {
  /** 根节点。position 是**脚底**（y = 地面），rotation.y = 朝向 */
  readonly group = new THREE.Group()
  /**
   * 扬尘特效的容器。挂在场景根上，**不是** group 的子节点 ——
   * 尘要留在它被踩出来的地方，挂在角色身下就会跟着人一起走。
   */
  readonly fx = new THREE.Group()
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
  /** 两条腿的 IK 数据，量好之前是空的 */
  private legs: LegData[] | null = null
  /** 脚能从髋底下挪出去多远，见 measureReach */
  private stepReach = 0.13

  /* 上半身的「摆正」修正，全部由 squareShoulders 在绑定姿态下量一次算好，
     之后每帧左乘上去。装不上的骨骼留恒等（默认构造就是恒等，乘了等于没乘） */
  private readonly chestFix = new THREE.Quaternion()
  private readonly neckFix = new THREE.Quaternion()
  /** 左右各一份，键是 L / R */
  private readonly armFix = new Map<string, THREE.Quaternion>()
  private readonly armAxes = new Map<string, THREE.Vector3>()

  /** 累计走了多少步（连续量）。推进速度 = 距离 / 步幅，不是时间 */
  private stepPhase = 0
  /** 步态权重 0~1：起步/停下时把脚收回到身体正下方，避免原地定格在半步上 */
  private gaitW = 0
  /** 落脚冲击的残留量，每踩一下就置 1 再衰减 */

  /** 呼吸用的真时间，站着不动也走 */
  private time = 0
  /** 当前淡出系数 0~1 */
  private fade = 1
  /** 模式层面藏起来（第一人称） */
  private hidden = false
  /** 角色朝向的前向量，每帧由 group.rotation.y 算一次 */
  private readonly forward = new THREE.Vector3(0, 0, -1)

  private readonly puffs: THREE.InstancedMesh
  private readonly puffData: Puff[] = []
  /** 扬尘用的确定性随机，不用 Math.random —— 截图比对要能复现 */
  private rndSeed = 0x2f6e2b1

  /* 每帧要用的临时量，全部预分配：这个 update 一秒跑 60 次 */
  private readonly tAxis = new THREE.Vector3()
  private readonly tPole = new THREE.Vector3()
  private readonly tKneeT = new THREE.Vector3()
  private readonly tCur = new THREE.Vector3()
  private readonly tWant = new THREE.Vector3()
  private readonly tHip = new THREE.Vector3()
  private readonly tKneeP = new THREE.Vector3()
  private readonly tTarget = new THREE.Vector3()
  private readonly tLand = new THREE.Vector3()
  private readonly tRestFoot = new THREE.Vector3()
  private readonly tQ1 = new THREE.Quaternion()
  private readonly tQ2 = new THREE.Quaternion()
  private readonly tQ3 = new THREE.Quaternion()
  private readonly tMat = new THREE.Matrix4()
  private readonly tColor = new THREE.Color()
  private readonly tScale = new THREE.Vector3()
  private readonly tPuffPos = new THREE.Vector3()

  private gait?: ReturnType<typeof characterGait>
  private readonly hipOffset = new THREE.Vector3(0, .32, 0)

  constructor(look?: import('./characters').Look) {
    this.group.name = 'avatar'
    this.group.add(this.body)
    this.fx.name = 'avatar-fx'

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

    /* 扬尘池：几何已经躺平（绕 X 转 -90°），实例只需要平移 + 绕 Y 转。
       混合用正常而不是加法 —— 加法叠在浅色石板上是一块亮斑（像脚底打了个灯），
       土应该是把地面「染脏」。每片要独立的浓度，而透明材质没法共享带 opacity 的
       材质，所以生死浓度写进 instanceColor.r，再用下面这个补丁把它接到 alpha 上 */
    const puffGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    const puffMat = new THREE.MeshBasicMaterial({
      map: puffTexture(),
      color: 0xf0e6d2,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    puffMat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n\tdiffuseColor.a *= vColor.r;',
      )
    }
    this.puffs = new THREE.InstancedMesh(puffGeo, puffMat, PUFF_N)
    this.puffs.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.puffs.frustumCulled = false
    this.puffs.visible = false
    for (let i = 0; i < PUFF_N; i++) {
      this.puffData.push({ x: 0, y: 0, z: 0, vx: 0, vz: 0, size: 0.2, life: 0, max: 1, spin: 0 })
      this.puffs.setColorAt(i, this.tColor.setScalar(0))
    }
    this.fx.add(this.puffs)

    this.ready = this.build(look).catch((err) => {
      // 角色是装饰性的：读失败就退回「只有一团影子」，不该让整局游戏挂掉
      console.warn('[avatar] 模型装载失败', err)
    })
  }

  private async build(look?: import('./characters').Look): Promise<void> {
    const root = look ? await characterModel(look).catch(err => {
      console.warn('人物加载失败，使用原角色', err)
      return null
    }) : null
    this.attach(root ?? (await readGltf(makeLoader(), urlGirl)).scene)
  }

  private attach(root: THREE.Group) {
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
    const hip = this.bones.get('Pelvis')
    if (hip) this.hipOffset.copy(hip.position).multiply(root.scale)
    if (this.bones.has('ThighL')) {
      this.gait = characterGait(root)
      this.stepReach = this.gait.reach
    } else if (this.bones.size) this.measureLegs()
  }

  /**
   * 量一次腿：骨长、静止时脚落在哪、踝关节静止朝向。
   *
   * 量的时候必须把角色摆回「原点 + 朝向 0」，否则量到的是当前摆位下的世界坐标。
   * 量完立刻还原，中间没有别的代码会看到这个临时状态（都在同一个同步块里）。
   */
  private measureLegs(): void {
    const keepPos = this.group.position.clone()
    const keepYaw = this.group.rotation.y
    const keepBob = this.body.position.y
    this.group.position.set(0, 0, 0)
    this.group.rotation.y = 0
    this.body.position.y = 0
    this.body.rotation.x = 0
    this.group.updateMatrixWorld(true)

    const pick = (side: number): LegData | null => {
      const name = side < 0 ? 'L' : 'R'
      const hip = this.bones.get(`Hip_${name}`)
      const knee = this.bones.get(`Knee_${name}`)
      const ankle = this.bones.get(`Ankle_${name}`)
      if (!hip || !knee || !ankle) return null
      const hp = hip.getWorldPosition(new THREE.Vector3())
      const kp = knee.getWorldPosition(new THREE.Vector3())
      const ap = ankle.getWorldPosition(new THREE.Vector3())
      return {
        side,
        hip,
        knee,
        ankle,
        l1: hp.distanceTo(kp),
        l2: kp.distanceTo(ap),
        footX: ap.x,
        footZ: ap.z,
        ankleY: ap.y,
        hipX: hp.x,
        hipY: hp.y,
        hipZ: hp.z,
        restQuat: ankle.getWorldQuaternion(new THREE.Quaternion()),
        hipRest: hip.quaternion.clone(),
        kneeRest: knee.quaternion.clone(),
        ankleRest: ankle.quaternion.clone(),
        // 初始给 1，让第一次迈步就算「刚落地」，落点才有个正常的起点
        prevP: 1,
        anchor: new THREE.Vector3(),
        swingZ: ap.z,
      }
    }
    const legs = [pick(-1), pick(1)].filter((l): l is LegData => l !== null)
    this.legs = legs.length === 2 ? legs : null
    if (legs.length === 2) this.squareHips(legs)
    this.stepReach = legs.length === 2 ? this.measureReach(legs[0]!) : 0.13
    // 和腿一样，趁「原点 + 朝向 0 + 纯绑定姿态」这个唯一的好时机量上半身
    this.squareShoulders()

    this.group.position.copy(keepPos)
    this.group.rotation.y = keepYaw
    this.body.position.y = keepBob
    this.group.updateMatrixWorld(true)
  }

  /**
   * 把两条腿摆正 —— 角色「胯是正的」只有这一个来源。
   *
   * 这份模型是手工摆出来的绑定姿态，两条腿**本来就不对称**：量出来左踝在
   * 髋外侧 6.4cm、右踝内收到几乎踩在中线上（离中线只剩 2.1cm），膝盖也跟着
   * 一外一内。于是髋连线明明是平的，从正面看整个人却是扭的；走起来两条腿
   * 各按各的偏心基准摆，摆动相再把偏的那侧放大一遍，就是「走路都是歪的」。
   *
   * 所以不继承模型那套站姿，从**髋**重新给：两脚落到髋正下方 ± stance、
   * 前后齐平、等高。0.9 是让脚略窄于髋 —— 真人站着都这样，正好齐宽会像立正。
   * 改的是 LegData（IK 的目标），不动绑定姿态：骨骼旋转由 IK 每帧覆盖，
   * 蒙皮自然跟着腿走，模型文件本身一个字节没改。
   */
  private squareHips(legs: LegData[]): void {
    const a = legs[0]!
    const b = legs[1]!
    const midX = (a.hipX + b.hipX) / 2
    const halfHip = Math.abs(a.hipX - b.hipX) / 2
    const stance = halfHip * 1.1
    const hipZ = (a.hipZ + b.hipZ) / 2
    const footZ = (a.footZ + b.footZ) / 2
    const ankleY = (a.ankleY + b.ankleY) / 2
    for (const leg of legs) {
      leg.hipX = midX + leg.side * halfHip
      leg.hipZ = hipZ
      leg.footX = midX + leg.side * stance
      leg.footZ = footZ
      leg.ankleY = ankleY
    }
  }

  /**
   * 脚从髋正下方能挪出去多远（米）—— 步幅的上限就是它。
   *
   * 够得着的范围是以髋为心、半径 = 骨长的球面。垂直方向省下来的（蹲的 4.5cm）
   * 全都能换成水平方向，所以这里是一个勾股：水平余量 = √(骨长² − 竖直² − 横向²)。
   * 横向那项是角色本身的站距（踝比髋外侧 6cm），挪不掉。
   *
   * 最后乘 0.95 留一条缝：正好顶到极限时 IK 会夹紧，脚会有一两毫米的发抖。
   */
  private measureReach(leg: LegData): number {
    const reach = leg.l1 + leg.l2 - 0.002
    const vert = leg.hipY - leg.ankleY - CROUCH
    const lat = Math.abs(leg.footX - leg.hipX)
    return Math.sqrt(Math.max(0.01, reach * reach - vert * vert - lat * lat)) * 0.95
  }

  /**
   * 把肩线摆平 —— 「肩膀是正的」只有这一个来源，和 squareHips 是同一套思路。
   *
   * 这份模型的绑定姿态是手工摆出来的：量下来左肩比右肩高 2.5cm，整条肩线还有
   * 3.9° 的偏转，正面看就是「歪着站」。不动绑定姿态（模型文件一个字节不改），
   * 改成在胸骨上叠一个修正旋转，分三步：
   *
   *  1. Chest_M 转到肩线正好躺在 X 轴上 —— 高低和偏转一起消掉；
   *  2. Neck_M 反向转回来。不这么做的话，胸一转，7cm 之外的脖子被一起带走，
   *     头会横移将近 3cm：肩正了、头歪了，比原来更难看。反向之后头颈的世界
   *     朝向和原来一模一样（实测头部方位角 -88.21° → -88.21°，零变化）；
   *  3. 手臂：胸一转，两条胳膊跟着转，左右张开角从 21°/18° 变成 13°/26°，
   *     正面看一宽一窄。所以不继承各自的角度，两边都按 ARM_SPLAY 重给，
   *     前后分量取两者的平均，免得一只手前一只手后。
   *
   * 三个修正都是**常量**，量一次就够，之后每帧左乘到骨骼上（见 applyFix）。
   * 找不到骨骼就留恒等 —— 最多退回「原来那个歪样子」，不该整只角色不动。
   */
  private squareShoulders(): void {
    const shL = this.bones.get('Shoulder_L')
    const shR = this.bones.get('Shoulder_R')
    const chest = this.bones.get('Chest_M')
    const neck = this.bones.get('Neck_M')
    const wrL = this.bones.get('Wrist_L')
    const wrR = this.bones.get('Wrist_R')
    if (!shL || !shR || !chest || !neck || !wrL || !wrR) return

    const line = new THREE.Vector3()
      .subVectors(shL.getWorldPosition(new THREE.Vector3()), shR.getWorldPosition(new THREE.Vector3()))
      .normalize()
    const target = new THREE.Vector3(line.x < 0 ? -1 : 1, 0, 0)
    const fix = new THREE.Quaternion().setFromUnitVectors(line, target)

    // 量之前先把要动的四根骨存下来，量完一根不少地还原
    const keep = new Map<THREE.Bone, THREE.Quaternion>()
    for (const b of [chest, neck, shL, shR]) keep.set(b, b.quaternion.clone())

    this.toLocal(chest, fix, this.chestFix)
    this.toLocal(neck, fix.clone().invert(), this.neckFix)
    this.applyFix('Chest_M', this.chestFix)
    this.applyFix('Neck_M', this.neckFix)
    this.group.updateMatrixWorld(true)

    const want = new THREE.Vector3()
    const d = new Map<string, THREE.Vector3>()
    let dz = 0
    const sides: Array<['L' | 'R', THREE.Bone, THREE.Bone]> = [
      ['L', shL, wrL],
      ['R', shR, wrR],
    ]
    for (const [side, sh, wr] of sides) {
      const v = new THREE.Vector3()
        .subVectors(wr.getWorldPosition(new THREE.Vector3()), sh.getWorldPosition(new THREE.Vector3()))
        .normalize()
      d.set(side, v)
      dz += v.z
    }
    dz /= 2
    for (const [side, sh] of sides) {
      want.set(side === 'L' ? -Math.sin(ARM_SPLAY) : Math.sin(ARM_SPLAY), -Math.cos(ARM_SPLAY), dz).normalize()
      const local = new THREE.Quaternion()
      this.toLocal(sh, new THREE.Quaternion().setFromUnitVectors(d.get(side)!, want), local)
      this.armFix.set(side, local)
      // 用摆正后的肩膀父空间记录身体横轴，避免沿绑定骨的长轴拧手臂。
      const parent = sh.parent?.getWorldQuaternion(new THREE.Quaternion()) ?? new THREE.Quaternion()
      this.armAxes.set(side, new THREE.Vector3(1, 0, 0).applyQuaternion(parent.invert()))
    }

    for (const [b, q] of keep) b.quaternion.copy(q)
    this.group.updateMatrixWorld(true)
  }

  /**
   * 世界空间的一个旋转 → 骨骼父空间的左乘量。
   *
   * 直接改 bone.quaternion（左乘）等于在世界里转了那个角，不用关心模型那套
   * Maya 局部轴（每根骨都不一样，见文件头）。前提是父骨的世界朝向和量的时候
   * 一致 —— 这里量的是绑定姿态，只有角色朝向 group.rotation.y 会变，而朝向是
   * 整体绕 Y 转，转进去正好跟着人一起走，不会失效。
   */
  private toLocal(bone: THREE.Bone, world: THREE.Quaternion, out: THREE.Quaternion): void {
    const qp = bone.parent
      ? bone.parent.getWorldQuaternion(new THREE.Quaternion())
      : new THREE.Quaternion()
    out.copy(qp).invert().multiply(world).multiply(qp)
  }

  /** 把量好的修正左乘到骨骼当前姿态上；没有这根骨 / 没有修正就静默跳过 */
  private applyFix(name: string, fix?: THREE.Quaternion): void {
    const bone = this.bones.get(name)
    if (bone && fix) bone.quaternion.premultiply(fix)
  }

  /**
   * 在某根骨骼的绑定姿态上叠加一个欧拉增量。
   *
   * 找不到就静默跳过 —— 骨骼名是外部资产的约定，哪天换个模型也只丢一个关节，
   * 不该整只角色不动。
   *
   * 只用于**上半身**：腿由 IK 直接写四元数，不走这条路（见 solveLeg）。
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
   * @param dt    秒（调用方已 clamp 在 0.05 以内）
   * @param speed 水平速度（m/s）。不给 speed01 是为了让步幅能反算步频 ——
   *              相位只跟走过的距离走，脚才可能真的钉在地上
   */
  update(dt: number, speed: number): void {
    this.time += dt
    const yaw = this.group.rotation.y
    this.forward.set(-Math.sin(yaw), 0, -Math.cos(yaw))

    /* 速度 → 支撑比 / 步幅 / 抬脚高度。
       一步 = stepReach / 支撑比：支撑相里身体正好把「脚能挪出去的那段」走完，
       所以脚钉住的整段时间里都还在腿够得着的范围内。这就是零滑步的来源。
       推导见文件头常量那一段。*/
    const run = Math.min(1, Math.max(0, (speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED)))
    const dutyBase = DUTY_WALK + (DUTY_RUN - DUTY_WALK) * run
    /* 步频上限兜底：速度再高就靠缩短支撑相（腾空变长）来消化，
       而不是让腿越摆越快、最后靠拖脚凑数 */
    const dutyCap = speed > 0.05 ? (MAX_CADENCE * this.stepReach) / speed : 1
    const duty = Math.max(0.08, Math.min(this.gait ? .5 : dutyBase, dutyBase, dutyCap))
    const stride = this.stepReach / duty
    const lift = LIFT_WALK + (LIFT_RUN - LIFT_WALK) * run

    /* 相位按**距离**推进。速度为零时纹丝不动，加速时自动变快 ——
       这一条是「脚不打滑」的全部秘密：钉地时长 = duty×stride/速度，
       永远和身体实际走过的距离对齐，不会因为加减速错位 */
    // 停稳后从单脚承重中点起步，而不是沿用上次停止时留在世界里的旧脚印。
    if (this.gaitW < 0.001 && speed > 0 && this.legs) {
      this.stepPhase = (Math.floor(this.stepPhase) % 2) + duty
      for (const leg of this.legs) {
        this.landPoint(leg, leg.footZ, leg.anchor)
        leg.swingZ = leg.footZ
        leg.prevP = (this.stepPhase * .5 + (leg.side < 0 ? 0 : .5)) % 1
      }
    }
    const lastStep = Math.floor(this.stepPhase)
    this.stepPhase += (speed * dt) / stride
    const pL = (this.stepPhase * 0.5) % 1
    const pR = (pL + 0.5) % 1

    /* 步态权重：速度一慢就把脚往身体正下方收。不用一刀切，
       否则松手那一下人还悬在半步上，看着像被冻住 */
    const wTarget = Math.min(1, speed / (WALK_SPEED * 0.5))
    this.gaitW += (wTarget - this.gaitW) * (1 - Math.exp(-16 * dt))
    const w = this.gaitW


    /* 身体起伏：单脚支撑最高、双支撑最低。pL=0 是左脚刚落地，
       所以用 cos(4π·pL) —— 一个步周期起伏两次。
       整体再压 CROUCH：站着时腿是伸直的，不蹲一点脚就没法前后挪（见文件头） */
    const cycle = pL * Math.PI * 2
    if (this.gait) {
      this.gait.pose(pL, duty, w, run, Math.sin(this.time * 1.9))
      this.body.position.x = -Math.sin(cycle) * .009 * w
      if (lastStep !== Math.floor(this.stepPhase) && w > .55) {
        const ankle = this.bones.get(pL < .5 ? 'FootL' : 'FootR')!
        this.footPlant(ankle.getWorldPosition(this.tPuffPos))
      }
      this.updateEffects(dt)
      return
    }
    const compression = .5 + .5 * Math.cos(2 * cycle - .32)
    const bob = -CROUCH + (BOB + .012 * run) * (1 - compression)
    const breath = Math.sin(this.time * 0.9)
    this.body.position.y = (bob - IMPACT * compression ** 3) * w + breath * 0.004 * (1 - w)
    // 重心略向支撑脚移动，脚底世界锚点不跟着躯干移动。
    this.body.position.x = -Math.sin(cycle - .12) * .008 * (1 - .55 * run) * w
    // 跑起来上身微微前倾。转过 body 而不是 Spine1_M —— 骨骼局部轴是 Maya 那套，
    // 这里要的是「整个人往前压一点」，用世界轴最稳
    this.body.rotation.x = run * 0.05 * w

    /* 手臂：与同侧腿反相。横向只留走路时那一点点让位（防手蹭到宽松的裤腰），
       站立时的张开角已经写进 ARM_SPLAY，由 squareShoulders 的修正给出 */
    const legSig = Math.cos(cycle)
    const swing = Math.cos(cycle - .19 + .39 * run) * (ARM_SWING + run * .15) * w
    const out = (.018 + run * .012) * w
    this.pose('Shoulder_L', 0, 0, out)
    this.pose('Shoulder_R', 0, 0, -out)
    this.applyFix('Shoulder_L', this.armFix.get('L'))
    this.applyFix('Shoulder_R', this.armFix.get('R'))
    const left = this.armAxes.get('L')
    const right = this.armAxes.get('R')
    if (left) this.applyFix('Shoulder_L', this.tQ1.setFromAxisAngle(left, -swing))
    if (right) this.applyFix('Shoulder_R', this.tQ1.setFromAxisAngle(right, swing))
    /* 躯干：走动时上身轻微反向扭，站立时换成呼吸。
       跑的幅度大一点，不然前倾之后看着像块木板 */
    this.pose('Spine1_M', breath * 0.012 * (1 - w), 0, -legSig * (0.04 + 0.04 * run) * w)

    /* 肩线摆平 + 头颈保原样（见 squareShoulders）。乘在躯干扭动之后：
       扭的是 Spine1_M，胸/颈这两道修正是常量，两者互不覆盖。
       注意先 pose(0,0,0) 把这两根骨写回绑定姿态 —— 修正本身是「左乘」，
       不先复位的话会一帧叠一帧，转上几秒钟人就成了麻花 */
    this.pose('Chest_M', 0, 0, 0)
    this.pose('Neck_M', 0, 0, 0)
    this.applyFix('Chest_M', this.chestFix)
    this.applyFix('Neck_M', this.neckFix)

    /* 腿：先复位再让 IK 覆盖。复位是必须的 —— IK 每帧从绑定姿态
       重新算起，不然误差会一帧帧累积，腿会自己慢慢转歪 */
    if (this.legs) {
      this.resetLegs()
      // 髋关节的世界坐标依赖 body 的位移和朝向，先刷一遍矩阵再读
      this.group.updateMatrixWorld(true)
      /* w = 0 也要走这一遍：站立时目标就是「摆正后的站姿」（stepLeg 里
         w<1 那一段会把脚收到 tRestFoot）。不跑的话，人一停下来就退回模型
         那个歪着的绑定姿态 —— 站着和走着是两套胯。 */
      for (const leg of this.legs) {
        this.stepLeg(leg, leg.side < 0 ? pL : pR, duty, lift, w)
      }
    }

    this.updateEffects(dt)
  }

  /** 每帧接在步态复位后。以髋而非鞋底为轴，坐稳后不再横移。 */
  setSleepPose(t: number, facing: number, pose: ReturnType<typeof import('./sleep').sleepPose>): void {
    const ease = (start:number,end:number) => THREE.MathUtils.smoothstep(t,start,end)
    const sit = ease(.18,.93), move = ease(.12,.95), lie = ease(1.1,2.2)
    const turn = pose.yaw - facing
    const yaw = facing + Math.atan2(Math.sin(turn),Math.cos(turn)) * ease(0,.78)
    const pitch = Math.PI / 2 * lie
    const hip = this.hipOffset, anchor = this.tAxis.copy(hip).applyAxisAngle(UP,facing).add(this.group.position)
    const end = this.forward.copy(hip).applyQuaternion(pose.rotation).add(pose.feet)
    // 床比短腿角色的髋高：先撑起身体，越过床沿后再落座。睡垫则直接下蹲。
    const rise = Math.max(0,end.y-anchor.y)
    anchor.lerp(end,move)
    anchor.y += rise*(ease(.05,.61)-move) + .08*Math.sin(Math.PI*move) - .065*sit*(1-lie)
    this.group.rotation.set(pitch,yaw,0,'YXZ')
    this.group.position.copy(anchor).sub(this.forward.copy(hip).applyQuaternion(this.group.quaternion))

    const brace = sit*(1-lie), curl = Math.sin(Math.PI*lie)
    const torso = this.bones.get('Torso'), head = this.bones.get('Head')
    if (torso) torso.rotation.x -= .12*brace + .09*curl
    if (head) head.rotation.x += .06*brace - .21*curl - .045*lie
    for (const side of ['L','R'] as const) {
      const thigh = this.bones.get(`Thigh${side}`), knee = this.bones.get(`Knee${side}`)
      const foot = this.bones.get(`Foot${side}`), arm = this.bones.get(`Arm${side}`)
      const elbow = this.bones.get(`Elbow${side}`)
      const lift = ease(.55,side==='L'?1.45:1.6)
      const stretch = ease(1.18,side==='L'?2.04:2.17)
      // 大腿保持朝床尾，骨盆后转多少就抵消多少；两脚先后落下。
      if (thigh) thigh.rotation.x += 1.52*sit + .48*(lift-stretch) - pitch + .15*stretch
      if (knee) knee.rotation.x -= 1.25*sit - .43*lift - .64*stretch
      if (foot) foot.rotation.x += .12*brace - .09*lie
      if (arm) arm.rotation.x += -.42*brace + .18*lie + .19*curl
      if (elbow) elbow.rotation.x += .23*brace + .38*lie
    }
  }

  private updateEffects(dt: number): void {
    this.updatePuffs(dt)

    // 影子贴着脚底：group.y 已经是地面标高（室内地板会抬 5cm），
    // 所以这里只用固定的 1.5cm 抬起来防闪面
    this.shadow.position.y = 0.015
    ;(this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.38 * this.fade
    const shown = !this.hidden && this.fade > 0.02
    this.shadow.visible = shown
    this.fx.visible = shown
  }

  /** 把腿复位到绑定姿态（IK 前必须做，见 update 里的注释） */
  private resetLegs(): void {
    if (!this.legs) return
    for (const leg of this.legs) {
      leg.hip.quaternion.copy(leg.hipRest)
      leg.knee.quaternion.copy(leg.kneeRest)
      leg.ankle.quaternion.copy(leg.ankleRest)
    }
  }

  /**
   * 一条腿走一步：算脚该在哪，然后交给 IK。
   *
   * 支撑相（p < duty）：脚的目标就是落地那一刻记下的世界坐标，**一个字节都不动**。
   * 身体往前走了多少，脚相对身体就后退多少 —— 这就是「鞋底蹭着地」的观感来源。
   *
   * 摆动相：从那个落点抬起来，挪到「身体前方」那个位置。落点的目标是
   * 每帧重算的（因为它随身体一起前移），真正定住的时刻是相位绕回来那一刻。
   */
  private stepLeg(leg: LegData, p: number, duty: number, lift: number, w: number): void {
    /* 落点：以髋为心往前挪满 stepReach。支撑相结束时它正好落到髋后同样远，
       一前一后对称 —— 不这么摆的话，脚会有一头超出腿够得着的范围 */
    this.landPoint(leg, leg.hipZ - this.stepReach, this.tLand)

    /* 抬起那一刻：把锚点换算回身体坐标，作为摆动起点。
       landPoint 的正变换是「局部 → 世界」，这里要反过来求局部的 z */
    if (leg.prevP < duty && p >= duty) {
      const gp = this.group.position
      const yaw = this.group.rotation.y
      leg.swingZ =
        (leg.anchor.x - gp.x) * Math.sin(yaw) + (leg.anchor.z - gp.z) * Math.cos(yaw)
    }

    if (p < duty) {
      if (leg.prevP >= duty) {
        // 刚落地：钉死。之后哪怕角色转弯、加减速，这只脚也不会挪
        leg.anchor.copy(this.tLand)
        this.footPlant(this.tLand)
      }
      this.tTarget.copy(leg.anchor)
    } else {
      const t = (p - duty) / (1 - duty)
      // smoothstep：抬脚和落脚两端都是缓的，中间快
      const e = t * t * (3 - 2 * t)
      /* 摆动相在**身体坐标**里插值：从髋后 stepReach 摆到髋前 stepReach。
         不能在两个世界坐标之间拉直线 —— 跑起来一个摆动相身体要走 0.7m，
         世界直线的中点会落到髋后 0.35m，腿够不着，IK 只能把脚往上提，
         脚就飞到 35cm 高（这版之前就是这么错的）。身体坐标里它永远在可及范围内。*/
      /* 起点不用理论的 +stepReach，用抬起那一帧锚点的真实位置：
         相位是按帧量化的，支撑相实际走过的距离和 2×stepReach 差半帧，
         直接用理论值会在落脚/抬脚那一下跳 1~2cm */
      const z = leg.swingZ + (-this.stepReach - leg.swingZ) * e
      this.landPoint(leg, z, this.tLand)
      // 抛物线抬脚：两端贴地、中间最高
      const arc = Math.sin(Math.PI * t)
      this.tLand.y += lift * arc * arc * (1.22 - .44 * t)
      this.tTarget.copy(this.tLand)
    }
    leg.prevP = p

    /* 起步 / 停下：把目标往「脚在身体正下方」收。权重走到 1 时这一段完全不起作用 */
    if (w < 1) {
      this.landPoint(leg, leg.footZ, this.tRestFoot)
      this.tTarget.lerp(this.tRestFoot, 1 - w)
    }

    const swing = Math.max(0, (p - duty) / (1 - duty))
    const roll = -.24 * Math.sin(2 * Math.PI * swing) * Math.sin(Math.PI * swing) ** 2 * w
    this.solveLeg(leg, this.tTarget, roll)
  }

  /**
   * 角色局部坐标 → 世界坐标，只绕 Y 轴转，所以手写比建矩阵快。
   *
   * `localZ` 是踝关节在角色局部坐标里的前后位置（模型面朝 -Z，所以越往前 z 越小）。
   */
  private landPoint(leg: LegData, localZ: number, out: THREE.Vector3): void {
    const yaw = this.group.rotation.y
    const s = Math.sin(yaw)
    const c = Math.cos(yaw)
    const x = leg.footX
    const gp = this.group.position
    out.set(gp.x + x * c + localZ * s, gp.y + leg.ankleY, gp.z - x * s + localZ * c)
  }

  /**
   * 两骨 IK：给定髋的位置和脚的落点，解出髋、膝、踝三个旋转。
   *
   * 为什么不用角度公式直接写 .rotation：这套骨架的局部轴是 Maya 的 joint orient，
   * 大腿前后摆走局部 Z、肩膀走局部 X（之前实测算出来的），每根骨都不一样。
   * 所以这里只用**世界方向**：把「髋→膝」这个当前方向转到「髋→膝该去的方向」，
   * 差的那点旋转换到父空间再乘上去。跟轴怎么定完全无关，换个模型也不会崩。
   */
  private solveLeg(leg: LegData, target: THREE.Vector3, roll: number): void {
    const hip = leg.hip
    const knee = leg.knee
    const ankle = leg.ankle

    hip.getWorldPosition(this.tHip)
    knee.getWorldPosition(this.tKneeP)

    this.tAxis.subVectors(target, this.tHip)
    const raw = this.tAxis.length()
    if (raw < 1e-4) return
    this.tAxis.multiplyScalar(1 / raw)

    /* 够不着就按最远算：宁可脚离地一点点，也不要把骨头拉长 */
    const maxReach = leg.l1 + leg.l2 - 0.002
    const minReach = Math.abs(leg.l1 - leg.l2) + 0.002
    const d = Math.min(maxReach, Math.max(minReach, raw))

    /* 余弦定理：髋关节张开角。膝盖永远朝身体前方弯，极向量取「前」，
       再正交化到垂直于髋→脚这条线的平面上 */
    const cosA = (leg.l1 * leg.l1 + d * d - leg.l2 * leg.l2) / (2 * leg.l1 * d)
    const a = Math.acos(Math.min(1, Math.max(-1, cosA)))
    this.tPole.copy(this.forward).addScaledVector(this.tAxis, -this.forward.dot(this.tAxis))
    if (this.tPole.lengthSq() < 1e-6) this.tPole.set(0, 0, -1)
    this.tPole.normalize()
    this.tKneeT
      .copy(this.tHip)
      .addScaledVector(this.tAxis, leg.l1 * Math.cos(a))
      .addScaledVector(this.tPole, leg.l1 * Math.sin(a))

    // ① 髋：把「髋→膝」转到指向膝盖该去的地方
    this.tCur.subVectors(this.tKneeP, this.tHip).normalize()
    this.tWant.subVectors(this.tKneeT, this.tHip).normalize()
    this.aim(hip, this.tCur, this.tWant)

    // ② 膝：髋转过之后膝的位置变了，重新读一次，把「膝→踝」指向脚的目标
    knee.getWorldPosition(this.tKneeP)
    ankle.getWorldPosition(this.tCur)
    this.tCur.subVectors(this.tCur, this.tKneeP).normalize()
    this.tWant.subVectors(target, this.tKneeP).normalize()
    this.aim(knee, this.tCur, this.tWant)

    /* ③ 踝：不管腿怎么摆，脚掌都端平（朝向旋转 × 静止朝向）。
       不端平的话，抬脚时脚尖会一直往下指，落地像踩高跷 */
    // 仅腾空时绕角色横轴转脚，支撑相为零，落地恢复原鞋底角度。
    this.tAxis.set(1, 0, 0)
    this.tQ1.setFromAxisAngle(UP, this.group.rotation.y)
      .multiply(this.tQ3.setFromAxisAngle(this.tAxis, roll)).multiply(leg.restQuat)
    const parent = ankle.parent
    if (parent) {
      parent.getWorldQuaternion(this.tQ2)
      this.tQ3.copy(this.tQ2).invert().multiply(this.tQ1)
      ankle.quaternion.copy(this.tQ3)
      ankle.updateWorldMatrix(true, false)
    }
  }

  /**
   * 让某根骨「指向」一个方向：把当前的世界方向转到目标世界方向，
   * 再把这点旋转换到父空间乘上去。
   *
   * 之前写的 quaternion 是「父空间 * 自身」= 世界，所以
   * 世界要乘 q，就等于自身先左乘 (父⁻¹ · q · 父)。
   */
  private aim(bone: THREE.Bone, cur: THREE.Vector3, want: THREE.Vector3): void {
    const parent = bone.parent
    if (!parent) return
    this.tQ1.setFromUnitVectors(cur, want)
    parent.getWorldQuaternion(this.tQ2)
    this.tQ3.copy(this.tQ2).invert().multiply(this.tQ1).multiply(this.tQ2)
    bone.quaternion.premultiply(this.tQ3)
    // 骨链要连着算，后面的膝关节得看到髋转过之后的结果
    bone.updateWorldMatrix(true, false)
  }

  /** 确定性随机 0~1，只给扬尘用 */
  private rnd(): number {
    this.rndSeed = (this.rndSeed * 1664525 + 1013904223) >>> 0
    return this.rndSeed / 4294967296
  }

  /**
   * 落脚：扬一小团土 + 记一次冲击。
   *
   * 土是「摩擦」最便宜的视觉证据 —— 脚真的碾过地面才会带起东西。
   * 贴地、几乎不加亮度，只在脚边起个淡淡的半球，走过就散。
   */
  private footPlant(p: THREE.Vector3): void {
    for (let k = 0; k < 2; k++) {
      const slot = this.puffData.find((d) => d.life <= 0)
      if (!slot) return
      slot.x = p.x + (this.rnd() - 0.5) * 0.12
      // p.y 是踝关节高度，扬尘要贴地面，所以直接用脚下的地面标高
      slot.y = this.group.position.y + 0.02
      slot.z = p.z + (this.rnd() - 0.5) * 0.12
      const ang = this.rnd() * Math.PI * 2
      const sp = 0.16 + this.rnd() * 0.1
      slot.vx = Math.cos(ang) * sp
      slot.vz = Math.sin(ang) * sp
      slot.size = 0.095 + this.rnd() * 0.045
      slot.max = 0.34 + this.rnd() * 0.12
      slot.life = slot.max
      slot.spin = this.rnd() * Math.PI * 2
    }
  }

  /** 扬尘每帧推进：扩散 + 变淡 + 上浮一点点 */
  private updatePuffs(dt: number): void {
    let alive = false
    this.puffData.forEach((d, i) => {
      if (d.life > 0) {
        d.life -= dt
        d.x += d.vx * dt
        d.z += d.vz * dt
        // 出脚那股气很快就泄掉，扩散主要靠缩放
        d.vx *= 1 - Math.min(1, dt * 6)
        d.vz *= 1 - Math.min(1, dt * 6)
      }
      const t = d.life > 0 ? 1 - d.life / d.max : 1
      const scale = d.life > 0 ? d.size * (0.45 + t * 1.55) : 0
      /* 浓度：起手最浓、后面化掉。写进 instanceColor 的 r，着色器里当 alpha 用 */
      const fade = d.life > 0 ? Math.pow(Math.max(0, 1 - t), 1.5) * 0.5 : 0
      alive = alive || d.life > 0
      this.tQ1.setFromAxisAngle(UP, d.spin)
      this.tScale.set(scale, 1, scale)
      this.tMat.compose(this.tPuffPos.set(d.x, d.y + t * 0.05, d.z), this.tQ1, this.tScale)
      this.puffs.setMatrixAt(i, this.tMat)
      this.puffs.setColorAt(i, this.tColor.setScalar(fade))
    })
    this.puffs.visible = alive && !this.hidden && this.fade > 0.02
    this.puffs.instanceMatrix.needsUpdate = true
    if (this.puffs.instanceColor) this.puffs.instanceColor.needsUpdate = true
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
  hideSleepShadow() { this.shadow.visible = false }

  private nameTag?: THREE.Sprite
  setOnlineName(name: string) {
    const text = name.trim()
    if (this.nameTag?.name === text) return
    if (this.nameTag) {
      this.nameTag.removeFromParent()
      this.nameTag.material.map?.dispose()
      this.nameTag.material.dispose()
      this.nameTag = undefined
    }
    if (!text) return
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    const font = 'bold 36px "Microsoft YaHei", sans-serif'
    ctx.font = font
    let label = text
    while (label && ctx.measureText(label).width > 330) label = Array.from(label).slice(0,-1).join('')
    if (label !== text) label += '…'
    canvas.width = Math.ceil(ctx.measureText(label).width) + 60
    canvas.height = 72
    ctx.fillStyle = '#fff6dc'
    ctx.strokeStyle = '#377461'
    ctx.lineWidth = 5
    ctx.beginPath()
    ctx.roundRect(3,3,canvas.width-6,66,33)
    ctx.fill(); ctx.stroke()
    ctx.font = font
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillStyle = '#214e40'
    ctx.fillText(label,canvas.width/2,37)
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({map, sizeAttenuation:false, depthWrite:false, toneMapped:false}))
    this.nameTag = tag
    tag.name = text
    tag.scale.set(.035 * canvas.width / canvas.height,.035,1)
    tag.center.set(.5,0)
    this.ready.then(()=>{
      if(this.nameTag !== tag)return
      this.body.updateWorldMatrix(true,true)
      const top = new THREE.Box3().setFromObject(this.body,true).max.y
      tag.position.y = (Number.isFinite(top) ? top - this.group.getWorldPosition(new THREE.Vector3()).y : 1.2) + .1
      this.group.add(tag)
    })
  }

  setHidden(on: boolean): void {
    if (this.hidden === on) return
    this.hidden = on
    this.group.visible = !on && this.fade > 0.02
  }
}
