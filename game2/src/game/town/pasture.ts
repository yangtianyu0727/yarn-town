import * as T from 'three'
import { weave } from './wool'
import type { AABB } from './player'
import { Avatar } from './avatar'

export const names = ['奶糖','可可','云朵','杏仁','芝麻','芋圆','椰蓉','糯米']
export const dyes = ['莓果红','湖水蓝','向日黄']
export const paints = [0xe25369,0x39a4be,0xffb932]
export const shops = ['溪水洗毛房','花瓣染坊','风车纺线厂','彩梭织造坊']
export const stage = (step:number) => step < 2 ? step : 2 + (step-2)%7
export const stalls = [[-5.4,31],[5.4,31],[5.4,37],[-5.4,37],[-3.3,39]] as const
export const gate = [0,45.4] as const
export type Pose = [number,number,number,number]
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
  x = 0; z = 25; yaw = 0; cameraYaw = 0; clockOffset = 0
  escort = -1
  online = false
  private parts = new Map<T.BufferGeometry,T.Mesh[]>()
  private cube = new T.BoxGeometry()
  private ball = new T.SphereGeometry(1,12,9)
  private timber = new T.MeshStandardMaterial({roughness:.93})
  private fleece = new T.MeshStandardMaterial({roughness:1})
  private friends = new Map<string,{avatar:Avatar, target:T.Vector3, angle:number}>()
  private rotors:T.Group[]=[]
  private lambs:ReturnType<Pasture['lamb']>[]=[]
  private marker = new T.Mesh(new T.RingGeometry(.48,.54,40),new T.MeshBasicMaterial({color:0xffe059,side:T.DoubleSide}))
  selected=0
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
    shops.forEach((name,i)=>{
      const [a,z]=stalls[i]!, side=Math.sign(a), x=side*8.2
      const roof=[0x318c92,0xcd5866,0xd38330,0x7961a4][i]!
      block(x,z,4.4,4,4.4); block(a,z,1.3,1.65,1)
      this.box(x,1.32,z,4.4,2.64,4,0xffdfa2)
      this.box(x,.19,z,4.48,.38,4.08,0x996958)
      this.box(x+side,3.25,z-1, .66,2.2,.64,0xaf6452)
      this.box(x+side,4.32,z-1,.81,.22,.79,cream)
      for(const s of [-1,1]) {
        for(const end of [-1,1]) this.box(x+end*2.17,1.39,z+s*1.96,.17,2.78,.17,wood)
        for(let j=0;j<6;j++) this.box(x,3.92-j*.226,z+s*(.23+j*.43),5.16,.22,.59,roof).rotation.x=s*.49
        this.box(x,2.7,z+s*2.41,5.24,.16,.17,cream)
        for(const end of [-1,1]) {
          this.box(x+end,1.48,z+s*2.04,1.15,1.24,.13,wood)
          for(const k of [-1,1]) this.box(x+end+k*.245,1.48,z+s*2.12,.42,1.03,.06,0xffc568)
        }
        this.box(x-side*2.24,1.35,z+s*1.4,.15,1.36,.81,wood)
        this.box(x-side*2.34,1.35,z+s*1.4,.08,1.12,.64,0xffc568)
      }
      for(let j=0;j<9;j++) this.box(x,2.68+j*.15,z,4.4,.16,4-j*.44,cream)
      this.box(x-side*2.21,1.04,z,.17,2.08,1.45,wood)
      // 半木山墙、瓦脊、拱窗、条纹雨篷和挑檐灯
      const front=x-side*2.38
      this.box(x,4.06,z,5.32,.21,.24,wood)
      for(const k of [-1,1]) {
        this.box(front,3.31,z+k*1.18,.21,.17,2.78,wood).rotation.x=k*.49
        this.box(front,1.36,z+k*1.4,.12,.079,.92,wood)
        this.box(front,1.36,z+k*1.4,.12,1.17,.065,wood)
        this.box(front,.71,z+k*1.4,.35,.13,1.08,cream)
        this.box(front-side*.23,2.13,z+k*1.75,.21,.34,.21,0xffbf48)
        for(const y of [1.93,2.32])this.box(front-side*.23,y,z+k*1.75,.29,.07,.29,wood)
        for(let j=0;j<6;j++)this.box(x-2+j*.8,.35,z+k*2.09,.75,.24,.1,j%2?0xbd9378:0xd8ae8d)
        for(const u of [-1,1])this.box(x+u*1.55,1.4,z+k*2.12,.17,1.38,.13,roof)
      }
      for(let j=0;j<11;j++){
        const shade=j%2?cream:roof
        this.box(front-side*.46,2.12,z+(j-5)*.206,1.2,.085,.21,shade).rotation.z=side*.24
        this.box(front-side*1.03,1.93,z+(j-5)*.206,.09,.17,.21,shade)
      }
      if(i!==2)for(let j=0;j<16;j++){
        const a=j*Math.PI/8
        this.box(front,3.23+.37*Math.cos(a),z+.37*Math.sin(a),.15,.1,.17,wood).rotation.x=-a
        this.box(front+side*.06,3.23,z,.08,.69,.11,0xffbe58).rotation.x=a
      }
      this.sign(name,front-side*.15,2.61,z,-side)
      this.box(a,.42,z,1.28,.84,1.64,wood)
      this.box(a,.88,z,1.34,.12,1.7,cream)
      if(i<2) for(let j=-1;j<=1;j++) this.box(a,.955,z+j*.51,1.16,.05,.45,i?paints[j+1]!:0x72d7eb)
      if(i===2) {
        const hub=new T.Group();hub.position.set(x-side*2.42,3.4,z);this.root.add(hub);this.rotors.push(hub)
        for(let j=0;j<4;j++) {
          const blade=new T.Mesh(this.cube,new T.MeshStandardMaterial({color:j%2?cream:roof}))
          blade.scale.set(.12,.27,.86);blade.rotation.x=j*Math.PI/2;blade.position.set(0,-Math.sin(blade.rotation.x)*.56,Math.cos(blade.rotation.x)*.56);hub.add(blade)
        }
      }
      if(i>=2) for(let j=0;j<9;j++) this.box(a,1.09,z-.68+j*.17,.88,.32,.15,paints[j%3]!)
    })
    this.box(-3.3,.45,39,2,.9,1,wood);block(-3.3,39,2,1,1)
    this.box(-3.3,1.02,39,2.18,.24,1.14,cream);this.sign('围巾收货台',-3.3,1.55,39,0)
    for(const [geo,items] of this.parts) {
      const group=new T.InstancedMesh(geo,this.timber,items.length)
      items.forEach((m,i)=>{m.updateMatrix();group.setMatrixAt(i,m.matrix);group.setColorAt(i,m.userData.tint)})
      group.castShadow=group.receiveShadow=true;this.root.add(group)
    }
    this.parts.clear()
    this.lambs=names.map((_,i)=>this.lamb(i))
  }
  private box(x:number,y:number,z:number,w:number,h:number,d:number,c:number){
    const m=new T.Mesh(this.cube,this.timber);m.position.set(x,y,z);m.scale.set(w,h,d);m.userData.tint=new T.Color(c)
    if(!this.parts.has(this.cube)) this.parts.set(this.cube,[])
    this.parts.get(this.cube)!.push(m);return m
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
    const shadow=new T.Mesh(new T.CircleGeometry(.39,18),new T.MeshBasicMaterial({color:0x443126,transparent:true,opacity:.24,depthWrite:false}));shadow.rotation.x=-Math.PI/2;shadow.position.y=.017;root.add(shadow)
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
  peers(peers:Record<string,Pose>,me:string){
    for(const [id,f] of this.friends) if(!peers[id]) {this.root.remove(f.avatar.group,f.avatar.fx);this.friends.delete(id)}
    for(const [id,[x,z,a]] of Object.entries(peers)) {
      if(id===me) continue
      let f=this.friends.get(id)
      if(!f){
        f={avatar:new Avatar(),target:new T.Vector3(),angle:a};this.friends.set(id,f);this.root.add(f.avatar.group,f.avatar.fx);f.avatar.group.position.set(x,0,z)
      }
      f.target.set(x,0,z);f.angle=a
    }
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
    for(const {avatar,target,angle} of this.friends.values()) {
      const p=avatar.group.position;avatar.group.rotation.y=angle;const d=p.distanceTo(target);p.lerp(target,1-Math.exp(-dt*4));avatar.update(dt,Math.min(2.2,d*4))
    }
    const time=(Date.now()+this.clockOffset)/1000
    for(const r of this.rotors) r.rotation.x=time*.65
    this.lambs.forEach(({root,pose},i)=>{
      const s=stage(this.progress.steps[i]!),t=time+i*3.2, wild=s===0
      if(i>=this.progress.steps.length){root.visible=false;return}
      const dir=i<4?1:-1
      const x=wild?dir*(3.9+4.4*(i%2)+1.4*Math.sin(.69*t)):s===1?-5.25+i*1.5:-4.8+3.2*(i%4)
      const z=wild?22.3+4*((i%4)>>1)+1.36*Math.sin(.9*t):s===1?42:47.5+5*(i>>2)+.38*Math.sin(t)
      if(s===1 && (i===this.escort || (!this.online && i===this.selected))) {
        // Hug the lamb against the character's chest, away from the feet and rails.
        root.scale.setScalar(.65)
        root.position.set(pos.x-.36*Math.sin(yaw),.52,pos.z-.36*Math.cos(yaw))
      } else {
        root.scale.setScalar(1);root.position.set(x,0,z)
      }
      root.visible=pos.distanceToSquared(root.position)<22**2
      if(!root.visible) return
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
