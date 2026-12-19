<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import * as T from 'three'
import { DISTRICT, HOUSE_BY_ID } from '@/game/design'
import { loadHouse } from '@/game/town/houses'
import { markEntry, previewShell } from '@/game/town/hamlet'

const props = defineProps<{ home:string; color:string }>()
const canvas = ref<HTMLCanvasElement>()
const status = ref('正在布置小屋…')
const ready = ref(false)
const contextLost = ref(false)
const scene = new T.Scene(), camera = new T.OrthographicCamera(-5,5,5,-5,.01,100)
const sun = new T.DirectionalLight(0xffedd3,2.1)
sun.position.set(-4,7,5)
scene.add(sun,new T.HemisphereLight(0xfff8ee,0xdacac1,2))
const trim = new T.MeshStandardMaterial()
const shade = new T.Mesh(new T.BoxGeometry(1.76,.16,.88),trim)
const entry = new T.Group()
scene.add(shade,entry)
let renderer:T.WebGLRenderer | undefined, observer:ResizeObserver | undefined
let version=0, model:T.Group | undefined, span=8, center=3, angle=.27
let door:T.Mesh | undefined
function draw():boolean{
  if(!renderer || !model || contextLost.value) return false
  const {clientWidth:w,clientHeight:h}=renderer.domElement
  if(!w||!h)return false
  try{
    renderer.setSize(w,h,false)
    const extent=span/2*Math.max(1,h/w)
    camera.top=extent;camera.bottom=-extent;camera.right=extent*w/h;camera.left=-camera.right
    camera.position.set(32*Math.sin(angle),center+8,32*Math.cos(angle))
    camera.lookAt(0,center,0);camera.updateProjectionMatrix()
    trim.color.set(props.color)
    if(door && door.material instanceof T.MeshStandardMaterial)door.material.color.copy(trim.color)
    renderer.render(scene,camera)
    ready.value=true
    status.value=''
    return true
  }catch{
    ready.value=false
    status.value='预览暂不可用，请重试'
    return false
  }
}
function clearEntry(){
  entry.traverse(m=>{
    if(m instanceof T.Mesh){
      m.geometry.dispose()
      if(Array.isArray(m.material))m.material.forEach(material=>material.dispose())
      else m.material.dispose()
    }
  })
  entry.clear();door=undefined
}
async function change(){
  const current=++version, id=props.home, def=HOUSE_BY_ID[id]!
  status.value='正在布置小屋…'
  ready.value=false
  try {
    const district = DISTRICT.find(h=>h.id===id)
    let shell:T.Group, depth=district ? (def.rotY===0 ? district.hz : district.hx) : 0
    const north=id.startsWith('north')
    if(north || id.startsWith('m')) shell=await previewShell(id)
    else {
      const src=await loadHouse(id==='n1'?'h2':id==='n2'?'h4':id)
      if (!src.tris) throw new Error('住宅模型未就绪')
      shell=src.group.clone(true);shell.rotation.y=0;shell.position.set(0,.02,0)
      if(id.startsWith('n')) shell.scale.multiplyScalar(depth/Math.max(src.halfX,src.halfZ))
      else depth=src.halfX
    }
    if(current!==version)return
    if(model)scene.remove(model)
    model=shell;scene.add(shell);clearEntry()
    if(!id.startsWith('h')){
      markEntry(entry,{def:{...def,rotY:0},door:{x:0,z:depth,fx:0,fz:1},group:entry},-1)
      door=entry.children[0]?.children[1] as T.Mesh
    }
    shade.position.set(0,2.26,depth)
    const size=new T.Box3().setFromObject(shell,true).getSize(new T.Vector3())
    center=north?2.55:size.y*.49
    span=north?7.4:Math.max(size.y+.27*size.z,size.x+.27*size.z,5)*1.09
    angle=north ? .08 : .27
    draw()
  }catch{if(current===version){ready.value=false;status.value='暂时无法显示小屋，请重试'}}
}
function rotate(e:PointerEvent){
  if(canvas.value?.hasPointerCapture(e.pointerId)){
    angle+=e.movementX*.012;draw()
  }
}
function onContextLost(e:Event){
  e.preventDefault()
  contextLost.value=true
  ready.value=false
  status.value='预览暂不可用，正在恢复…'
}
function onContextRestored(){
  contextLost.value=false
  if(!draw())status.value='预览暂不可用，请重试'
}
function onVisibility(){if(!document.hidden)draw()}
function initializeRenderer(){
  const element=canvas.value!
  renderer=new T.WebGLRenderer({canvas:element,antialias:true,alpha:true})
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  observer=new ResizeObserver(draw)
  observer.observe(element)
  element.addEventListener('webglcontextlost',onContextLost)
  element.addEventListener('webglcontextrestored',onContextRestored)
  document.addEventListener('visibilitychange',onVisibility)
}
async function retry(){
  try{
    if(!renderer)initializeRenderer()
    await change()
  }catch{
    status.value='当前设备无法显示三维预览，请重试'
  }
}
onMounted(()=>{
  try{
    initializeRenderer()
    void change()
  }catch{status.value='当前设备无法显示三维预览，请重试'}
})
watch(()=>props.home,change)
watch(()=>props.color,draw)
onBeforeUnmount(()=>{
  version++
  observer?.disconnect()
  document.removeEventListener('visibilitychange',onVisibility)
  canvas.value?.removeEventListener('webglcontextlost',onContextLost)
  canvas.value?.removeEventListener('webglcontextrestored',onContextRestored)
  clearEntry();shade.geometry.dispose();trim.dispose()
  renderer?.dispose();renderer?.forceContextLoss()
})
</script>
<template>
  <figure>
    <div class="stage">
      <canvas ref="canvas" :data-home="ready?home:''" :aria-label="HOUSE_BY_ID[home]?.name+'三维预览'" :style="{opacity:ready?1:0}" @pointerdown="canvas?.setPointerCapture($event.pointerId)" @pointermove="rotate" />
      <span v-if="status">{{status}}<button v-if="status.includes('重试')" type="button" @click="retry">重试</button></span>
    </div>
    <figcaption><strong>{{HOUSE_BY_ID[home]?.name}}</strong><small>左右拖动旋转</small></figcaption>
  </figure>
</template>
<style scoped>
figure{margin:0;min-width:0;background:#fffaf0;border-radius:18px;padding:7px 7px 12px;box-shadow:0 1px 5px #91592325}
.stage{position:relative;overflow:hidden;border-radius:13px;background:radial-gradient(ellipse 36% 10% at 50% 82%,#674a324f,transparent),linear-gradient(#b2e2e9,#fff3d5 69%,#d6e8ad 70%,#b3d496);height:clamp(180px,34vh,300px)}
canvas{display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab}canvas:active{cursor:grabbing}
.stage span{position:absolute;inset:0;display:grid;place-items:center;font-size:13px}
figcaption{display:flex;align-items:center;justify-content:center;gap:10px;margin-top:9px}small{font-size:12px;color:#825f49}
</style>
