import type { NewPin, PinCode, PinEnableResult } from './model/Pin'

/**
 * The account's PIN (`docs/api-contract.md` §4.7). It is not an encryption key. Every method throws
 * `AuthFailure`.
 */
export interface PinRepository {
  /** Emails a code to confirm a new PIN. A new code replaces the one before it. */
  requestCode(): Promise<PinCode>

  /** Turns the PIN on for the signed-in user. */
  enable(pin: NewPin): Promise<PinEnableResult>
}
