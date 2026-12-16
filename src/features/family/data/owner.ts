import { UangkuCryptoError, type UnlockedSession } from '@uangku/core-crypto'
import { keyring } from '@/core/crypto/keyring'
import { FamilyKeyError } from '../domain/model/familyKeys'

/** The keys of the signed-in user and their id, the `kid` of everything they sign. */
export interface Owner {
  session: UnlockedSession
  userId: string
}

export function currentOwner(): Owner {
  const session = keyring.session
  const userId = keyring.userId
  if (!session || !userId || !keyring.isUnlocked) throw new Error('The keys are locked')
  return { session, userId }
}

export function isCurrentOwner(owner: Owner): boolean {
  return keyring.session === owner.session && keyring.isUnlocked
}

/** A sign-out or another account changes the keys: nothing more is sent for what was started. */
export function checkOwner(owner: Owner) {
  if (!isCurrentOwner(owner)) throw new FamilyKeyError({ reason: 'keysChanged' })
}

/** The library's error code, or null for any other error. */
export function codeOf(error: unknown): string | null {
  return error instanceof UangkuCryptoError ? error.code : null
}
