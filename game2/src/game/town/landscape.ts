import * as T from 'three'
import { lcg } from './rng'
import { weave } from './wool'

const { sin, cos, PI } = Math
const V = T.Vector3
const polar = (a:number, r:number, y:number) => new V(r*cos(a), y, r*sin(a))
const tint = (hex:number, scale=1) => new T.Color(hex).multiplyScalar(scale)

// One indexed surface per prototype. Vertex colours carry occlusion and leaf-tip light.
class Surface {
  p:number[]=[]
  c:number[]=[]
  indices:number[]=[]
  point(v:T.Vector3, color:T.Color) {
    this.p.push(v.x,v.y,v.z)
    this.c.push(color.r,color.g,color.b)
    return this.p.length/3-1
  }
  quad(a:number,b:number,c:number,d:number) {
    this.indices.push(a,b,c,a,c,d)
  }
  geometry() {
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3))
    g.setAttribute('color',new T.Float32BufferAttribute(this.c,3))
    g.setIndex(this.indices)
    g.computeVertexNormals()
    return g
  }
  // Tapered branch with irregular longitudinal bark ridges.
  limb(base:T.Vector3, tip:T.Vector3, r:number, end:number, hex=0x795037, n=7) {
    const axis=tip.clone().sub(base).normalize()
    const u=new V().crossVectors(axis,Math.abs(axis.x)<.9?new V(1,0,0):new V(0,0,1)).normalize()
    const v=new V().crossVectors(axis,u)
    const start=this.p.length/3
    for(let i=0;i<n;i++) {
      const a=i*2*PI/n
      const side=u.clone().multiplyScalar(cos(a)).addScaledVector(v,sin(a)).multiplyScalar(1+.085*sin(i*4))
      const shade=.81+.22*cos(i*2.76)
      const k=this.point(base.clone().addScaledVector(side,r),tint(hex,shade))
      this.point(tip.clone().addScaledVector(side,end),tint(hex,shade*1.25))
      const next=start+2*((i+1)%n)
      this.quad(k,next,next+1,k+1)
    }
  }
  // Folded lanceolate leaf or curved petal.
  leaf(base:T.Vector3,a:number,r:number,h:number,w:number,bend:number,c:T.Color) {
    const mid=base.clone().add(polar(a,r*.54,h*.54+bend))
    const side=polar(a+PI/2,w,0)
    const k=this.point(base,c.clone().multiplyScalar(.52))
    this.point(mid.clone().add(side),c)
    this.point(base.clone().add(polar(a,r,h)),c.clone().multiplyScalar(1.25))
    this.point(mid.clone().sub(side),c)
    mid.y+=w*.36
    this.point(mid,c.clone().multiplyScalar(1.1))
    for(let j=0;j<4;j++) this.indices.push(k+j,k+(j+1)%4,k+4)
  }
}

function natural() {
  const mat=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.9})
  mat.userData.__yarnPatched=true
  return mat
}

function broadleaf(seed:number,bush=false) {
  const b=new Surface(), rand=lcg(seed)
  const green=[0x8dae41,0x648b42,0xaabb50,0x4f8056][seed%4]!
  const fork=new V(.08,1.02,-.06)
  if(!bush) {
    b.limb(new V(0,-.12,0),fork,.224,.126,0x74503a,14)
    for(let i=0;i<7;i++) b.limb(new V(0,.31,0),polar(i*2.4,.35+rand()*.21,-.035),.097,.025)
  }
  for(let i=0;i<(bush?9:13);i++) {
    const a=i*2.4+rand()*.48, t=i/13
    const joint=polar(a,.24+rand()*.24,bush?.24:1.32+t*1.13)
    const crown=polar(a+.22,.47+rand()*.43-.35*t,bush?.45+rand()*.36:1.84+t*1.31+rand()*.34)
    b.limb(bush?new V():fork,joint,bush?.036:.068,.033)
    b.limb(joint,crown,.038,.012)
    for(let j=0;j<(bush?4:6);j++) {
      const dir=j*2.4+a
      const tip=crown.clone().add(polar(dir,rand()*.35+.07,rand()*.57-.23))
      b.limb(crown,tip,.017,.005,0x735332,4)
      const light=.55+rand()*.32+t*.36
      for(let k=0;k<18;k++) {
        const angle=k*2.4+dir
        const dy=rand()*.44-.18
        const origin=tip.clone().lerp(crown,rand()*.52)
        b.leaf(origin,angle,.17+rand()*.21,dy,.055+rand()*.055,.056,tint(green,light*(.82+dy+rand()*.32)))
      }
    }
  }
  return b.geometry()
}

