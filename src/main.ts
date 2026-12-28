import './assets/main.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './app/App.vue'
import router from './app/router'
import { watchInstallOffer } from './core/platform/installApp'
import { offlineModeEnabled } from './core/platform/offlineMode'
import { registerServiceWorker } from './app/serviceWorker'

const app = createApp(App)

app.use(createPinia())
app.use(router)

// Only then is there a card that offers it instead of the browser.
if (offlineModeEnabled()) watchInstallOffer()
app.mount('#app')

void registerServiceWorker(() => {
  for (const { components } of router.getRoutes()) {
    const screen = components?.default
    // A function until the screen was opened. One that fails to load is tried again when it is.
    if (typeof screen === 'function') void (screen as () => Promise<unknown>)().catch(() => {})
  }
})
