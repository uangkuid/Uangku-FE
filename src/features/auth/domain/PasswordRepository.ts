import type { PasswordChange } from './model/Password'
import type { PinCode } from './model/Pin'

/**
 * Changing the signed-in user's password (`docs/api-contract.md` §4.5). The keys stay the same and
 * are only wrapped anew, so no data is lost; the Secret Key stays too. Every method throws
 * `AuthFailure`.
 */
export interface PasswordRepository {
  /**
   * Checks the current password on this device, without sending anything about it. Resolves with the
   * proof of it that `change` takes to the server, or with null when a change that got no answer
   * turns out to have been made: the user is then signed out, as after `change`. `secretKey` is
   * needed when this tab was unlocked without it, and is checked along with the password.
   */
  check(password: string, secretKey?: string | null): Promise<string | null>

  /** Emails the code that confirms the change. Its predecessor stops working. */
  requestCode(): Promise<PinCode>

  /**
   * Changes the password. The server then ends every session on every device, this one too, so the
   * user is signed out and has to sign in with the new password.
   */
  change(change: PasswordChange): Promise<void>
}