// Use the same branch centres at every distance, replacing sprays with leaf clusters.
function canopy(seed:number, bush:boolean) {
  const b=new Surface(), rand=lcg(seed)
  const green=[0x8dae41,0x648b42,0xaabb50,0x4f8056][seed%4]!
  const fork=bush?new V():new V(.08,1.02,-.06)
  if(!bush) {
    b.limb(new V(0,-.12,0),fork,.224,.126)
    for(let i=0;i<7;i++) rand() // root lengths in the detailed tree
  }
  const hull=new T.IcosahedronGeometry(1,0).getAttribute('position')
  for(let i=0;i<(bush?9:13);i++) {
    const a=i*2.4+rand()*.48, t=i/13
    const joint=polar(a,.24+rand()*.24,bush?.24:1.32+t*1.13)
    const crown=polar(a+.22,.47+rand()*.43-.35*t,bush?.45+rand()*.36:1.84+t*1.31+rand()*.34)
    b.limb(fork,joint,bush?.036:.068,.033,0x795037,4)
    b.limb(joint,crown,.038,.012,0x735332,4)
    for(let k=0;k<hull.count;k++) {
      const v=new V().fromBufferAttribute(hull,k)
      const color=tint(green,.62+.26*v.y+.3*t)
      b.indices.push(b.point(v.multiply(new V(.54,.45,.52)).add(crown),color))
    }
    // Keep the seeded sequence aligned with the detailed branch generator.
    for(let j=0;j<(bush?4:6)*(3+18*5);j++) rand()
  }
  return b.geometry()
}

const prototypes=new Map<number,T.BufferGeometry>()
export function gardenTree(variant=0,bush=false) {
  const id=(bush?4:0)+Math.abs(Math.round(variant))%4
  let g=prototypes.get(id)
  if(!g) { g=broadleaf(1940+id,bush); prototypes.set(id,g) }
  let proxy=prototypes.get(id+8)
  if(!proxy) { proxy=canopy(1940+id,bush); prototypes.set(id+8,proxy) }
  const group=new T.Group(), mesh=new T.Mesh(g,natural())
  weave(mesh.material,bush?16:10,.88)
  const distant=new T.Mesh(proxy,mesh.material)
  const lod=new T.LOD()
  mesh.castShadow=mesh.receiveShadow=true
  distant.castShadow=distant.receiveShadow=true
  lod.addLevel(mesh,0).addLevel(distant,bush?5:9,.12)
  group.add(lod)
  group.name=bush?'hazel':'building-tree'
  return group
}

// Smooth value noise sampled in world space so the seam at 2π is invisible.
function noise(x:number,z:number) {
  const i=Math.floor(x),j=Math.floor(z)
  const hash=(a:number,b:number)=> { const f=sin(a*127.1+b*311.7)*43758.5453; return f-Math.floor(f) }
  const smooth=(t:number)=>t*t*(3-2*t)
  const mix=T.MathUtils.lerp
  return mix(mix(hash(i,j),hash(i+1,j),smooth(x-i)),mix(hash(i,j+1),hash(i+1,j+1),smooth(x-i)),smooth(z-j))
}

// Split the instance buffer once. The renderer can then cull whole patches.
function patches(root:T.Object3D, source:T.InstancedMesh, size:number, range=0) {
  const cells=new Map<string,number[]>()
  const m=new T.Matrix4(), p=new V(), color=new T.Color()
  for(let i=0;i<source.count;i++) {
    source.getMatrixAt(i,m)
    p.setFromMatrixPosition(m)
    const key=`${Math.floor(p.x/size)},${Math.floor(p.z/size)}`
    if(!cells.has(key)) cells.set(key,[])
    cells.get(key)!.push(i)
  }
  for(const ids of cells.values()) {
    const mesh=new T.InstancedMesh(source.geometry,source.material,ids.length)
    mesh.name=source.name
    mesh.receiveShadow=source.receiveShadow
    ids.forEach((id,i)=>{
      source.getMatrixAt(id,m); mesh.setMatrixAt(i,m)
      source.getColorAt(id,color); mesh.setColorAt(i,color)
    })
    mesh.computeBoundingSphere()
    const sphere=mesh.boundingSphere!
    sphere.radius+=.1
    if(!range) { root.add(mesh); continue }
    const lod=new T.LOD()
    lod.position.copy(sphere.center)
    mesh.position.copy(sphere.center).negate()
    lod.addLevel(mesh,0).addLevel(new T.Group(),range+sphere.radius)
    root.add(lod)
  }
  source.dispose()
}

