import { safeStorage } from '@/core/platform/safeStorage'

/**
 * Remembers that a family owes one more rotation (backend `docs/encryption.md` §9, "revoke dulu, baru
 * rotasi"): a saved candidate still held a wrap for someone who is no longer kept, so it is committed
 * without them and must be followed by a rotation with a fresh candidate. It is saved before that
 * commit is sent, so a closed tab or an ambiguous answer does not lose it, and cleared only once the
 * follow-up committed.
 *
 * Every write runs inside one Web Lock shared by the origin's tabs, so settling an old debt never
 * erases one another tab recorded meanwhile.
 */
export interface FollowUpRotationStore {
  /** The version whose commit owes a follow-up, or null when none is owed. */
  get(ownerId: string, familyId: string): number | null
  /** False when the browser would not store it (or cannot serialize tabs). */
  mark(ownerId: string, familyId: string, keyVersion: number): Promise<boolean>
  /**
   * Whether a follow-up is still owed now that `currentVersion` is current. A debt recorded for an
   * older version is settled (the follow-up landed) and removed in the same locked step.
   */
  settle(ownerId: string, familyId: string, currentVersion: number): Promise<boolean>
  /** Removes a debt recorded for `keyVersion` or older; a newer one stays. */
  clear(ownerId: string, familyId: string, keyVersion: number): Promise<void>
}

const storageKey = (ownerId: string, familyId: string) =>
  `uangku.family-rotation-follow-up.${ownerId}.${familyId}`

export class LocalFollowUpRotationStore implements FollowUpRotationStore {
  get(ownerId: string, familyId: string): number | null {
    const value = Number(safeStorage.get(storageKey(ownerId, familyId)))
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }

  async mark(ownerId: string, familyId: string, keyVersion: number): Promise<boolean> {
    const stored = await withFollowUpLock(() => {
      safeStorage.set(storageKey(ownerId, familyId), String(keyVersion))
      return this.get(ownerId, familyId) === keyVersion
    })
    return stored === true
  }

  async settle(ownerId: string, familyId: string, currentVersion: number): Promise<boolean> {
    const owed = await withFollowUpLock(() => {
      const version = this.get(ownerId, familyId)
      if (version === null) return false
      if (currentVersion <= version) return true
      safeStorage.remove(storageKey(ownerId, familyId))
      return false
    })
    // Without a lock nothing is removed, and a recorded debt is still reported.
    return owed ?? this.get(ownerId, familyId) !== null
  }

  async clear(ownerId: string, familyId: string, keyVersion: number): Promise<void> {
    await withFollowUpLock(() => {
      const version = this.get(ownerId, familyId)
      if (version !== null && version <= keyVersion)
        safeStorage.remove(storageKey(ownerId, familyId))
    })
  }
}

/** Runs `task` inside the origin-wide lock, or returns undefined when there are no Web Locks. */
async function withFollowUpLock<T>(task: () => T): Promise<T | undefined> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (!locks?.request) return undefined
  return (await locks.request('uangku-family-follow-up', async () => task())) as T
}
