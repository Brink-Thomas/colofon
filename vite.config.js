import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))

// Two self-contained pages: app.html (the editor) and viewer.html (reading only).
export default defineConfig({
  plugins: [viteSingleFile({ removeViteModuleLoader: true })],
  clearScreen: false,
  define: { __VERSION__: JSON.stringify(version) },
  server: { port: 5173, strictPort: true },
  build: {
    target: ['chrome111', 'safari16.4', 'firefox121'],
    emptyOutDir: !process.env.VIEWER,
    chunkSizeWarningLimit: 6000,
    rollupOptions: { input: process.env.VIEWER ? 'viewer.html' : 'app.html' },
  },
})
