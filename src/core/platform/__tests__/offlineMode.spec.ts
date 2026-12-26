import { afterEach, expect, it, vi } from 'vitest'
import { OFFLINE_PREVIEW_KEY, offlineModeEnabled } from '../offlineMode'

afterEach(() => {
  vi.unstubAllEnvs()
  localStorage.removeItem(OFFLINE_PREVIEW_KEY)
})

it.each([
  [undefined, null, false],
  ['false', 'false', false],
  ['TRUE', '1', false],
  ['true', null, true],
  ['false', 'true', true],
  ['true', 'false', true],
])(
  'uses build flag %s and local preview %s to enable offline mode: %s',
  (build, preview, enabled) => {
    vi.stubEnv('VITE_OFFLINE_MODE', build)
    if (preview !== null) localStorage.setItem(OFFLINE_PREVIEW_KEY, preview)

    expect(offlineModeEnabled()).toBe(enabled)
  },
)
