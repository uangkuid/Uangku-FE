import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import { VitePWA } from 'vite-plugin-pwa'
import vueDevTools from 'vite-plugin-vue-devtools'
import { contentSecurityPolicyPlugin } from './build/contentSecurityPolicy.ts'
import { retireServiceWorkerPlugin } from './build/retireServiceWorker.ts'

/** A build that takes the service worker back from every device. */
const retiresWorker = process.env.RETIRE_SERVICE_WORKER === 'true'

// https://vite.dev/config/
export default defineConfig({
  server: {
    host: '::', // dengarkan di IPv6 dan IPv4 agar localhost di Windows (WSL) bisa diakses
    port: 5173,
    // The backend only accepts this exact origin for the refresh cookie (docs/api-contract.md §8).
    strictPort: true,
    // Keeps /api same-origin in development, so the backend needs no CORS. A build can point at an
    // API on another origin with VITE_API_BASE_URL (docs/api-contract.md §1.1).
    proxy: { '/api': { target: 'http://localhost:8000', changeOrigin: true } },
  },
  plugins: [
    tailwindcss(),
    vue(),
    vueJsx(),
    vueDevTools(),
    contentSecurityPolicyPlugin(),
    retiresWorker && retireServiceWorkerPlugin(),
    // Builds `sw.js`, which keeps the app's own files on the device. `src/app/serviceWorker.ts`
    // registers it, and a new version waits there for the user (docs/offline-mode-plan.md §5.1).
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      disable: retiresWorker,
      // `public/manifest.webmanifest` is already linked in index.html.
      manifest: false,
      workbox: {
        globPatterns: ['**/*.{html,js,css,svg,png,woff2,webmanifest}'],
        // Making a PDF kit follows a request to the backend anyway, and a report has its CSV.
        globIgnores: ['**/{jspdf,html2canvas,index.es,purify}*.js'],
        // Never answers for the API: what the backend sends is not kept here.
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api(?:[/?]|$)/],
        cleanupOutdatedCaches: true,
        inlineWorkboxRuntime: true,
      },
    }),
  ],
  build: {
    // As a `data:` URL the Content-Security-Policy would block a font.
    assetsInlineLimit: (file) => (/\.(woff2|ttf)$/.test(file) ? false : undefined),
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // The Kotlin/JS crypto library (~1.6 MB of source) rarely changes, so its own chunk
            // stays in the browser cache across deploys and keeps the entry chunk small.
            { name: 'core-crypto', test: /node_modules[\\/]@uangku[\\/]core-crypto/ },
          ],
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
