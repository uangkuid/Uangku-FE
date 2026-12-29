import type { DeviceSession } from './model/DeviceSession'

/**
 * The devices signed in to the account (`docs/api-contract.md` §4.4). A signed-out device loses its
 * session and its PIN unlock at once, and learns of it the next time it connects. Every method
 * throws `AuthFailure`.
 */
export interface DeviceSessionRepository {
  /** This device first, then the most recently used. */
  list(): Promise<DeviceSession[]>

  /** Signs another device out. Succeeds too when it is no longer signed in. */
  signOut(id: string): Promise<void>

  /** Signs out every device but this one. */
  signOutOthers(): Promise<void>
}
