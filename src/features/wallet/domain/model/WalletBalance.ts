/** A wallet's current balance, and the snapshot that a new balance builds on. */
export interface WalletBalance {
  /** Whole rupiah. */
  amount: number
  /** The family whose key it is sealed to; null for a personal wallet. */
  familyId: string | null
  /** Null while the wallet has no transaction: `amount` is then its starting balance. */
  snapshotId: string | null
  /** The snapshot's number within the wallet; 0 without one. */
  revision: number
}
