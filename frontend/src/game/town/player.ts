/**
 * 玩家控制器：WASD + 鼠标视角 + 简易碰撞，第三人称与第一人称共用一套物理
 *
 * 这个类是纯逻辑，不碰 DOM、也不碰场景 —— 位置和朝向在这里算好，
 * 由 TownGame 每帧调 writeThirdPersonCamera() / writeFirstPersonCamera()
 * 灌进相机。好处是调试时直接改 position / yaw 就能瞬移，不用等渲染链路。
 *
 * 两套视角的分工：
 *   - position 一律是**脚底**（y = 角色站在的地面），不再是人眼位置
 *   - yaw / pitch 一律是**相机**的朝向。第三人称下它绕角色转，第一人称下
 *     它就是视线本身 —— 移动方向永远相对 yaw，所以 update() 两种模式共用
 *   - facing 是**角色**的朝向，第三人称下朝移动方向平滑转过去；第一人称
 *     下直接等于 yaw（身体和视线本来就一致）
 *
 * 三个手感数值是调出来的，不是抄的默认值：
 *   - 眼高 1.25m（下限见 eyeHeight 的注释，压到 1.15 以下会挡门）
 *   - 碰撞半径 0.42m：直径 0.84m，从 1.55m 宽的门洞里过还有余量
 *   - 走 1.15m/s、按住 Shift 2.2m/s：这个是被**腿长**逼出来的，不是手感
 *     调出来的 —— 角色只有 1.18m 高，髋到踝 0.325m，脚钉在地上时一步最多
 *     迈 0.30m。要走更快只能提步频，越界就变成跑（腾空）。
 *     完整推导见 avatar.ts 文件头那几个常量
 */
import * as THREE from 'three'
import { SPAWN } from '../design'
import { clearAt, unstick } from './collision'

/**
 * 走路 / 小跑的速度（米/秒）。
 *
 * 这两个数同时被三处读：移动逻辑、第一人称镜头起伏的归一化、
 * 角色的步频。放在这里导出，是为了让「改速度」只改一处。
 */
export const WALK_SPEED = 1.15
export const RUN_SPEED = 2.2

/**
 * 轴对齐的碰撞矩形（俯视图上的一块矩形，不含高度）。
 *
 * 镇上所有障碍物都是方盒子 —— 房子、围墙、花坛、路灯、纺车。
 * 只算 XZ 平面就够：玩家不会跳，也没有台阶要爬。
 *
 * `h` 是给**相机**用的高度（米）。角色碰撞完全不看它，因为角色只有一个
 * 高度；但相机在 1.5m 上下浮动，0.7m 高的花坛不该把镜头推近。
 * 没填 = 按「够高」处理（房子、围墙、门柱），宁可保守也别让镜头穿墙。
 */
export interface AABB {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  h?: number
  /** 圆形石沿用外接正方形做粗筛，再按圆周推开。 */
  round?: boolean
  active?: boolean
}

/**
 * 把点 p 推出盒子 b。传入的是原始盒子与半径 r，函数内部先按 r 把盒子撑开
 * （等于把玩家当成一个圆来处理），再判断点是否落在里面。
 *
 * 做法是算四个方向各自的穿透深度，沿**最浅的那一边**推出去。
 * 为什么选最浅而不是固定方向：斜着蹭墙时，玩家会被推到最近的那条边上，
 * 看起来就是贴着墙滑过去，而不是被墙「吸」向某个固定方向。
 *
 * 直接改传入的 p，所以调用方必须传一份克隆（update 里就是这么做的）。
 * 点在盒子外时第 4 行就 return 了，一次都不动。
 */
