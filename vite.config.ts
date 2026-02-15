import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'
import monacoEditorPlugin from 'vite-plugin-monaco-editor'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    monacoEditorPlugin({
      languageWorkers: ['editorWorkerService', 'typescript', 'json'],
    })
  ],
  base: './',
  server: {
    port: 5173,
    strictPort: false, // 允许端口被占用时自动查找其他端口
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
})
