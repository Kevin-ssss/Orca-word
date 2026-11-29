import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The bundle is served from `web/` by the plugin's own local server, at the site
// root, so relative asset URLs (`base: './'`) keep every reference local. Nothing
// here may reach the network at runtime.
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    // These packages carry constructors and singleton registries across module
    // boundaries. Resolution drift makes clipboard slices, document models or
    // React hooks come from two copies; pin every such family to one copy.
    dedupe: [
      '@stll/docx-core',
      '@stll/folio-core',
      '@stll/folio-react',
      'prosemirror-commands',
      'prosemirror-dropcursor',
      'prosemirror-gapcursor',
      'prosemirror-history',
      'prosemirror-keymap',
      'prosemirror-model',
      'prosemirror-state',
      'prosemirror-tables',
      'prosemirror-transform',
      'prosemirror-view',
      'react',
      'react-dom',
      'yjs',
    ],
  },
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
