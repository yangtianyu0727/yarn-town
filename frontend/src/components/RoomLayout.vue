<script setup lang="ts">
import { bedAvailable } from '@/game/town/bedframes'
import {computed,ref,onMounted,onBeforeUnmount,watch} from 'vue'
import * as T from 'three'
import {ROOM,type BuiltRoom} from '@/game/town/rooms'
import {FURNI,type FurniId} from '@/game/design'
import {useGame} from '@/stores/useGame'
import type {Layout} from '@/game/neighborhood'
const props=defineProps<{room:BuiltRoom}>()
const emit=defineEmits<{close:[];shop:[]}>()
const store=useGame(),room=props.room
const canvas=ref<HTMLCanvasElement>(), selected=ref<FurniId>(), turn=ref(0), note=ref('选择家具，点击地板摆放')
const owned=computed<FurniId[]>(()=>Array.from(new Set(store.owned.map(id=>id==='longSet'||id==='tableSet'?'table':id))).filter(id=>FURNI[id]))
const scene=new T.Scene(),camera=new T.OrthographicCamera(-3,3,3,-3,.01,40)
const ray=new T.Raycaster(),floor=new T.Plane(new T.Vector3(0,1,0),-ROOM.floorY)
const nodes=new Map<FurniId,T.Group>(), sizes=new Map<FurniId,T.Vector3>()
let renderer:T.WebGLRenderer,observer:ResizeObserver
const layout=computed(()=>store.life.layout??{})
function node(id:FurniId){
  if(!nodes.has(id)){
    const obj=room.piece(id)
    sizes.set(id,new T.Box3().setFromObject(obj,true).getSize(new T.Vector3()))
    nodes.set(id,obj);scene.add(obj)
  }
  return nodes.get(id)!
}
function draw(){
  if(!renderer)return
  for(const item of nodes.values())item.visible=false
  for(const [key,pos] of Object.entries(layout.value)){
    const item=node(key as FurniId)
    item.visible=true;item.rotation.y=pos.turn*Math.PI/2;item.position.set(pos.x,ROOM.floorY,pos.z)
  }
  renderer.render(scene,camera)
}
function select(id:FurniId){
  selected.value=id;turn.value=layout.value[id]?.turn??0
  note.value=`${FURNI[id].name} · 点击地板放置`
}
function footprint(id:FurniId,pos:Layout[string]){
  if(!nodes.has(id))node(id).visible=false
  const size=sizes.get(id)!,rot=pos.turn%2!==0
  return {x:(rot?size.z:size.x)/2,z:(rot?size.x:size.z)/2}
}
function place(x:number,z:number){
  const id=selected.value
  if(!id||!owned.value.includes(id))return
  const pos={x:Math.round(x*20)/20,z:Math.round(z*20)/20,turn:turn.value}
  const half=footprint(id,pos),rug=FURNI[id].slot==='floor'
  if(Math.abs(pos.x)+half.x>ROOM.w/2-.04||Math.abs(pos.z)+half.z>ROOM.d/2-.04){note.value='太靠近墙了，请往里移一点';return}
  if(!rug&&Math.abs(pos.x)<half.x+.48&&pos.z+half.z>-.17){note.value='请给进门留一条通道';return}
  for(const [key,p] of Object.entries(layout.value)){
    const other=key as FurniId
    if(other===id||(FURNI[other].slot==='floor')!==rug)continue
    const b=footprint(other,p)
    if(Math.abs(pos.x-p.x)<half.x+b.x&&Math.abs(pos.z-p.z)<half.z+b.z){note.value=`这里有${FURNI[other].name}，请换个位置`;return}
  }
  store.life.layout={...layout.value,[id]:pos};note.value=`${FURNI[id].name}已摆好 · 自动保存`
}
function click(e:PointerEvent){
  const rect=canvas.value!.getBoundingClientRect()
  ray.setFromCamera(new T.Vector2(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height),camera)
  if(!selected.value){
    const hit=ray.intersectObjects([...nodes.values()].filter(n=>n.visible),true)[0]
    let obj:T.Object3D|undefined=hit?.object
    while(obj&&obj.parent!==scene)obj=obj.parent??undefined
    if(obj)select(obj.name as FurniId)
    return
  }
  const p=ray.ray.intersectPlane(floor,new T.Vector3());if(p)place(p.x,p.z)
}
function rotate(){
  turn.value=(turn.value+1)%4
  const p=selected.value&&layout.value[selected.value]
  if(p)place(p.x,p.z)
}
function remove(){
  if(!selected.value)return
  const copy={...layout.value};delete copy[selected.value];store.life.layout=copy;note.value='已收回家具库'
}
let yaw=0, pitch=1.36
let drag:{id:number,x:number,y:number,startYaw:number,startPitch:number,moved:boolean}|undefined
const walls:T.Object3D[]=[]
function updateView(){
  const w=canvas.value!.clientWidth,h=canvas.value!.clientHeight
  if(!w||!h)return
  const x=Math.sin(yaw),z=Math.cos(yaw),radius=12*Math.cos(pitch)
  camera.position.set(radius*x,1.2+12*Math.sin(pitch),radius*z)
  camera.lookAt(0,1.2,0)
  // 取房间在镜头横向和纵向的投影范围，斜看时也能看到四角。
  const width=Math.abs(z)*ROOM.w+Math.abs(x)*ROOM.d
  const depth=Math.abs(x)*ROOM.w+Math.abs(z)*ROOM.d
  const height=depth*Math.sin(pitch)+ROOM.h*Math.cos(pitch)
  camera.top=Math.max((height+.65)/2,(width+.65)*h/(2*w));camera.bottom=-camera.top
  camera.right=camera.top*w/h;camera.left=-camera.right;camera.updateProjectionMatrix()
  for(const wall of walls){
    const p=wall.position
    wall.visible=!(Math.abs(p.x)>ROOM.w/2-.22 && p.x*x>.05 || Math.abs(p.z)>ROOM.d/2-.22 && p.z*z>.05)
  }
  draw()
}
function resetView(){yaw=0;pitch=1.36;updateView()}
function begin(e:PointerEvent){
  if(drag||e.button!==0)return
  canvas.value!.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,startYaw:yaw,startPitch:pitch,moved:false}
}
function move(e:PointerEvent){
  if(!drag||drag.id!==e.pointerId)return
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y
  if(!drag.moved && Math.hypot(dx,dy)<6)return
  drag.moved=true
  yaw=drag.startYaw-dx*.009
  pitch=T.MathUtils.clamp(drag.startPitch+dy*.006,.55,1.53)
  updateView()
}
function finish(e:PointerEvent){
  if(!drag||drag.id!==e.pointerId)return
  if(e.type==='pointerup')move(e)
  const tap=e.type==='pointerup'&&!drag.moved
  drag=undefined
  if(tap)click(e)
}
function resize(){
  const w=canvas.value!.clientWidth,h=canvas.value!.clientHeight
  if(!w||!h)return
  renderer.setSize(w,h,false)
  updateView()
}
onMounted(()=>{
  renderer=new T.WebGLRenderer({canvas:canvas.value,antialias:true,alpha:true})
  renderer.setPixelRatio(Math.min(2,devicePixelRatio))
  for(const part of room.group.children){
    if(part.name.startsWith('slot-')||part.name==='placed-items'||part.position.y>1.65)continue
    const copy=part.clone(true)
    walls.push(copy)
    scene.add(copy)
  }
  scene.add(new T.HemisphereLight(0xfff6df,0xffdbbe,1.65))
  const sun=new T.DirectionalLight(0xfffaf2,1.7);sun.position.set(-3,7,2);scene.add(sun)
  if(!store.life.layout){
    const initial:Layout={}
    for(const [slot,id] of room.furni){
      const holder=room.group.getObjectByName(`slot-${room.def.id}-${slot}`)!
      const local=holder.clone();const center=new T.Box3().setFromObject(local,true).getCenter(new T.Vector3())
      initial[id]={x:center.x,z:center.z,turn:Math.round(holder.rotation.y/(Math.PI/2))}
    }
    store.life.layout=initial
  }
  observer=new ResizeObserver(resize);observer.observe(canvas.value!);resize()
})
watch(layout,draw)
onBeforeUnmount(()=>{observer?.disconnect();renderer?.dispose();renderer?.forceContextLoss()})
</script>
<template>
<section class="layoutEditor">
  <main><canvas ref="canvas" @pointerdown="begin" @pointermove="move" @pointerup="finish" @pointercancel="finish" @lostpointercapture="finish" aria-label="拖动旋转视角，点击地板放置家具"/><div role="status">{{note}}</div></main>
  <aside><header>{{room.def.name}} · 布置</header><small>已购家具 · {{store.gems}} 金币</small>
  <small>左右拖动环视 · 上下拖动调节俯角</small>
  <button @click="resetView">重置视角</button>
  <div class="items"><button v-for="id in owned" :key="id" :data-piece="id" :disabled="!bedAvailable(id)" :aria-pressed="selected===id" @click="select(id)">{{FURNI[id].name}} {{layout[id]?'· 在屋内':''}}</button></div>
  <p v-if="!owned.length">家具库还是空的，先去商店挑一件吧。</p>
  <div class="tools"><button :disabled="!selected" @click="rotate">旋转 {{turn*90}}°</button><button :disabled="!selected||!layout[selected]" @click="remove">收回</button></div>
  <button @click="emit('shop')">家具商店</button><button class="done" @click="emit('close')">完成布置 · Esc</button></aside>
