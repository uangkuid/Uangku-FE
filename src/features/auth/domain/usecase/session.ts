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

/** Uploads the user's profile photo (already cropped) and returns the URL it is served from. */
export function updateAvatarUseCase(auth: AuthRepository) {
  return (photo: Blob): Promise<string> => auth.updateAvatar(photo)
}

/** Changes the name of the user's account. */
export function updateNameUseCase(auth: AuthRepository) {
  return (name: string): Promise<void> => auth.updateName(name.trim())
}

/** Whether a Secret Key is remembered on this device for `email`. It stays encrypted until sign-in. */
export function hasRememberedSecretKeyUseCase(secretKeys: SecretKeyRepository) {
  return (email: string): boolean => secretKeys.has(email.trim())
}
