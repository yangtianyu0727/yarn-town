/**
 * 应用入口：挂 Vue 与 Pinia。
 *
 * 没有路由出口之类的外壳 —— 路由表是空的（见 router/index.ts），
 * 游戏本体由 App.vue 直接渲染 TownView。Pinia 用来存关卡进度和存档状态。
 */
import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'

createApp(App).use(createPinia()).mount('#app')