function resolveBox(p: THREE.Vector3, b: AABB, r: number): void {
  const minX = b.minX - r
  const maxX = b.maxX + r
  const minZ = b.minZ - r
  const maxZ = b.maxZ + r
  if (p.x < minX || p.x > maxX || p.z < minZ || p.z > maxZ) return
  if (b.round) {
    const x = (minX + maxX) / 2, z = (minZ + maxZ) / 2
    const dx = p.x - x, dz = p.z - z
    const distance = Math.hypot(dx, dz)
    const radius = maxX - x
    if (distance >= radius) return
    p.x = distance ? x + dx * radius / distance : maxX
    p.z = distance ? z + dz * radius / distance : z
    return
  }
  // 角色是圆柱，贴着物件的角走时沿圆弧滑动。
  const cx=THREE.MathUtils.clamp(p.x,b.minX,b.maxX), cz=THREE.MathUtils.clamp(p.z,b.minZ,b.maxZ)
  const dx=p.x-cx,dz=p.z-cz,d=Math.hypot(dx,dz)
  if(d>=r)return
  if(d>0){p.x=cx+r*dx/d;p.z=cz+r*dz/d;return}
  const dl = p.x - minX
  const dr = maxX - p.x
  const dn = p.z - minZ
  const df = maxZ - p.z
  const m = Math.min(dl, dr, dn, df)
  if (m === dl) p.x = minX
  else if (m === dr) p.x = maxX
  else if (m === dn) p.z = minZ
  else p.z = maxZ
}

/**
 * 第三人称常数的由来：
 *
 *   - 注视点 1.05m —— 角色 1.18m 高，看向胸口偏上。取头顶会让角色挤在
 *     画面下半屏之上，取脚底又会看到一大片地面；
 *   - 距离 2.6m 是村道宽度（3.0m）倒推的：站在路中间，相机刚好落在
 *     路面上；再远一点转身面向房子就会被墙推近；
 *   - 最短 1.1m 是「还能看见角色背影和前面的路」的极限；再近角色就会
 *     糊住半个屏幕，所以到这个距离之前先把角色淡掉。
 */
const TARGET_Y = 1.05
const CAM_MIN = .05
/** 相机与墙之间留的空隙，避免近裁剪面切进墙里 */
const CAM_PAD = 0.3
/** lookAt 的上方向：第三人称也永远以 +Y 为上，提出来避免每帧 new */
const UP_Y = new THREE.Vector3(0, 1, 0)

/**
 * 线段 (ax,az)→(bx,bz) 与盒子（向外撑开 pad）的最早相交参数，无交返回 1。
 *
 * 标准 slab 法：分别算线段在两轴上的进入/离开参数，取交集。
 * 只在 XZ 平面算 —— 镇子是平的，相机不会高过屋檐，也就不用管 Y。
 */
export function hitT(ax: number, az: number, bx: number, bz: number, b: AABB, pad: number): number {
  const minX = b.minX - pad
  const maxX = b.maxX + pad
  const minZ = b.minZ - pad
  const maxZ = b.maxZ + pad
  const dx = bx - ax
  const dz = bz - az
  let t0 = 0
  let t1 = 1

  if (Math.abs(dx) < 1e-9) {
    if (ax < minX || ax > maxX) return 1
  } else {
    let ta = (minX - ax) / dx
    let tb = (maxX - ax) / dx
    if (ta > tb) {
      const tmp = ta
      ta = tb
      tb = tmp
    }
    t0 = Math.max(t0, ta)
    t1 = Math.min(t1, tb)
  }

  if (Math.abs(dz) < 1e-9) {
    if (az < minZ || az > maxZ) return 1
  } else {
    let ta = (minZ - az) / dz
    let tb = (maxZ - az) / dz
    if (ta > tb) {
      const tmp = ta
      ta = tb
      tb = tmp
    }
    t0 = Math.max(t0, ta)
    t1 = Math.min(t1, tb)
  }

  if (t0 > t1) return 1
  // 起点已经在盒子里（贴墙站着时会发生）：当作正被挡住
  return t0 > 0 ? t0 : 0
}

/**
 * 玩家的全部状态只有四样：站哪、相机朝哪看、角色朝哪、走多快。
 *
 * position / yaw / pitch 对外是公开可写的 —— TownGame 的 debugPose、
 * 进屋出门的瞬移都直接改这几个字段，省掉一堆 setter。
 */
