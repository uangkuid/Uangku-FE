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
  /** Keep a typed key on this device. Without one, it changes nothing. */
  remember: boolean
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
  return async ({ email, password, secretKey, remember }: SignInInput): Promise<User> => {
    const address = email.trim()
    const saved = secretKey === null ? await secretKeys.find(address) : null
    if (secretKey === null && saved === null) throw new AuthFailure({ kind: 'savedSecretKeyLost' })
    const key = normalizeSecretKey(secretKey ?? saved ?? '')
    if (!isSecretKey(key)) throw new AuthFailure({ kind: 'invalidSecretKey' })

    const user = await auth.signIn({ email: address, password, secretKey: key })

    if (secretKey !== null) {
      if (remember) await secretKeys.remember(address, key)
      else await secretKeys.forget(address)
      await pinUnlock.dropUntrusted()
    }
    return user
  }
}