export function mountainValley(root:T.Object3D) {
  const land=new Surface(), rand=lcg(2067)
  const sectors=192
  for(let layer=0;layer<3;layer++) {
    const radius=[47,91,153][layer]!, width=[52,80,108][layer]!, height=[17,45,82][layer]!
    const start=land.p.length/3
    for(let j=0;j<=24;j++) for(let i=0;i<sectors;i++) {
      const a=i*2*PI/sectors, t=j/24
      const v=polar(a,radius+t*width,0)
      if(v.z>0) v.z+=18*T.MathUtils.smoothstep(v.z,25,43)*(1-T.MathUtils.smoothstep(Math.abs(v.x),13,45))
      const ridge=1-Math.abs(t*2-1+.38*(noise(v.x/39,v.z/39)-.5))
      const rock=1-Math.abs(2*noise(v.x/15,v.z/15)-1)
      const detail=noise(v.x/5,v.z/5)
      v.y=-3+height*Math.max(0,ridge)*(.25+.86*noise(v.x/52,v.z/52)+.2*rock+.09*detail)
      const c=tint([0x618652,0x426958,0x51687a][layer]!)
      c.lerp(tint(0x85888b),T.MathUtils.smoothstep(v.y+rock*10,24,53))
      c.lerp(tint(0xe4edf0),T.MathUtils.smoothstep(v.y+detail*11,59,72))
      c.multiplyScalar(.76+detail*.23+rock*.13)
      const k=land.point(v,c), next=start+j*sectors+(i+1)%sectors
      if(j) land.quad(k-sectors,next-sectors,next,k)
    }
  }
  const slope=new T.MeshLambertMaterial({vertexColors:true,side:T.FrontSide})
  weave(slope,.54,.72)
  const terrain=new T.Mesh(land.geometry(),slope)
  terrain.name='valley-ridges'
  root.add(terrain)
  // Jagged whorls of spruce boughs. A light silhouette for distant stands.
  const pine=new Surface()
  pine.limb(new V(0,-.16,0),new V(0,4.9,0),.15,.018)
  // The outer grove starts at 27 m. Overlapping tiers preserve the silhouette.
  for(let j=0;j<6;j++) {
    const y=.85+j*.75,r=1.12-j*.174
    for(let i=0;i<7;i++) {
      const a=i*2*PI/7+j*2.4
      const c=tint(0x396954,.66+j*.058+rand()*.22)
      const k=pine.point(new V(0,y+.85,0),c)
      pine.point(polar(a-.57,r*.82,y+.06),c)
      pine.point(polar(a,r*(.82+rand()*.4),y-rand()*.24),c.clone().multiplyScalar(1.32))
      pine.point(polar(a+.57,r*.82,y+.06),c)
      pine.quad(k,k+1,k+2,k+3)
    }
  }
  const pineMat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})
  weave(pineMat,3.2,.80)
  const forest=new T.InstancedMesh(pine.geometry(),pineMat,460)
  const dummy=new T.Object3D()
  for(let i=0;i<forest.count;i++) {
    const a=rand()*PI*2,r=27+rand()*21
    const pos=polar(a,r,-.08)
    if(Math.abs(pos.x)<16 && pos.z > -31 && pos.z < 43 || Math.hypot(pos.x+30,pos.z-12)<5 || Math.hypot(pos.x-31,pos.z+14)<5) { i--; continue }
    const s=.48+noise(pos.x/12,pos.z/12)*.86+rand()*.54
    if(pos.z>32 && Math.abs(pos.x)<25) pos.z+=18*(i%7)/6
    dummy.position.copy(pos); dummy.scale.set(s*.92,s,s*.92); dummy.rotation.y=a*3
    dummy.updateMatrix(); forest.setMatrixAt(i,dummy.matrix)
    forest.setColorAt(i,tint(0xe7efdc,.64+rand()*.67))
  }
  forest.name='spruce-groves'
  patches(root,forest,16)
}

