import type { User } from '@/core/model'

/**
 * Unlocking this device with the account's PIN instead of the password (`docs/api-contract.md`
 * §4.7), for the signed-in user. Only on a device that remembers their Secret Key, for 30 days after
 * it was enrolled, and only with a connection: the server checks the PIN and counts the wrong ones.
 */
export interface PinUnlockRepository {
  /** Whether the locked session can be unlocked with the PIN here. */
  canUnlock(): boolean

  /**
   * Unlocks the locked session. Throws `AuthFailure`; after `pinBlocked` and `pinUnlockGone` the
   * device is no longer enrolled, and only the password is left.
   */
  unlock(pin: string): Promise<User>

  /** Whether this device may be enrolled: the user is unlocked, has a PIN and keeps the Secret Key here. */
  canEnrol(): boolean
  isEnrolled(): boolean
  /**
   * Enrols this device with the account's PIN, replacing an earlier enrolment. Throws `AuthFailure`.
   * Call it only after a sign-in with the password or after setting the PIN, never after `unlock`.
   */
  enrol(pin: string): Promise<void>

  /** The user does not want to be asked for a while. */
  declineOffer(): void
  isOfferDeclined(): boolean

  /**
   * Before a sign-out: ends the enrolment on the server, best effort. Resolves with what forgets it
   * on this device, to call once the sign-out worked. Neither throws.
   */
  revoke(): Promise<() => Promise<void>>

  /**
   * Before the PIN is turned off: resolves nothing yet, and returns what forgets the signed-in
   * user's enrolment on this device, to call once it is off (the server ends it by itself then).
   * That never throws.
   */
  prepareForget(): () => Promise<void>

  /** Ends an enrolment whose account's Secret Key is no longer remembered here. Never throws. */
  dropUntrusted(): Promise<void>
}
