const LOCK_NAME = 'uangku-auth'

let fallbackTail: Promise<unknown> = Promise.resolve()

/**
 * Runs `task` while holding the `uangku-auth` lock, shared by every tab of this origin (Web Locks).
 * Refresh, login and logout all take it, so no two of them use the same refresh cookie at once: the
 * server treats a cookie used twice as stolen and revokes every session.
 *
 * Web Locks need a secure context (HTTPS or localhost). Without them the lock only covers this tab.
 * The lock is not reentrant: never call this from inside `task`.
 */
export function withAuthLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (locks?.request) return locks.request(LOCK_NAME, task) as Promise<T>

  const run = fallbackTail.then(task, task)
  fallbackTail = run.catch(() => undefined)
  return run
}
