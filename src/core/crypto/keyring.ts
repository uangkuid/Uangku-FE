import type { UnlockedSession } from '@uangku/core-crypto'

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

  /** Wipes the keys: on sign-out, account switch, or a sign-out in another tab. */
  clear() {
    session?.destroy()
    session = null
    userId = null
  },
}
