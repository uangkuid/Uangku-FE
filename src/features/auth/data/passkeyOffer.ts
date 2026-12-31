import { keyring } from '@/core/crypto/keyring'
import { safeStorage } from '@/core/platform/safeStorage'
import { webauthn } from '@/core/platform/webauthn'
import { useSessionStore } from '@/core/session/sessionStore'

/** The ids of the accounts that were offered a passkey in this browser: no secret, only an answer. */
export const PASSKEY_OFFERED_STORAGE_KEY = 'uangku.passkey-offered'

/**
 * Keeps the proof of the password in memory, right after the session opened with it, but only if a
 * passkey is to be offered: adding one takes the password, which the user has just typed.
 */
export function keepProofForOffer(userId: string, proof: string, passkeyCount: number | undefined) {
  // Without a count (an older backend) nobody is asked, rather than somebody who has one.
  if (passkeyCount !== 0 || !webauthn.isSupported() || offered().includes(userId)) return
  keyring.keepPasswordProof(proof)
}

export function isPasskeyOfferDue(): boolean {
  return useSessionStore().status === 'unlocked' && keyring.passwordProof !== null
}

/** The offer was answered, whatever the answer: this account is not asked again in this browser. */
export function finishPasskeyOffer() {
  const { user } = useSessionStore()
  if (user && isPasskeyOfferDue()) {
    const others = offered().filter((id) => id !== user.id)
    safeStorage.set(PASSKEY_OFFERED_STORAGE_KEY, JSON.stringify([...others, user.id]))
  }
  keyring.dropPasswordProof()
}

function offered(): unknown[] {
  try {
    const ids: unknown = JSON.parse(safeStorage.get(PASSKEY_OFFERED_STORAGE_KEY) ?? '[]')
    return Array.isArray(ids) ? ids : []
  } catch {
    return []
  }
}
