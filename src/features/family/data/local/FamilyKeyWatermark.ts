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
  /** Raises the mark to `keyVersion`; a lower one changes nothing. */
  raise(ownerId: string, familyId: string, keyVersion: number): void
}

const storageKey = (ownerId: string) => `uangku.family-key-version.${ownerId}`

export class LocalFamilyKeyWatermark implements FamilyKeyWatermark {
  get(ownerId: string, familyId: string): number {
    return read(ownerId)[familyId] ?? 0
  }

  raise(ownerId: string, familyId: string, keyVersion: number) {
    const marks = read(ownerId)
    if ((marks[familyId] ?? 0) >= keyVersion) return
    marks[familyId] = keyVersion
    safeStorage.set(storageKey(ownerId), JSON.stringify(marks))
  }
}

function read(ownerId: string): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(safeStorage.get(storageKey(ownerId)) ?? '{}')
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, number] => Number.isSafeInteger(entry[1]) && entry[1] > 0,
      ),
    )
  } catch {
    return {}
  }
}
