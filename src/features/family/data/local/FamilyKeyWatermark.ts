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

/**
 * One `localStorage` entry per account and family, so raising one family never rewrites another's.
 * Read, compare and write run inside a Web Lock shared by the origin's tabs, so two tabs raising the
 * same family cannot lower it. Without Web Locks (outside a secure context) nothing serializes the
 * tabs, so no raise is reported as stored: the version is refused rather than possibly lowered.
 *
 * Every raise is also kept in memory for the life of this page, stored or not. A rotation whose
 * commit landed while the browser refused the mark therefore still refuses the former version here,
 * a replayed `my-key` included, until a reload (where only what was stored is left).
 */
export class LocalFamilyKeyWatermark implements FamilyKeyWatermark {
  private readonly inMemory = new Map<string, number>()

  /**
   * `name` separates the numbers kept this way: the family `key_version`, and the Family Secret Key's
   * `secret_generation` (`uangku.family-secret-generation`), which follows the same rule.
   */
  constructor(private readonly name = 'uangku.family-key-version') {}

  get(ownerId: string, familyId: string): number {
    const key = this.storageKey(ownerId, familyId)
    return Math.max(this.stored(key), this.inMemory.get(key) ?? 0)
  }

  async raise(ownerId: string, familyId: string, keyVersion: number): Promise<boolean> {
    const key = this.storageKey(ownerId, familyId)
    if ((this.inMemory.get(key) ?? 0) < keyVersion) this.inMemory.set(key, keyVersion)
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
    if (!locks?.request) return false
    return locks.request('uangku-family-key-version', async () => {
      if (this.stored(key) >= keyVersion) return true
      safeStorage.set(key, String(keyVersion))
      // `safeStorage` drops a refused write: read it back to know.
      return this.stored(key) >= keyVersion
    }) as Promise<boolean>
  }

  private storageKey(ownerId: string, familyId: string) {
    return `${this.name}.${ownerId}.${familyId}`
  }

  private stored(key: string): number {
    const value = Number(safeStorage.get(key))
    return Number.isSafeInteger(value) && value > 0 ? value : 0
  }
}
