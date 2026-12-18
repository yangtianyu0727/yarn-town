import * as T from 'three'

// Base4 的关节以自然站姿绑定，局部轴与模型一致，前方为 -Z。
// 预览和镇内共用这套步态。每次直接从相位算姿势，避免关节逐帧累积误差。
export function characterGait(model: T.Group) {
  function bone(name: string) {
    const joint = model.getObjectByName(name)
    if (!(joint instanceof T.Bone)) throw new Error(`人物缺少关节 ${name}`)
    return joint
  }
  const pelvis = bone('Pelvis'), torso = bone('Torso'), head = bone('Head')
  const restY = pelvis.position.y
  const legs = (['L', 'R'] as const).map(side => ({
    thigh: bone('Thigh' + side), knee: bone('Knee' + side), foot: bone('Foot' + side),
    arm: bone('Arm' + side), elbow: bone('Elbow' + side), hand: bone('Hand' + side),
  }))
  const length = -legs[0]!.knee.position.y - legs[0]!.foot.position.y
  const reach = length * .445
  return {
    // 单脚在支撑阶段相对身体后移两倍 reach。外部用世界坐标计算步频。
    reach: reach * model.scale.y,
    pose(phase: number, duty: number, weight: number, run: number, breath: number) {
      const cycle = phase * Math.PI * 2
      const sway = Math.sin(cycle) * weight
      const swing = Math.cos(cycle - .15) * weight
      const half = Math.min(.5, duty)
      // 到最近一次单脚支撑中点的相位距离，左右脚相隔半个周期。
      const distance = Math.abs((phase + .75 - half / 2) % .5 - .25)
      const support = Math.min(1, 2 * distance / half)
      const air = half < .5 ? Math.max(0, (distance - half / 2) / (.25 - half / 2)) : 0
      const drop = (length - Math.sqrt(length ** 2 - (reach * support) ** 2) + .003) * weight
      const bounce = (.008 + .032 * run) * air ** 2 * (3 - 2 * air) * weight
      pelvis.position.y = restY - drop + bounce
      torso.rotation.set(-.095 * run * weight + .012 * breath * (1 - weight), -.08 * swing, .024 * sway)
      head.rotation.set(.05 * run * weight, .055 * swing, -.018 * sway)
      for (let i = 0; i < 2; i++) {
        const leg = legs[i]!, side = i === 0 ? -1 : 1
        const p = (phase + i * .5) % 1
        const t = Math.max(0, (p - half) / (1 - half))
        const travel = p < half ? 1 - 2 * p / half : 2 * t * t * (3 - 2 * t) - 1
        const forward = travel * reach * weight
        const lift = length * (.21 + .17 * run) * Math.sin(Math.PI * t) ** 2 * weight
        const down = length - drop - lift
        // 大腿与小腿等长，取朝前屈膝的解。支撑时踝关节反向旋转让鞋底放平。
        const bend = Math.acos(Math.min(1, Math.hypot(forward, down) / length))
        const angle = Math.atan2(forward, down)
        leg.thigh.rotation.x = angle + bend
        leg.knee.rotation.x = -2 * bend
        leg.foot.rotation.x = bend - angle - lift * 1.2
        leg.arm.rotation.set(side * swing * (.32 + .17 * run), 0, side * .026 * weight)
        leg.elbow.rotation.x = (.1 + .32 * run) * weight + .065 * side * swing
        leg.hand.rotation.x = -.045 * side * swing
      }
    },
  }
}
