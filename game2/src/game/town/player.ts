/**
 * 第一人称控制器：WASD + 鼠标视角 + 简易碰撞 + 走路时的轻微起伏
 *
 * 这个类是纯逻辑，不碰 DOM、也不碰场景 —— 位置和朝向在这里算好，
 * 由 TownGame 每帧调 writeCamera() 灌进相机。好处是调试时直接改
 * position / yaw 就能瞬移，不用等渲染链路。
 *
 * 三个手感数值是调出来的，不是抄的默认值：
 *   - 眼高 1.25m（下限见 eyeHeight 的注释，压到 1.15 以下会挡门）
 *   - 碰撞半径 0.42m：直径 0.84m，从 1.55m 宽的门洞里过还有余量
 *   - 走 2.7m/s、按住 Shift 4.6m/s：院子才 23 × 36 米，
 *     再快就没有「逛」的感觉了
 */
import * as THREE from 'three'
import { GATE, SPAWN, TOWN } from '../design'

/**
 * 轴对齐的碰撞矩形（俯视图上的一块矩形，不含高度）。
 *
 * 镇上所有障碍物都是方盒子 —— 房子、围墙、花坛、路灯、纺车。
 * 只算 XZ 平面就够：玩家不会跳，也没有台阶要爬。
 */
export interface AABB {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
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
 * 玩家的全部状态只有三样：站哪、朝哪看、走多快。
 *
 * position / yaw / pitch 对外是公开可写的 —— TownGame 的 debugPose、
 * 进屋出门的瞬移都直接改这几个字段，省掉一堆 setter。
 */
export class Player {
  readonly position = new THREE.Vector3(SPAWN.x, 0, SPAWN.z)
  /** 碰撞半径 0.42m。比视觉上的肩宽略大，蹭墙时留一点缝，不会贴脸 */
  readonly radius = 0.42
  yaw = SPAWN.yaw
  pitch = SPAWN.pitch
  /**
   * 眼高（米）。1.25 是「比门洞略低半个头」的高度：站到门口，门框上沿在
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
   * 鼠标位移 → 视角。dx / dy 是这一帧的 movementX / movementY（像素）。
   *
   * 0.0017 rad/px 是手感值：1080p 下横扫一屏大约转 180°，再大就晕。
   * pitch 夹在 ±(π/2 - 0.14)：留 0.14 弧度（约 8°）不让视线彻底垂直，
   * 否则抬头到顶时 yaw 会退化、画面在原地打转。
   */
  applyLook(dx: number, dy: number): void {
    this.yaw -= dx * 0.0017
    this.pitch -= dy * 0.0017
    const lim = Math.PI / 2 - 0.14
    this.pitch = Math.max(-lim, Math.min(lim, this.pitch))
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
    // 2.7 m/s 接近真人散步；按住 Shift 的 4.6 m/s 是小跑，赶路时才用
    const speed = keys.has('shift') ? 4.6 : 2.7
    wish.multiplyScalar(speed)

    // 指数平滑 k = 1 - e^(-11dt)：与帧率无关，11 大约是「松手后 0.2 秒停住」。
    // 不用加速度积分是因为这里没有惯性玩法，只要起停顺滑就够。
    const k = 1 - Math.exp(-11 * dt)
    this.velocity.lerp(wish, k)
    // 残速小于 2cm/s 直接归零，否则镜头会一直有肉眼可见的微漂
    if (this.velocity.lengthSq() < 0.0004) this.velocity.set(0, 0, 0)

    // 先在暂存向量上算新位置，全部处理完再一次性写回 —— 中途失败不会污染 position
    const next = this.next.copy(this.position).addScaledVector(this.velocity, dt)
    // 世界边界：北东西三面就是院墙，南面留一段院外的土路可以站人
    next.x = Math.max(-TOWN.halfX, Math.min(TOWN.halfX, next.x))
    next.z = Math.max(-TOWN.halfZ, Math.min(GATE.outsideZ, next.z))
    // 顺序不能反：先夹边界再推盒子。反过来贴着围墙的盒子会把人推出墙外，
    // 下一帧又被边界夹回来，来回抽搐
    for (const b of obstacles) resolveBox(next, b, this.radius)
    this.position.copy(next)

    // 步伐相位：走得越快摆得越快（乘 2.4 是步频系数），writeCamera 拿它算起伏
    this.bob += dt * this.velocity.length() * 2.4
  }

  /** 松手 / 窗口失焦时清速度，否则人还会顺着惯性滑一小段 */
  stop(): void {
    this.velocity.set(0, 0, 0)
  }

  /**
   * 把玩家状态写进相机。
   *
   * 起伏幅度乘 moving（0~1 的速度比）：站着不动时镜头完全静止，
   * 站着还在晃会让人以为在晕船。
   */
  writeCamera(cam: THREE.PerspectiveCamera): void {
    const moving = Math.min(1, this.velocity.length() / 2.7)
    // 0.024 而不是 0.03：眼高降到 1.42 后，同样的晃动幅度看着更颠
    const bobY = Math.sin(this.bob * 2) * 0.024 * moving
    cam.position.set(this.position.x, this.eyeHeight + bobY, this.position.z)
    // 0.004 是走路时镜头跟着步伐左右摆的滚转（弧度），幅度极小，只为了「有体重」
    this.euler.set(this.pitch, this.yaw, Math.sin(this.bob) * 0.004 * moving)
    cam.quaternion.setFromEuler(this.euler)
  }
}
