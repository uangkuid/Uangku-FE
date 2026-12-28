import type { User } from '@/core/model'
import type { AuthRepository, SecretKeyRepository } from '../AuthRepository'
import type { PinUnlockRepository } from '../PinUnlockRepository'
import { AuthFailure } from '../model/AuthError'
import { isSecretKey, normalizeSecretKey } from '../secretKey'

export interface SignInInput {
  email: string
  password: string
  /** The key the user typed, or null to use the one remembered on this device. */
  secretKey: string | null
  /**
   * Keep a typed key on this device, or forget the one it has. Null leaves that as it is. Without a
   * typed key, it changes nothing.
   */
  remember: boolean | null
  /** The answer to whether the saved key may unlock without a connection, when that was asked. */
  offlineUse?: boolean | null
}

/**
 * Signs in, or unlocks a restored session, then keeps or forgets the Secret Key on this device.
 * Typing a key without ticking "remember" forgets any key stored for that email. Unlocking with the
 * PIN goes with the saved key.
 */
export function signInUseCase(
  auth: AuthRepository,
  secretKeys: SecretKeyRepository,
  pinUnlock: Pick<PinUnlockRepository, 'dropUntrusted'>,
) {
  return async ({
    email,
    password,
    secretKey,
    remember,
    offlineUse = null,
  }: SignInInput): Promise<User> => {
    const address = email.trim()
    const saved = secretKey === null ? await secretKeys.find(address) : null
    if (secretKey === null && saved === null) throw new AuthFailure({ kind: 'savedSecretKeyLost' })
    const key = normalizeSecretKey(secretKey ?? saved ?? '')
    if (!isSecretKey(key)) throw new AuthFailure({ kind: 'invalidSecretKey' })

    const onlineOnly = secretKey === null && secretKeys.offlineUse(address) !== true
    const user = await auth.signIn({ email: address, password, secretKey: key, onlineOnly })

    if (secretKey === null) {
      // Only an answer given with the server's sign-in counts: whoever holds the device could tick it.
      if (onlineOnly && offlineUse !== null) secretKeys.setOfflineUse(address, offlineUse)
    } else if (remember !== null) {
      if (remember) await secretKeys.remember(address, key)
      else await secretKeys.forget(address)
      await pinUnlock.dropUntrusted()
    }
    return user
  }
}
