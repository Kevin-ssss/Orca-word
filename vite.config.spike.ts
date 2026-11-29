import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  root: path.join(HERE, 'spike'),
  base: './',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5181
  },
  build: {
    outDir: path.join(HERE, 'spike-dist'),
    emptyOutDir: true
  }
})
