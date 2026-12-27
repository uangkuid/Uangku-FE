import type { User } from '@/core/model'
import type { AuthRepository, SecretKeyRepository } from '../AuthRepository'
import type { OfflineAccessRepository } from '../OfflineAccessRepository'
import type { PinUnlockRepository } from '../PinUnlockRepository'
import { AuthFailure } from '../model/AuthError'
import { isSecretKey, normalizeSecretKey } from '../secretKey'

export interface SignInInput {
  email: string
  password: string
  /** The key the user typed, or null to use the one remembered on this device. */
  secretKey: string | null
  /**
   * Trust this device: remember a typed key, and let the device unlock without a connection. With the
   * remembered key, false changes nothing.
   */
  remember: boolean
}

/**
 * Signs in, or unlocks a restored session, then keeps or forgets the Secret Key on this device.
 * Typing a key without ticking "remember" forgets any key stored for that email, and stops trusting
 * the device. Unlocking with the PIN goes with the saved key.
 */
export function signInUseCase(
  auth: AuthRepository,
  secretKeys: SecretKeyRepository,
  offline: Pick<OfflineAccessRepository, 'isTrusted'>,
  pinUnlock: Pick<PinUnlockRepository, 'dropUntrusted'>,
) {
  return async ({ email, password, secretKey, remember }: SignInInput): Promise<User> => {
    const address = email.trim()
    const saved = secretKey === null ? await secretKeys.find(address) : null
    if (secretKey === null && saved === null) throw new AuthFailure({ kind: 'savedSecretKeyLost' })
    const key = normalizeSecretKey(secretKey ?? saved ?? '')
    if (!isSecretKey(key)) throw new AuthFailure({ kind: 'invalidSecretKey' })

    // A key saved before offline mode existed says nothing about it: only a tick does.
    const trusted = remember || (secretKey === null && offline.isTrusted(address))
    const user = await auth.signIn({ email: address, password, secretKey: key, trusted })

    if (secretKey !== null) {
      if (remember) await secretKeys.remember(address, key)
      else await secretKeys.forget(address)
      await pinUnlock.dropUntrusted()
    }
    return user
  }
}
