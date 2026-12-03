/** An item of `GET /wallet` (`docs/api-contract.md` §4.10). `name` and `amount` are envelopes. */
export interface WalletDto {
  id: string
  name: string
  /** The starting balance, not the current one. */
  amount: string
  type: 'personal' | 'family'
  status: 'active' | 'inactive'
  created_at: string
  updated_at: string
}

/** `GET /wallet/{id}/snapshot`: the running balance after the last transaction. */
export interface WalletSnapshotDto {
  id: string
  wallet: string
  wallet_transaction: string
  /** An envelope. */
  balance: string
  created_at: string
  updated_at: string
}
