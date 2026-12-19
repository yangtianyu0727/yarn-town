import * as T from 'three'
import { makeLoader, readGltf } from './glb-kit'
import { weave } from './wool'
import west from '../../assets/hamlet/house-182.glb?url'
import loft from '../../assets/hamlet/house-183.glb?url'
import tower from '../../assets/hamlet/house-184.glb?url'
import lane from '../../assets/hamlet/house-185.glb?url'
import garden from '../../assets/hamlet/house-187.glb?url'
import atelier from '../../assets/hamlet/atelier-183.glb?url'

// 185 的长轴横置在北端；沿两排旧屋的间隙延续西侧双院、东侧高点和南侧低院。
import { DISTRICT } from '../design'
import { bounds, streetShell } from './collision'
import type { AABB } from './player'
const row = [
  [lane, 185, 24, Math.PI / 2],
  [west, 182, 8.4, Math.PI / 2],
  [loft, 183, 8.5, Math.PI / 2],
  [tower, 184, 8.9, -Math.PI / 2],
  [garden, 187, 9.5, -Math.PI / 2],
] as const

// meshopt 量化的变换在子节点上，按实际包围盒归一，不能覆盖子节点缩放。
function fit(scene:T.Group, width:number, height?:number, depth?:number) {
  const bounds = new T.Box3().setFromObject(scene, true)
  const size = bounds.getSize(new T.Vector3()), center = bounds.getCenter(new T.Vector3())
  const scale = width / Math.max(size.x, size.z)
  scene.scale.set(scale, height ? height / size.y : scale, depth ? depth / size.z : scale)
  scene.position.set(-center.x, -bounds.min.y, -center.z).multiply(scene.scale)
  scene.traverse(o => {
    if (o instanceof T.Mesh) o.castShadow = o.receiveShadow = true
  })
  const pivot = new T.Group()
  pivot.add(scene)
  return pivot
}

// 同一街景只解析一次，预览和镇内各自持有独立变换。
const shells = new Map<string,Promise<T.Group>>()
async function streetModel(url:string, width:number) {
  let template = shells.get(url)
  if (!template) {
    template = readGltf(makeLoader(), url).then(g => fit(g.scene, width)).catch(error => {
      shells.delete(url)
      throw error
    })
    shells.set(url, template)
  }
  return (await template).clone(true)
}

export async function previewShell(id:string) {
  const spec = row.find(r => r[1] === (id.startsWith('north') ? 185 : Number(id.slice(1))))!
  const house = await streetModel(spec[0],spec[2])
  if (spec[1] === 185) {
    const h = DISTRICT.find(d => d.id === id)!
    house.rotation.y = spec[3]
    house.position.set(-h.x,-.24,-28.5-h.z)
  }
  return house
}

export function buildHamlet(root:T.Group, disposed:()=>boolean, solids:AABB[]) {
  return Promise.all(row.map(async ([url,id,width,yaw]) => {
    const {x,z} = id === 185 ? {x:0,z:-28.5} : DISTRICT.find(d => d.id === `m${id}`)!
    const house = await streetModel(url,width)
    if (disposed()) return
    house.name = `hamlet-${id}`
    house.position.set(x,id === 185 ? -.24 : .003,z)
    house.rotation.y = yaw
    root.add(house)
    streetShell(house,solids)
  }))
}

