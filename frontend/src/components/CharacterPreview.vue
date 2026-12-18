<script setup lang="ts">
import * as T from 'three'
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { characterModel, type Look } from '@/game/town/characters'
import { characterGait } from '@/game/town/characterGait'
const props=defineProps<Look>()
const canvas=ref<HTMLCanvasElement>()
const note=ref('')
const scene=new T.Scene(), camera=new T.OrthographicCamera(-1,1,1,-1,.01,10)
camera.position.set(0,.6,3)
camera.lookAt(0,.6,0)
const sun=new T.DirectionalLight(0xfff3e4,2.15)
sun.position.set(-3,5,5)
scene.add(sun,new T.HemisphereLight(0xfffaf0,0xffdfca,1.9))
let renderer:T.WebGLRenderer, observer:ResizeObserver, model:T.Group|undefined
let version=0, angle=Math.PI, lastX=0
const walking=ref(false)
let gait:ReturnType<typeof characterGait>|undefined
let frame=0, start=0
function animate(now:number){
  if(!walking.value)return
  gait?.pose((Math.max(0,now-start)/820)%1,.45,1,0,0)
  renderer.render(scene,camera)
  frame=requestAnimationFrame(animate)
}
function togglePose(){
  walking.value=!walking.value
  if(walking.value){
    start=performance.now()
    frame=requestAnimationFrame(animate)
  }else{
    cancelAnimationFrame(frame)
    gait?.pose(0,.45,0,0,0)
    draw()
  }
}
function draw(){
  const {clientWidth:w,clientHeight:h}=canvas.value!
  if(!w||!h)return
  renderer.setSize(w,h,false)
  camera.top=Math.max(.69,.41*h/w)
  camera.bottom=-camera.top
  camera.right=camera.top*w/h
  camera.left=-camera.right
  camera.updateProjectionMatrix()
  if(model)model.rotation.y=angle
  renderer.render(scene,camera)
}
function release(root?:T.Group){
  root?.removeFromParent()
  root?.traverse(o=>{
    if(o instanceof T.SkinnedMesh)o.skeleton.dispose()
    if(o instanceof T.Mesh)o.material.dispose()
  })
}
async function change(){
  const ticket=++version
  note.value='正在试装…'
  try{
    const next=await characterModel(props)
    if(ticket!==version)return release(next)
    release(model)
    model=next
    gait=characterGait(model)
    scene.add(model)
    draw()
    note.value=''
  }catch{
    if(ticket===version)note.value='预览加载失败，请重新选择'
  }
}
function begin(e:PointerEvent){
  lastX=e.clientX
  canvas.value?.setPointerCapture(e.pointerId)
}
function drag(e:PointerEvent){
  if(!canvas.value?.hasPointerCapture(e.pointerId))return
  angle+=(e.clientX-lastX)*.015
  lastX=e.clientX
  draw()
}
onMounted(()=>{
  renderer=new T.WebGLRenderer({canvas:canvas.value!,antialias:true,alpha:true})
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  observer=new ResizeObserver(draw)
  observer.observe(canvas.value!)
  void change()
})
watch(()=>[props.character,props.variant],change)
onBeforeUnmount(()=>{
  version++
  cancelAnimationFrame(frame)
  observer?.disconnect()
  release(model)
  renderer?.dispose()
  renderer?.forceContextLoss()
})
</script>
<template>
  <div class="portrait">
    <canvas ref="canvas" :data-look="note?'':character+variant" aria-label="人物预览，左右拖动旋转" @pointerdown="begin" @pointermove="drag" />
    <small>{{note || '拖动旋转'}}</small>
    <button type="button" class="pose" :aria-pressed="walking" @click="togglePose">{{walking?'恢复站姿':'预览走路'}}</button>
  </div>
</template>
<style scoped>
.portrait{min-width:0;font-size:14px;color:#80573e}
canvas{display:block;width:100%;height:clamp(200px,34vh,300px);border-radius:14px;touch-action:pan-y;cursor:grab;margin-bottom:9px;background:radial-gradient(ellipse 28% 4% at 50% 93%,#74422b4d,transparent),linear-gradient(#f9d7b8,#fff3d8 83%,#e4c998 84%)}
.portrait .pose{margin:3px 0 0 6px;padding:4px 9px;border:1px solid #cda677;border-radius:12px;background:#fff9ec;color:#68452c;font:inherit;font-size:12px;cursor:pointer;box-shadow:none}
</style>
