/**
 * 路由表：**故意留空**。
 *
 * 整个应用只有一个全屏页面（App.vue 直接渲染 TownView），不需要按路径切换。
 * 这里仍保留 router 实例与 history 模式，是为将来加「设置 / 说明」这类独立页时
 * 有地方挂，不用再动入口。当前任何路径都会落到同一个空壳。
 */
import { createRouter, createWebHistory } from 'vue-router'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [],
})

export default router
