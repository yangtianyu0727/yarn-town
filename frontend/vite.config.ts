import { fileURLToPath, URL } from 'node:url'
import { readFileSync } from 'node:fs'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import { viteSingleFile } from 'vite-plugin-singlefile'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  // single 模式：JS / CSS 全部内联进 index.html，双击即可打开，不依赖任何服务器
  plugins: [
    vue(),
    ...(mode === 'single' ? [] : [vueDevTools()]),
    ...(mode === 'single' ? [viteSingleFile()] : []),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  base: './',
  experimental: {
    // VibeHub 会把入口脚本搬到 /blobs/ 下执行；模型仍位于页面旁的 assets/，
    // 因此按文档地址解析，而不是按脚本自身地址（import.meta.url）。
    renderBuiltUrl(filename, { hostType }) {
      if (hostType === 'js') {
        return {
          runtime: `new URL(${JSON.stringify('./' + filename)}, document.baseURI).href`,
        }
      }
      return { relative: true }
    },
  },
  define: {
    __TOWN_COVER__: JSON.stringify(mode === 'single'
      ? 'data:image/png;base64,' + readFileSync(new URL('./public/media/cover.png', import.meta.url)).toString('base64')
      : './media/cover.png'),
  },
  build: {
    target: 'es2020',
    outDir: mode === 'single' ? 'single' : 'dist',
    assetsInlineLimit: mode === 'single' ? 100_000_000 : 4096,
    cssCodeSplit: mode !== 'single',
    chunkSizeWarningLimit: 5000,
  },
}))
