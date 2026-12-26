import type { User } from '@/core/model'

/** How long a device may unlock without having reached the server. */
export const OFFLINE_DAYS = 30

export type OfflineAccess =
  | { state: 'ready'; user: User }
  /** The server was last reached more than `OFFLINE_DAYS` ago. */
  | { state: 'expired' }
  | { state: 'none' }

/** What lets a device the user trusts unlock without a connection. */
export interface OfflineAccessRepository {
  /** Whether the user chose to trust this device for `email`. Signing out does not change that. */
  isTrusted(email: string): boolean
  /** Whether this device can unlock without the server now, and for whom. */
  access(): OfflineAccess
  /** The server confirmed this user's session: the days count from now. */
  recordContact(user: User): void
  /**
   * Takes the access away until the next sign-in with the server, also while offline mode is off. The
   * device stays trusted. With `userId`, only when the access is that user's.
   */
  drop(userId?: string): void
}
