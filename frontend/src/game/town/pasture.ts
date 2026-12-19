import * as T from 'three'
import { buildAteliers } from './hamlet'
import { weave } from './wool'
import type { AABB } from './player'
import { unstick } from './collision'
export const names = ['奶糖','可可','云朵','杏仁','芝麻','芋圆','椰蓉','糯米']
import { paints } from '../neighborhood'
export { dyes, paints } from '../neighborhood'
export const shops = ['溪水洗毛房','花瓣染坊','风车纺线厂','彩梭织造坊']
export const stage = (step:number) => step < 2 ? step : 2 + (step-2)%7
export const stalls = [[-5.4,31],[5.4,31],[5.4,37],[-5.4,37],[-3.3,39]] as const
export const workshopSites = shops.map((name,i) => {
  const [a,z] = stalls[i]!
  return {name, x:Math.sign(a)*8.2, z}
})
export const gate = [0,45.4] as const
export interface Progress { steps:number[]; dyes:number[]; next?:number }
export function grow(p:Progress,now:number):Progress {
  if(p.steps.length>=names.length || now<(p.next??Infinity))return p
  return {steps:[...p.steps,0],dyes:[...p.dyes,0],next:now+15000+Math.random()*20000}
}
export const fresh = ():Progress => ({steps:[0,0,0,0],dyes:[0,0,0,0]})

