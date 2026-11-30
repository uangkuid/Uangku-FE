import type { UnlockedSession } from '@uangku/core-crypto'

let session: UnlockedSession | null = null
let publicKey: string | null = null

/**
 * Holds the unlocked keys of the signed-in user, in memory only, like a singleton that dies with the
 * process. It lives outside Pinia on purpose: the session object keeps the key bytes in plain
 * properties, which devtools and state serialisation would walk into.
 */
export const keyring = {
  /** Keeps the unlocked session and the user's public key, used to seal envelopes. */
  set(next: UnlockedSession, nextPublicKey: string) {
    if (session && session !== next) session.destroy()
    session = next
    publicKey = nextPublicKey
  },

  get session(): UnlockedSession | null {
    return session
  },

  get publicKey(): string | null {
    return publicKey
  },

  get isUnlocked() {
    return session !== null && !session.isDestroyed
  },

  /** Wipes the keys: on sign-out, account switch, or a sign-out in another tab. */
  clear() {
    session?.destroy()
    session = null
    publicKey = null
  },
}
