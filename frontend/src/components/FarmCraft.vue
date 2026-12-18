<script setup lang="ts">
import {ref,onUnmounted} from 'vue'
import {dyes,paints} from '@/game/town/pasture'
import {useGame} from '@/stores/useGame'
const store=useGame()
const props=defineProps<{shear:boolean;name:string;initial:number}>()
const emit=defineEmits<{done:[color:number];cancel:[]}>()
const parts=['后腿','背部','肩侧'],cut=ref<number[]>([]),moving=ref(-1),color=ref(props.initial)
let timer=0
function run(i:number){
  if(moving.value!==-1||cut.value.includes(i))return
  moving.value=i
  timer=window.setTimeout(()=>{
    cut.value.push(i);moving.value=-1
    if(!props.shear||cut.value.length===3)emit('done',color.value)
  },props.shear?850:1750)
}
onUnmounted(()=>clearTimeout(timer))
</script>
<template>
<Teleport to="body"><div class="veil" role="dialog" aria-modal="true">
<section :style="{'--ink':'#'+paints[color]!.toString(16)}">
<button class="close" @click="emit('cancel')">退出</button>
<h2>{{shear?name+' · 剪羊毛':'花瓣染坊'}}</h2>
<p>{{shear?`点击羊身选择部位，按喜欢的顺序剪完三处 ${cut.length}/3`:'挑一种颜色，再把羊毛浸入染缸'}}</p>
<div v-if="shear" class="scene">
<svg viewBox="0 0 400 200"><ellipse cx="200" cy="177" rx="146" ry="12" fill="#64876c" opacity=".22"/>
<g fill="#906148"><rect v-for="x in [90,122,222,254]" :key="x" :x="x" y="120" width="17" height="56" rx="8"/></g>
<ellipse cx="173" cy="101" rx="120" ry="60" fill="#e6c59e"/><circle cx="55" cy="88" r="20" fill="#fffaf0"/>
<ellipse cx="310" cy="76" rx="49" ry="47" fill="#eeae85"/><ellipse cx="359" cy="62" rx="23" ry="12" fill="#d59572"/>
<g fill="#fffef5"><circle v-for="x in [274,297,320,337]" :key="x" :cx="x" cy="35" r="20"/></g>
<g fill="#553536"><circle cx="302" cy="75" r="7"/><circle cx="339" cy="75" r="7"/><ellipse cx="321" cy="94" rx="6" ry="4"/></g></svg>
<button v-for="(part,i) in parts" :key="part" class="tuft" :class="{clipping:moving===i,cut:cut.includes(i)}" :style="{left:14+i*18+'%',top:i===1?'15%':'22%'}" :disabled="moving!==-1||cut.includes(i)" @click="run(i)">{{part}}</button>
</div>
<template v-else><p v-if="store.order"><b>委托指定 · {{dyes[store.order.target]}} {{store.order.item.name}}</b><br/>{{color===store.order.target?'颜色相符':'颜色不符，无法获得金币，可重新染色'}}</p><div class="scene dye" :class="{dip:moving!==-1}"><div class="wool"></div><div class="vat"></div></div>
<button v-for="(label,j) in dyes" :key="label" class="swatch" :aria-pressed="color===j" :style="{borderBottomColor:'#'+paints[j]!.toString(16)}" :disabled="moving!==-1" @click="color=j">{{label}}</button>
<button class="start" :disabled="moving!==-1" @click="run(0)">{{moving===-1?'开始染色':'正在浸染…'}}</button></template>
</section></div></Teleport>
</template>
<style scoped>
.veil{position:fixed;inset:0;z-index:9999;background:#162e30aa;display:grid;place-items:center;overflow:auto;font:14px system-ui;color:#59402e}section{width:min(440px,84vw);padding:20px;background:#fff4dc;border-radius:26px;text-align:center;box-shadow:0 8px #c99158;position:relative}h2{margin:0}button{border:none;border-radius:14px;padding:9px;cursor:pointer;background:#f4dfb8;color:inherit;font-weight:bold}.close{position:absolute;right:12px;top:14px}.scene{aspect-ratio:2;position:relative;background:linear-gradient(#ceece7,#e8efbc);border-radius:18px;overflow:hidden}svg{width:100%}.tuft{position:absolute;width:19%;height:51%;border-radius:44%;padding:0;background:#fffdf5;box-shadow:0 4px 6px #9c6b4633,0 -9px 0 #fffdf5,0 8px 0 #fffdf5;outline:2px dashed #e9ba7e}.cut{visibility:hidden}.clipping{animation:snip .85s forwards}.clipping:after{content:'✂';position:absolute;left:0;top:0;font-size:36px;animation:trim .4s 2}.dye{margin-bottom:12px}.vat{position:absolute;inset:58% 23% 6%;border-radius:14% 14% 40% 40%;background:linear-gradient(var(--ink) 20%,#875038 21%,#bb7b49 43%,#744029 46% 52%,#ab663f 53%)}.wool{position:absolute;left:38%;top:14%;width:24%;height:37%;background:#fffdf4;box-shadow:17px 6px 0 currentColor,-17px 6px 0 currentColor;color:#fffdf4;border-radius:50%}.dip .wool{animation:soak 1.75s forwards}.swatch{margin:3px;border-bottom:7px solid}.swatch[aria-pressed=true]{outline:2px solid #64432c}.start{display:block;margin:12px auto 0;background:#226359;color:white;padding:10px 32px}@keyframes trim{to{top:70%;transform:rotate(-30deg)}}@keyframes snip{60%{transform:rotate(6deg)}100%{transform:translateY(80%) rotate(30deg);opacity:0}}@keyframes soak{40%,60%{transform:translateY(120%) rotate(12deg)}60%,100%{background:var(--ink);color:var(--ink)}}
</style>
