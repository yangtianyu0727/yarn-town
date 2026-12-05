<script setup lang="ts">
/**
 * 「挑一款」面板：街边花坛 / 街边路灯 / 屋里书架 / 屋里桌子，四样共用这一套。
 *
 * 走在路边站到空位跟前按 E 弹、屋里在布置面板上点「书架」弹 ——
 * 几款并排摆图，玩家看哪款顺眼点哪款。
 * 图是提前渲染好的 256×256 webp（`flowerThumbs.ts` / `lampThumbs.ts` /
 * `shelfThumbs.ts`），不是实时 3D：面板开合要跟手，这里多挂几个 GLB 太浪费。
 *
 * 换款时会把「现在这一款」也列出来（加边框 + 角标），点它不扣钱 ——
 * 并排才比得出换不换值，少一张就得回头再看一眼。
 *
 * 三样合成一个组件，是因为从玩家的角度这本来就是同一件事：
 * 「这块地方摆什么」，区别只在图和价格。三套组件最大的风险不是重复，
 * 是文案和价格慢慢走偏。
 */
import { computed } from 'vue'
import { useGame } from '@/stores/useGame'
import {
  DECOR,
  FLOWERS,
  FLOWER_ORDER,
  FLOWER_SWAP,
  FURNI,
  LAMPS,
  LAMP_ORDER,
  LAMP_SWAP,
  SHELVES,
  SHELF_ORDER,
  SHELF_SWAP,
  TABLES,
  TABLE_ORDER,
  TABLE_SWAP,
  type DecorKind,
  type DecorStyle,
  type ShelfStyle,
  type TableStyle,
} from '@/game/design'
import { FLOWER_THUMBS } from './flowerThumbs'
import { LAMP_THUMBS } from './lampThumbs'
import { SHELF_THUMBS } from './shelfThumbs'
import { TABLE_THUMBS } from './tableThumbs'

/** 街上的两样 + 屋里的书架 / 桌子 */
export type PickKind = DecorKind | 'shelf' | 'table'
/** 面板能点出来的款式：街上那两套（各四款）+ 书架、桌子各四款 */
export type PickStyle = DecorStyle | ShelfStyle | TableStyle

const props = withDefaults(
  defineProps<{
    /** 种花坛、立路灯、摆书架，还是摆桌子 */
    kind: PickKind
    /** buy = 空地新建；swap = 给已经有的换一款 */
    mode?: 'buy' | 'swap'
    /** swap 模式下现在这一款 */
    current?: PickStyle | null
  }>(),
  { mode: 'buy', current: null },
)

const emit = defineEmits<{ pick: [style: PickStyle]; close: [] }>()

const store = useGame()

interface Card {
  id: PickStyle
  name: string
  blurb: string
  img: string
  on: boolean
}

const cards = computed<Card[]>(() => {
  const on = (id: PickStyle): boolean => props.mode === 'swap' && props.current === id
  if (props.kind === 'shelf') {
    return SHELF_ORDER.map((id) => ({
      id,
      name: SHELVES[id].name,
      blurb: SHELVES[id].blurb,
      img: SHELF_THUMBS[id],
      on: on(id),
    }))
  }
  if (props.kind === 'table') {
    return TABLE_ORDER.map((id) => ({
      id,
      name: TABLES[id].name,
      blurb: TABLES[id].blurb,
      img: TABLE_THUMBS[id],
      on: on(id),
    }))
  }
  if (props.kind === 'lamp') {
    return LAMP_ORDER.map((id) => ({
      id,
      name: LAMPS[id].name,
      blurb: LAMPS[id].blurb,
      img: LAMP_THUMBS[id],
      on: on(id),
    }))
  }
  return FLOWER_ORDER.map((id) => ({
    id,
    name: FLOWERS[id].name,
    blurb: FLOWERS[id].blurb,
    img: FLOWER_THUMBS[id],
    on: on(id),
  }))
})

const swapping = computed(() => props.mode === 'swap' && props.current !== null)
const swapPrice = computed(() => {
  if (props.kind === 'flower') return FLOWER_SWAP
  if (props.kind === 'lamp') return LAMP_SWAP
  return props.kind === 'shelf' ? SHELF_SWAP : TABLE_SWAP
})
const buyPrice = computed(() => {
  if (props.kind === 'shelf') return FURNI.shelf.price
  if (props.kind === 'table') return FURNI.table.price
  return DECOR[props.kind].price
})
const price = computed(() => (swapping.value ? swapPrice.value : buyPrice.value))
const afford = computed(() => store.gems >= price.value)

const title = computed(() => {
  if (props.kind === 'shelf') {
    return swapping.value ? '给这面墙的书架换一款' : '挑一个书架摆在这面墙'
  }
  if (props.kind === 'table') {
    return swapping.value ? '给后墙这张桌子换一款' : '挑一张桌子摆在后墙'
  }
  const word = props.kind === 'flower' ? '花' : '灯'
  if (swapping.value) return `给这${props.kind === 'flower' ? '丛' : '盏'}${word}换一款`
  return `在这块空地上${props.kind === 'flower' ? '种一丛花' : '立一盏灯'}`
})
const sub = computed(() => {
  if (swapping.value) {
    return `换一次 ${swapPrice.value} 颗宝石 · 现在是「${currentName.value}」`
  }
  return '四款一样价，挑顺眼的就行'
})
const currentName = computed(() => {
  const hit = cards.value.find((c) => c.on)
  return hit ? hit.name : ''
})

