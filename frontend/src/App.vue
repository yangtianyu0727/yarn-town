<script setup lang="ts">
import { ref } from 'vue'
import TownView from '@/views/TownView.vue'

declare const __TOWN_COVER__: string
const cover = __TOWN_COVER__
import { useGame } from '@/stores/useGame'
import { homes, colors } from '@/game/neighborhood'
const store=useGame()
const name=ref(store.life.name)
const home=ref(store.life.home || homes[0]!.id)
import HousePreview from '@/components/HousePreview.vue'
const color=ref(store.life.paint[home.value] || colors[0]!)
import CharacterPreview from '@/components/CharacterPreview.vue'
import { people, variants } from '@/game/town/characters'
const character=ref(Object.keys(people).includes(store.life.character) ? store.life.character : 'zhen')
const variant=ref(variants.includes(store.life.variant) ? store.life.variant : 'A')
const started = ref(false)
function start(){
  if(!store.life.home){
    if(!name.value.trim()) return
    store.life.name=name.value.trim()
    store.life.home=home.value
    store.life.paint[home.value]=color.value
  }
  store.life.character=character.value
  store.life.variant=variant.value
  started.value=true
}
</script>

<template>
  <TownView v-if="started" />
  <main v-else class="welcome" aria-label="毛线小镇">
    <img class="art" :src="cover" alt="毛线小镇 · 从晨光织到星夜" draggable="false" />
    <div class="invitation">
      <div class="register">
        <CharacterPreview :character="character" :variant="variant" />
        <HousePreview :home="home" :color="color" />
        <div class="fields">
        <b>毛线小镇 · {{store.life.home ? '我的家' : '入住登记'}}</b>
        <template v-if="!store.life.home">
        <label>你的名字<input v-model="name" maxlength="12" placeholder="邻居怎么称呼你？" @keyup.enter="start" /></label>
        <label>选择住所<select v-model="home"><option v-for="h in homes" :value="h.id" :key="h.id">{{ h.name }} · {{ h.z < -20 ? '北街' : h.x < 0 ? '西街' : '东街' }}</option></select></label>
        </template>
        <p v-else>{{store.life.name}}，欢迎回家<br/>{{store.life.active ? '继续邻居的委托' : '按 J 看看邻居的来信'}}</p>
        <label>人物形象<select v-model="character" name="character"><option v-for="(label,id) in people" :key="id" :value="id">{{label}}</option></select></label>
        <div class="looks">人物配色<label v-for="v in variants" :key="v"><input type="radio" name="variant" :value="v" v-model="variant" />{{v}}</label></div>
        <label>小屋配色<input type="color" v-model="color" /></label>
        <div class="swatches"><label v-for="c in colors" :key="c" :style="{background:c}"><input type="radio" name="paint" v-model="color" :value="c" :aria-label="c" /></label></div>
        <small>{{store.life.home ? '仅供试色 · 进镇按 J 正式换色' : '首次配色免费 · 点击色条自选颜色'}}</small>
        </div>
      </div>
      <button type="button" :disabled="!store.life.home && !name.trim()" @click="start">
        <svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <circle cx="14" cy="15" r="11.5" />
          <path d="M4 10Q16 9 23 22M3 14Q13 13 20 25M5 21Q9 15 15 14M8 25Q12 19 18 17M11 4Q22 8 25 16M20 25C24 22 26 30 31 25" />
        </svg>
        开始游戏
      </button>
    </div>
  </main>
</template>

