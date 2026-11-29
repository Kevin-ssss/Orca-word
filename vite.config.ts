import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The bundle is served from `web/` by the plugin's own local server, at the site
// root, so relative asset URLs (`base: './'`) keep every reference local. Nothing
// here may reach the network at runtime.
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    // ProseMirror nodes and slices carry constructors. Two installed model
    // versions make every clipboard parse throw and fall back to a native
    // `insertFromPaste` beforeinput, which the canonical session refuses.
    dedupe: [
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
