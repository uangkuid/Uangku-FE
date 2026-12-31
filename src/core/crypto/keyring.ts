import type { UnlockedSession } from '@uangku/core-crypto'
import { cacheKeyring } from './cacheKeyring'
import { familyKeyring } from './familyKeyring'

/** The account's keys as the server keeps them: each private key wrapped under the credentials. */
export interface WrappedKeys {
  publicKey: string
  wrappedPrivateKey: string
  signPublicKey: string
  wrappedSignPrivateKey: string
}

let session: UnlockedSession | null = null
let wrappedKeys: WrappedKeys | null = null
let userId: string | null = null
let secretKey: string | null = null
let passwordProof: string | null = null

/**
 * Holds the unlocked keys of the signed-in user, in memory only, like a singleton that dies with the
 * process. It lives outside Pinia on purpose: the session object keeps the key bytes in plain
 * properties, which devtools and state serialisation would walk into.
 *
 * The session carries the user's own public keys (`publicKeyBase64`, `signPublicKeyBase64`), which
 * `completeLogin` proved to match the private keys: use those, never keys from a server response.
 */
export const keyring = {
  /**
   * Keeps the unlocked session, the id of the user it belongs to (the `kid` of what they sign), the
   * Secret Key it was unlocked with, which My Account shows, and the wrapped keys it was opened
   * from, against which a password is checked without the server.
   */
  set(
    next: UnlockedSession,
    nextUserId: string,
    nextSecretKey: string | null = null,
    nextWrappedKeys: WrappedKeys | null = null,
  ) {
    if (session && session !== next) session.destroy()
    // Its wrap depends on the password, which may be another one now.
    if (session !== next) cacheKeyring.clear()
    // Family keys were opened with the previous user's keys: another account starts without them.
    if (userId !== nextUserId) familyKeyring.clear()
    session = next
    userId = nextUserId
    secretKey = nextSecretKey
    wrappedKeys = nextWrappedKeys
    passwordProof = null
  },

  get session(): UnlockedSession | null {
    return session
  },

  get userId(): string | null {
    return userId
  },

  /** The account's Secret Key, while unlocked. Never written anywhere from here. */
  get secretKey(): string | null {
    return secretKey
  },

  get wrappedKeys(): WrappedKeys | null {
    return wrappedKeys
  },

  /**
   * What proved the password to the server at the sign-in just made, for the one offer that follows it
   * (`features/auth/data/passkeyOffer.ts`). It signs in like the password does: drop it right after.
   */
  get passwordProof(): string | null {
    return passwordProof
  },

  keepPasswordProof(proof: string) {
    passwordProof = proof
  },

  dropPasswordProof() {
    passwordProof = null
  },

  get isUnlocked() {
    return session !== null && !session.isDestroyed
  },

  /** Wipes the keys, the family's and the cache's included: on sign-out, account switch, or a sign-out in another tab. */
  clear() {
    familyKeyring.clear()
    cacheKeyring.clear()
    session?.destroy()
    session = null
    userId = null
    secretKey = null
    wrappedKeys = null
    passwordProof = null
  },
}