<style scoped>
.register{margin:0 auto 22px;display:grid;gap:12px;padding:18px 22px;width:min(330px,78vw);background:#fff5deef;color:#664530;border:3px solid #f6cc89;border-radius:24px;box-shadow:0 6px 22px #3a203948}
.register b{font-size:20px}.register label{display:flex;align-items:center;gap:10px;font-size:14px}
.register input,.register select{min-width:0;flex:1;font:inherit;border:1px solid #d9b992;padding:7px;border-radius:10px;background:#fffdf5;color:#57341e}
.register input[type=color]{height:36px;padding:2px;cursor:pointer}
button:disabled{opacity:.62;cursor:default}
.welcome:has(.register){overflow:auto}.invitation:has(.register){position:relative;inset:auto;padding:max(14px,calc(60vh - 248px)) 0 34px}
.register{box-sizing:border-box;width:min(1020px,96vw);grid-template-columns:.78fr 1.13fr minmax(278px,1fr);align-items:center;gap:18px}
.looks{display:flex;align-items:center;gap:8px;font-size:14px}
.looks label{flex:1;position:relative;justify-content:center;border:1px solid #d9b992;border-radius:10px;background:#fffdf5;height:32px;cursor:pointer}
.looks input{position:absolute;inset:0;opacity:0;cursor:pointer;margin:0}
.looks label:has(:checked){background:#43796b;color:white;border-color:#356456}
.looks label:focus-within{outline:2px solid #a46941;outline-offset:2px}
.fields{display:grid;gap:14px;min-width:0}.fields p{font-size:15px;margin:0;text-shadow:none}.fields small{color:#855f45}
.swatches{display:flex;justify-content:space-between;padding:0 5px}.swatches label{height:26px;width:26px;border-radius:50%;cursor:pointer;box-shadow:inset 0 0 0 1px #6c442522}.swatches label:has(:checked),.swatches label:focus-within{outline:2px solid #664530;outline-offset:3px}.swatches input{opacity:0;margin:0;height:100%;cursor:pointer}
@media(max-width:780px){.register{grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);gap:10px;padding:12px;width:min(500px,96vw)}.fields{grid-column:1/-1}.register :deep(canvas),.register :deep(.stage){height:185px}.fields{gap:10px}.invitation:has(.register){padding-top:12px}}
.welcome {
  position: relative;
  isolation: isolate;
  height: 100%;
  overflow: hidden;
  background: #1c2a43;
  color: #fff4d7;
  text-align: center;
}
.art {
  position: absolute;
  top: 0;
  left: 50%;
  transform: translateX(-50%);
  width: min(100%, 208vh);
  height: min(100%, 116vw);
  object-fit: cover;
  object-position: 50% 23%;
  mask-image: linear-gradient(black 68%, transparent);
}
.welcome::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(transparent 46%, rgba(19, 30, 54, .76) 79%, #16223c);
  pointer-events: none;
}
.invitation {
  position: absolute;
  z-index: 1;
  inset: auto 0 max(8vh, env(safe-area-inset-bottom));
}
p {
  font-size: clamp(13px, min(4vw, 2.35vh), 21px);
  line-height: 1.8;
  letter-spacing: .04em;
  font-weight: 600;
  margin: 0 0 3.4vh;
  text-shadow: 0 2px 5px #14223e;
}
button {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: .5em;
  font: inherit;
  font-size: clamp(18px, 3.1vh, 29px);
  font-weight: 900;
  letter-spacing: .12em;
  width: min(11em, 84vw);
  height: 3em;
  color: #712e25;
  background: linear-gradient(#fff2c7, #ffca79);
  border: 3px solid #fff1c9;
  border-radius: 99px;
  box-shadow: 0 5px #a7472e, 0 9px #552d2b, 0 14px 24px #10172c80;
  cursor: pointer;
  transition: transform .16s, filter .16s;
}
button::after {
  content: '';
  position: absolute;
  inset: 4px;
  border: 1.5px dashed #a7472eb0;
  border-radius: inherit;
}
svg { width: 1.35em; color: #a7472e; }
button:hover { transform: translateY(-3px); filter: brightness(1.06); }
button:active { transform: translateY(3px); }
button:focus-visible { outline: 3px solid white; outline-offset: 9px; }
@media (max-aspect-ratio: 4/5) {
  .art { top: max(0px, 32vh - 35vw); mask-image: linear-gradient(transparent, black 11% 63%, transparent); }
  .invitation { bottom: 16vh; }
  p { letter-spacing: 0; font-size: min(4.4vw, 18px); }
}
@media (min-aspect-ratio: 208/100) {
  .art { mask-image: linear-gradient(to right, transparent, black 12% 88%, transparent); }
}
@media (max-height: 440px) {
  .invitation { bottom: 6vh; }
  p { line-height: 1.45; margin-bottom: 2vh; }
  button { height: 2.55em; }
}
</style>

<style>
/* 全局重置：画布要铺满视口、body 锁滚动，免得手机地址栏收起时闪出一圈白边 */
html,
body,
#app {
  height: 100%;
  margin: 0;
  padding: 0;
}
body {
  overflow: hidden;
  background: #cfe3ee;
  font-family: 'PingFang SC', 'Microsoft YaHei', system-ui, -apple-system, sans-serif;
  -webkit-font-smoothing: antialiased;
}
* {
  box-sizing: border-box;
}
</style>
