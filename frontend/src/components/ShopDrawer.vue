<script setup lang="ts">
/**
 * 上帝视角的商店抽屉：点中一块地后，在屏幕底部出现，
 * 展示这里能盖什么、多少钱。
 *
 * 它只负责「看和点建造」，真正扣钱和长房子是 TownView 收到 buy 事件后做的。
 * 面板自己算出来的东西很少：地块对应的建筑、价位、还差多少、
 * 以及这块地是不是已经轮到可以建（isActive）。
 *
 * 关掉的方式有两种：Esc（由父组件监听键盘后调 exitGod，面板跟着卸载）
 * 和右上角的「Esc 返回地面」按钮 —— 后者是给鼠标玩家留的出口。
 */
import { computed } from 'vue'
import { useGame } from '@/stores/useGame'
import { BUILDINGS, PLOTS, PLOT_BY_ID, ZONE_BY_ID } from '@/game/design'

/**
 * plotId 允许为 null：刚升到上帝视角还没点地时就是空态，
 * 提示玩家「点一块空地」。选地块是 Three.js 那边 raycast 出来再回传的。
 */
const props = defineProps<{ plotId: string | null }>()
/**
 * buy 只带地块 id，钱由父组件那边统一结算；
 * close 是「返回地面」，父组件接上 game.exitGod()。
 */
const emit = defineEmits<{ buy: [plotId: string]; close: [] }>()
const store = useGame()

/**
 * 一串从 id 反查到定义的 computed。任意一层查不到都返回 undefined，
 * 模板里统一用 v-if 挡住 —— 地形数据改过、旧存档里留了个已删的地块 id 时，
 * 面板只会显示空态，不会因为解引用 undefined 整页崩掉。
 */
const plot = computed(() => (props.plotId ? PLOT_BY_ID[props.plotId] : undefined))
const building = computed(() => (plot.value ? BUILDINGS[plot.value.building] : undefined))
const zone = computed(() => (plot.value ? ZONE_BY_ID[plot.value.zone] : undefined))
const price = computed(() => building.value?.price ?? 0)
/** 还差多少宝石，最少 0（买得起时不显示负数） */
const short = computed(() => Math.max(0, price.value - store.gems))
const affordable = computed(() => store.gems >= price.value)
/**
 * 这块地现在能不能建。
 *
 * 地块按分区推进：activeIds 只包含「当前区 + 还没建」的地块，
 * 所以别区的和已经建好的都不在里面。
 * 没轮到的时候按钮写「这区还没轮到」，而不是灰掉不解释 ——
 * 玩家至少知道是顺序问题，不是钱的问题。
 */
const isActive = computed(() =>
  props.plotId ? store.activeIds.includes(props.plotId) : false,
)

/**
 * 重置存档：这是全游戏唯一的「清空」入口，所以放二次确认。
 *
 * store.reset 只清内存里的 ref，真正写进 localStorage 的是 store 里那个
 * 监听所有字段的 watch；这里 reset 完立刻 reload，让 3D 场景、相机、
 * 各种面板全部重建，比手动一个个复位干净。
 * 注意两者之间没有「等落盘再刷新」的等待，存档能不能落下去依赖 watch 的
 * 微任务在导航前跑完 —— 若以后出现「重置后宝石没清干净」，先查这个时序。
 */
function resetGame(): void {
  if (window.confirm('重置金币、地块、家具、街道装饰和小游戏进度？入住信息、配色、委托和牧场进度会保留。')) {
    store.reset()
    window.location.reload()
  }
}
</script>

<template>
  <!-- 底部抽屉。相对定位在页面底部、水平居中，半透明奶白卡片 -->
  <div class="drawer">
    <!-- 顶栏：左边当前分区（没选地时显示正在看的那个分区），
         右边统一叫「Esc 返回地面」，告诉玩家怎么回第一人称 -->
    <div class="head">
      <div class="zone" v-if="zone">{{ zone.name }} · {{ zone.side }}侧</div>
      <div class="zone" v-else>{{ store.activeZoneName }}</div>
      <button class="close" @click="emit('close')">Esc 返回地面</button>
    </div>

    <!-- 空态：还没点任何地。第一句教「点地」，第二句教「拖动转视角」，
         上帝视角里最容易卡住的就是这两件事 -->
    <div v-if="!plot || !building" class="empty">
      <p>点一块空地，看看这里能盖什么</p>
      <p class="tip">拖动鼠标可以绕着小镇转一圈</p>
    </div>

    <!-- 选中地块后的主卡片：左半边建筑名和一句简介，右半边价格和建造按钮 -->
    <div v-else class="card">
      <div class="info">
        <div class="name">{{ building.name }}</div>
        <div class="blurb">{{ building.blurb }}</div>
      </div>
      <div class="right">
        <!-- 价格买不起时转淡红（.price.short），跟按钮上的「还差 N」互相印证 -->
        <div class="price" :class="{ short: !affordable }">
          <span class="gem" />
          {{ price }}
        </div>
        <!-- 按钮同时受「钱够」和「轮到这个区」两个条件约束。
             三种文案按优先级：没轮到 > 可建造 > 还差多少，
             这样玩家点不动的时候，知道卡在顺序还是卡在钱 -->
        <button
          class="buy"
          :disabled="!affordable || !isActive"
          @click="emit('buy', plot.id)"
        >
          <template v-if="!isActive">这区还没轮到</template>
          <template v-else-if="affordable">建造</template>
          <template v-else>还差 {{ short }}</template>
        </button>
      </div>
    </div>

    <!-- 脚注：已建进度、宝石来源提示，最右边是危险操作「重置」 -->
    <div class="foot">
      <span>已建 {{ store.builtCount }} / {{ PLOTS.length }} 块地</span>
      <span class="hint">帮邻居赚金币 · 攒够了就回来建</span>
      <button class="reset" @click="resetGame">重置</button>
    </div>
  </div>