/** 还没摆的时候底下那句提示 —— 街上能按 E 换，书架要到布置面板里换 */
const footHint = computed(() =>
  props.kind === 'shelf' || props.kind === 'table'
    ? '摆好之后在布置面板里点它就能换款'
    : '摆好之后随时能按 E 换款',
)
</script>

<template>
  <div class="decorPick">
    <div class="head">
      <div class="who">
        <span class="nm">{{ title }}</span>
        <span class="wd">{{ sub }}</span>
      </div>
      <div class="purse">
        <span class="gem" />
        <span class="num">{{ store.gems }}</span>
      </div>
      <button class="close" @click="emit('close')">Esc 收起来</button>
    </div>

    <div class="grid" :class="{ duo: cards.length <= 2 }">
      <button
        v-for="c in cards"
        :key="c.id"
        class="card"
        :class="{ poor: !afford, on: c.on }"
        @click="emit('pick', c.id)"
      >
        <span class="shot">
          <img :src="c.img" :alt="c.name" draggable="false" />
          <span v-if="c.on" class="badge">现在这款</span>
        </span>
        <span class="nm">{{ c.name }}</span>
        <span class="bl">{{ c.blurb }}</span>
      </button>
    </div>

    <div class="foot">
      <span class="cost"><span class="gem" />{{ price }} 宝石</span>
      <span class="sep">·</span>
      <span>{{
        swapping ? '点别的款就是换 · 点现在这款不花钱' : footHint
      }}</span>
    </div>
  </div>
</template>

<style scoped>
.decorPick {
  position: absolute;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  width: min(720px, calc(100% - 32px));
  background: rgba(253, 247, 234, 0.96);
  border-radius: 20px;
  padding: 13px 18px 11px;
  box-shadow: 0 18px 44px rgba(46, 32, 16, 0.29);
  backdrop-filter: blur(8px);
  pointer-events: auto;
  z-index: 20;
}
.head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(150, 122, 84, 0.18);
}
.who {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.nm {
  font-size: 15px;
  font-weight: 600;
  color: #5c4630;
}
.wd {
  font-size: 11px;
  letter-spacing: 0.04em;
  color: #9c7f56;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.purse {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
  background: rgba(240, 227, 200, 0.85);
  border-radius: 999px;
  padding: 5px 13px 5px 10px;
}
.purse .num {
  font-size: 14px;
  font-weight: 600;
  color: #6b5334;
  font-variant-numeric: tabular-nums;
}
.gem {
  width: 10px;
  height: 10px;
  flex: none;
  border-radius: 2px;
  transform: rotate(45deg);
  background: linear-gradient(140deg, #f3c96b, #d9922c);
}
.close {
  border: none;
  background: rgba(150, 122, 84, 0.14);
  color: #7a6142;
  font-size: 12px;
  font-family: inherit;
  padding: 7px 13px;
  border-radius: 999px;
  cursor: pointer;
}
.close:hover {
  background: rgba(150, 122, 84, 0.24);
}
.grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  padding: 12px 0 2px;
}
/* 款式不足四款时不铺四列 —— 两三张小图挤在四分之一宽里看不出差别。
   现在花坛 / 路灯 / 书架都是四款，走默认四列；留着是防以后减款。 */
.grid.duo {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  max-width: 420px;
}
.card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
  border: 1px solid rgba(150, 122, 84, 0.2);
  background: rgba(255, 252, 243, 0.9);
  border-radius: 12px;
  padding: 7px 8px 9px;
  cursor: pointer;
  font-family: inherit;
  transition: border-color 0.12s ease, transform 0.12s ease;
}
.card:hover {
  border-color: rgba(185, 116, 63, 0.62);
  transform: translateY(-2px);
}
.card.poor {
  opacity: 0.6;
}
/* 现在这一款：绿边 + 底色，一眼看得出跟另外三张不一样 */
.card.on {
  border-color: #7d9963;
  background: #f2f7e9;
  box-shadow: 0 0 0 2px rgba(125, 153, 99, 0.28);
}
.card.on:hover {
  transform: none;
}
.shot {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 1;
  border-radius: 9px;
  overflow: hidden;
  background: #f3efe4;
}
.badge {
  position: absolute;
  left: 5px;
  bottom: 5px;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(108, 133, 84, 0.94);
  color: #fbfdf6;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.02em;
}
.shot img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  user-select: none;
}
.card .nm {
  font-size: 13px;
  font-weight: 500;
  color: #5c4630;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.card .bl {
  font-size: 10.5px;
  line-height: 1.4;
  color: #9c8663;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.foot {
  display: flex;
  align-items: center;
  gap: 7px;
  padding-top: 8px;
  margin-top: 6px;
  border-top: 1px solid rgba(150, 122, 84, 0.14);
  font-size: 11px;
  color: #9c8663;
}
.cost {
  display: flex;
  align-items: center;
  gap: 5px;
  font-weight: 600;
  color: #b0762f;
}
.sep {
  opacity: 0.55;
}
@media (max-width: 720px) {
  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
