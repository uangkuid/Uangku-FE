import { watch } from 'vue'
import type { Router } from 'vue-router'
import { useOverlayStore } from '@/core/designsystem/overlay/overlays'
import { connection } from '@/core/network/connection'
import { onAuthMessage } from '@/core/platform/authChannel'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases } from '@/features/auth/di'
import { ensureSessionRestored, loginRoute } from '@/features/auth/presentation/guards/authGuard'

/** How long a session opened without the server waits to ask again; doubles up to the longest wait. */
export const RECHECK_MS = 15_000
const LONGEST_RECHECK_MS = 5 * 60_000

/**
 * Keeps this tab's session honest (`docs/api-contract.md` §2.4) and returns the function that stops:
 * - a sign-out in another tab signs this one out too;
 * - a sign-in to another account in another tab drops this tab's user and keys, then asks the
 *   server again, which now answers for the new account (locked);
 * - a token refresh that finds another account's cookie, before that message came, does the same;
 * - whenever the session stops being unlocked on a signed-in screen (expired, revoked, blocked,
 *   locked), the login screen takes over and comes back here afterwards;
 * - a session opened without the server asks for it once the connection is back, and keeps asking
 *   while the server answers without deciding (5xx);
 * - what lets this device unlock without the server follows its answers: a confirmed session counts
 *   the days anew, and one it ended takes that away;
 * - the account of the session is remembered for the login screen, however it was opened.
 */
export function wireSession(router: Router): () => void {
  const session = useSessionStore()

  const stopListening = onAuthMessage((message) => {
    if (message.type === 'logout') {
      if (session.status !== 'signedOut') session.clear()
    } else if (session.user?.id !== message.userId) {
      session.reset()
      void ensureSessionRestored()
    }
  })

  const stopWatching = watch(
    () => session.status,
    (status) => {
      if (status === 'unknown') return void ensureSessionRestored()
      const route = router.currentRoute.value
      if (status === 'unlocked' || route.meta.public) return
      if (!route.matched.length) return
      // An open sheet would hold the navigation back (Back closes it instead), so it goes first.
      useOverlayStore().closeAll()
      void router.replace(loginRoute(route.fullPath))
    },
  )

  let timer: ReturnType<typeof setTimeout> | undefined
  let wait = RECHECK_MS
  let stopped = false
  const undecided = () => !stopped && session.offline && connection.value === 'online'
  function recheckLater() {
    clearTimeout(timer)
    timer = setTimeout(recheck, wait)
    wait = Math.min(wait * 2, LONGEST_RECHECK_MS)
  }
  async function recheck() {
    // A failure changes nothing by itself.
    await authUseCases.restoreSession().catch(() => undefined)
    if (undecided()) recheckLater()
  }
  const stopReconnecting = watch(
    [connection, () => session.offline] as const,
    ([state], [before]) => {
      clearTimeout(timer)
      wait = RECHECK_MS
      if (!undecided()) return
      // While the connection was there all along, the server has just failed to answer: give it time.
      if (state !== before) void recheck()
      else recheckLater()
    },
  )
  const stopRecording = watch(
    () => session.accessToken,
    (token) => {
      if (token && session.user) authUseCases.recordContact(session.user)
    },
  )
  const stopDropping = watch(
    () => session.refused,
    (refused) => {
      if (refused) authUseCases.dropOfflineAccess()
    },
    { immediate: true, flush: 'sync' },
  )

  // At once: a session may end again before the next tick.
  const stopRemembering = watch(
    () => session.user,
    (user) => {
      if (user) authUseCases.rememberAccount(user)
    },
    { immediate: true, flush: 'sync' },
  )

  return () => {
    stopListening()
    stopWatching()
    stopped = true
    clearTimeout(timer)
    stopReconnecting()
    stopRecording()
    stopDropping()
    stopRemembering()
  }
}