export function meadow(root:T.Object3D, allow:(x:number,z:number)=>boolean, ground:(x:number,z:number)=>number, clock:{value:number}) {
  const rand=lcg(82007)
  const grass=new Surface()
  for(let i=0;i<9;i++) {
    const a=i*2.4,h=.07+rand()*.15
    const base=polar(a,rand()*.1,-.009), side=polar(a+PI/2,.012,0)
    const mid=base.clone().add(polar(a,.025,h*.69))
    const k=grass.point(base.clone().sub(side),tint(0x38582c))
    grass.point(base.clone().add(side),tint(0x38582c))
    grass.point(mid.clone().add(side),tint(0x80a83e))
    grass.point(mid.clone().sub(side),tint(0x80a83e))
    grass.point(base.clone().add(polar(a,.056+rand()*.08,h)),tint(0xc3cc63))
    grass.quad(k,k+1,k+2,k+3); grass.indices.push(k+3,k+2,k+4)
  }
  function flower(hex:number,n:number) {
    const b=new Surface(), head=new V(.046,.273,0)
    b.limb(new V(0,-.01,0),head,.005,.003,0x558238,5)
    for(let i=0;i<5;i++) b.leaf(head.clone().multiplyScalar(.14+i*.127),i*2.4,.094,.052,.024,.024,tint(0x62913c))
    for(let i=0;i<n;i++) b.leaf(head,i*PI*2/n,.066,.024+rand()*.028,.108/n,-.008,tint(hex))
    b.limb(head,head.clone().add(new V(0,.022,0)),.024,0,0xffb416,9)
    return b
  }
  const mat=natural()
  mat.onBeforeCompile=shader=>{
    shader.uniforms.uBreeze=clock
    shader.vertexShader='uniform float uBreeze;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      vec2 p = instanceMatrix[3].xz;
      float dist = length((modelViewMatrix * instanceMatrix[3]).xyz);
      transformed *= 1.0 - smoothstep(7.0,10.0,dist);
      float wave = sin(dot(p, vec2(.93,.47)) + uBreeze*1.7) + .36*sin(3.2*uBreeze+p.y*3.);
      transformed.xz += vec2(.28,.12)*wave*pow(max(transformed.y,0.),2.);`)
  }
  const dummy=new T.Object3D()
  const types=[grass,flower(0xfff7df,11),flower(0xffbd26,7),flower(0xbd98f3,5),flower(0xf88889,6)]
  weave(mat,32,.83)
  types.forEach((type,id)=>{
    const batch=new T.InstancedMesh(type.geometry(),mat,id?320:5200)
    batch.name=id?'wildflowers-'+id:'meadow-grass'
    batch.receiveShadow=true
    let count=0
    for(let i=0;i<(id?135:1600)&&count<batch.count;i++) {
      const x=(rand()-.5)*32,z=(rand()-.5)*46
      if(!allow(x,z)) continue
      const spread=id?.44:1.12
      for(let j=0;j<(id?9:16)&&count<batch.count;j++) {
        const a=rand()*PI*2,d=spread*rand(), px=x+d*cos(a),pz=z+d*sin(a)
        if(!allow(px,pz)) continue
        dummy.position.set(px,ground(px,pz),pz)
        dummy.rotation.set(0,rand()*PI*2,id?(rand()-.5)*.48:0)
        dummy.scale.setScalar((id?.65:.45)+rand()*.61)
        dummy.updateMatrix(); batch.setMatrixAt(count,dummy.matrix)
        batch.setColorAt(count,tint(0xffffff,.74+rand()*.39)); count++
      }
    }
    batch.count=count
    patches(root,batch,5,10)

    // 独立种子，扩展林缘时不改变镇内原有的花簇。
    const edge=lcg(3810+id)
    const border=new T.InstancedMesh(batch.geometry,mat,id?120:1300)
    border.name='pasture-'+batch.name
    border.receiveShadow=true
    let used=0
    for(let j=0;j<400 && used<border.count;j++) {
      const z=20+edge()*37
      const side=edge()<.5?-1:1
      const x=side*(z<29?10.05+edge()*1.95:z<41?2.55+edge()*1.35:6.8+edge()*4.9)
      for(let k=0;k<10 && used<border.count;k++) {
        const px=x+(edge()-.5)*.95,pz=z+(edge()-.5)*1.45
        const ax=Math.abs(px)
        if(pz<29 && ax<10.2) continue
        if(pz>=29 && pz<41 && (ax>4.25 || Math.abs(pz-31)<1.2 || Math.abs(pz-37)<1.2 || (px<0 && Math.abs(pz-39)<1.2))) continue
        if(pz>=41 && (ax<6.6 || (ax<8.3 && Math.abs(pz-50)<1.6))) continue
        dummy.position.set(px,.003,pz)
        dummy.rotation.set(0,edge()*2*PI,(edge()-.5)*.3)
        dummy.scale.setScalar((id?.67:.48)+edge()*.5)
        dummy.updateMatrix();border.setMatrixAt(used,dummy.matrix)
        border.setColorAt(used++,tint(0xfff6df,.82+.3*edge()))
      }
    }
    border.count=used
    patches(root,border,6,10)
  })
}
