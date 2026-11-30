import type { User } from '@/core/model'

export interface Credentials {
  email: string
  password: string
  /** Already normalized and checked with `isSecretKey`. */
  secretKey: string
}

/** The session with the backend. Every method throws `AuthFailure`. */
export interface AuthRepository {
  /**
   * Asks the server whether this browser still has a session, after a load. Returns the user, whose
   * data stays locked until `signIn`, or null when there is no session.
   */
  restoreSession(): Promise<User | null>

  /** Signs in and unlocks the keys. Also unlocks a restored (locked) session. */
  signIn(credentials: Credentials): Promise<User>

  /** Ends the session on the server and in this tab. */
  signOut(): Promise<void>
}

/** The Secret Key a user chose to remember on this device. */
export interface SecretKeyRepository {
  find(email: string): string | null
  remember(email: string, secretKey: string): void
  /** Forgets the key, if it belongs to `email`. */
  forget(email: string): void
}
