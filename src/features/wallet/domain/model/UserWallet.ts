/** A wallet of the signed-in user, read from the backend and opened on this device. */
export interface UserWallet {
  id: string
  /** Null when its envelope could not be opened with the user's keys. */
  name: string | null
  /** The current balance in whole rupiah; null when it could not be opened. */
  balance: number | null
  family: boolean
  /** The backend's `inactive`: a wallet put to sleep. */
  sleeping: boolean
  /** ISO 8601, when the wallet was made. */
  createdAt: string
}
