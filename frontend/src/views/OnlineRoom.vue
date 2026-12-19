<script setup lang="ts">
import {onBeforeUnmount,ref,shallowRef} from 'vue'
import {connect,enter,RoomError,startSync} from '@/game/town/online'
import type {TownGame} from '@/game/town/TownGame'
import type {Look} from '@/game/town/characters'
const props=defineProps<{game:TownGame;look:Look}>()
const panel=ref<HTMLDialogElement>(),user=shallowRef<VibeHubSDK.User|null>(null)
const busy=ref(''),message=ref(''),number=ref(''),code=ref(''),host=ref(false),names=ref<string[]>([]),note=ref('')
let sdk:VibeHubSDK.Client|undefined,unwatch:(()=>void)|undefined,stop:(()=>void)|undefined,disposed=false
function leave(reason=''){
  stop?.();stop=undefined;code.value='';names.value=[];note.value='';message.value=reason
  props.game.setOnlineName('')
}
async function run(label:string,fn:()=>Promise<void>){
  if(busy.value)return
  busy.value=label;message.value=''
  try{await fn()}catch(e){message.value=e instanceof RoomError?e.message:label==='登录中'?'授权未完成，请从 VibeHub 作品页打开并允许登录弹窗':'连接失败，请检查网络和登录状态后重试'}
  finally{busy.value=''}
}
function open(){
  if(props.game.paused)return
  if(document.pointerLockElement)document.exitPointerLock()
  props.game.paused=true;panel.value?.showModal()
  if(!sdk)void run('正在连接 VibeHub',async()=>{
    sdk=await connect();if(disposed)return
    user.value=sdk.user
    unwatch=sdk.onAuthChange(u=>{if(!u||u.id!==user.value?.id)leave();user.value=u})
  })
}
function login(){void run('登录中',async()=>{user.value=await sdk!.login()})}
function play(join:boolean){
  void run(join?'正在加入房间':'正在创建房间',async()=>{
    const id=user.value!.id
    const room=await enter(sdk!,join?number.value.trim():undefined)
    if(disposed||id!==user.value?.id){room.leave();return}
    try{
      stop=startSync(room,()=>props.game.onlinePose(props.look,user.value?.name||'小镇居民'),p=>props.game.syncVisitors(p),
        (players,state)=>{names.value=players;note.value=state;host.value=room.isHost},leave)
      props.game.setOnlineName((user.value?.name||'小镇居民').slice(0,24))
      code.value=room.roomId;host.value=room.isHost;note.value=room.isHost?'':'正在连接房主…'
    }catch(e){room.leave();throw e}
  })
}
async function copy(){
  try{await navigator.clipboard.writeText(code.value);message.value='房间号已复制'}catch{message.value='请长按或选中上方房间号复制'}
}
onBeforeUnmount(()=>{disposed=true;unwatch?.();leave();if(panel.value?.open)props.game.paused=false})
</script>
<template>
  <button class="invite" @click="open" aria-haspopup="dialog">{{code?`${note?'连接中':'联机'} · ${code} · ${names.length+1}/4`:message?'联机 · 查看提示':'好友联机'}}</button>
  <Teleport to="body">
    <dialog ref="panel" aria-label="好友联机" @keydown.stop @close="game.paused=false" @click.stop>
      <header>好友联机<button aria-label="关闭" @click="panel?.close()">×</button></header>
      <p>一起逛小镇，最多 4 人。金币、委托和家具各自保存。</p>
      <div v-if="user" class="row"><b>{{user.name||'小镇居民'}}</b><button :disabled="!!busy" @click="leave();sdk?.logout();user=null">退出账号</button></div>
      <button v-else-if="sdk" class="main" :disabled="!!busy" @click="login">使用 VibeHub 账号登录</button>
      <template v-if="code">
        <p>{{host?'房主':'成员'}} · {{names.length+1}} / 4 人</p>
        <div class="row"><strong>{{code}}</strong><button @click="copy">复制房号</button></div>
        <p>{{names.length?names.join('、'):'把房间号发给好友，邀请他们加入。'}}</p>
        <button class="main" @click="panel?.close()">返回小镇</button>
        <button class="wide" @click="leave()">离开房间</button>
      </template>
      <template v-else-if="user">
        <button class="main" :disabled="!!busy" @click="play(false)">创建房间</button>
        <form class="row" @submit.prevent="play(true)">
          <input v-model="number" aria-label="8 位房间号" inputmode="numeric" autocomplete="off" maxlength="8" placeholder="输入 8 位房间号" />
          <button :disabled="!!busy">加入房间</button>
        </form>
      </template>
      <p role="status">{{busy||message||note}}</p>
      <button v-if="!sdk&&!busy" @click="panel?.close()">关闭后重试</button>
    </dialog>
  </Teleport>
</template>
<style scoped>
button,input{font:inherit;border:0;border-radius:18px;padding:10px 16px;color:#63442c;background:#f6e4c3;box-sizing:border-box}
button{cursor:pointer;font-weight:700;pointer-events:auto;white-space:nowrap}button:hover{filter:brightness(1.06)}button:disabled{opacity:.55;cursor:wait}
.invite,.main{background:#337662;color:white;box-shadow:0 3px 0 #235444}.invite{font-size:13px;border:2px solid #fff6dc;padding:7px 16px}
dialog{margin:auto;pointer-events:auto;background:#fff8e8;color:#624227;border:3px solid #eed3a0;border-radius:26px;width:min(360px,90vw);box-sizing:border-box;padding:22px;font-size:14px;box-shadow:0 14px 48px #402d2244;overflow-wrap:anywhere}
dialog::backdrop{background:#30251e66}header,.row{display:flex;gap:8px;align-items:center;justify-content:space-between}header{font-size:21px;font-weight:800}header button{padding:3px 11px}.main,.wide{width:100%;margin-top:14px}p{line-height:1.6;margin:12px 0}p:empty{display:none}form{margin-top:18px}input{min-width:0;width:100%;background:white;border:1px solid #dbbe90;user-select:text}strong{font-size:clamp(18px,5vw,26px);letter-spacing:2px;color:#276955;user-select:all;font-variant-numeric:tabular-nums}[role=status]{color:#974321}
</style>
