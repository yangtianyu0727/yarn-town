import * as T from 'three'
import type { AABB } from './player'
import { GATE, TOWN } from '../design'

export function bounds(obj:T.Object3D):AABB {
  obj.updateWorldMatrix(true,true)
  const {min,max}=new T.Box3().setFromObject(obj,true)
  return {minX:min.x,maxX:max.x,minZ:min.z,maxZ:max.z,h:max.y}
}

// 按角色高度截取模型。生长动画开始时模型被压扁，按最终高度测量后还原。
export function footprint(obj:T.Object3D, growing=false):AABB {
  const sy=obj.scale.y
  if(growing)obj.scale.y=obj.scale.x
  obj.updateWorldMatrix(true,true)
  const box=new T.Box3(), p=new T.Vector3()
  let h=0
  obj.traverse(m=>{
    if(!(m instanceof T.Mesh))return
    const pos=m.geometry.getAttribute('position')
    for(let i=0;i<pos.count;i++){
      p.fromBufferAttribute(pos,i).applyMatrix4(m.matrixWorld)
      h=Math.max(h,p.y)
      if(p.y<=1.35)box.expandByPoint(p)
    }
  })
  if(growing){obj.scale.y=sy;obj.updateWorldMatrix(false,true)}
  const {min,max}=box
  return {minX:min.x,maxX:max.x,minZ:min.z,maxZ:max.z,h}
}

// 连排房屋共用一张网格，不能用一个大盒子封住院子。按三角面在脚到头之间的投影合并连续区间。
export function streetShell(obj:T.Object3D, boxes:AABB[]) {
  obj.updateWorldMatrix(true,true)
  // 北街带有连片抬高的路基，按台阶处理；细分门前狭窄通路。
  const north=obj.name==='hamlet-185'
  const step=north ? .065 : .12, floor=north ? .24 : .16
  const rows=new Map<number,Set<number>>()
  const a=new T.Vector3(), b=new T.Vector3(), c=new T.Vector3()
  obj.traverse(m=>{
    if(!(m instanceof T.Mesh))return
    const g=m.geometry, pos=g.getAttribute('position'), idx=g.index
    const vertex=(p:T.Vector3,i:number)=>p.fromBufferAttribute(pos,idx?idx.getX(i):i).applyMatrix4(m.matrixWorld)
    for(let i=0;i<(idx?.count??pos.count);i+=3){
      vertex(a,i);vertex(b,i+1);vertex(c,i+2)
      if(Math.max(a.y,b.y,c.y)<floor || Math.min(a.y,b.y,c.y)>1.35)continue
      const left=Math.floor(Math.min(a.x,b.x,c.x)/step),right=Math.floor(Math.max(a.x,b.x,c.x)/step)
      const end=Math.floor(Math.max(a.z,b.z,c.z)/step)
      for(let z=Math.floor(Math.min(a.z,b.z,c.z)/step);z<=end;z++){
        let row=rows.get(z)
        if(!row){row=new Set();rows.set(z,row)}
        for(let x=left;x<=right;x++)row.add(x)
      }
    }
  })
  const last=new Map<string,AABB>()
  for(const z of [...rows.keys()].sort((a,b)=>a-b)){
    const row=rows.get(z)!
    for(const x of row){
      if(row.has(x-1))continue
      let end=x+1
      while(row.has(end))end++
      const key=x+':'+end, prior=last.get(key)
      if(prior && prior.maxZ===z*step)prior.maxZ=(z+1)*step
      else {
        const box={minX:x*step,maxX:end*step,minZ:z*step,maxZ:(z+1)*step}
        boxes.push(box);last.set(key,box)
      }
    }
  }
}

export function overlaps(x:number,z:number,r:number,b:AABB){
  if(x<=b.minX-r || x>=b.maxX+r || z<=b.minZ-r || z>=b.maxZ+r || b.active===false)return false
  if(b.round)return (x-(b.minX+b.maxX)/2)**2+(z-(b.minZ+b.maxZ)/2)**2 < (r+(b.maxX-b.minX)/2)**2
  const dx=Math.max(0,b.minX-x,x-b.maxX), dz=Math.max(0,b.minZ-z,z-b.maxZ)
  return dx*dx+dz*dz<r*r
}

export function clearAt(x:number,z:number,r:number,boxes:AABB[]) {
  if(z<TOWN.north || z>GATE.outsideZ || Math.abs(x)>(z>TOWN.halfZ+.5?TOWN.halfX:TOWN.outerX))return false
  for(const b of boxes)if(overlaps(x,z,r-1e-6,b))return false
  return true
}

// 只在传送、换装或加载后原点被占用时寻找最近的合法位置；不挪动场景物件。
export function unstick(p:T.Vector3,r:number,boxes:AABB[],allowed?:(x:number,z:number)=>boolean){
  const free=(x:number,z:number)=>(!allowed||allowed(x,z))&&clearAt(x,z,r,boxes)
  if(free(p.x,p.z))return true
  for(let i=1;i<=100;i++){
    const n=8*i
    for(let j=0;j<n;j++){
      const a=j*2*Math.PI/n,x=p.x+i*.05*Math.sin(a),z=p.z+i*.05*Math.cos(a)
      if(free(x,z)){p.x=x;p.z=z;return true}
    }
  }
  return false
}
