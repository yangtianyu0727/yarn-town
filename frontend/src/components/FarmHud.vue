<script setup lang="ts">
import { computed, ref, onUnmounted, shallowRef } from 'vue'
import FarmCraft from './FarmCraft.vue'
import { type Pasture, type Progress, fresh, grow, stage, shops, names, dyes, paints } from '@/game/town/pasture'
const props=defineProps<{farm:Pasture,active:boolean}>()
const f=props.farm, key='yarn-pasture-v1'
const msg=ref("")
let solo=fresh()
try {
  const s=JSON.parse(localStorage.getItem(key)??'null')
  if(Array.isArray(s?.steps) && Array.isArray(s.dyes) && s.steps.length>=4 && s.steps.length<=8 && s.dyes.length===s.steps.length && s.steps.every((v:number)=>Number.isSafeInteger(v)&&v>=0) && s.dyes.every((v:number)=>Number.isInteger(v)&&v>=0&&v<dyes.length)) solo=s
} catch {msg.value='无法读取本机牧场存档'}
solo.next??=Date.now()+15000+Math.random()*20000
const emit=defineEmits<{craft:[on:boolean]; weave:[finish:()=>void]}>()
const crafting=ref(false)
import { useGame } from '@/stores/useGame'
const store=useGame()
function cancelCraft(){crafting.value=false;emit('craft',false)}
function finishCraft(color:number){
  cancelCraft();dye.value=color
  if(s.value===5 && store.order && color!==store.order.target){
    msg.value=`染色不符 · 0 金币，按 E 重染为${dyes[store.order.target]}`
    return
  }
  commitStep()
}
const product=computed(()=>store.order?.item.name ?? '委托织品')
const data=shallowRef(f.progress=solo), index=ref(0), taps=ref(0), dye=ref(0), distance=ref(0), outside=ref(false),arrow=ref('')
const actions=['抓住羊羔','送进羊圈','喂青草','剪羊毛','搓洗羊毛','浸染羊毛','转动纺轮','织造','整理旧织品']
const sites=['草甸','沿主路穿过工坊，进入松林羊圈','松林羊圈','松林羊圈',...shops,'织品收货台']
const materials=['野生','已捕获','待喂养','吃饱啦','原毛','净毛','彩色羊毛','毛线球','织品']
const patterns=['e','e','ee','e','efef','e','efef','e','e']
const step=computed(()=>data.value.steps[index.value]!),s=computed(()=>stage(step.value))
const pattern=computed(()=>patterns[s.value]!)
const delivered=computed(()=>data.value.steps.reduce((sum,n)=>sum+Math.max(0,Math.floor((n-2)/7)),0))
const ready=computed(()=>distance.value<=(s.value===1?1:s.value>=4?1.95:1.55))
function select(i:number){index.value=f.selected=i;taps.value=0;locate()}
const nearby=ref(-1)
function locate(){
  outside.value=f.z>19
  nearby.value=outside.value && props.active ? f.nearestWild() : -1
  distance.value=f.distance(index.value)
  const [x,z]=f.target(index.value),a=Math.atan2(x-f.x,f.z-z)+f.cameraYaw
  arrow.value='↑↗→↘↓↙←↖'[(Math.round(a*4/Math.PI)%8+8)%8]??''
  if(!ready.value || !outside.value || !props.active) taps.value=0
}
function apply(p:Progress){
  if(index.value>=p.steps.length)index.value=f.selected=0
  if(p.steps[index.value]!==step.value){taps.value=0;if(crafting.value)cancelCraft()}
  data.value=f.progress=p;locate()
}
function act(k:string){
  locate()
  if(crafting.value||!props.active||!outside.value)return
  if(k==='e' && nearby.value>=0) select(nearby.value)
  if(!ready.value)return
  if(k!==pattern.value[taps.value]){msg.value='按亮起的字母操作';return}
  msg.value=''
  if(++taps.value<pattern.value.length)return
  taps.value=0
  if((s.value===6||s.value===7) && store.order && !store.life.ready && data.value.dyes[index.value]!==store.order.target){
    const p={...solo,steps:[...solo.steps]}
    p.steps[index.value]=step.value-(s.value-5)
    solo=p;apply(p);msg.value=`颜色不符 · 0 金币，请回染坊重染为${dyes[store.order.target]}`
    try{localStorage.setItem(key,JSON.stringify(p))}catch{msg.value='无法保存，请勿刷新'}
    return
  }
  if(s.value===3||s.value===5){crafting.value=true;emit('craft',true);return}
  if(s.value===7){
    if(!store.order || store.life.ready){
      msg.value=store.life.ready?'按 J 送出已织好的物品':'先按 J 接一份委托';return
    }
    const i=index.value, original=step.value, recipient=store.order.id
    emit('weave',()=>{
      if(index.value!==i || step.value!==original || store.order?.id!==recipient)return
      if(store.weaveOrder(data.value.dyes[i]!))commitStep()
    })
    return
  }
  commitStep()
}
function commitStep(){
  const i=index.value
  const p={...solo,steps:[...solo.steps],dyes:[...solo.dyes]}
  p.steps[i]=step.value+1
  if(s.value===5)p.dyes[i]=dye.value
  if(s.value===7) p.steps[i]++ // 成品直接放入委托包，羊羔回到喂养阶段
  msg.value=s.value===8?'旧织品已整理':s.value===7?`${product.value}已装好，按 J 交付`:'已完成 · '+actions[s.value]
  solo=p;apply(p)
  try{localStorage.setItem(key,JSON.stringify(p))}catch{msg.value='无法保存，请勿刷新'}
}
function keyboard(e:KeyboardEvent){
  if(!props.active||e.repeat||e.ctrlKey||e.metaKey||e.altKey)return
  const k=e.key.toLowerCase()
  if(crafting.value){if(k==='escape')cancelCraft();return}
  if(!outside.value)return
  if(k==='q')select((index.value+1)%data.value.steps.length)
  if(k==='r'&&!taps.value)dye.value=(dye.value+1)%dyes.length
  if(k==='e'||k==='f')act(k)
}
locate();window.addEventListener('keydown',keyboard)
const timer=window.setInterval(()=>{
  locate()
  const next=grow(solo,Date.now())
  if(next!==solo){solo=next;apply(solo);msg.value=names[solo.steps.length-1]+' 来到了西侧草甸'
    try{localStorage.setItem(key,JSON.stringify(solo))}catch{msg.value='无法保存牧场'}
  }
},100)
onUnmounted(()=>{clearInterval(timer);window.removeEventListener('keydown',keyboard)})
</script>
<template>
  <FarmCraft v-if="crafting" :shear="s===3" :name="names[index]!" :initial="dye" @done="finishCraft" @cancel="cancelCraft" />
  <aside v-if="active && outside && !crafting" class="farm">
    <header><b>羊群 {{data.steps.length}}/8</b><span>已织造 {{delivered}} 件</span></header>
    <small v-if="store.order && !store.life.ready">委托指定 · {{dyes[store.order.target]}} {{product}}</small>
    <div v-if="nearby>=0" class="action">
      <p>身边的羊羔 · {{ names[nearby] }}</p>
      <button class="on" @click="act('e')">E 抓住{{ names[nearby] }}</button>
    </div>
    <template v-else>
      <p><button @click="select((index+1)%data.steps.length)">{{names[index]}} · Q 切换追踪</button> {{s>=6?dyes[data.dyes[index]!] : ''}}{{ materials[s] }}</p>
      <div v-if="!ready">{{arrow}} {{ s===0?(index<4?'东侧草甸':'西侧草甸'):sites[s] }} · {{distance.toFixed(1)}} m</div>
      <small v-if="s===1 && farm.z<41">从四座工坊中间穿过，沿路直走</small>
      <div v-if="s===5"><button :disabled="!!taps" @click="dye=(dye+1)%dyes.length">R 换色 · {{dyes[dye]}}</button></div>
      <div v-if="ready" class="action">{{s===7 ? (store.life.ready ? '按 J 交付' : store.order ? '缠毛线 · '+product : '按 J 接单') : actions[s]}} <button v-for="(letter,j) in pattern" :key="j" :class="{on:j===taps}" :disabled="j!==taps" @click="act(letter)">{{j<taps?'✓':letter.toUpperCase()}}</button></div>
      <small v-else>{{s===0?'靠近任意野生羊羔，按 E 捕捉':'走近后'+actions[s]}}</small>
      <div v-if="s===7||s===8" class="scarf" :style="{backgroundColor:'#'+paints[data.dyes[index]!]!.toString(16),width:(s===8?100:12+14*taps)+'%'}"></div>
    </template>
    <small v-if="msg">{{ msg }}</small>
  </aside>
</template>
<style scoped>
.farm{position:absolute;z-index:4;right:16px;bottom:24px;padding:13px 16px;background:#233e39e8;border:2px solid #fff3ca;color:#fff6df;box-shadow:0 5px 18px #19273444;border-radius:19px;font:14px/1.65 system-ui;max-width:calc(100% - 72px)}
header{display:flex;align-items:center;gap:8px}b{color:#ffdc92;font-size:16px}button{border:0;border-radius:12px;padding:6px 9px;background:#fff1cc;color:#603c22;font-weight:bold;cursor:pointer}button:disabled{opacity:.46;cursor:default}p{margin:6px 0}.on{background:#ffba59;box-shadow:0 0 0 2px white}.action button{margin:2px;padding:6px}small{display:block;color:#e0eeca}.scarf{height:13px;margin:6px 0;border-radius:3px;background-image:repeating-linear-gradient(90deg,transparent 0 9px,#fff7d6 9px 12px)}
@media(max-height:480px){.farm{bottom:6px;right:6px;max-width:calc(100% - 118px);transform-origin:right bottom;transform:scale(.82)}}
</style>
