import type { PasswordChange, SecretKeyChange } from './model/Password'
import type { PinCode } from './model/Pin'

/**
 * Changing the signed-in user's password or Secret Key (`docs/api-contract.md` §4.5). The keys stay
 * the same and are only wrapped anew, so no data is lost. One backend call does both, so they share
 * the check of the current password and the emailed code. Every method throws `AuthFailure`.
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

  /** A Secret Key made on this device, to change to. Nothing is sent or kept. */
  createSecretKey(): Promise<string>

  /**
   * Changes the Secret Key, and signs out like `change`. The key remembered on this device is
   * forgotten. Throws `changeUnconfirmed` when nobody can tell whether it was made: the remembered
   * key is forgotten then too, since it may be the old one.
   */
  changeSecretKey(change: SecretKeyChange): Promise<void>
}
