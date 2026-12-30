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
