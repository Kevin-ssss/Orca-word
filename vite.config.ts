import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The bundle is served from `web/` by the plugin's own local server, at the site
// root, so relative asset URLs (`base: './'`) keep every reference local. Nothing
// here may reach the network at runtime.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'web',
    emptyOutDir: true,
    assetsDir: 'assets',
    target: 'chrome120',
    sourcemap: false,
    chunkSizeWarningLimit: 8192,
  },
  server: {
    host: '127.0.0.1',
    port: 5199,
  },
})