export class Player {
  /** 脚底位置。y 一直是 0（室内由相机那侧抬到地板），角色模型也贴在 y=0 */
  readonly position = new THREE.Vector3(SPAWN.x, 0, SPAWN.z)
  /** 碰撞半径 0.42m。比视觉上的肩宽略大，蹭墙时留一点缝，不会贴脸 */
  readonly radius = 0.42
  /** 相机水平朝向（rad）。yaw=0 时朝 -Z */
  yaw = SPAWN.yaw
  /** 相机俯仰（rad）。正 = 抬头；第三人称下负值表示相机在上方俯视 */
  pitch = SPAWN.pitch
  /** 角色朝向（rad），朝向约定与 yaw 相同。第一人称下恒等于 yaw */
  facing = SPAWN.yaw
  /**
   * 眼高（米），只在第一人称用。1.25 是「比门洞略低半个头」的高度：站到门口，门框上沿在
   * 视线稍上方，房子显得高、人显得小，是绘本里小孩站在门口的那种比例。
   *
   * 别再往低里调：低于 1.15 时，带白栅栏的房前脸（森林小屋这类）会把整扇门挡住，
   * 屋顶也会被挤出画面（实测过 `_frames/eye_1_12.png`）。
   */
  eyeHeight = 1.25

  private velocity = new THREE.Vector3()
  private bob = 0
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ')
  /**
   * 每帧复用的两个暂存向量。
   *
   * update() 一帧要算「期望速度」和「下一帧位置」，以前每帧 new 两个 Vector3，
   * 一分钟就是 7200 个短命对象，GC 一到镜头就顿一下。复用之后这两个
   * 只在这里读写，不传出去 —— 注意别把 `next` 的引用存到别处。
   */
  private readonly wish = new THREE.Vector3()
  private readonly next = new THREE.Vector3()
  /**
   * 第三人称相机的当前距离系数（1 = 期望距离，约 0.35 = 被压到最短）。
   * 存在这里而不是做成 setter，是因为它每帧都在变，且只影响相机。
   */
  private camT = 1
  /** 第三人称每帧复用的矩阵与注视点：与 godMat 同理，不新建 */
  private readonly camMat = new THREE.Matrix4()
  private readonly camLook = new THREE.Vector3()

  /**
   * 鼠标位移 → 视角。dx / dy 是这一帧的 movementX / movementY（像素）。
   *
   * 0.0017 rad/px 是手感值：1080p 下横扫一屏大约转 180°，再大就晕。
   *
   * min / max 是俯仰范围，两套视角不一样：
   *   - 第一人称 ±(π/2 - 0.14)：留 0.14 弧度（约 8°）不让视线彻底垂直，
   *     否则抬头到顶时 yaw 会退化、画面在原地打转；
   *   - 第三人称 ﹣0.5 ~ +0.32（俯 29° 到仰 18°）：再往上抬相机就钻到
   *     角色脚底下、再往下压就变成俯视地图，都不像在「逛街」了。
   */
  applyLook(dx: number, dy: number, min = -Math.PI / 2 + 0.14, max = Math.PI / 2 - 0.14): void {
    this.yaw -= dx * 0.0017
    this.pitch -= dy * 0.0017
    this.pitch = Math.max(min, Math.min(max, this.pitch))
  }

