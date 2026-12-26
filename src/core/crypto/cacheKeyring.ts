import type { CacheKey } from '@uangku/core-crypto'

/** The opened cache key and the wrapped form that names it in the device's storage. */
export interface OpenCacheKey {
  key: CacheKey
  wrapped: string
}

let held: OpenCacheKey | null = null

/**
 * The key that opens what this device keeps of the user's data (`core/cache/OfflineCache.ts`), in
 * memory only, like `familyKeyring`. It is wrapped under the user's session, so `keyring` wipes it
 * whenever that session changes.
 */
export const cacheKeyring = {
  get(): OpenCacheKey | null {
    return held && !held.key.isDestroyed ? held : null
  },

  set(next: OpenCacheKey) {
    if (held && held.key !== next.key) held.key.destroy()
    held = next
  },

  clear() {
    held?.key.destroy()
    held = null
  },
}
