import { safeStorage } from '@/core/platform/safeStorage'

/**
 * Remembers that a family owes one more rotation (backend `docs/encryption.md` §9, "revoke dulu, baru
 * rotasi"): a saved candidate still held a wrap for someone who is no longer kept, so it is committed
 * without them and must be followed by a rotation with a fresh candidate. It is saved before that
 * commit is sent, so a closed tab or an ambiguous answer does not lose it, and cleared only once the
 * follow-up committed.
 */
export interface FollowUpRotationStore {
  /** The version whose commit owes a follow-up, or null when none is owed. */
  get(ownerId: string, familyId: string): number | null
  /** False when the browser would not store it. */
  mark(ownerId: string, familyId: string, keyVersion: number): boolean
  clear(ownerId: string, familyId: string): void
}

const storageKey = (ownerId: string, familyId: string) =>
  `uangku.family-rotation-follow-up.${ownerId}.${familyId}`

export class LocalFollowUpRotationStore implements FollowUpRotationStore {
  get(ownerId: string, familyId: string): number | null {
    const value = Number(safeStorage.get(storageKey(ownerId, familyId)))
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }

  mark(ownerId: string, familyId: string, keyVersion: number): boolean {
    safeStorage.set(storageKey(ownerId, familyId), String(keyVersion))
    return this.get(ownerId, familyId) === keyVersion
  }

  clear(ownerId: string, familyId: string) {
    safeStorage.remove(storageKey(ownerId, familyId))
  }
}
