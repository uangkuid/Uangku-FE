export type DeviceType = 'phone' | 'tablet' | 'computer'

/** A device signed in to the account. */
export interface DeviceSession {
  /** Stays the same for as long as the device stays signed in. */
  id: string
  /** E.g. "Chrome on Windows"; null when the server could not tell. */
  name: string | null
  type: DeviceType | null
  /** This one, which signs out with Logout instead. */
  current: boolean
  /** Milliseconds since the epoch, as is `lastActiveAt`. */
  signedInAt: number | null
  /** The server keeps it to about five minutes. */
  lastActiveAt: number | null
}
