import type { FamilyKey } from '@uangku/core-crypto'

const keys = new Map<string, FamilyKey>()

/**
 * The opened family keys, in memory only, next to `keyring` and for the same reason: a `FamilyKey`
 * holds the family's private key, which devtools would read in a Pinia store. One key per family,
 * the version that is current on the server; `keyring.clear()` wipes them with the user's keys.
 *
 * Seal family data to `FamilyKey.publicKeyBase64` and send its `keyVersion` as `key_version`
 * (backend `docs/encryption.md` §9.1); a 409 with `data.key_version` means the family rotated since,
 * so open `my-key` again and seal again.
 */
export const familyKeyring = {
  get(familyId: string): FamilyKey | null {
    const key = keys.get(familyId)
    return key && !key.isDestroyed ? key : null
  },

  /** Keeps `key` as its family's current key and destroys the one it replaces. */
  set(key: FamilyKey) {
    const previous = keys.get(key.familyId)
    if (previous && previous !== key) previous.destroy()
    keys.set(key.familyId, key)
  },

  /** Forgets one family's key: the user left it, or was removed. */
  forget(familyId: string) {
    keys.get(familyId)?.destroy()
    keys.delete(familyId)
  },

  /** Wipes every family key: sign-out, account switch, or a sign-out in another tab. */
  clear() {
    for (const key of keys.values()) key.destroy()
    keys.clear()
  },
}