</section>
</template>
<style scoped>
.layoutEditor{position:absolute;inset:0;z-index:16;background:radial-gradient(ellipse at 34% 45%,#ffefcb,#b9d6be);display:grid;grid-template-columns:minmax(0,1fr) clamp(185px,25vw,315px);padding:2vmin;gap:12px;color:#62442e;pointer-events:auto}main{min-height:0;display:grid;grid-template-rows:minmax(0,1fr) auto;text-align:center}canvas{width:100%;height:100%;min-height:0;cursor:grab;touch-action:none}canvas:active{cursor:grabbing}main div{background:#fff8e8;padding:10px;border-radius:15px;font-size:14px}aside{display:flex;flex-direction:column;gap:10px;padding:16px;background:#fff7e4;border-radius:22px;overflow:auto;box-shadow:0 8px 26px #49391a24}header{font-weight:900;font-size:18px}.items,.tools{display:grid;gap:7px}.tools{grid-template-columns:1fr 1fr;margin-top:auto}button{border:0;background:#f6dfb8;padding:11px 6px;color:inherit;cursor:pointer;font:bold 14px system-ui;border-radius:12px}button:disabled{opacity:.5}button[aria-pressed=true],.done{background:#276956;color:white}@media(max-width:570px) and (orientation:portrait){.layoutEditor{grid-template-columns:1fr;grid-template-rows:minmax(0,1fr) 38vh}.items{grid-template-columns:1fr 1fr}aside{padding:10px}}
</style>
