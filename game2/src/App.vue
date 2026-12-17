<script setup lang="ts">
import { ref } from 'vue'
import TownView from '@/views/TownView.vue'

declare const __TOWN_COVER__: string
const cover = __TOWN_COVER__
const started = ref(/^#farm=(new|\d{10}|[A-F0-9]{16})$/.test(location.hash))
</script>

<template>
  <TownView v-if="started" />
  <main v-else class="welcome" aria-label="毛线小镇">
    <img class="art" :src="cover" alt="毛线小镇 · 从晨光织到星夜" draggable="false" />
    <div class="invitation">
      <p>在纺车旁缠毛线，织出一幅幅小图案。<br />用闯关赚来的宝石，种花、点灯、布置小家。</p>
      <button type="button" @click="started = true">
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
