<script setup lang="ts">
// 整个游戏只有一个全屏视图：TownView 里就是那块 three.js 画布，
// 集市、关卡、商店都是叠在它上面的 DOM 层，所以 App 只负责把它挂上去。
import TownView from '@/views/TownView.vue'
</script>

<template>
  <!-- 无布局、无路由出口：进来直接就是小镇，占满整屏 -->
  <TownView />
</template>

<style>
/* 全局重置：画布要铺满视口、body 锁滚动，免得手机地址栏收起时闪出一圈白边 */
html,
body,
#app {
  height: 100%;
  margin: 0;
  padding: 0;
}
body {
  overflow: hidden;
  background: #cfe3ee;
  font-family: 'PingFang SC', 'Microsoft YaHei', system-ui, -apple-system, sans-serif;
  -webkit-font-smoothing: antialiased;
}
* {
  box-sizing: border-box;
}
</style>
