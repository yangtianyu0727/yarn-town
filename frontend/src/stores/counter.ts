/**
 * 脚手架留下的示例 store（Pinia 模板自带的计数器）。
 *
 * 游戏里**没有用到**：宝石、通关进度、家具款式全在 `useGame.ts`。
 * 留着是因为它被模板的导入链带着，删掉要顺一遍引用；等哪天集中清代码再处理。
 * 写新 store 别照这个抄 —— 存档、迁移、写盘的约定见 `useGame.ts` 顶部。
 */
import { ref, computed } from 'vue'
import { defineStore } from 'pinia'

export const useCounterStore = defineStore('counter', () => {
  const count = ref(0)
  const doubleCount = computed(() => count.value * 2)
  function increment() {
    count.value++
  }

  return { count, doubleCount, increment }
})
