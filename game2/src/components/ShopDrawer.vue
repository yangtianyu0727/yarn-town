<script setup lang="ts">
import { computed } from 'vue'
import { useGame } from '@/stores/useGame'
import { BUILDINGS, PLOTS, PLOT_BY_ID, ZONE_BY_ID } from '@/game/design'

const props = defineProps<{ plotId: string | null }>()
const emit = defineEmits<{ buy: [plotId: string]; close: [] }>()
const store = useGame()

const plot = computed(() => (props.plotId ? PLOT_BY_ID[props.plotId] : undefined))
const building = computed(() => (plot.value ? BUILDINGS[plot.value.building] : undefined))
const zone = computed(() => (plot.value ? ZONE_BY_ID[plot.value.zone] : undefined))
const price = computed(() => building.value?.price ?? 0)
const short = computed(() => Math.max(0, price.value - store.gems))
const affordable = computed(() => store.gems >= price.value)
const isActive = computed(() =>
  props.plotId ? store.activeIds.includes(props.plotId) : false,
)

function resetGame(): void {
  if (window.confirm('清空宝石和已经建好的房子，从头开始？')) {
    store.reset()
    window.location.reload()
  }
}
</script>

<template>
  <div class="drawer">
    <div class="head">
      <div class="zone" v-if="zone">{{ zone.name }} · {{ zone.side }}侧</div>
      <div class="zone" v-else>{{ store.activeZoneName }}</div>
      <button class="close" @click="emit('close')">Esc 返回地面</button>
    </div>

    <div v-if="!plot || !building" class="empty">
      <p>点一块空地，看看这里能盖什么</p>
      <p class="tip">拖动鼠标可以绕着小镇转一圈</p>
    </div>

    <div v-else class="card">
      <div class="info">
        <div class="name">{{ building.name }}</div>
        <div class="blurb">{{ building.blurb }}</div>
      </div>
      <div class="right">
        <div class="price" :class="{ short: !affordable }">
          <span class="gem" />
          {{ price }}
        </div>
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

    <div class="foot">
      <span>已建 {{ store.builtCount }} / {{ PLOTS.length }} 块地</span>
      <span class="hint">关卡赚宝石 · 攒够了就回来建</span>
      <button class="reset" @click="resetGame">重置</button>
    </div>
  </div>
</template>

<style scoped>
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
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}
.zone {
  font-size: 12px;
  letter-spacing: 0.08em;
  color: #9a8a72;
}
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
.card {
  display: flex;
  align-items: center;
  gap: 16px;
  background: #fffaf0;
  border: 1px solid rgba(180, 150, 110, 0.22);
  border-radius: 14px;
  padding: 12px 14px;
}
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
.right {
  display: flex;
  align-items: center;
  gap: 12px;
}
.price {
  font-size: 17px;
  font-weight: 600;
  color: #b9743f;
  display: flex;
  align-items: center;
  gap: 5px;
  font-variant-numeric: tabular-nums;
}
.price.short {
  color: #bb8a80;
}
.gem {
  width: 12px;
  height: 12px;
  background: #e0a33c;
  transform: rotate(45deg);
  border-radius: 3px;
  display: inline-block;
}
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
.buy:disabled {
  background: #ddd0ba;
  color: #9c8e77;
  box-shadow: none;
  cursor: default;
}
.foot {
  margin-top: 10px;
  font-size: 12px;
  color: #9a8a72;
  display: flex;
  align-items: center;
  gap: 8px;
}
.dot {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: #cdbfa6;
}
.hint {
  color: #b0a28c;
}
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
