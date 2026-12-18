<script setup lang="ts">
/**
 * 屋里的布置面板。
 *
 * 站在屋子里按 E 从底下升起来，四个位横着排开，每个位里列着能挑的几款。
 * 只做「挑款式」，不做拖拽摆放 —— 位置是照着屋子量好的，
 * 玩家不用为「沙发该往前挪十厘米」这种事发愁。
 */
import { computed } from 'vue'
import { bedAvailable } from '@/game/town/bedframes'
import { useGame } from '@/stores/useGame'
import { BED_FRAMES, FURNI, SLOT_FURNI, SLOT_LABEL, SLOT_ORDER, type FurniId, type FurniSlot } from '@/game/design'

/**
 * 房号、屋名、木地板名都由 TownView 传进来。
 * 面板不自己查「我在哪间屋」：所有读写都显式带 houseId，
 * 换房时组件整体销毁重建，不会把上一间的状态带过来。
 */
const props = defineProps<{ houseId: string; houseName: string; wood: string }>()
/**
 * buy 是普通家具的直接下单；shelf / table 只负责「把款式面板叫出来」，
 * 因为这两种必须先挑款式再收钱，不能一点就扣款。
 */
const emit = defineEmits<{
  buy: [slot: FurniSlot, id: FurniId]
  /** 书架 / 桌子：先弹款式再收钱 */
  shelf: []
  table: []
  close: []
}>()

const store = useGame()

/**
 * 四个位（后墙 main / 侧墙 wall / 地板 floor / 墙角 corner）和位里的候选家具。
 *
 * 每个候选算三件事：
 * - current：现在正摆着这一件，点它没意义
 * - owned：以前买过，换回来免费（price 直接记 0，界面和结算都用它）
 * - shelf / table：这两类不走普通下单，而是先弹款式面板再收钱
 *
 * 「买过再换回来免费」是这里最容易被写错的一条：判断依据是 store.ownsFurni，
 * 不是当前是否摆着。只看当前的话，撤下来的东西再想装回去还得再付一次钱。
 */
const slots = computed(() =>
  [
    { slot: 'main' as const, label: '床具', ids: BED_FRAMES },
    ...SLOT_ORDER.map(slot => ({slot, label: SLOT_LABEL[slot], ids: SLOT_FURNI[slot]})),
  ].map(({slot, label, ids}) => ({
    slot, label,
    items: ids.map((id: FurniId) => {
      const def = FURNI[id]
      const current = store.life.layout ? !!store.life.layout[id] : store.furniAt(props.houseId, slot) === id
      const owned = store.ownsFurni(id)
      const price = owned ? 0 : def.price
      return {
        id,
        def,
        current,
        owned,
        price,
        /** 书架 / 桌子点下去不是直接买，而是先弹四款让你挑 */
        shelf: id === 'shelf',
        table: id === 'table',
        afford: store.gems >= price,
      }
    }),
  })),
)

/** 已经摆上的位子数，给标题后面那句「摆了 2 / 4 件」用 */
const doneCount = computed(
  () => Object.keys(store.life.layout??{}).length,
)

/** 书架 / 桌子先问款式再收钱；别的家具点一下就摆上 */
function pick(slot: FurniSlot, id: FurniId): void {
  if (id === 'shelf') {
    emit('shelf')
    return
  }
  if (id === 'table') {
    emit('table')
    return
  }
  if(store.ownsFurni(id))return emit('close')
  emit('buy', slot, id)
}
</script>

<template>
  <!-- 屋内布置面板：四列位子横排，每个位里列着该位能挑的家具。
       整块可点，因为它压在 3D 画面上，必须自己接鼠标 -->
  <div class="roomShop">
    <!-- 头部：屋名 + 木地板和已摆件数 + 余额 + 关闭。
         「摆了 2 / 4 件」是给玩家一个「还差什么」的进度感 -->
    <div class="head">
      <div class="who">
        <span class="nm">{{ houseName }}</span>
        <span class="wd">{{ wood }} · 已摆 {{ doneCount }} 件 · 购买后回家具库摆放</span>
      </div>
      <div class="purse">
        <span class="gem" />
        <span class="num">{{ store.gems }} 金币</span>
      </div>
      <button class="close" @click="emit('close')">Esc 收起来</button>
    </div>

    <!-- 四列位子：后墙 main / 侧墙 wall / 地板 floor / 墙角 corner。
         每个位先给一个小标题，下面才是候选家具 -->
    <div class="grid">
      <div v-for="g in slots" :key="g.label" class="slot">
        <div class="slotHead">{{ g.label }}</div>
        <!-- 三种视觉状态互斥：on = 正摆着，free = 买过可免费换回，
             poor = 钱不够且不是当前款（压暗但不禁用，点了会提示差多少） -->
        <button
          v-for="it in g.items"
          :key="it.id"
          class="item" :disabled="!bedAvailable(it.id)" :data-product="it.id"
          :class="{ on: it.current, free: it.owned && !it.current, poor: !it.afford && !it.current }"
          @click="pick(g.slot, it.id)"
        >
          <span class="row">
            <span class="nm">{{ it.def.name }}</span>
            <!-- 状态标签三分支：当前款写「摆着」（书架桌子多提示一句点开换款），
                 买过写「换回来」，都没有才显示价格 -->
            <span v-if="!bedAvailable(it.id)" class="tag">未加载</span>
            <span v-else-if="it.current" class="tag">
            {{ it.shelf || it.table ? '已购 · 点开换款' : '已购' }}
          </span>
            <span v-else-if="it.owned" class="tag free">已购</span>
            <span v-else class="price">
              <span class="gem" />
              {{ it.def.price }}
            </span>
          </span>
          <!-- 书架那一条要说明「四款挑一」，否则玩家会以为点下去就直接买了这一款 -->
          <span class="bl">
            {{ it.shelf ? '四款挑一 · 书架 / 展示柜 / 书柜' : it.def.blurb }}
          </span>
        </button>
      </div>
    </div>

    <!-- 脚注：两句话解决两个最常见的疑问 ——
         换回来要不要再花钱、宝石从哪来 -->
    <div class="foot">
      <span>买过的家具再换回来不收钱</span>
      <span class="sep">·</span>
      <span>完成委托赚金币 · 关闭面板后按 J 看信</span>
    </div>
  </div>
