import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import vueDevTools from 'vite-plugin-vue-devtools'
import { contentSecurityPolicyPlugin } from './build/contentSecurityPolicy.ts'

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
  plugins: [tailwindcss(), vue(), vueJsx(), vueDevTools(), contentSecurityPolicyPlugin()],
  build: {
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
