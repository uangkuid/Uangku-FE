import type { EnvelopeContextInput, UnlockedSession } from '@uangku/core-crypto'
import { keyring } from './keyring'
import { uangkuCrypto } from './uangkuCrypto'

/** The keys of the signed-in user and their id, the `kid` of every envelope they seal. */
export interface Owner {
  session: UnlockedSession
  userId: string
}

/** The signed-in user's keys; fails while they are locked. */
export function currentOwner(): Owner {
  const session = keyring.session
  const userId = keyring.userId
  if (!session || !userId || !keyring.isUnlocked) throw new Error('The keys are locked')
  return { session, userId }
}

/** A sign-out or another account changes the keys: nothing more is sent for what was started. */
export function checkOwner(owner: Owner) {
  if (!isOwner(owner)) throw new Error('The keys changed')
}

/** Like `checkOwner`, for what is only skipped then: a write went through all the same. */
export function isOwner(owner: Owner): boolean {
  return keyring.session === owner.session && keyring.isUnlocked
}

/** Seals to `publicKey` (the user's own or their family's) and signs as the user. */
export function seal(
  owner: Owner,
  plaintext: string,
  context: EnvelopeContextInput,
  publicKey: string = owner.session.publicKeyBase64,
): Promise<string> {
  return uangkuCrypto().sealEnvelope(owner.session, owner.userId, publicKey, context, plaintext)
}

/**
 * The plaintext of one of the user's own envelopes, or null when it does not open: another signer
 * than the user, a signature that does not verify for this exact context, or keys that do not fit.
 * The signing key is the session's, which login proved, never one from a server response.
 */
export async function open(
  owner: Owner,
  envelope: string,
  context: EnvelopeContextInput,
): Promise<string | null> {
  try {
    const library = uangkuCrypto()
    if ((await library.envelopeSigner(envelope)) !== owner.userId) return null
    return await library.openEnvelope(
      owner.session,
      envelope,
      context,
      owner.session.signPublicKeyBase64,
    )
  } catch {
    return null
  }
}
