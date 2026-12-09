import { safeStorage } from '@/core/platform/safeStorage'

/**
 * How far another user's keys are trusted on this device (backend `docs/encryption.md` §9, the
 * `KeyPinStore` of the mobile apps):
 * - `unverified`: seen from the server, never compared with the person;
 * - `verified`: the safety number was compared with the person and matched;
 * - `changed`: the server now serves other keys than the pinned ones. Either the person reset their
 *   password, or the server swapped their keys: nothing is wrapped for them or trusted from their new
 *   keys until the safety number is compared again.
 */
export type PinStatus = 'unverified' | 'verified' | 'changed'

/** Another user's keys as this device last saw them. */
export interface KeyPin {
  userId: string
  publicKey: string
  signPublicKey: string
  /** From `keyFingerprint(publicKey, signPublicKey)`: what the two people compare. */
  safetyNumber: string
  status: PinStatus
  /**
   * Signing keys of this user that were verified before their keys changed. What they signed before
   * a password reset still verifies with these (re-seal, backend `docs/encryption.md` §7.3).
   */
  retainedSignKeys: string[]
}

/** Keys of another user read from the server (`GET /user/{id}/keys`, `pending-keys`). */
export interface ObservedKeys {
  userId: string
  publicKey: string
  signPublicKey: string
  safetyNumber: string
}

/**
 * Pins other users' keys per signed-in account, like Signal's safety numbers. The server can hand out
 * an attacker's key in place of a member's; a family key is wrapped for someone, and their family
 * data is trusted, only once their safety number was compared in person.
 *
 * Kept in `localStorage`, per account: it holds public keys and fingerprints only, nothing secret.
 * Like everything in the page, script injected by XSS could change it, which the CSP guards against.
 */
export interface KeyPinStore {
  get(ownerId: string, userId: string): KeyPin | null

  /**
   * Records keys read from the server and returns the pin: a first sighting is `unverified`, the
   * same keys keep their status, other keys turn it `changed` (keeping the verified signing key).
   */
  observe(ownerId: string, keys: ObservedKeys): KeyPin

  /**
   * Marks the pinned keys `verified` after the user compared `safetyNumber` with the person. Returns
   * false, changing nothing, when it is not the safety number of the keys pinned now, and false
   * when the browser would not store the verification (a later grant would not trust them).
   */
  verify(ownerId: string, userId: string, safetyNumber: string): boolean

  /**
   * The signing keys that may vouch for what `userId` signed: their current key while it is
   * `verified`, plus the retained ones. Empty when nothing of theirs is trusted.
   */
  signKeysOf(ownerId: string, userId: string): string[]
}

const storageKey = (ownerId: string) => `uangku.key-pins.${ownerId}`

type PinTable = Record<string, KeyPin>

export class LocalKeyPinStore implements KeyPinStore {
  get(ownerId: string, userId: string): KeyPin | null {
    return read(ownerId)[userId] ?? null
  }

  observe(ownerId: string, keys: ObservedKeys): KeyPin {
    const table = read(ownerId)
    const pinned = table[keys.userId]
    let pin: KeyPin
    if (!pinned) {
      pin = { ...keys, status: 'unverified', retainedSignKeys: [] }
    } else if (pinned.safetyNumber === keys.safetyNumber) {
      return pinned
    } else {
      const retained =
        pinned.status === 'verified'
          ? unique([...pinned.retainedSignKeys, pinned.signPublicKey])
          : pinned.retainedSignKeys
      pin = { ...keys, status: 'changed', retainedSignKeys: retained }
    }
    table[keys.userId] = pin
    write(ownerId, table)
    return pin
  }

  verify(ownerId: string, userId: string, safetyNumber: string): boolean {
    const table = read(ownerId)
    const pin = table[userId]
    // Only the digits count, so a number typed in groups or across lines still matches.
    if (!pin || digitsOf(pin.safetyNumber) !== digitsOf(safetyNumber)) return false
    table[userId] = { ...pin, status: 'verified' }
    write(ownerId, table)
    // `safeStorage` drops a refused write: success means a later grant or rotation will see it.
    return this.get(ownerId, userId)?.status === 'verified'
  }

  signKeysOf(ownerId: string, userId: string): string[] {
    const pin = this.get(ownerId, userId)
    if (!pin) return []
    return unique([
      ...(pin.status === 'verified' ? [pin.signPublicKey] : []),
      ...pin.retainedSignKeys,
    ])
  }
}

function read(ownerId: string): PinTable {
  const raw = safeStorage.get(storageKey(ownerId))
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const table: PinTable = {}
    for (const [userId, value] of Object.entries(parsed)) {
      if (isPin(value) && value.userId === userId) table[userId] = value
    }
    return table
  } catch {
    return {}
  }
}

function write(ownerId: string, table: PinTable) {
  safeStorage.set(storageKey(ownerId), JSON.stringify(table))
}

function isPin(value: unknown): value is KeyPin {
  const pin = value as Partial<KeyPin> | null
  return (
    typeof pin === 'object' &&
    pin !== null &&
    typeof pin.userId === 'string' &&
    typeof pin.publicKey === 'string' &&
    typeof pin.signPublicKey === 'string' &&
    typeof pin.safetyNumber === 'string' &&
    (pin.status === 'unverified' || pin.status === 'verified' || pin.status === 'changed') &&
    Array.isArray(pin.retainedSignKeys) &&
    pin.retainedSignKeys.every((key) => typeof key === 'string')
  )
}

function digitsOf(safetyNumber: string): string {
  return safetyNumber.replace(/\D/g, '')
}

function unique(keys: string[]): string[] {
  return [...new Set(keys)]
}

/** The app's one pin store. */
export const keyPins: KeyPinStore = new LocalKeyPinStore()