  /**
   * 每帧推进：读按键 → 算期望速度 → 平滑 → 夹边界与推碰撞盒 → 累计步伐相位。
   *
   * dt 单位是秒，调用方（TownGame.loop）已经把它 clamp 在 0.05 以内，
   * 所以掉帧时不会出现「一步穿墙」。
   */
  update(dt: number, keys: Set<string>, obstacles: AABB[]): void {
    const sinY = Math.sin(this.yaw)
    const cosY = Math.cos(this.yaw)

    // 朝向约定：yaw=0 时面朝 -Z，所以「前进」是 (-sinY, -cosY)，
    // 「右」是 (cosY, -sinY)。四个键就是这两个基向量的加减组合。
    const wish = this.wish.set(0, 0, 0)
    if (keys.has('w') || keys.has('arrowup')) wish.set(wish.x - sinY, 0, wish.z - cosY)
    if (keys.has('s') || keys.has('arrowdown')) wish.set(wish.x + sinY, 0, wish.z + cosY)
    if (keys.has('d') || keys.has('arrowright')) wish.set(wish.x + cosY, 0, wish.z - sinY)
    if (keys.has('a') || keys.has('arrowleft')) wish.set(wish.x - cosY, 0, wish.z + sinY)

    // 斜着走不能比直着走快：先把合成方向归一化，再统一乘速度
    if (wish.lengthSq() > 0) wish.normalize()
    // 1.15 m/s 是这条腿的走路步速；按住 Shift 的 2.2 m/s 是小跑，赶路时才用
    const speed = keys.has('shift') ? RUN_SPEED : WALK_SPEED
    wish.multiplyScalar(speed)

    // 指数平滑 k = 1 - e^(-11dt)：与帧率无关，11 大约是「松手后 0.2 秒停住」。
    // 不用加速度积分是因为这里没有惯性玩法，只要起停顺滑就够。
    const k = 1 - Math.exp(-11 * dt)
    this.velocity.lerp(wish, k)
    // 残速小于 2cm/s 直接归零，否则镜头会一直有肉眼可见的微漂
    if (this.velocity.lengthSq() < 0.0004) this.velocity.set(0, 0, 0)

    // 先在暂存向量上算新位置，全部处理完再一次性写回 —— 中途失败不会污染 position
    const next=this.next, p=this.position, r=this.radius
    unstick(p,r,obstacles)
    const steps=Math.max(1,Math.ceil(this.velocity.length()*dt/.09))
    for(let i=0;i<steps;i++){
      next.copy(p).addScaledVector(this.velocity,dt/steps)
      for(let pass=0;pass<4;pass++){
        const x=next.x,z=next.z
        for(const b of obstacles)if(b.active!==false)resolveBox(next,b,r)
        if(Math.abs(x-next.x)+Math.abs(z-next.z)<1e-7)break
      }
      // 多个物件夹角挤压不收敛时，不允许跨越障碍，尝试单轴滑动。
      if(next.distanceToSquared(p)<.011 && clearAt(next.x,next.z,r,obstacles))p.copy(next)
      else {
        const x=p.x+this.velocity.x*dt/steps,z=p.z+this.velocity.z*dt/steps
        if(clearAt(x,p.z,r,obstacles))p.x=x
        if(clearAt(p.x,z,r,obstacles))p.z=z
      }
    }

    // 角色朝向：朝移动方向平滑转过去（最短弧）。
    // 停下时保持上一次的朝向 —— 站着不动却自己转身会像在漂移。
    if (wish.lengthSq() > 0) {
      // 朝向约定：模型面朝 -Z，所以「朝哪走」= atan2(-vx, -vz)
      const target = Math.atan2(-wish.x, -wish.z)
      let d = target - this.facing
      while (d > Math.PI) d -= Math.PI * 2
      while (d < -Math.PI) d += Math.PI * 2
      // 12/s：0.1 秒转 70%，拐弯时角色不会「啪」一下弹过去
      this.facing += d * (1 - Math.exp(-12 * dt))
    }

    // 步伐相位：走得越快摆得越快（乘 2.4 是步频系数）
    this.bob += dt * this.velocity.length() * 2.4
  }

  /** 切视角 / 进出屋时把相机距离复位，别让上一处的收缩带过来 */
  resetCameraDist(): void {
    this.camT = 1
  }

  /** 水平速度（m/s）。角色步频要拿真速度算，不然一变速就滑步 */
  get speed(): number {
    return this.velocity.length()
  }

  /** 松手 / 窗口失焦时清速度，否则人还会顺着惯性滑一小段 */
  stop(): void {
    this.velocity.set(0, 0, 0)
  }

