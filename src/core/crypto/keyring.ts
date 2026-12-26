import type { UnlockedSession } from '@uangku/core-crypto'
import { cacheKeyring } from './cacheKeyring'
import { familyKeyring } from './familyKeyring'

let session: UnlockedSession | null = null
let userId: string | null = null

/**
 * Holds the unlocked keys of the signed-in user, in memory only, like a singleton that dies with the
 * process. It lives outside Pinia on purpose: the session object keeps the key bytes in plain
 * properties, which devtools and state serialisation would walk into.
 *
 * The session carries the user's own public keys (`publicKeyBase64`, `signPublicKeyBase64`), which
 * `completeLogin` proved to match the private keys: use those, never keys from a server response.
 */
export const keyring = {
  /** Keeps the unlocked session and the id of the user it belongs to (the `kid` of what they sign). */
  set(next: UnlockedSession, nextUserId: string) {
    if (session && session !== next) session.destroy()
    // Its wrap depends on the password, which may be another one now.
    if (session !== next) cacheKeyring.clear()
    // Family keys were opened with the previous user's keys: another account starts without them.
    if (userId !== nextUserId) familyKeyring.clear()
    session = next
    userId = nextUserId
  },

  get session(): UnlockedSession | null {
    return session
  },

  get userId(): string | null {
    return userId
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
  },
}
