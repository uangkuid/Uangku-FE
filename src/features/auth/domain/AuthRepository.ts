import type { User } from '@/core/model'
import type { IncomeDay } from './model/IncomeDay'

export interface Credentials {
  email: string
  password: string
  /** Already normalized and checked with `isSecretKey`. */
  secretKey: string
  /** Never unlock without the server: the key is a saved one the user keeps for online sign-ins. */
  onlineOnly?: boolean
}

/** The session with the backend. Every method throws `AuthFailure`. */
export interface AuthRepository {
  /**
   * Asks the server whether this browser still has a session, after a load. Returns the user, whose
   * data stays locked until `signIn`, or null when there is no session.
   */
  restoreSession(): Promise<User | null>

  /**
   * Signs in and unlocks the keys. Also unlocks a restored (locked) session, without the server when
   * it does not answer and this device may (`OfflineAccessRepository`).
   */
  signIn(credentials: Credentials): Promise<User>

  /** Ends the session on the server and in this tab. */
  signOut(): Promise<void>

  /** The Secret Key this tab was unlocked with, or null while locked or signed out. */
  secretKey(): string | null

  /** Sets the signed-in user's profile photo and returns its URL. The photo is not encrypted. */
  updateAvatar(photo: Blob): Promise<string>

  /** Changes the signed-in user's name. It is not encrypted, and a family sees another one. */
  updateName(name: string): Promise<void>

  /** Reads the signed-in user's income day from the server and opens it. */
  readIncomeDay(): Promise<IncomeDay>

  /** Saves the income day, encrypted to the user's own key. */
  updateIncomeDay(day: number): Promise<void>
}

/** The Secret Key a user chose to remember on this device, kept encrypted. */
export interface SecretKeyRepository {
  /** Whether a key is remembered for `email`, without reading it. */
  has(email: string): boolean
  /** The key, or null when there is none or it can no longer be read (it is then forgotten). */
  find(email: string): Promise<string | null>
  /** Best effort: never throws, and stores nothing when the device can't keep it encrypted. */
  remember(email: string, secretKey: string): Promise<void>
  /** Forgets the key, if it belongs to `email`. */
  forget(email: string): Promise<void>
  /**
   * Whether the saved key may also unlock without the server, where nothing slows down guessing the
   * password. Null when it was saved before that existed, so its owner was never asked.
   */
  offlineUse(email: string): boolean | null
  /** Records the answer, if there is a key of `email`. */
  setOfflineUse(email: string, allowed: boolean): void
}
