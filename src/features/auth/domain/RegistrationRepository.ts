import type { User } from '@/core/model'

/** A code that was emailed. `uuid` names that sending and goes back to the server with the code. */
export interface CodeTicket {
  uuid: string
  /** When it was sent, in epoch milliseconds. */
  sentAt: number
}

export interface NewAccount {
  name: string
  /** Normalized: the server keys the sign-up session on this exact string. */
  email: string
  code: string
  uuid: string
}

/** Creating an account (`docs/api-contract.md` §5.1). Every method but `discard` throws `AuthFailure`. */
export interface RegistrationRepository {
  /**
   * Opens a sign-up session for `email`, or fails with `emailTaken`. Returns a ticket when finding
   * out already sent a code (a session was still pending), otherwise null.
   */
  reserveEmail(email: string): Promise<CodeTicket | null>

  /** Emails a code, opening the sign-up session again when it has expired. */
  sendCode(email: string): Promise<CodeTicket>

  /**
   * Makes the Secret Key and the account's keys on this device. The repository keeps the keys until
   * `createAccount` uses them or `discard` wipes them; only the Secret Key is handed out.
   */
  prepareKeys(password: string): Promise<{ secretKey: string }>

  /** Creates the account with the prepared keys and signs in, leaving the data unlocked. */
  createAccount(account: NewAccount): Promise<User>

  /** Wipes prepared keys that no account uses. */
  discard(): void

  /** Whether the user trusts this device with the account just made (`OfflineAccessRepository`). */
  trustDevice(trusted: boolean): void
}
