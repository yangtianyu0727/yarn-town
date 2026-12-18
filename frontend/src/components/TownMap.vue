<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { DISTRICT, HOUSES, LANE } from '@/game/design'
import { workshopSites } from '@/game/town/pasture'

const props = defineProps<{player: {x:number; z:number; yaw:number}}>()
const emit = defineEmits<{ select: [id: string, name: string] }>()
const homes = [...HOUSES, ...DISTRICT]
const road = LANE.map(([x,z]) => `${x},${z}`).join(' ')
const marker = ref<SVGGElement>()
let frame = 0
let last = ''
// SVG 的纵轴与世界 +Z 一致。仅更新箭头，避免每帧重绘全部建筑。
function follow() {
  const { x, z, yaw } = props.player
  const pose = `translate(${x} ${z}) rotate(${-yaw * 180 / Math.PI})`
  if (pose !== last) marker.value?.setAttribute('transform', pose)
  last = pose
  frame = requestAnimationFrame(follow)
}
onMounted(follow)
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <svg class="town-map" viewBox="-31 -44 62 107" role="img" aria-label="小镇地图，上北下南。蓝色箭头是你，红屋顶是住宅，洗染纺织为四座工坊。">
    <rect x="-30" y="-43" width="60" height="105" rx="6" fill="#608869" />
    <path d="M-26 -39H26V18H12V58H-12V18H-26Z" fill="#c2d88d" />
    <path d="M-2 18H-26V-39H26V18H2" fill="none" stroke="#926a49" stroke-width=".95" stroke-dasharray="1.5 .5" />
    <g fill="none" stroke="#fff0c3" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">
      <polyline :points="road" />
      <path d="M-12 13V-21H12V13M-12 -2H0M0 3.6H12M0 -21V-16M0 17V45M-8 31H8M-8 37H8" />
    </g>
    <g v-for="h in homes" :key="h.id" class="home" @click.stop="emit('select', h.id, h.name)" :transform="`translate(${h.x} ${h.z})`">
      <title>{{ h.name }}</title>
      <circle r="3.25" fill="transparent" />
      <path d="M-1.8 -.6V2H1.8V-.6L0 -2Z" fill="#fff4d2" stroke="#794639" stroke-width=".45" />
      <path d="M-2.45 0L0 -2.45 2.45 0Z" fill="#d85744" stroke="#994333" stroke-width=".4" />
      <path d="M0 2V.45" stroke="#925946" stroke-width="1" />
    </g>
    <g v-for="(s,i) in workshopSites" :key="s.name" class="factory" @click.stop="emit('select', `shop${i}`, s.name)" :transform="`translate(${s.x} ${s.z})`">
      <title>{{ s.name }}</title>
      <rect x="-3.4" y="-2.8" width="6.8" height="5.6" rx="1.3" :fill="['#146c77','#b33c58','#a85418','#724995'][i]" stroke="#fff4d3" stroke-width=".4" />
      <text y="1.48" fill="white" font-size="4.2">{{ '洗染纺织'[i] }}</text>
    </g>
    <path d="M-2 44H-8V56H8V44H2" fill="#ffe5a1" stroke="#996844" stroke-width=".7" />
    <text y="51.5" font-size="4" fill="#714929">羊圈</text>
    <text x="20" y="-31" fill="#365c43" font-size="4.5">北</text>
    <path d="M20 -38l-1.6 2.2H21.6Z" fill="#365c43" />
    <g ref="marker" class="player-marker">
      <circle r="3.6" fill="#0864cf" opacity=".25" />
      <path d="M0 -3.5L2.55 2.55 0 1.45 -2.55 2.55Z" fill="#0865de" stroke="white" stroke-width=".85" stroke-linejoin="round" />
    </g>
  </svg>
</template>

<style scoped>
.home,.factory{pointer-events:all;cursor:pointer;touch-action:manipulation}
.home:hover,.factory:hover{filter:brightness(1.2) drop-shadow(0 0 1px #fff)}
.town-map{position:absolute;bottom:18px;left:16px;z-index:3;width:min(162px,22vh,29vw);pointer-events:none;background:#fff0c8;border-radius:12% / 7%;box-shadow:0 3px 12px #28382655;overflow:hidden}
text{text-anchor:middle;font-family:system-ui,sans-serif;font-weight:800}
@media(max-height:480px),(max-width:600px){.town-map{bottom:6px;left:6px;width:min(104px,28vh,27vw)}}
</style>
