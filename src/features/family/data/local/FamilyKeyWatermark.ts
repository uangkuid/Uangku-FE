import { safeStorage } from '@/core/platform/safeStorage'

/**
 * The highest family key version this device accepted as current, per account and family (core lib
 * `docs/core_crypto.md`, "Tidak menerima versi yang lebih lama"). A `my-key` below it is refused:
 * after a rotation that removed someone, a compromised server could otherwise serve the old pair,
 * which the removed member still holds.
 *
 * Only a version accepted as current raises it: one opened from `my-key`, or this device's own commit
 * the server accepted. Opening a saved candidate that was not committed does not, or a restart would
 * refuse the current key that the rotation still needs.
 */
export interface FamilyKeyWatermark {
  get(ownerId: string, familyId: string): number

  /**
   * Raises the mark to `keyVersion` (a lower one changes nothing). Resolves false when the browser
   * would not store it: the caller must then not accept the version, or the check would silently
   * stop protecting this family.
   */
  raise(ownerId: string, familyId: string, keyVersion: number): Promise<boolean>
}

const storageKey = (ownerId: string, familyId: string) =>
  `uangku.family-key-version.${ownerId}.${familyId}`

/**
 * One `localStorage` entry per account and family, so raising one family never rewrites another's.
 * Read, compare and write run inside a Web Lock shared by the origin's tabs, so two tabs raising the
 * same family cannot lower it (without Web Locks, only within this tab).
 */
export class LocalFamilyKeyWatermark implements FamilyKeyWatermark {
  get(ownerId: string, familyId: string): number {
    const value = Number(safeStorage.get(storageKey(ownerId, familyId)))
    return Number.isSafeInteger(value) && value > 0 ? value : 0
  }

  raise(ownerId: string, familyId: string, keyVersion: number): Promise<boolean> {
    return withWatermarkLock(async () => {
      if (this.get(ownerId, familyId) >= keyVersion) return true
      safeStorage.set(storageKey(ownerId, familyId), String(keyVersion))
      // `safeStorage` drops a refused write: read it back to know.
      return this.get(ownerId, familyId) >= keyVersion
    })
  }
}

let fallbackTail: Promise<unknown> = Promise.resolve()

function withWatermarkLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (locks?.request) return locks.request('uangku-family-key-version', task) as Promise<T>
  const run = fallbackTail.then(task, task)
  fallbackTail = run.catch(() => undefined)
  return run
}