// 门框、暖窗和石阶跟随实际交互点，避免模型自带的院落把入口藏在深处。
export function markEntry(root:T.Group, room:Pick<import('./rooms').BuiltRoom,'def'|'door'|'group'> & {boxes?:AABB[]}, shop:number) {
  const entry = new T.Group()
  entry.name = `entry-${room.def.id}`
  entry.position.set(room.door.x,0,room.door.z)
  entry.rotation.y = room.def.rotY
  root.add(entry)
  const cube = new T.BoxGeometry()
  function part(parent:T.Group,x:number,y:number,z:number,w:number,h:number,d:number,color:number) {
    const mesh = new T.Mesh(cube,new T.MeshStandardMaterial({color,roughness:.9}))
    mesh.scale.set(w,h,d)
    mesh.position.set(x,y,z)
    mesh.castShadow = true
    parent.add(mesh)
  }
  const trim = 0x825336
  const tint = [0x318c92,0xcd5866,0xd38330,0x7961a4][shop] ?? 0x408978
  part(entry,0,1,-.33,1.24,2,.8,trim)
  part(entry,0,1,.09,1.02,1.85,.08,tint)
  part(entry,0,2.07,.08,1.56,.18,.76,0x9f4932)
  part(entry,0,.07,.38,1.52,.14,.94,0xd4bd94)
  part(entry,.36,.89,.17,.1,.1,.12,0xffbd49)
  for(const x of [-.17,.17]) for(const y of [1.27,1.59]) part(entry,x,y,.14,.27,.25,.04,0xffdf89)
  if(shop < 0) return
  // 工坊后墙展示各工序的羊毛、染布、线轴和织物。
  const g = room.group
  const first=g.children.length
  for(const y of [1.1,1.95]) part(g,0,y,-1.98,3.9,.09,.36,trim)
  for(let i=0;i<7;i++) {
    const x=(i-3)*.51, c=[0xec7176,0xf8c457,0x57b2c0,0x8d76b7][i%4]!
    if(shop===0){
      const puff = new T.Mesh(new T.SphereGeometry(.235,12,8),new T.MeshStandardMaterial({color:0xfff6de}))
      puff.position.set(x,1.37,-1.91); g.add(puff)
    } else if(shop===2){
      part(g,x,1.47,-1.93,.12,.64,.12,trim)
      part(g,x,1.47,-1.93,.36,.4,.32,c)
    } else {
      part(g,x,1.48,-1.76,.46,shop===1 ? 1+i%3*.21 : 1.3,.06,c)
      if(shop===3) for(const y of [1,1.14,1.82]) part(g,x,y,-1.72,.46,.06,.03,0xffebc5)
    }
  }
  for(const item of g.children.slice(first)){
    const b=bounds(item)
    if(b.h!==undefined && new T.Box3().setFromObject(item).min.y<1.36)room.boxes?.push(b)
  }
}

// 183 的下部是独立连通体。用原几何的高度和坡面给白模上釉，四座共享顶点和索引。
export async function buildAteliers(root:T.Group, sites:readonly (readonly [number,number,number])[], disposed:()=>boolean) {
  const {scene} = await readGltf(makeLoader(),atelier)
  if (disposed()) return
  const shell = fit(scene,4.98,4.25,4.34)
  scene.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    const g = o.geometry as T.BufferGeometry, pos = g.getAttribute('position'), normal = g.getAttribute('normal')
    g.computeBoundingBox()
    const b = g.boundingBox!, colors = new T.BufferAttribute(new Float32Array(pos.count * 3),3)
    for (let j=0;j<pos.count;j++) {
      const y = (pos.getY(j)-b.min.y)/(b.max.y-b.min.y)
      const slope = normal.getY(j)
      const band = y < .085 ? .25 : y > .30 && slope > .22 ? .86 : .04
      colors.setXYZ(j,band,band,band)
    }
    g.setAttribute('color',colors)
  })
  sites.forEach(([x,z,tint],i) => {
    const house = shell.clone(true)
    house.name = `atelier-${i}`
    house.position.set(x,.005,z)
    house.rotation.y = -Math.sign(x)*Math.PI/2
    const mat = new T.MeshStandardMaterial({vertexColors:true,roughness:.94})
    const glaze = new T.Color(tint)
    mat.onBeforeCompile = shader => {
      shader.uniforms.glaze = {value:glaze}
      shader.fragmentShader = 'uniform vec3 glaze;\n'+shader.fragmentShader.replace('#include <color_fragment>',
        'diffuseColor.rgb *= mix(vec3(1.,.83,.62),glaze,vColor.r);')
    }
    weave(mat,10,.48)
    house.traverse(o => { if(o instanceof T.Mesh) o.material = mat })
    root.add(house)
  })
}
