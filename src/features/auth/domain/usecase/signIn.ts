import type { User } from '@/core/model'
import type { AuthRepository, SecretKeyRepository } from '../AuthRepository'
import { AuthFailure } from '../model/AuthError'
import { isSecretKey, normalizeSecretKey } from '../secretKey'

export interface SignInInput {
  email: string
  password: string
  /** The key the user typed, or null to use the one remembered on this device. */
  secretKey: string | null
  /** Remember a typed key on this device. Ignored when the remembered key is used. */
  remember: boolean
}

/**
 * Signs in, or unlocks a restored session, then keeps or forgets the Secret Key on this device.
 * Typing a key without ticking "remember" forgets any key stored for that email.
 */
export function signInUseCase(auth: AuthRepository, secretKeys: SecretKeyRepository) {
  return async ({ email, password, secretKey, remember }: SignInInput): Promise<User> => {
    const address = email.trim()
    const key = normalizeSecretKey(secretKey ?? secretKeys.find(address) ?? '')
    if (!isSecretKey(key)) throw new AuthFailure({ kind: 'invalidSecretKey' })

    const user = await auth.signIn({ email: address, password, secretKey: key })

    if (secretKey !== null) {
      if (remember) secretKeys.remember(address, key)
      else secretKeys.forget(address)
    }
    return user
  }
}