</template>

<style scoped>
/* 面板本体：底部居中，最大 780px（比挑款面板宽一点，因为要塞四列候选）。
   半透明奶白 + 模糊，3D 场景还能透出来；pointer-events: auto 才能接点击 */
.roomShop {
  position: absolute;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  width: min(1020px, calc(100% - 32px));
  box-sizing: border-box;
  max-height: calc(100% - 36px);
  overflow-y: auto;
  background: rgba(253, 247, 234, 0.96);
  border-radius: 20px;
  padding: 13px 18px 11px;
  box-shadow: 0 18px 44px rgba(46, 32, 16, 0.29);
  backdrop-filter: blur(8px);
  pointer-events: auto;
  z-index: 20;
}
/* 头部一行，底边细分隔线。余额药丸靠 margin-left: auto 推到右侧 */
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
}
.nm {
  font-size: 15px;
  font-weight: 600;
  color: #5c4630;
}
/* 木地板与件数：小字 + 字距，作为屋名的注脚 */
.wd {
  font-size: 11px;
  letter-spacing: 0.04em;
  color: #9c7f56;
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
/* 宝石：10px 菱形，头部余额用；家具行里的价格会缩到 8px（见 .price .gem） */
.gem {
  width: 10px;
  height: 10px;
  flex: none;
  border-radius: 2px;
  transform: rotate(45deg);
  background: linear-gradient(140deg, #f3c96b, #d9922c);
}
/* 关闭按钮：浅底低调款，文案带上 Esc，键盘和鼠标两条路都说清楚 */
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
/* 四列网格：后墙 / 侧墙 / 地板 / 墙角各占一列。
   minmax(0, 1fr) 防止某一列里长名字把整行撑破 */
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
  gap: 10px;
  padding: 11px 0 4px;
}
/* 每个位子一列，纵向排：小标题 + 若干候选家具。min-width: 0 允许内部省略 */
.slot {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
/* 位子标题：11px、大字距、土黄，像家具目录的分栏标签，不抢家具名 */
.slotHead {
  font-size: 11px;
  letter-spacing: 0.08em;
  color: #a58a63;
  padding-left: 2px;
}
/* 一件家具：纵向两行（名字行 + 简介行）。悬停只抬 1px，
   比挑款卡的 2px 更克制，因为这里一排可能有五六张，动作太大显得乱 */
.item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  text-align: left;
  border: 1px solid rgba(150, 122, 84, 0.2);
  background: rgba(255, 252, 243, 0.9);
  border-radius: 11px;
  padding: 8px 10px 9px;
  cursor: pointer;
  font-family: inherit;
  transition: border-color 0.12s ease, background 0.12s ease, transform 0.12s ease;
}
.item:hover {
  border-color: rgba(185, 116, 63, 0.55);
  transform: translateY(-1px);
}
/* 正摆着：实木色描边 + 暖底，和其余候选一眼分开 */
.item.on {
  border-color: #b9743f;
  background: rgba(249, 236, 214, 0.95);
}
/* 买过可免费换回：虚线边框。不加颜色强调，避免跟「正摆着」抢，
   但虚线本身就说明「这件不用再付钱」 */
.item.free {
  border-style: dashed;
}
/* 钱不够：整体压暗，仍可点 —— 点下去让 store 报「还差多少」，比禁用更清楚 */
.item.poor {
  opacity: 0.62;
}
/* 名字行：左边家具名，右边状态标签或价格，标签靠 margin-left: auto 顶到最右 */
.row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.row .nm {
  font-size: 13px;
  font-weight: 500;
  color: #5c4630;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* 简介单行省略，保证同一列里卡片高度齐平 */
.bl {
  font-size: 10.5px;
  line-height: 1.4;
  color: #9c8663;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* 状态标签：橙色「摆着」 */
.tag {
  margin-left: auto;
  font-size: 10px;
  color: #b9743f;
  flex: none;
}
/* 「换回来」用绿色，和「摆着」的橙、价格的琥珀区分开 */
.tag.free {
  color: #6f8a5a;
}
/* 价格：琥珀色 + 等宽数字，前面 8px 小宝石 */
.price {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: 12px;
  font-weight: 600;
  color: #b0762f;
  font-variant-numeric: tabular-nums;
  flex: none;
}
.price .gem {
  width: 8px;
  height: 8px;
}
/* 买不起时价格转红，是全卡唯一一个「红」信号，避免压暗后看不出原因 */
.poor .price {
  color: #b05a4a;
}
/* 脚注：两句说明，字号压到 11px，跟卡片列表用一条顶线隔开 */
.foot {
  display: flex;
  align-items: center;
  gap: 7px;
  padding-top: 8px;
  margin-top: 4px;
  border-top: 1px solid rgba(150, 122, 84, 0.14);
  font-size: 11px;
  color: #9c8663;
}
.sep {
  opacity: 0.55;
}
/* 窄屏（≤720px）四列压成两列：手机上四列每列只剩七十来像素，名字全被截 */
@media (max-width: 720px) {
  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
