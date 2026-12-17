<script setup lang="ts">
import { computed, ref, onUnmounted, shallowRef } from 'vue'
import { createWorkBuddyCloud } from '@tencent-ai/workbuddy-cloud-sdk'
import FarmCraft from './FarmCraft.vue'
import { type Pasture, type Progress, type Pose, fresh, grow, stage, shops, names, dyes, paints } from '@/game/town/pasture'
const props=defineProps<{farm:Pasture,active:boolean}>()
const f=props.farm, key='yarn-pasture-v1'
const msg=ref(''),room=ref(''),invite=ref(''),panel=ref(false),count=ref(0)
const publicConfig={resourceId:'wbcs_j0nqE3GQn1zQIT2EERkGPO',endpoint:'https://yarn-town-farm.app.workbuddy.host',oauthRelayBaseUrl:'https://www.workbuddy.cn/v2/as/genie-baas/oauth',publishableKey:'wbpk_Ro03e99ACPLbKECqO4gemT_FDJZrdiAv7I4Lh9S0bRgdyp6NhkiCnu5'}
const cloudEntry=location.origin===publicConfig.endpoint
const actor=Array.from(crypto.getRandomValues(new Uint8Array(8)),v=>v.toString(16).padStart(2,'0')).join('')
let cloud:ReturnType<typeof createWorkBuddyCloud>|undefined
let solo=fresh()
try {
  const s=JSON.parse(localStorage.getItem(key)??'null')
  if(Array.isArray(s?.steps) && Array.isArray(s.dyes) && s.steps.length>=4 && s.steps.length<=8 && s.dyes.length===s.steps.length && s.steps.every((v:number)=>Number.isSafeInteger(v)&&v>=0) && s.dyes.every((v:number)=>[0,1,2].includes(v))) solo=s
} catch {msg.value='无法读取本机牧场存档'}
solo.next??=Date.now()+15000+Math.random()*20000
const emit=defineEmits<{craft:[on:boolean];weave:[]}>()
const crafting=ref(false)
let pending=-1
function cancelCraft(){crafting.value=false;emit('craft',false)}
function finishCraft(color:number){cancelCraft();dye.value=color;commitStep()}
function cancelWeave(){pending=-1}
function finishWeave(){if(pending===step.value && s.value===7){pending=-1;commitStep()}}
defineExpose({finishWeave,cancelWeave})
const data=shallowRef(f.progress=solo), index=ref(0), taps=ref(0), dye=ref(0), distance=ref(0), outside=ref(false),arrow=ref('')
const actions=['抓住羊羔','送进羊圈','喂青草','剪羊毛','搓洗羊毛','浸染羊毛','转动纺轮','缠毛线闯关织围巾','交付围巾']
const sites=['草甸','沿主路穿过工坊，进入松林羊圈','松林羊圈','松林羊圈',...shops,'围巾收货台']
const materials=['野生','已捕获','待喂养','吃饱啦','原毛','净毛','彩色羊毛','毛线球','围巾']
const patterns=['e','e','ee','e','efef','e','efef','e','e']
const step=computed(()=>data.value.steps[index.value]!),s=computed(()=>stage(step.value))
const pattern=computed(()=>patterns[s.value]!)
const delivered=computed(()=>data.value.steps.reduce((sum,n)=>sum+Math.max(0,Math.floor((n-2)/7)),0))
const ready=computed(()=>distance.value<=(s.value===1?1:s.value>=4?1.95:1.55))
let busy=false,closed=false,nextPoll=0,fail=false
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
const connecting=ref(false)
const number=computed(()=>invite.value.replace(/\s/g,'').toUpperCase())
const valid=computed(()=>/^(\d{10}|[A-F0-9]{16})$/.test(number.value))
function enter(create=false){
  if(busy||room.value)return
  if(!create&&!valid.value){msg.value='请输入 10 位数字房间号';return}
  const code=create?'':number.value
  if(!cloudEntry){
    if(!navigator.onLine){msg.value='请连接网络后再联机';return}
    msg.value='正在进入在线牧场…'
    location.assign(publicConfig.endpoint+'/#farm='+(code||'new'))
    return
  }
  msg.value=create?'正在创建房间…':'正在加入房间…'
  connecting.value=true
  void sync(code).finally(()=>{connecting.value=false})
}
async function sync(code:string,i=-1){
  if(busy) return
  busy=true
  try {
    cloud??=createWorkBuddyCloud({endpoint:publicConfig.endpoint,oauthRelayBaseUrl:publicConfig.oauthRelayBaseUrl,publishableKey:publicConfig.publishableKey})
    // SDK 默认 schema 不包含自定义函数；在此声明已部署的 RPC 参数。
    const db=cloud.database as unknown as {rpc(name:'farm_tick',args:{invite:string;actor:string;px:number;pz:number;facing:number;sheep:number;expected:number;dye:number}):Promise<{data:unknown;error:{message:string}|null}>}
    const {data:res,error}=await db.rpc('farm_tick',{invite:code,actor,px:f.x,pz:f.z,facing:Math.atan2(Math.sin(f.yaw),Math.cos(f.yaw)),sheep:i,expected:data.value.steps[i]??0,dye:dye.value})
    if(closed)return
    if(error||!res) throw new Error(error?.message)
    if(i===-2)return
    const p=res as Progress & {code:string;peers:Record<string,Pose>;accepted:boolean;time:number}
    if(!room.value){panel.value=!code;taps.value=0;msg.value=code?'已加入房间 '+p.code:'把房间号发给好友，一起经营';fail=false}
    if(!room.value) f.clockOffset=p.time*1000-Date.now()
    f.online=true
    if(i>=0 && p.accepted && p.steps[i]===1) f.escort=i
    room.value=invite.value=p.code;count.value=Object.keys(p.peers).length
    if(fail)msg.value='已恢复同步'
    fail=false
    if(i>=0)msg.value=p.accepted?'已完成 · '+actions[stage(p.steps[i]!-1)]:'好友已完成这一步'
    apply({steps:p.steps,dyes:p.dyes});f.peers(p.peers,actor)
  } catch(e){
    fail=true
    msg.value=String(e).includes('unknown room')?'房间码有误':String(e).includes('room full')?'房间已满':room.value?'同步中断，正在重连':!cloudEntry?'当前入口无法连接，请使用牧场云端版':'连接失败，请重试'
  } finally {
    busy=false;nextPoll=Date.now()+(fail?4000:850)
    if(i===-2){f.escort=-1;f.online=false;f.clockOffset=0;room.value='';count.value=0;f.peers({},actor);apply(solo);msg.value='已返回单人牧场';fail=false;taps.value=0}
  }
}
function act(k:string){
  locate()
  if(panel.value||crafting.value||!props.active||!outside.value)return
  if(room.value&&(fail||busy)){msg.value=fail?'等待重连':'同步中，请稍后再按';return}
  if(k==='e' && nearby.value>=0) select(nearby.value)
  if(!ready.value)return
  if(k!==pattern.value[taps.value]){msg.value='按亮起的字母操作';return}
  msg.value=''
  if(++taps.value<pattern.value.length)return
  taps.value=0
  if(s.value===3||s.value===5){crafting.value=true;emit('craft',true);return}
  if(s.value===7){pending=step.value;emit('weave');return}
  commitStep()
}
function commitStep(){
  const i=index.value
  if(room.value){void sync(room.value,i);return}
  const p={...solo,steps:[...solo.steps],dyes:[...solo.dyes]}
  p.steps[i]=step.value+1
  if(s.value===5)p.dyes[i]=dye.value
  msg.value=s.value===8?'围巾交付成功！可以再次喂养':s.value===7?'围巾织好啦，去收货台交付吧':'已完成 · '+actions[s.value]
  solo=p;apply(p)
  try{localStorage.setItem(key,JSON.stringify(p))}catch{msg.value='无法保存，请勿刷新'}
}
function toggle(){panel.value=!panel.value;if(panel.value&&document.pointerLockElement)document.exitPointerLock()}
function keyboard(e:KeyboardEvent){
  if(!props.active||e.repeat||e.ctrlKey||e.metaKey||e.altKey)return
  const k=e.key.toLowerCase()
  if(crafting.value){if(k==='escape')cancelCraft();return}
  if(k==='escape'){panel.value=false;return}
  if(e.target instanceof HTMLInputElement)return
  if(k==='m'){toggle();return}
  if(panel.value||!outside.value)return
  if(k==='q')select((index.value+1)%data.value.steps.length)
  if(k==='r'&&!taps.value)dye.value=(dye.value+1)%3
  if(k==='e'||k==='f')act(k)
}
locate();window.addEventListener('keydown',keyboard)
const request=location.hash.match(/^#farm=(new|\d{10}|[A-F0-9]{16})$/)?.[1]
if(cloudEntry && request){
  history.replaceState(null,'',location.pathname+location.search)
  panel.value=true
  invite.value=request==='new'?'':request
  enter(request==='new')
}
const timer=window.setInterval(()=>{
  locate()
  if(room.value){if(!busy && Date.now()>=nextPoll && !document.hidden && !crafting.value && pending<0)void sync(room.value);return}
  const next=grow(solo,Date.now())
  if(next!==solo){solo=next;apply(solo);msg.value=names[solo.steps.length-1]+' 来到了西侧草甸'
    try{localStorage.setItem(key,JSON.stringify(solo))}catch{msg.value='无法保存牧场'}
  }
},100)
onUnmounted(()=>{closed=true;clearInterval(timer);window.removeEventListener('keydown',keyboard)})
</script>
<template>
  <FarmCraft v-if="crafting" :shear="s===3" :name="names[index]!" :initial="dye" @done="finishCraft" @cancel="cancelCraft" />
  <aside v-if="active&&!crafting" class="farm" :class="{ town: !outside }">
    <header><b>{{room?`好友牧场 · ${count}人`:outside?`羊群 ${data.steps.length}/8`:'毛线小镇联机'}}</b><span v-if="outside && !panel"> · 已交付 {{ delivered }} 条</span><button @click="toggle">{{panel?'收起':'房间号'}} M</button></header>
    <section v-if="panel">
      <template v-if="room"><p>房间号 · 仅分享给好友</p><input readonly :value="room" @focus="($event.target as HTMLInputElement).select()"/><button @click="sync(room,-2)">离开</button></template>
      <form v-else @submit.prevent="enter()">
        <p>好友联机 · 最多 8 人</p>
        <input v-model="invite" inputmode="numeric" autocomplete="off" placeholder="输入 10 位数字房间号" aria-label="房间号" @keydown.stop @keydown.esc="panel=false" />
        <button type="submit" :disabled="connecting || !valid">加入房间</button>
        <p>还没有房间？ <button type="button" :disabled="connecting" @click="enter(true)">创建房间</button></p>
        <small v-if="!cloudEntry">加入或创建时将跳转到统一在线入口。<br>你的本机单人进度仍保留。</small>
      </form>
    </section>
    <div v-else-if="nearby>=0" class="action">
      <p>身边的羊羔 · {{ names[nearby] }}</p>
      <button class="on" @click="act('e')">E 抓住{{ names[nearby] }}</button>
    </div>
    <template v-else-if="outside">
      <p><button @click="select((index+1)%data.steps.length)">{{names[index]}} · Q 切换追踪</button> {{s>=6?dyes[data.dyes[index]!] : ''}}{{ materials[s] }}</p>
      <div v-if="!ready">{{arrow}} {{ s===0?(index<4?'东侧草甸':'西侧草甸'):sites[s] }} · {{distance.toFixed(1)}} m</div>
      <small v-if="s===1 && farm.z<41">从四座工坊中间穿过，沿路直走</small>
      <div v-if="s===5"><button :disabled="!!taps" @click="dye=(dye+1)%3">R 换色 · {{dyes[dye]}}</button></div>
      <div v-if="ready" class="action">{{actions[s]}} <button v-for="(letter,j) in pattern" :key="j" :class="{on:j===taps}" :disabled="j!==taps" @click="act(letter)">{{j<taps?'✓':letter.toUpperCase()}}</button></div>
      <small v-else>{{s===0?'靠近任意野生羊羔，按 E 捕捉':'走近后'+actions[s]}}</small>
      <div v-if="s===7||s===8" class="scarf" :style="{backgroundColor:'#'+paints[data.dyes[index]!]!.toString(16),width:(s===8?100:12+14*taps)+'%'}"></div>
    </template>
    <small v-if="msg && (outside || panel || room)">{{ msg }}</small>
  </aside>
</template>
<style scoped>
.farm{position:absolute;z-index:4;left:16px;bottom:24px;padding:13px 16px;background:#233e39e8;border:2px solid #fff3ca;color:#fff6df;box-shadow:0 5px 18px #19273444;border-radius:19px;font:14px/1.65 system-ui;max-width:calc(100% - 72px)}
.farm.town{padding:8px 12px;max-width:calc(100% - 62px)}header{display:flex;align-items:center;gap:8px}b{color:#ffdc92;font-size:16px}button,input{border:0;border-radius:12px;padding:6px 9px;background:#fff1cc;color:#603c22;font-weight:bold;cursor:pointer}button:disabled{opacity:.46;cursor:default}p{margin:6px 0}.on{background:#ffba59;box-shadow:0 0 0 2px white}.action button{margin:2px;padding:6px}small{display:block;color:#e0eeca}input{width:152px;margin-right:6px;user-select:text}.scarf{height:13px;margin:6px 0;border-radius:3px;background-image:repeating-linear-gradient(90deg,transparent 0 9px,#fff7d6 9px 12px)}
@media(max-height:480px){.farm{bottom:6px;left:6px;transform-origin:left bottom;transform:scale(.82)}}
</style>
