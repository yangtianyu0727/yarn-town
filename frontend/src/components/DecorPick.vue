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

/**
 * 面板只在打开时挂载，所以 props 一次定死即可：
 * kind 决定图源和价格档，mode 决定文案（新建还是换款），
 * current 只在换款时用来标出「现在这款」。
 *
 * 默认值给 buy / null，调用方开「新建」时就不用每次都显式传一遍。
 */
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

/**
 * pick 把选中的款式原样抛回去，close 只表示关面板。
 *
 * 扣钱、改存档、重建模型全在 TownView 里做 —— 面板不碰游戏状态，
 * 这样四类物品能共用一套 UI，而各自的结算规则留在外面互不干扰。
 */
const emit = defineEmits<{ pick: [style: PickStyle]; close: [] }>()

const store = useGame()

/**
 * 一张卡片的全部数据。
 * on 表示「这就是现在摆着的那一款」，四张里最多只能有一张为真。
 */
interface Card {
  id: PickStyle
  name: string
  blurb: string
  img: string
  on: boolean
}

/**
 * 四套款式目录 → 统一的卡片数组。
 *
 * 四个分支结构几乎一样，只是查的表和图源不同（FLOWERS / LAMPS / SHELVES / TABLES）。
 * 顺序一律走 *_ORDER 而不是取对象的键序 —— 目录是 Record，键序在不同
 * JS 引擎里没有保证，展示顺序必须单独列出来才稳。
 *
 * 图是提前渲染好的 256×256 webp：面板要跟手，现场挂四个 GLB 再转一圈拍照太慢。
 */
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

/** 真·面板：换款且有当前款时才成立。没有 current 的 swap 会被当成新建处理 */
const swapping = computed(() => props.mode === 'swap' && props.current !== null)
/**
 * 换款价。四类目前都是 5 块，但常量分开定义（FLOWER_SWAP / LAMP_SWAP /
 * SHELF_SWAP / TABLE_SWAP），以后想单独调某一类不用满仓库找数字。
 */
const swapPrice = computed(() => {
  if (props.kind === 'flower') return FLOWER_SWAP
  if (props.kind === 'lamp') return LAMP_SWAP
  return props.kind === 'shelf' ? SHELF_SWAP : TABLE_SWAP
})
/**
 * 新建价。书架 / 桌子在 FURNI 店里查，花坛 / 路灯在 DECOR 里查 ——
 * 两套目录字段同名但结构不同，只能分开取。
 */
const buyPrice = computed(() => {
  if (props.kind === 'shelf') return FURNI.shelf.price
  if (props.kind === 'table') return FURNI.table.price
  return DECOR[props.kind].price
})
/** 当前该收多少：换款按换款价，新建按建造价 */
const price = computed(() => (swapping.value ? swapPrice.value : buyPrice.value))
/** 买不买得起。只用来把卡片压暗，不拦点击 —— 点下去让 store 给出「还差多少」更清楚 */
const afford = computed(() => store.gems >= price.value)

/**
 * 标题：按 kind 和 mode 现拼。
 *
 * 量词跟着物品走 —— 一丛花 / 一盏灯 / 一个书架 / 一张桌子，
 * 动词也分「种」「立」「挑」，念起来才像人话而不是模板填空。
 */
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
/**
 * 副标题。换款时报「换一次多少钱 + 现在这款叫什么」，
 * 新建时统一说「四款一样价」—— 四款确实同价，先讲清楚省得逐张比价。
 */
