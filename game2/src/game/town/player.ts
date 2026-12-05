/**
 * 第一人称控制器：WASD + 鼠标视角 + 简易碰撞 + 走路时的轻微起伏
 */
import * as THREE from 'three'
import { GATE, SPAWN, TOWN } from '../design'

export interface AABB {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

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

export class Player {
  readonly position = new THREE.Vector3(SPAWN.x, 0, SPAWN.z)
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

  applyLook(dx: number, dy: number): void {
    this.yaw -= dx * 0.0017
    this.pitch -= dy * 0.0017
    const lim = Math.PI / 2 - 0.14
    this.pitch = Math.max(-lim, Math.min(lim, this.pitch))
  }

  update(dt: number, keys: Set<string>, obstacles: AABB[]): void {
    const sinY = Math.sin(this.yaw)
    const cosY = Math.cos(this.yaw)

    const wish = new THREE.Vector3()
    if (keys.has('w') || keys.has('arrowup')) wish.set(wish.x - sinY, 0, wish.z - cosY)
    if (keys.has('s') || keys.has('arrowdown')) wish.set(wish.x + sinY, 0, wish.z + cosY)
    if (keys.has('d') || keys.has('arrowright')) wish.set(wish.x + cosY, 0, wish.z - sinY)
    if (keys.has('a') || keys.has('arrowleft')) wish.set(wish.x - cosY, 0, wish.z + sinY)

    if (wish.lengthSq() > 0) wish.normalize()
    const speed = keys.has('shift') ? 4.6 : 2.7
    wish.multiplyScalar(speed)

    const k = 1 - Math.exp(-11 * dt)
    this.velocity.lerp(wish, k)
    if (this.velocity.lengthSq() < 0.0004) this.velocity.set(0, 0, 0)

    const next = this.position.clone().addScaledVector(this.velocity, dt)
    // 世界边界：北东西三面就是院墙，南面留一段院外的土路可以站人
    next.x = Math.max(-TOWN.halfX, Math.min(TOWN.halfX, next.x))
    next.z = Math.max(-TOWN.halfZ, Math.min(GATE.outsideZ, next.z))
    for (const b of obstacles) resolveBox(next, b, this.radius)
    this.position.copy(next)

    this.bob += dt * this.velocity.length() * 2.4
  }

  stop(): void {
    this.velocity.set(0, 0, 0)
  }

  writeCamera(cam: THREE.PerspectiveCamera): void {
    const moving = Math.min(1, this.velocity.length() / 2.7)
    // 0.024 而不是 0.03：眼高降到 1.42 后，同样的晃动幅度看着更颠
    const bobY = Math.sin(this.bob * 2) * 0.024 * moving
    cam.position.set(this.position.x, this.eyeHeight + bobY, this.position.z)
    this.euler.set(this.pitch, this.yaw, Math.sin(this.bob) * 0.004 * moving)
    cam.quaternion.setFromEuler(this.euler)
  }
}
