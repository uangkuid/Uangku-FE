/** The longest name the backend takes. */
export const PASSKEY_NAME_MAX_LENGTH = 40

/** One passkey of the account, as its owner sees it. */
export interface Passkey {
  id: string
  name: string
  addedAt: number | null
  /** Null while it was never used to sign in or unlock. */
  lastUsedAt: number | null
}

export interface PasskeyList {
  /** The newest first. */
  passkeys: Passkey[]
  /** How many an account can have. */
  max: number
}
