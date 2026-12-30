import type { User } from '@/core/model'

export type PasskeyPurpose = 'signIn' | 'unlock'

export type PasskeySignIn =
  | { kind: 'signedIn'; user: User }
  /** The passkey is right but cannot open the data here: the password and Secret Key have to. */
  | { kind: 'passwordNeeded'; email: string }

export interface PasskeyPrompt {
  /** The system's dialog is done; what follows is the server and opening the keys. */
  onUsed?: () => void
  /** Closes the system's dialog. */
  signal?: AbortSignal
}

/**
 * Signing in and unlocking with a passkey, which also opens the data (`docs/api-contract.md` §4.13).
 * Only with a connection. A session opened this way has no Secret Key and cannot enrol a PIN.
 */
export interface PasskeyRepository {
  /** Whether this browser can use passkeys at all. */
  isSupported(): boolean

  /** Whether the locked session's user has used a passkey in this browser before. */
  canUnlock(): boolean

  /**
   * Asks the server for a challenge ahead of the click, as Safari only opens its dialog right in one.
   * Never throws: the click asks again.
   */
  prepare(purpose: PasskeyPurpose): Promise<void>

  /** Signs in with whichever passkey the user picks. Throws `AuthFailure`. */
  signIn(prompt?: PasskeyPrompt): Promise<PasskeySignIn>

  /** Unlocks the locked session with a passkey of its account. Throws `AuthFailure`. */
  unlock(prompt?: PasskeyPrompt): Promise<User>
}
