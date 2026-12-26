import type { RouteLocationNormalized, RouteLocationRaw } from 'vue-router'
import { useSessionStore } from '@/core/session/sessionStore'
import { authUseCases } from '../../di'
import { OFFLINE_EXPIRED_NOTICE, reasonOf, UNREACHABLE_NOTICE } from '../authErrorCopy'

declare module 'vue-router' {
  interface RouteMeta {
    /** Open without a session: sign-in, sign-up and the design system. */
    public?: boolean
  }
}

let restoring: Promise<void> | null = null

/** How long a device that can unlock by itself waits for the server to answer. */
export const RESTORE_PATIENCE_MS = 5_000

/**
 * Asks the server once per load whether this browser still has a session. A failure to reach it
 * shows the login screen with a notice, but keeps the cookie: the next attempt may succeed. On a
 * device that may unlock without it, the session is locked instead, as if the server had answered.
 */
export function ensureSessionRestored(): Promise<void> {
  const session = useSessionStore()
  if (session.status !== 'unknown') return Promise.resolve()

  restoring ??= restore().finally(() => {
    restoring = null
  })
  return restoring
}

async function restore(): Promise<void> {
  const session = useSessionStore()
  const answer = authUseCases.restoreSession().then(
    () => 'answered' as const,
    (error: unknown) => reasonOf(error).kind,
  )
  const access = authUseCases.offlineAccess()
  if (access.state !== 'ready') {
    if ((await answer) === 'answered') return
    session.clear(access.state === 'expired' ? OFFLINE_EXPIRED_NOTICE : UNREACHABLE_NOTICE)
    return
  }

  // The request is never aborted (`docs/api-contract.md` §2.3): this only stops waiting for it.
  let timer: ReturnType<typeof setTimeout> | undefined
  const patience = new Promise<'slow'>((resolve) => {
    timer = setTimeout(() => resolve('slow'), RESTORE_PATIENCE_MS)
  })
  const outcome = await Promise.race([answer, patience])
  clearTimeout(timer)
  if (outcome === 'answered') return
  if (['slow', 'unreachable', 'rateLimited'].includes(outcome)) session.lock(access.user)
  else session.clear(UNREACHABLE_NOTICE)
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
