import { fileURLToPath, URL } from 'node:url'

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
  build: {
    target: 'es2020',
    outDir: mode === 'single' ? 'single' : 'dist',
    assetsInlineLimit: mode === 'single' ? 100_000_000 : 4096,
    cssCodeSplit: mode !== 'single',
    chunkSizeWarningLimit: 5000,
  },
}))