const sub = computed(() => {
  if (swapping.value) {
    return `换一次 ${swapPrice.value} 颗宝石 · 现在是「${currentName.value}」`
  }
  return '四款一样价，挑顺眼的就行'
})
/** 「现在这款」的名字：从 cards 里 on 为真的那张反查，不必再查一遍目录 */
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
  <!-- 底部弹出的横向面板：标题 + 余额 + 四张款式卡 + 价格脚注。
       整块可点（pointer-events: auto），因为它盖在 3D 上，必须能接鼠标 -->
  <div class="decorPick">
    <!-- 顶部一行：左边标题和副标题，右边是余额与关闭。余额放这里
         是因为「买不买得起」直接决定卡片要不要压暗，看价格时视线不用来回跑 -->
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

    <!-- 款式格子。cards.length <= 2 时切两列（duo）：
         两三张图挤在四分之一宽里根本看不出差别。现在四类都是四款，
         这条是留给以后减款用的 -->
    <div class="grid" :class="{ duo: cards.length <= 2 }">
      <button
        v-for="c in cards"
        :key="c.id"
        class="card"
        :class="{ poor: !afford, on: c.on }"
        @click="emit('pick', c.id)"
      >
        <span class="shot">
          <!-- 缩略图是静态 webp，draggable=false 防拖拽残影（按住鼠标拖视角时容易误拖） -->
          <img :src="c.img" :alt="c.name" draggable="false" />
          <!-- 当前款角标：换款模式下只有一张会亮 -->
          <span v-if="c.on" class="badge">现在这款</span>
        </span>
        <span class="nm">{{ c.name }}</span>
        <span class="bl">{{ c.blurb }}</span>
      </button>
    </div>

    <!-- 脚注：这次统一收多少钱 + 一句操作说明。
         换款时特意写「点现在这款不花钱」，因为总有人担心点一下就被扣 5 块 -->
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
/* 面板本体：底部居中的大圆角卡片，宽度最多 720px、窄屏留 32px 边。
   半透明奶白 + 模糊，让下面的 3D 还隐约看得见；z-index 20 压在提示之上。
   pointer-events: auto 是必须的：这一层浮在画布上，不放开就点不到卡片 */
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
/* 头部一行：标题块、余额、关闭按钮横排，底边一条细分隔线 */
.head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(150, 122, 84, 0.18);
}
/* 标题块允许被压缩（min-width: 0），长标题会把副标题省略而不是把整行撑破 */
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
/* 副标题单行省略：换款时会带当前款名，名字长的款式也不会把布局挤歪 */
.wd {
  font-size: 11px;
  letter-spacing: 0.04em;
  color: #9c7f56;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* 余额药丸：margin-left: auto 把它推到右边，和关闭按钮作伴 */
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
/* 菱形宝石：旋转 45° 的小方块，跟 HUD 里那一颗同款但小一号 */
.gem {
  width: 10px;
  height: 10px;
  flex: none;
  border-radius: 2px;
  transform: rotate(45deg);
  background: linear-gradient(140deg, #f3c96b, #d9922c);
}
/* 关闭：低调的浅底药丸，不跟「选款式」抢注意力。Esc 也能关，
   所以文案直接写「Esc 收起来」，把键盘操作也说明白 */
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
/* 四列等宽网格。minmax(0, 1fr) 防止长名字把列撑开，
   否则一张卡文案长一点，四张的宽度就不齐了 */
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
/* 一张款式卡：图在上、名字和简介在下，纵向排列。悬停只抬 2px + 换描边，
   动作克制 —— 四张同时悬停的动画太花会分散比款的注意力 */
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
/* 买不起：整张压暗。仍然可点 —— 点下去会收到「还差多少」的提示，
   比直接禁用更好，至少告诉玩家差在哪 */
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
/* 缩略图框：正方形（aspect-ratio: 1）让四张图高度一致，
   圆角裁切配合 object-fit: cover，图片比例不一时不拉伸 */
.shot {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 1;
  border-radius: 9px;
  overflow: hidden;
  background: #f3efe4;
}
/* 「现在这款」角标：绿色小药丸压在图左下角，和卡片的绿边呼应 */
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
/* 卡内名称与简介都单行省略：简介是设计表里的短句，长了宁可截断也不换行，
   否则同一行四张卡的高度会参差 */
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
/* 脚注行：顶边细分隔线把它和卡片区分开，字号压到 11px 当补充信息 */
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
/* 价格：跟标题同一档的琥珀色，前面配 10px 的菱形宝石 */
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
/* 窄屏（≤720px）退回两列：四列在手机上每张只剩七十来像素，图看不清 */
@media (max-width: 720px) {
  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
