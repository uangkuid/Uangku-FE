import { watch } from 'vue'
import { offlineCache } from '@/core/cache/OfflineCache'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases } from '@/features/auth/di'

/**
 * Ties the copies of the user's data to what lets this device unlock without the server: they are kept
 * only for that user, and deleted once it is gone (a sign-out, a session the server ended, another
 * account, offline mode turned off). Returns the function that stops.
 */
export function wireOfflineCache(): () => void {
  const session = useSessionStore()
  const trustedUser = () => {
    const access = authUseCases.offlineAccess()
    return access.state === 'ready' ? access.user.id : null
  }
  offlineCache.trustedUser = trustedUser

  // Not in the same tick: a sign-in unlocks first, and then says whether the device is trusted.
  return watch(
    () => `${session.status}:${session.user?.id ?? ''}`,
    () => {
      const trusted = trustedUser()
      const other = session.user && session.user.id !== trusted
      void offlineCache.keepOnly(other ? null : trusted)
    },
    { immediate: true },
  )
}
