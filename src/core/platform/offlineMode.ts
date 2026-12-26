import { safeStorage } from './safeStorage'

/** Set to `true` in this browser to try offline mode in a build that does not have it on. */
export const OFFLINE_PREVIEW_KEY = 'uangku.offline-preview'

/**
 * Whether offline mode is on: unlocking without a connection for now, and using the app without one
 * once phases 3 and 4 of `docs/offline-mode-plan.md` are done. Off until then.
 */
export function offlineModeEnabled(): boolean {
  return (
    import.meta.env.VITE_OFFLINE_MODE === 'true' || safeStorage.get(OFFLINE_PREVIEW_KEY) === 'true'
  )
}
