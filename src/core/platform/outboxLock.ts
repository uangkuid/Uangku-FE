/**
 * Whether tabs can keep out of each other's way (Web Locks, in a secure context). Without them two could
 * send and settle the same entry at once, so nothing is kept in the outbox or sent from it.
 */
export function canLockOutbox(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.locks?.request
}

/** Runs `task` while no other tab sends what this user recorded on this device. */
export function withOutboxLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
  return navigator.locks.request(`uangku-outbox-${userId}`, task) as Promise<T>
}
