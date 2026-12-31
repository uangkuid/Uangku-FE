export const PASSWORD_MIN_LENGTH = 8

/** What changes the password, once the current one was checked and a code emailed. */
export interface PasswordChange {
  /** The proof of the current password that `PasswordRepository.check` gave. */
  currentProof: string
  newPassword: string
  /** As typed, when this tab was unlocked without it (with a passkey). */
  secretKey?: string | null
  code: string
  /** Names the emailed code. */
  uuid: string
}

/** What changes the Secret Key. The password stays the same, but wraps the keys anew with it. */
export interface SecretKeyChange {
  /** The proof that `PasswordRepository.check` gave of `password`. */
  currentProof: string
  /** The one that was checked: another one here would change the password too. */
  password: string
  /** The current key, as typed, when this tab was unlocked without it (with a passkey). */
  secretKey?: string | null
  /** From `PasswordRepository.createSecretKey`, and shown to the user before this. */
  newSecretKey: string
  code: string
  /** Names the emailed code. */
  uuid: string
}