  /**
   * 把玩家状态写进相机（第一人称）。
   *
   * 起伏幅度乘 moving（0~1 的速度比）：站着不动时镜头完全静止，
   * 站着还在晃会让人以为在晕船。
   *
   * 第三人称不用这一段 —— 第一人称下镜头就是身体，随步伐晃才自然；
   * 第三人称镜头在身后两米，再照搬起伏会像摄像机绑在跑步机上。
   */
  writeFirstPersonCamera(cam: THREE.PerspectiveCamera): void {
    const moving = Math.min(1, this.velocity.length() / WALK_SPEED)
    // 0.024 而不是 0.03：眼高降到 1.42 后，同样的晃动幅度看着更颠
    const bobY = Math.sin(this.bob * 2) * 0.024 * moving
    cam.position.set(this.position.x, this.eyeHeight + bobY, this.position.z)
    // 0.004 是走路时镜头跟着步伐左右摆的滚转（弧度），幅度极小，只为了「有体重」
    this.euler.set(this.pitch, this.yaw, Math.sin(this.bob) * 0.004 * moving)
    cam.quaternion.setFromEuler(this.euler)
  }

  /**
   * 第三人称相机：站在角色身后 dist 米，看向胸口上方，撞墙就收近。
   *
   * 直接写进传入的相机，返回**实际**距离（供角色淡出用）。
   *
   * 收缩的时机是关键手感：收紧要几乎立刻（30/s），否则镜头会先穿进墙里
   * 再慢慢退出来；放开要慢（8/s，约 0.25 秒回到位），否则角色一贴墙
   * 镜头就一缩一放地喘。
   */
  writeThirdPersonCamera(
    cam: THREE.PerspectiveCamera,
    dist: number,
    boxes: AABB[],
    dt: number,
  ): number {
    const cp = Math.cos(this.pitch)
    const sp = Math.sin(this.pitch)
    const tx = this.position.x
    const ty = this.position.y + TARGET_Y
    const tz = this.position.z

    // 期望位置：沿相机朝向的**反方向**后退（yaw=0 朝 -Z，后退就是 +Z）
    const offX = Math.sin(this.yaw) * cp * dist
    const offZ = Math.cos(this.yaw) * cp * dist
    const offY = -sp * dist
    const wantX = tx + offX
    const wantZ = tz + offZ
    // 俯仰为正（抬头）时相机降到角色下方，为负时升到上方
    const camY = ty + offY

    // 遮挡只算 XZ：镇子是平的，相机不会被门槛挡；低于相机的盒子（花坛）也不算
    const minHeight = Math.min(ty, camY) - .12
    const left = Math.min(tx, wantX), right = Math.max(tx, wantX)
    const nearZ = Math.min(tz, wantZ), farZ = Math.max(tz, wantZ)
    let tHit = 1
    for (const b of boxes) {
      if (b.active === false || (b.h !== undefined && b.h < minHeight)) continue
      // 只排除与镜头线段包围框完全分离的障碍，贴边仍用原算法精算。
      if (b.maxX + CAM_PAD < left || b.minX - CAM_PAD > right ||
          b.maxZ + CAM_PAD < nearZ || b.minZ - CAM_PAD > farZ) continue
      const t = hitT(tx, tz, wantX, wantZ, b, CAM_PAD)
      if (t < tHit && (b.h===undefined || b.h>=Math.min(camY,ty+offY*t)-.12)) tHit = t
    }
    const tGoal = tHit < 1 ? Math.max(CAM_MIN / dist, tHit - CAM_PAD / dist) : 1

    if (dt > 0) {
      const k = 1 - Math.exp(-(tGoal < this.camT ? 30 : 8) * dt)
      this.camT += (tGoal - this.camT) * k
    }
    this.camT=Math.min(this.camT,tGoal)
    const t = this.camT

    // 被压得越近，相机抬得越高：贴墙时从角色头顶斜后上方看过去，
    // 至少还能看见前面的路和门，而不是一整个后脑勺。
    // 1.1m 距离时抬 0.5m，这个量是试出来的 —— 再高就变成俯视了
    const lift = (1 - t) * 0.5
    cam.position.set(tx + offX * t, ty + offY * t + lift, tz + offZ * t)
    // 收缩之后仍然看向同一个注视点 —— 否则相机被推近后角色会跑到画面外
    this.camLook.set(tx, ty, tz)
    this.camMat.lookAt(cam.position, this.camLook, UP_Y)
    cam.quaternion.setFromRotationMatrix(this.camMat)
    return dist * t
  }
}
