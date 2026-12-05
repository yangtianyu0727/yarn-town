<script setup lang="ts">
/**
 * 屋里的布置面板。
 *
 * 站在屋子里按 E 从底下升起来，四个位横着排开，每个位里列着能挑的几款。
 * 只做「挑款式」，不做拖拽摆放 —— 位置是照着屋子量好的，
 * 玩家不用为「沙发该往前挪十厘米」这种事发愁。
 */
import { computed } from 'vue'
import { useGame } from '@/stores/useGame'
import { FURNI, SLOT_FURNI, SLOT_LABEL, SLOT_ORDER, type FurniId, type FurniSlot } from '@/game/design'

const props = defineProps<{ houseId: string; houseName: string; wood: string }>()
const emit = defineEmits<{
  buy: [slot: FurniSlot, id: FurniId]
  /** 书架 / 桌子：先弹款式再收钱 */
  shelf: []
  table: []
  close: []
}>()

const store = useGame()

const slots = computed(() =>
  SLOT_ORDER.map((slot) => ({
    slot,
    label: SLOT_LABEL[slot],
    items: SLOT_FURNI[slot].map((id) => {
      const def = FURNI[id]
      const current = store.furniAt(props.houseId, slot) === id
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

const doneCount = computed(
  () => SLOT_ORDER.filter((s) => store.furniAt(props.houseId, s) !== null).length,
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
  emit('buy', slot, id)
}
</script>

<template>
  <div class="roomShop">
    <div class="head">
      <div class="who">
        <span class="nm">{{ houseName }}</span>
        <span class="wd">{{ wood }} · 摆了 {{ doneCount }} / {{ SLOT_ORDER.length }} 件</span>
      </div>
      <div class="purse">
        <span class="gem" />
        <span class="num">{{ store.gems }}</span>
      </div>
      <button class="close" @click="emit('close')">Esc 收起来</button>
    </div>

    <div class="grid">
      <div v-for="g in slots" :key="g.slot" class="slot">
        <div class="slotHead">{{ g.label }}</div>
        <button
          v-for="it in g.items"
          :key="it.id"
          class="item"
          :class="{ on: it.current, free: it.owned && !it.current, poor: !it.afford && !it.current }"
          @click="pick(g.slot, it.id)"
        >
          <span class="row">
            <span class="nm">{{ it.def.name }}</span>
            <span v-if="it.current" class="tag">
            {{ it.shelf || it.table ? '摆着 · 点开换款' : '摆着' }}
          </span>
            <span v-else-if="it.owned" class="tag free">换回来</span>
            <span v-else class="price">
              <span class="gem" />
              {{ it.def.price }}
            </span>
          </span>
          <span class="bl">
            {{ it.shelf ? '四款挑一 · 书架 / 展示柜 / 书柜' : it.def.blurb }}
          </span>
        </button>
      </div>
    </div>

    <div class="foot">
      <span>买过的家具再换回来不收钱</span>
      <span class="sep">·</span>
      <span>宝石靠闯关赚，按 Tab 去缠毛线</span>
    </div>
  </div>
</template>

<style scoped>
.roomShop {
  position: absolute;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  width: min(780px, calc(100% - 32px));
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
  padding: 11px 0 4px;
}
.slot {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.slotHead {
  font-size: 11px;
  letter-spacing: 0.08em;
  color: #a58a63;
  padding-left: 2px;
}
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
.item.on {
  border-color: #b9743f;
  background: rgba(249, 236, 214, 0.95);
}
.item.free {
  border-style: dashed;
}
.item.poor {
  opacity: 0.62;
}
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
.bl {
  font-size: 10.5px;
  line-height: 1.4;
  color: #9c8663;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tag {
  margin-left: auto;
  font-size: 10px;
  color: #b9743f;
  flex: none;
}
.tag.free {
  color: #6f8a5a;
}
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
.poor .price {
  color: #b05a4a;
}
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
@media (max-width: 720px) {
  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