</template>

<style scoped>
/* 抽屉本体：底部居中、最大 560px。
   它直接挂在 .town 下，不像 HUD 那样被 pointer-events: none 包住，
   所以价格和建造按钮能正常接鼠标 */
.drawer {
  position: absolute;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  width: min(560px, calc(100% - 36px));
  background: rgba(253, 247, 234, 0.94);
  border-radius: 20px;
  padding: 14px 18px 12px;
  box-shadow: 0 18px 44px rgba(48, 34, 18, 0.24);
  backdrop-filter: blur(8px);
  color: #4a3b2a;
  font-family: var(--font-ui, 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif);
}
/* 顶栏：分区名靠左、返回按钮靠右，两边对齐 */
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}
/* 分区名：12px、大字距、灰褐，当面包屑用，不跟建筑名抢 */
.zone {
  font-size: 12px;
  letter-spacing: 0.08em;
  color: #9a8a72;
}
/* 返回地面：最轻的一档按钮，浅底幽灵款 —— 它是退路，不该看起来像主操作 */
.close {
  border: none;
  background: rgba(120, 95, 60, 0.09);
  color: #7a684f;
  font-size: 12px;
  padding: 5px 10px;
  border-radius: 999px;
  cursor: pointer;
}
.close:hover {
  background: rgba(120, 95, 60, 0.16);
}
/* 空态：居中的两句话，第一句 14px 是主提示，第二句 12px 是辅助 */
.empty {
  padding: 10px 2px 6px;
  text-align: center;
}
.empty p {
  margin: 0 0 4px;
  font-size: 14px;
}
.empty .tip {
  font-size: 12px;
  color: #a2937c;
}
/* 主卡片：左边信息、右边价格和按钮。底色比抽屉再亮一档，
   看起来像抽屉里放着一张「房屋详情卡」 */
.card {
  display: flex;
  align-items: center;
  gap: 16px;
  background: #fffaf0;
  border: 1px solid rgba(180, 150, 110, 0.22);
  border-radius: 14px;
  padding: 12px 14px;
}
/* 信息区可伸缩，min-width: 0 让长简介走省略而不是把价格挤出去 */
.info {
  flex: 1;
  min-width: 0;
}
.name {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 3px;
}
.blurb {
  font-size: 12px;
  color: #9a8a72;
}
/* 价格和按钮横排，间距 12px；价格靠左、按钮靠右 */
.right {
  display: flex;
  align-items: center;
  gap: 12px;
}
/* 价格：琥珀色 17px，等宽数字避免攒钱时宽度跳动 */
.price {
  font-size: 17px;
  font-weight: 600;
  color: #b9743f;
  display: flex;
  align-items: center;
  gap: 5px;
  font-variant-numeric: tabular-nums;
}
/* 买不起：价格转灰粉。只降饱和不加红，语气比「报错」轻 */
.price.short {
  color: #bb8a80;
}
/* 菱形宝石：12px，比 HUD 那颗小一圈 */
.gem {
  width: 12px;
  height: 12px;
  background: #e0a33c;
  transform: rotate(45deg);
  border-radius: 3px;
  display: inline-block;
}
/* 建造按钮：实心木色，是抽屉里唯一的主操作。
   white-space: nowrap 保证「还差 120」这种文案不折行把按钮撑高 */
.buy {
  border: none;
  background: #b9743f;
  color: #fff8ec;
  padding: 11px 20px;
  border-radius: 12px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: 0 4px 12px rgba(150, 90, 45, 0.26);
}
.buy:hover:not(:disabled) {
  background: #a5652f;
}
/* 不可用（钱不够或区没轮到）：灰化 + 去掉投影 + 光标回默认，
   让「点不动」这件事在视觉和鼠标上都成立 */
.buy:disabled {
  background: #ddd0ba;
  color: #9c8e77;
  box-shadow: none;
  cursor: default;
}
/* 脚注：进度、提示、重置三点排一行，字号 12px */
.foot {
  margin-top: 10px;
  font-size: 12px;
  color: #9a8a72;
  display: flex;
  align-items: center;
  gap: 8px;
}
/* 小圆点分隔符：当前模板没用到（分隔靠文字 ·），属于留下的备用样式 */
.dot {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: #cdbfa6;
}
/* 宝石来源提示：比进度文字再淡一档，属于「知道了更好」的信息 */
.hint {
  color: #b0a28c;
}
/* 重置：危险操作，平时几乎隐形（浅灰、无底、11px），悬停才转琥珀。
   margin-left: auto 把它推到最右，离正常内容远一点，防误点 */
.reset {
  margin-left: auto;
  border: none;
  background: transparent;
  color: #c4b7a1;
  font-size: 11px;
  cursor: pointer;
  padding: 2px 4px;
}
.reset:hover {
  color: #b9743f;
}
</style>
