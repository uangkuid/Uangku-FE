import type { QueuedDraft, QueuedTransaction, QueueFailure } from './model/QueuedTransaction'

/**
 * What the signed-in user recorded on this device and the backend has not confirmed, like a table that
 * WorkManager drains on Android (`docs/offline-mode-plan.md` §5.4). Every tab shares it, so each change
 * is checked against what is there. Methods reject when the device refuses.
 */
export interface OutboxRepository {
  /** The oldest first. */
  list(): Promise<QueuedTransaction[]>
  add(content: QueuedDraft): Promise<void>
  /** Changes it, also one that failed. False when it is gone, or may have reached the backend. */
  edit(id: string, content: QueuedDraft): Promise<boolean>
  /** Drops it. False as for `edit`. */
  remove(id: string): Promise<boolean>
  /**
   * To call right before it is sent: from then on the backend may have it. False when this is no longer
   * what is there, and must not be sent.
   */
  claim(entry: QueuedTransaction): Promise<boolean>
  /** The backend has it. */
  settle(id: string): Promise<void>
  /** The backend certainly does not have it: it can be changed again, and with a `reason` has to be. */
  release(id: string, reason?: QueueFailure): Promise<void>
  /** A failed one is to be sent as it is. */
  retry(id: string): Promise<void>
  /**
   * Drops these of a user, who may be signed out by now, sent or not: the user chose to lose them. When
   * the device refuses it rejects, and still leaves them out of `list` until they can be deleted.
   */
  clear(userId: string, ids: string[]): Promise<void>
  /** Drops what was opened from memory; the user is locked or gone. */
  forget(): void
  /** Calls `handler` when another tab changed what this user has here. Returns the function that stops. */
  onChange(handler: () => void): () => void
}
