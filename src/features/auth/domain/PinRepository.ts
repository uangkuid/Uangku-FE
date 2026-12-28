import type { NewPin, PinCode, PinEnableResult, PinRemoval } from './model/Pin'

/**
 * The account's PIN (`docs/api-contract.md` §4.7). It is not an encryption key. Every method throws
 * `AuthFailure`.
 */
export interface PinRepository {
  /** Emails a code to confirm turning the PIN on or off. A new code replaces the one before it. */
  requestCode(): Promise<PinCode>

  /** Turns the PIN on for the signed-in user. */
  enable(pin: NewPin): Promise<PinEnableResult>

  /**
   * Turns the PIN off for the signed-in user, which also ends every device's unlock with it. Done as
   * well when it was off already.
   */
  disable(removal: PinRemoval): Promise<void>
}
