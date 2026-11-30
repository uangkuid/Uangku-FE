import type { User } from '@/core/model'
import type { AuthRepository, SecretKeyRepository } from '../AuthRepository'

/** After a load: the user of a session that is still alive (locked), or null. */
export function restoreSessionUseCase(auth: AuthRepository) {
  return (): Promise<User | null> => auth.restoreSession()
}

/**
 * Ends the session. A remembered Secret Key stays: the device is still trusted, and the key alone
 * opens nothing without the password.
 */
export function signOutUseCase(auth: AuthRepository) {
  return (): Promise<void> => auth.signOut()
}

/** The Secret Key remembered on this device for `email`, if any. */
export function findRememberedSecretKeyUseCase(secretKeys: SecretKeyRepository) {
  return (email: string): string | null => secretKeys.find(email.trim())
}
