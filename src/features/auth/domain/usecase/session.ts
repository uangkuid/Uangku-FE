import type { User } from '@/core/model'
import type { AuthRepository, SecretKeyRepository } from '../AuthRepository'
import type { IncomeDay } from '../model/IncomeDay'
import type { OfflineAccess, OfflineAccessRepository } from '../OfflineAccessRepository'
import type { PinUnlockRepository } from '../PinUnlockRepository'

/** After a load: the user of a session that is still alive (locked), or null. */
export function restoreSessionUseCase(auth: AuthRepository) {
  return (): Promise<User | null> => auth.restoreSession()
}

/**
 * Ends the session. A remembered Secret Key stays: the key alone opens nothing without the
 * password. Unlocking with the PIN or without a connection takes a new sign-in.
 */
export function signOutUseCase(
  auth: AuthRepository,
  pinUnlock: Pick<PinUnlockRepository, 'revoke'>,
) {
  return async (): Promise<void> => {
    // The server only takes it while the session lives.
    const forget = await pinUnlock.revoke()
    await auth.signOut()
    await forget()
  }
}

/** The signed-in user's Secret Key, held in memory while unlocked. */
export function secretKeyUseCase(auth: AuthRepository) {
  return (): string | null => auth.secretKey()
}

/** Uploads the user's profile photo (already cropped) and returns the URL it is served from. */
export function updateAvatarUseCase(auth: AuthRepository) {
  return (photo: Blob): Promise<string> => auth.updateAvatar(photo)
}

/** Changes the name of the user's account. */
export function updateNameUseCase(auth: AuthRepository) {
  return (name: string): Promise<void> => auth.updateName(name.trim())
}

/** The day of the month the signed-in user is paid. */
export function readIncomeDayUseCase(auth: AuthRepository) {
  return (): Promise<IncomeDay> => auth.readIncomeDay()
}

/** Changes the income day. */
export function updateIncomeDayUseCase(auth: AuthRepository) {
  return (day: number): Promise<void> => auth.updateIncomeDay(day)
}

/** Whether a Secret Key is remembered on this device for `email`. It stays encrypted until sign-in. */
export function hasRememberedSecretKeyUseCase(secretKeys: SecretKeyRepository) {
  return (email: string): boolean => secretKeys.has(email.trim())
}

/** Whether the saved Secret Key may unlock without the server; null when that was never asked. */
export function savedKeyOfflineUseUseCase(secretKeys: SecretKeyRepository) {
  return (email: string): boolean | null => secretKeys.offlineUse(email.trim())
}

/** Whether this device can unlock without the server, and for whom. */
export function offlineAccessUseCase(offline: OfflineAccessRepository) {
  return (): OfflineAccess => offline.access()
}

/** The server confirmed the session of `user`. */
export function recordContactUseCase(offline: OfflineAccessRepository) {
  return (user: User): void => offline.recordContact(user)
}

/** The server ended the session, so this device must sign in with it again. */
export function dropOfflineAccessUseCase(offline: OfflineAccessRepository) {
  return (): void => offline.drop()
}
