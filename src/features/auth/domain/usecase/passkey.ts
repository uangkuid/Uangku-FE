import type { User } from '@/core/model'
import type {
  PasskeyPrompt,
  PasskeyPurpose,
  PasskeyRepository,
  PasskeySignIn,
} from '../PasskeyRepository'

/** Whether this browser can use passkeys. */
export function isPasskeySupportedUseCase(passkeys: PasskeyRepository) {
  return (): boolean => passkeys.isSupported()
}

/** Whether to ask for a passkey first to unlock the locked session. */
export function canUnlockWithPasskeyUseCase(passkeys: PasskeyRepository) {
  return (): boolean => passkeys.canUnlock()
}

/** Gets ready for the click, so that the passkey dialog can open right in it. */
export function preparePasskeyUseCase(passkeys: PasskeyRepository) {
  return (purpose: PasskeyPurpose): Promise<void> => passkeys.prepare(purpose)
}

/** Signs in and opens the data with one passkey. */
export function signInWithPasskeyUseCase(passkeys: PasskeyRepository) {
  return (prompt?: PasskeyPrompt): Promise<PasskeySignIn> => passkeys.signIn(prompt)
}

/** Unlocks the locked session with a passkey instead of the password. */
export function unlockWithPasskeyUseCase(passkeys: PasskeyRepository) {
  return (prompt?: PasskeyPrompt): Promise<User> => passkeys.unlock(prompt)
}
