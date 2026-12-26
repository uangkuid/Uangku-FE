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

async function restore(isRetry = false): Promise<void> {
  const session = useSessionStore()
  const answer = authUseCases.restoreSession().then(
    () => 'answered' as const,
    (error: unknown) => reasonOf(error).kind,
  )
  const canUnlock = authUseCases.offlineAccess().state === 'ready'
  let outcome = canUnlock ? await patiently(answer) : await answer
  // Settled by the answer, or meanwhile: another tab signed out, for one.
  if (session.status !== 'unknown') return

  // Asked again, since another tab may have signed out or in while this one waited.
  const access = authUseCases.offlineAccess()
  if (['slow', 'unreachable', 'rateLimited'].includes(outcome) && access.state === 'ready') {
    session.lock(access.user)
    return
  }
  if (outcome === 'slow') {
    outcome = await answer
    if (session.status !== 'unknown') return
  }
  // The answer was about an account that another tab has replaced: ask for the new one.
  if (outcome === 'answered' && !isRetry) return restore(true)
  session.clear(access.state === 'expired' ? OFFLINE_EXPIRED_NOTICE : UNREACHABLE_NOTICE)
}

/** The request is never aborted (`docs/api-contract.md` §2.3): this only stops waiting for it. */
async function patiently<T>(answer: Promise<T>): Promise<T | 'slow'> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const patience = new Promise<'slow'>((resolve) => {
    timer = setTimeout(() => resolve('slow'), RESTORE_PATIENCE_MS)
  })
  const outcome = await Promise.race([answer, patience])
  clearTimeout(timer)
  return outcome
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
