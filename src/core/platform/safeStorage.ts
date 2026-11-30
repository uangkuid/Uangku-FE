/**
 * `localStorage` that never throws: a private window, blocked site data or a full quota just make
 * reads return null and writes do nothing. Like SharedPreferences, for small per-device settings.
 */
export const safeStorage = {
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(key)
    } catch {
      return null
    }
  },
  set(key: string, value: string) {
    try {
      window.localStorage.setItem(key, value)
    } catch {
      // Not stored; the app works without it.
    }
  },
  remove(key: string) {
    try {
      window.localStorage.removeItem(key)
    } catch {
      // Nothing to do.
    }
  },
}
