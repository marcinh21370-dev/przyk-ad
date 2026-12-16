import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * NF-1 / NF-4: the built page may only talk to its own origin. 'wasm-unsafe-eval' lets the bundled
 * ZXing .wasm compile. Build only: the dev server needs inline scripts for hot reload.
 */
const csp: Plugin = {
  name: 'spis-csp',
  apply: 'build',
  transformIndexHtml: () => [{
    tag: 'meta',
    attrs: {
      'http-equiv': 'Content-Security-Policy',
      content: "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'",
    },
    injectTo: 'head-prepend',
  }],
};

export default defineConfig({
  base: './', // works from any static host and from a subdirectory
  define: { __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')) },
  plugins: [
    react(),
    csp,
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectRegister: false, // registered in src/ui/update.ts: updates only after confirmation, never during a session (DAN-8)
      manifest: {
        name: 'Spis — inwentaryzacja z natury',
        short_name: 'Spis',
        description: 'Spis z natury offline: co, gdzie, ile.',
        lang: 'pl',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0f1216',
        theme_color: '#0f1216',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,wasm}', 'apple-touch-icon.png'], // manifest and its icons are added by the plugin
        globIgnores: ['ocr/**'], // ~6.6 MB OCR engine: cached on first use (sw.ts), not on install
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
