import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { THEME_COLORS, THEME_KEY, useThemeStore } from '../theme'
import boot from '../../../../public/theme.js?raw'

const root = () => document.documentElement.dataset.theme
const barColor = () => document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content

beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
  document.head.innerHTML = '<meta name="theme-color" content="">'
  setActivePinia(createPinia())
})

describe('theme store', () => {
  it('is light until the user chooses', () => {
    expect(useThemeStore().dark).toBe(false)
    expect(root()).toBe('light')
  })

  it('applies the stored theme', () => {
    localStorage.setItem(THEME_KEY, 'dark')

    expect(useThemeStore().dark).toBe(true)
    expect(root()).toBe('dark')
    expect(barColor()).toBe(THEME_COLORS.dark)
  })

  it('keeps and applies a change', () => {
    const theme = useThemeStore()

    theme.setDark(true)
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    expect(root()).toBe('dark')

    theme.setDark(false)
    expect(localStorage.getItem(THEME_KEY)).toBe('light')
    expect(root()).toBe('light')
    expect(barColor()).toBe(THEME_COLORS.light)
  })

  it('follows a change made in another tab', () => {
    const theme = useThemeStore()

    window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY, newValue: 'dark' }))

    expect(theme.dark).toBe(true)
    expect(root()).toBe('dark')
  })
})

describe('public/theme.js', () => {
  // The script the page runs before the app, as the browser would.
  const run = () => new Function(boot)()

  it.each(['light', 'dark'] as const)('paints a stored %s theme as the store does', (name) => {
    localStorage.setItem(THEME_KEY, name)

    run()

    expect(root()).toBe(name)
    expect(barColor()).toBe(THEME_COLORS[name])
  })

  it('is light with nothing stored', () => {
    run()

    expect(root()).toBe('light')
  })
})