// Static timber, wool curls and small details share geometry and instance colours.
export class Pasture {
  root = new T.Group()
  progress = fresh()
  x = 0; z = 25; yaw = 0; cameraYaw = 0
  private parts = new Map<T.BufferGeometry,T.Mesh[]>()
  private cube = new T.BoxGeometry()
  private ball = new T.SphereGeometry(1,12,9)
  private timber = new T.MeshStandardMaterial({roughness:.93})
  private fleece = new T.MeshStandardMaterial({roughness:1})
  private contact = new T.PlaneGeometry(1.02,1.32)
  private shade = new T.MeshBasicMaterial({color:0x382832,transparent:true,opacity:.36,depthWrite:false})
  private rotors:T.Group[]=[]
  private lambs:ReturnType<Pasture['lamb']>[]=[]
  private marker = new T.Mesh(new T.RingGeometry(.48,.54,40),new T.MeshBasicMaterial({color:0xffe059,side:T.DoubleSide}))
  selected=0
  private bodies:AABB[]=[]
  private playerBody:AABB={minX:0,maxX:0,minZ:0,maxZ:0,round:true}
  private avoid:AABB[]=[]
  readonly ateliersReady: Promise<void>
  constructor(root:T.Group, boxes:AABB[]) {
    this.root.name='南门牧场'; root.add(this.root)
    weave(this.timber,10,.55); weave(this.fleece,22,.95)
    this.marker.rotation.x=-Math.PI/2; this.root.add(this.marker)
    const wood=0x985837, cream=0xffe3ac
    const block=(x:number,z:number,w:number,d:number,h:number)=>boxes.push({minX:x-w/2,maxX:x+w/2,minZ:z-d/2,maxZ:z+d/2,h})
    const rail=(x:number,z:number,dx:number,dz:number)=>{
      const n=Math.ceil(Math.hypot(dx,dz)/1.45)
      for(let i=0;i<=n;i++) {
        const a=x+dx*i/n,b=z+dz*i/n
        this.box(a,.5,b,.17,1,.17,wood);this.box(a,1,b,.21,.1,.21,cream)
      }
      for(const y of [.32,.76]) this.box(x+dx/2,y,z+dz/2,Math.abs(dx)+.09,.15,Math.abs(dz)+.09,0xd69958)
      block(x+dx/2,z+dz/2,Math.abs(dx)+.21,Math.abs(dz)+.21,1.06)
    }
    rail(-8,44,6.5,0);rail(1.5,44,6.5,0);rail(-8,56,16,0)
    for(const side of [-1,1]) {
      rail(side*8,44,0,12)
      this.box(side*1.5,1.23,44,.2,2.46,.2,wood)
      for(const z of [43,49,55]) block(side*10,z,1.1,1.1,5)
      this.box(side*7,.27,50,1,.54,2,wood);block(side*7,50,1,2,.7)
      for(let i=0;i<7;i++) this.box(side*7,.56,49.16+i*.28,.91,.2,.24,0xecc35b).rotation.z=.15*Math.cos(i)
    }
    for(const x of [-6,0,6]) block(x,58,1.1,1.1,5)
    this.box(0,2.45,44,3.6,.3,.32,wood)
    this.sign('松林羊圈',0,2.43,43.8,0)
    const sites:[number,number,number][]=[]
    shops.forEach((name,i)=>{
      const [a,z]=stalls[i]!, side=Math.sign(a), x=workshopSites[i]!.x
      const roof=[0x318c92,0xcd5866,0xd38330,0x7961a4][i]!
      sites.push([x,z,roof])
      block(x,z,4.5,5,4.4); block(a,z,i===3?1.44:1.34,1.7,[1.3,1.32,1.53,1.84][i]!)
      block(x-side*2.22,z+1.62,.46,.86,.88)
      const front=x-side*2.22
      this.box(x,.085,z,4.5,.17,5,0xb88665)
      // 临街挑廊独立落柱，托住雨篷、灯笼和招牌。
      for(const k of [-1,1]) {
        if (k === -1) continue // 北侧留出进屋的门廊
        this.box(front,1.32,z+k*1.13,.15,2.64,.15,wood)
        this.box(front,2.3,z+k*1.39,.16,.12,.66,wood)
        this.box(front,2.02,z+k*1.6,.24,.38,.24,0xffbc4e)
        for(const h of [1.81,2.23])this.box(front,h,z+k*1.6,.3,.07,.3,wood)
        this.box(front,.33,z+k*1.62,.46,.42,.86,0xb06341)
        for(let j=0;j<5;j++) {
          const p=z+k*1.62+(j-2)*.15
          this.bead(front,.58,p,.16,.15,.13,0x638842)
          this.bead(front-side*.06,.71+.06*Math.sin(j*2),p,.084,.09,.087,j%2?cream:roof)
        }
      }
      this.box(front,2.54,z,.18,.21,2.53,wood)
      for(let j=0;j<11;j++){
        const shade=j%2?cream:roof
        this.box(front-side*.46,2.12,z+(j-5)*.206,1.2,.085,.21,shade).rotation.z=side*.24
        this.box(front-side*1.03,1.93,z+(j-5)*.206,.09,.17,.21,shade)
      }
      if(i===2)this.box(front,2.96,z,.18,1.14,.18,wood)
      this.sign(name,front-side*.15,2.61,z,-side)
      this.box(a,.42,z,1.28,.84,1.64,wood)
      this.box(a,.88,z,1.34,.12,1.7,cream)
      if(i===0){
        this.box(a,.99,z,1.23,.17,1.57,wood)
        this.box(a,1.08,z,1.1,.04,1.42,0x61cfe3)
        for(let j=0;j<14;j++)this.bead(a+.35*Math.sin(j*3),1.13+.05*Math.sin(j),z+.55*Math.cos(j*2),.11,.1,.11,j%3?0xfffaf0:0xc6f7ff)
      }
      if(i===1)for(let j=-1;j<=1;j++){
        const p=z+j*.52, dye=paints[j+1]!
        this.bead(a,1.05,p,.44,.24,.25,0x9b5131)
        this.bead(a,1.21,p,.36,.1,.21,dye)
        this.box(front,1.67,p,.08,.66-j*.15,.36,dye)
      }
      if(i===2) {
        const hub=new T.Group();hub.position.set(x-side*2.42,3.4,z);this.root.add(hub);this.rotors.push(hub)
        for(let j=0;j<4;j++) {
          const blade=new T.Mesh(this.cube,new T.MeshStandardMaterial({color:j%2?cream:roof}))
          blade.scale.set(.12,.27,.86);blade.rotation.x=j*Math.PI/2;blade.position.set(0,-Math.sin(blade.rotation.x)*.56,Math.cos(blade.rotation.x)*.56);hub.add(blade)
        }
      }
      if(i===2)for(let j=-1;j<=1;j++){
        const h=.38+.09*j
        for(const y of [.98,1+h])this.box(a,y,z+j*.49,.46,.065,.45,wood)
        this.bead(a,.99+h/2,z+j*.49,.21,h*.63,.21,paints[j+1]!)
      }
      if(i===3){
        for(const k of [-1,1])this.box(a,1.36,z+k*.69,.11,.94,.11,wood)
        this.box(a,1.77,z,.13,.13,1.56,wood)
        for(let j=-5;j<=5;j++){
          const p=z+j*.116, c=[roof,cream,0xe37a7e,0x65c5b1][(j+5)%4]!
          this.box(a,1.34,p,.045,.73,.116,c)
          this.box(a-side*.35,.98,p,.71,.04,.116,c)
          this.box(a-side*.7,.74,p,.04,.49,.116,c)
          this.box(a-side*.7,.46,p,.03,.11,.045,cream)
        }
      }
    })
    this.ateliersReady = buildAteliers(this.root,sites,()=>this.disposed)
    this.box(-3.3,.45,39,2,.9,1,wood);block(-3.3,39,2.18,1.14,1.8)
    this.box(-3.3,1.02,39,2.18,.24,1.14,cream);this.sign('织品收货台',-3.3,1.55,39,0)
    for(const [geo,items] of this.parts) {
      const group=new T.InstancedMesh(geo,this.timber,items.length)
      items.forEach((m,i)=>{m.updateMatrix();group.setMatrixAt(i,m.matrix);group.setColorAt(i,m.userData.tint)})
      group.castShadow=group.receiveShadow=true;this.root.add(group)
    }
    this.parts.clear()
    const canvas=document.createElement('canvas');canvas.width=canvas.height=64
    const ctx=canvas.getContext('2d')!
    const fade=ctx.createRadialGradient(32,32,0,32,32,32)
    fade.addColorStop(0,'#fff');fade.addColorStop(.44,'#ffffffbc');fade.addColorStop(1,'#ffffff00')
    ctx.fillStyle=fade;ctx.fillRect(0,0,64,64)
    this.shade.map=new T.CanvasTexture(canvas)
    this.lambs=names.map((_,i)=>this.lamb(i))
    this.bodies=names.map(()=>({minX:0,maxX:0,minZ:0,maxZ:0,h:1,round:true,active:false}))
    boxes.push(...this.bodies)
    this.avoid=[this.playerBody,...boxes.filter(b=>b.maxZ>19),...this.bodies]
  }
  private disposed=false
  dispose(){this.disposed=true}
  private bead(x:number,y:number,z:number,w:number,h:number,d:number,c:number){
    return this.box(x,y,z,w,h,d,c,this.ball)
  }
  private box(x:number,y:number,z:number,w:number,h:number,d:number,c:number,geo:T.BufferGeometry=this.cube){
    const m=new T.Mesh(geo,this.timber);m.position.set(x,y,z);m.scale.set(w,h,d);m.userData.tint=new T.Color(c)
    if(!this.parts.has(geo)) this.parts.set(geo,[])
    this.parts.get(geo)!.push(m);return m
  }
  private sign(text:string,x:number,y:number,z:number,dir:number){
    const canvas=document.createElement('canvas');canvas.width=512;canvas.height=112
    const c=canvas.getContext('2d')!;c.fillStyle='#693a29';c.fillRect(0,0,512,112);c.strokeStyle='#efb87b';c.setLineDash([10,6]);c.strokeRect(6,6,500,100)
    c.font='bold 65px sans-serif';c.textAlign='center';c.fillStyle='#fff2ca';c.fillText(text,256,79)
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace
    const m=new T.Mesh(new T.PlaneGeometry(2.16,.47),new T.MeshBasicMaterial({map}));m.rotation.y=dir?dir*Math.PI/2:Math.PI;m.position.set(x,y,z);this.root.add(m)
  }
  private lamb(i:number){
    const root=new T.Group(),head=new T.Group(),coat=new T.Group();root.add(head,coat);this.root.add(root)
    const skin=[0xffd4ab,0xb78269,0xffe2c9,0xe2ae83][i%4]!,fluff=[0xfff7e5,0xffdfba,0xfffaff,0xffedbd][i%4]!
    const pieces:T.Mesh[]=[]
    function dot(parent:T.Group,x:number,y:number,z:number,w:number,h:number,d:number,color:number){
      const m=new T.Mesh(geo,mat);m.position.set(x,y,z);m.scale.set(w,h,d);m.userData.tint=new T.Color(color);parent.add(m);pieces.push(m);return m
    }
    const geo=this.ball,mat=this.fleece
    head.position.set(0,.64,.33);coat.position.y=.48
    dot(root,0,.46,0,.285,.244,.39,fluff);dot(coat,0,0,0,.36,.315,.46,fluff)
    for(let j=0;j<22;j++) {
      const t=j*2.4,h=(j%5)*.31-.41,r=Math.sqrt(1-h*h)
      dot(coat,.28*Math.cos(t)*r,.25*h,.35*Math.sin(t)*r,.125,.125,.143,fluff)
    }
    dot(root,0,.52,-.445,.115,.115,.12,fluff);dot(head,0,0,0,.277,.262,.239,skin)
    dot(head,0,-.093,.187,.14,.099,.07,0xffe3ce);dot(head,0,-.051,.254,.041,.026,.018,0x573632)
    dot(head,0,-.245,.07,.23,.055,.19,paints[i%3]!);dot(head,0,-.27,.247,.058,.066,.059,0xf7ae28)
    const eyes:T.Mesh[]=[],ears:T.Mesh[]=[],legs:T.Mesh[]=[]
    for(const s of [-1,1]) {
      ears.push(dot(head,s*.303,.062,0,.163,.084,.072,skin));dot(head,s*.333,.047,.044,.102,.043,.038,0xf49794).rotation.z=-s*.28
      eyes.push(dot(head,s*.116,.026,.215,.047,.06,.032,0x291c29));dot(head,s*.106,.046,.245,.014,.014,.012,0xffffff)
      dot(head,s*.176,-.055,.178,.047,.024,.019,0xfb948b)
      for(const k of [-1,1]) {
        const leg=dot(root,s*.164,.174,k*.235,.068,.155,.07,skin);legs.push(leg)
        dot(root,s*.164,.061,k*.235,.074,.057,.078,0x603e39);legs.push(pieces.at(-1)!)
      }
    }
    for(let j=-2;j<=2;j++) dot(head,j*.097,.244-j*j*.019,.065,.115,.111,.144,fluff)
    const mesh=new T.InstancedMesh(geo,mat,pieces.length);mesh.frustumCulled=false
    pieces.forEach((p,j)=>mesh.setColorAt(j,p.userData.tint));root.clear();root.add(mesh)
    // Pose nodes are kept off-scene; one instanced draw per lamb.
    const rig=new T.Group();rig.add(head,coat);for(const p of pieces) if(!p.parent) rig.add(p)
    const shadow=new T.Mesh(this.contact,this.shade)
    shadow.rotation.x=-Math.PI/2;shadow.position.y=.017;root.add(shadow)
    return {root,pose:(t:number,moving:boolean,shorn:boolean)=>{
      const beat=Math.sin(t*7+i),breath=Math.sin(t*2+i)
      rig.position.y=moving?.035*Math.abs(beat):0;head.rotation.x=.09*breath+(moving?0:Math.pow(Math.max(0,Math.sin(t*.85+i)),6)*.7)
      coat.scale.setScalar(shorn?.71:.99+.02*breath)
      eyes.forEach(e=>e.scale.y=Math.cos(t*1.9+i)>.992?.009:.06)
      ears.forEach((e,j)=>e.rotation.z=(j?1:-1)*(.29+.09*beat))
      legs.forEach((l,j)=>l.position.y=(j%2?.061:.174)+(moving?.084*Math.max(0,beat*([0,3].includes(j>>1)?1:-1)):0))
      rig.updateMatrixWorld();pieces.forEach((p,j)=>mesh.setMatrixAt(j,p.matrixWorld));mesh.instanceMatrix.needsUpdate=true
    }}
  }
  target(i:number):readonly [number,number]{
    const s=stage(this.progress.steps[i]!)
    if(s===1) return gate
    if(s>=4) return stalls[s-4]!
    const p=this.lambs[i]!.root.position;return [p.x,p.z]
  }
  distance(i:number){const [x,z]=this.target(i);return Math.hypot(x-this.x,z-this.z)}
  // 追踪哪只羊由玩家选择，捕捉则只看身边实际出现的野生羊羔。
  nearestWild():number {
    let nearest=-1, best=1.55
    for (let i=0;i<this.progress.steps.length;i++) {
      if (this.progress.steps[i]!==0 || !this.lambs[i]!.root.visible) continue
      const d=this.distance(i)
      if (d<=best) {nearest=i;best=d}
    }
    return nearest
  }
  update(dt:number,pos:T.Vector3,yaw:number){
    this.x=pos.x;this.z=pos.z;this.yaw=yaw
    const time=Date.now()/1000
    const body=this.playerBody
    if(body){
      body.minX=pos.x-.42;body.maxX=pos.x+.42;body.minZ=pos.z-.42;body.maxZ=pos.z+.42
      for(const b of this.bodies??[])b.active=false
    }
    for(const r of this.rotors) r.rotation.x=time*.65
    this.lambs.forEach(({root,pose},i)=>{
      const s=stage(this.progress.steps[i]!),t=time+i*3.2, wild=s===0
      if(i>=this.progress.steps.length){root.visible=false;return}
      const dir=i<4?1:-1
      const x=wild?dir*(3.9+4.4*(i%2)+1.4*Math.sin(.69*t)):s===1?-5.25+i*1.5:-4.8+3.2*(i%4)
      const z=wild?22.3+4*((i%4)>>1)+1.36*Math.sin(.9*t):s===1?42:47.5+5*(i>>2)+.38*Math.sin(t)
      if(s===1 && i===this.selected) {
        // Hug the lamb against the character's chest, away from the feet and rails.
        root.scale.setScalar(.65)
        root.position.set(pos.x-.36*Math.sin(yaw),.52,pos.z-.36*Math.cos(yaw))
      } else {
        root.scale.setScalar(1);root.position.set(x,0,z)
      }
      root.visible=pos.distanceToSquared(root.position)<22**2
      if(!root.visible) return
      if(root.scale.x===1 && this.bodies?.[i]){
        const b=this.bodies[i]!,r=.62,p=root.position
        unstick(p,r,this.avoid??[])
        b.active=true;b.minX=p.x-r;b.maxX=p.x+r;b.minZ=p.z-r;b.maxZ=p.z+r
      }
      root.rotation.y=wild?Math.atan2(dir*.97*Math.cos(.69*t),1.22*Math.cos(.9*t)):Math.atan2(pos.x-x,pos.z-z)
      root.children[1]!.visible=root.scale.x===1
      pose(t,wild,s>=4)
    })
    const nearby=this.nearestWild()
    const marked=nearby<0?this.selected:nearby
    const [x,z]=this.target(marked)
    const s=stage(this.progress.steps[marked]!)
    this.marker.position.set(s>=4&&s<8?x-1.4*Math.sign(x):x,.022,s===8?z-1.3:z)
    this.marker.visible=this.z>19
  }
}
