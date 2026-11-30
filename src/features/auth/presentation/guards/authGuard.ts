import type { RouteLocationNormalized, RouteLocationRaw } from 'vue-router'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases } from '../../di'
import { UNREACHABLE_NOTICE } from '../authErrorCopy'

declare module 'vue-router' {
  interface RouteMeta {
    /** Open without a session: sign-in, sign-up and the design system. */
    public?: boolean
  }
}

let restoring: Promise<void> | null = null

/**
 * Asks the server once per load whether this browser still has a session. A failure to reach it
 * shows the login screen with a notice, but keeps the cookie: the next attempt may succeed.
 */
export function ensureSessionRestored(): Promise<void> {
  const session = useSessionStore()
  if (session.status !== 'unknown') return Promise.resolve()

  restoring ??= authUseCases
    .restoreSession()
    .then(
      () => undefined,
      () => session.clear(UNREACHABLE_NOTICE),
    )
    .finally(() => {
      restoring = null
    })
  return restoring
}

/** Only paths inside the app, so a crafted `?redirect=` cannot send the user elsewhere. */
export function safeRedirect(value: unknown): string | null {
  return typeof value === 'string' && /^\/(?![/\\])/.test(value) ? value : null
}

/** Signed-in screens need an unlocked session; the login screen is skipped when there is one. */
export async function authGuard(to: RouteLocationNormalized): Promise<true | RouteLocationRaw> {
  await ensureSessionRestored()
  const unlocked = useSessionStore().status === 'unlocked'

  if (to.meta.public) {
    if (to.name === 'login' && unlocked) return safeRedirect(to.query.redirect) ?? { name: 'home' }
    return true
  }
  return unlocked ? true : loginRoute(to.fullPath)
}

export function loginRoute(redirect: string): RouteLocationRaw {
  return redirect === '/' ? { name: 'login' } : { name: 'login', query: { redirect } }
}
