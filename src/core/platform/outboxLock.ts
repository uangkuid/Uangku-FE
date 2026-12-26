let fallbackTail: Promise<unknown> = Promise.resolve()

/**
 * Runs `task` while no other tab sends what this user recorded on this device (Web Locks), so that
 * nothing is sent twice at once. Without them it only covers this tab; the ids that every try repeats
 * still keep the backend from storing anything twice.
 */
export function withOutboxLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (locks?.request) return locks.request(`uangku-outbox-${userId}`, task) as Promise<T>

  const run = fallbackTail.then(task, task)
  fallbackTail = run.catch(() => undefined)
  return run
}
