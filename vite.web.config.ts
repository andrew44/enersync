// Runs the interface in a normal browser with invented demo tracks (see src/renderer/src/lib/mock.ts).
// Handy for working on the UI without Electron: npm run dev:web
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import pkg from './package.json'

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { port: 5199 }
})
