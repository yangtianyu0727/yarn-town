<script setup lang="ts">
import {ref,computed} from 'vue'
import {useGame} from '@/stores/useGame'
import {homes,letter,colors} from '@/game/neighborhood'
import {dyes,paints} from '@/game/town/pasture'
const store=useGame(), props=defineProps<{here:string; indoor:boolean}>()
const emit=defineEmits<{close:[];travel:[id:string]}>()
const dialog=ref<HTMLDialogElement>(),selected=ref(''),paint=ref(''),note=ref('')
const box=computed(()=>homes.filter(h=>h.id!==store.life.home))
const req=computed(()=>letter(store.life,selected.value))
const home=computed(()=>homes.find(h=>h.id===store.life.home))
function open(id:string){
  selected.value=id || store.life.active || box.value[0]!.id
  paint.value=store.life.paint[store.life.home] || colors[0]!
  note.value=''; dialog.value?.showModal()
}
function close(){dialog.value?.close();emit('close')}
function go(id:string){close();emit('travel',id)}
function handOver(){
  const r=req.value
  if(!r || props.here!==r.id)return
  const reward=store.deliver(r.id)
  if(reward)note.value=`${r.who}收下了${r.item.name}。谢谢你，${store.life.name}！  +${reward} 金币`
}
defineExpose({open})
</script>
<template>
<dialog ref="dialog" @cancel.prevent="close" aria-label="小镇来信">
  <header><b>{{store.life.name}} 的信箱</b><span>{{store.gems}} 金币</span><button @click="close">关闭</button></header>
  <select v-model="selected" @change="note=''" aria-label="选择邻居或自己的家">
    <option :value="store.life.home">我的家 · {{home?.name}}</option>
    <option v-for="h in box" :key="h.id" :value="h.id">{{letter(store.life,h.id)?.urgent?'加急 · ':''}}{{store.life.active===h.id?'进行中 · ':''}}{{letter(store.life,h.id)?.who}} / {{h.name}} · {{letter(store.life,h.id)?.item.name}}</option>
  </select>
  <section v-if="note"><h3>{{note}}</h3><button @click="note=''">继续看信</button></section>
  <section v-else-if="req">
    <small>来自 {{req.house}} · 已帮忙 {{store.life.done[req.id]||0}} 次</small>
    <h3><i :style="{backgroundColor:req.color}"></i>{{req.who}} 的委托</h3>
    <p>“{{req.line}}”</p>
    <b><i :style="{backgroundColor:'#'+paints[req.target]!.toString(16)}"></i>{{dyes[req.target]}} · {{req.item.name}} × 1 · {{req.reward}} 金币{{req.urgent?' · 加急，含 50% 加价':''}}</b>
    <small>请按指定颜色染毛，颜色不符没有金币。</small>
    <template v-if="store.life.active===req.id && store.life.ready">
      <p><i :style="{backgroundColor:'#'+paints[store.life.dye]!.toString(16).padStart(6,'0')}"></i>{{dyes[store.life.dye]}}{{req.item.name}} 已装好，送到{{req.house}}。</p>
      <button v-if="here===req.id" class="primary" @click="handOver">交付并领取金币</button>
      <button v-else-if="!indoor" class="primary" @click="go(req.id)">前往{{req.house}}</button><p v-else>请先出门，再前往委托人家。</p>
    </template>
    <template v-else>
      <p>南门草甸抓羊 → 松林羊圈喂养、剪毛 → 洗毛、染色、纺线 → 彩梭织造坊门外工作台按 E 缠毛线，通关完成{{req.item.method}} → 送到{{req.house}}</p>
      <button v-if="!store.order" class="primary" @click="store.accept(req.id)">接受委托</button>
      <button v-else-if="store.life.active!==req.id" @click="selected=store.life.active">先完成{{store.order.who}}的委托</button>
      <template v-else><small>已接单 · 按右下角提示加工，Q 切换羊羔。</small><button v-if="!indoor" class="primary" @click="go('meadow')">去草甸</button></template>
    </template>
  </section>
  <section v-else>
    <h3>{{home?.name}} · 我的家</h3><p>门檐和内墙一起换色。进屋按 E 挑选家具。</p>
    <div class="palette"><button v-for="c in colors" :key="c" :style="{background:c}" @click="paint=c" :aria-label="c">{{paint===c?'✓':''}}</button><input type="color" v-model="paint" /></div>
    <button :disabled="store.gems<10 || paint===store.life.paint[store.life.home]" @click="store.repaint(paint) && (note='小家换好新颜色啦！')">换色 · 10 金币</button>
    <button v-if="!indoor" class="primary" @click="go(store.life.home)">回家</button>
  </section>
</dialog>
</template>
<style scoped>
dialog{margin:auto;background:#fff6e2;color:#5b3b2c;padding:20px;border:3px solid #dfb377;border-radius:22px;width:min(400px,82vw);max-height:80vh;overflow:auto;box-shadow:0 15px 50px #29173444;font:15px/1.6 system-ui}dialog::backdrop{background:#172c3188}header,.palette{display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap}header b{font-size:18px}select,button{font:inherit;color:inherit;border:0;border-radius:12px;padding:8px 13px;background:#f4dfbc;cursor:pointer}select{width:100%;margin:14px 0}section{border:1px dashed #d3a069;background:#fffdf6;border-radius:15px;padding:16px}h3,p{margin:8px 0 12px}small{display:block;color:#82614b}.primary{background:#257363;color:white;margin:8px 4px 0;font-weight:700}i,.palette button{display:inline-block;vertical-align:middle;width:25px;height:25px;border-radius:50%;margin-right:5px;background-image:repeating-linear-gradient(35deg,#fff3 0 2px,transparent 2px 5px);padding:0}.palette{margin:12px 0}button:disabled{opacity:.5}
</style>
