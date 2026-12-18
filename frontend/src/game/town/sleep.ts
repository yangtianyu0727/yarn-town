import * as T from 'three'
import { BED_FRAMES } from '../design'
import { ROOM, type BuiltRoom } from './rooms'
import { yarnify, YARN_PROP } from './yarn'

// 使用布局生成的世界坐标包围盒，床旋转后仍按最近的床沿交互。
export function bedside(room:BuiltRoom, player:T.Vector3) {
  const items=room.group.getObjectByName('placed-items')?.children ?? []
  let nearest:T.Object3D|undefined, distance=.56, hasBed=false
  for(const bed of items){
    if(!BED_FRAMES.some(id=>id===bed.name)) continue
    bed.updateWorldMatrix(true,true)
    const box: T.Box3 = bed.userData.sleepBounds ??= new T.Box3().setFromObject(bed,true)
    if(box.isEmpty()) continue
    hasBed=true
    const d=box.distanceToPoint(player)
    if(d<distance){nearest=bed;distance=d}
  }
  if(hasBed) return nearest
  // 门口预留的通道可以铺一张单人睡垫。
  const p=room.group.worldToLocal(player.clone())
  return Math.hypot(p.x,p.z-.83)<.9 ? 'mat' : undefined
}

export function sleepPose(room:BuiltRoom, target:T.Object3D|'mat'){
  const mat=target==='mat' ? new T.Mesh(new T.BoxGeometry(.82,.105,1.77),new T.MeshStandardMaterial({color:0x80c5b7,roughness:.95})) : null
  if(mat){
    yarnify(mat.material,YARN_PROP)
    mat.position.set(0,ROOM.floorY+.055,.83)
    room.group.add(mat)
  }
  const bed=target==='mat' ? mat! : target
  const center=bed.getWorldPosition(new T.Vector3())
  const yaw=room.group.rotation.y+bed.rotation.y
  // 从床垫中央向下取样，避开床头、床柱和顶棚。
  const ray=new T.Raycaster(new T.Vector3(center.x,ROOM.floorY+1.08,center.z),new T.Vector3(0,-1,0),0,1.1)
  center.y=(ray.intersectObject(bed,true)[0]?.point.y ?? .55)+.21
  const rotation=new T.Quaternion().setFromEuler(new T.Euler(Math.PI/2,yaw+Math.PI,0,'YXZ'))
  const feet=center.clone().add(new T.Vector3(0,-.58,0).applyQuaternion(rotation))
  const camera=room.group.worldToLocal(center.clone())
  camera.set(camera.x*.68,2.43,Math.min(1.86,camera.z+.65))
  room.group.localToWorld(camera)
  const view=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(camera,center,new T.Vector3(0,1,0)))
  return {feet,rotation,camera,view,dispose(){mat?.removeFromParent();mat?.geometry.dispose();mat?.material.dispose()}}
}
