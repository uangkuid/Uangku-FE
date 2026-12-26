/** A wallet of the signed-in user, read from the backend and opened on this device. */
export interface UserWallet {
  id: string
  /** Null when its envelope could not be opened with the user's keys. */
  name: string | null
  /** The current balance in whole rupiah; null when it could not be opened. */
  balance: number | null
  /** What it held before its first transaction, in whole rupiah; null when it could not be opened. */
  startingBalance: number | null
  family: boolean
  /** The user is this wallet's admin: the only one who may rename it, put it to sleep or add people. */
  canManage: boolean
  /** A family wallet signed by someone whose keys are not verified on this device: not shown. */
  unverified: boolean
  /** The backend's `inactive`: a wallet put to sleep. */
  sleeping: boolean
  /** The user may ask for it to be deleted: asleep, without transactions, and they are its admin. */
  canRequestDelete: boolean
  /** Its deletion was asked for and our staff have not decided yet. */
  deleteRequested: boolean
  /** ISO 8601, when the wallet was made. */
  createdAt: string
}
