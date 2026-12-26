import { ref } from 'vue'
import { defineStore } from 'pinia'
import { safeStorage } from '@/core/platform/safeStorage'

/** `public/theme.js` reads the same key and paints the same colors before the app starts. */
export const THEME_KEY = 'uangku.theme'

/** `--surface` of each theme, for the browser's own bars (`<meta name="theme-color">`). */
export const THEME_COLORS = { light: '#f7f8fc', dark: '#101417' }

function apply(dark: boolean) {
  const theme = dark ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme])
}

/**
 * Light or dark, a setting of this device: it is kept in `localStorage`, survives a sign-out and
 * does not follow the operating system.
 */
export const useThemeStore = defineStore('theme', () => {
  const dark = ref(false)

  function show(value: boolean) {
    dark.value = value
    apply(value)
  }

  function setDark(value: boolean) {
    show(value)
    safeStorage.set(THEME_KEY, value ? 'dark' : 'light')
  }

  show(safeStorage.get(THEME_KEY) === 'dark')

  // Changed in another tab. A null key means the whole storage was cleared.
  window.addEventListener('storage', ({ key, newValue }) => {
    if (key === THEME_KEY || key === null) show(newValue === 'dark')
  })

  return { dark, setDark }
})
