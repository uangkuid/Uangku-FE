/**
 * An item of `GET /wallet` (`docs/api-contract.md` §4.10). `name` and `amount` are envelopes v3
 * sealed for the context `(wallets, id, name|amount, id, revision)`.
 */
export interface WalletDto {
  id: string
  name: string
  /** The starting balance, not the current one. */
  amount: string
  /** Starts at 1 and goes up by one with every update; both envelopes are sealed for it. */
  revision: number
  type: 'personal' | 'family'
  status: 'active' | 'inactive'
  created_at: string
  updated_at: string
}

/** `POST /wallet` (`docs/api-contract.md` §4.10). `name` and `amount` are envelopes for revision 1. */
export interface CreateWalletRequest {
  /** Made on the device (lowercase UUID): it is part of the envelopes' context. */
  id: string
  name: string
  /** The starting balance. */
  amount: string
}

/** What `POST /wallet` answers with. */
export interface CreatedWalletDto {
  id: string
  name: string
  amount: string
  revision: number
}

/**
 * `PUT /wallet/{id}`. Personal wallets only: a family wallet also needs its `family_id`. Both
 * envelopes are sealed again for `revision`, which must be the stored one + 1 (409 otherwise).
 */
export interface RenameWalletRequest {
  name: string
  amount: string
  revision: number
}

/** `POST /wallet/{id}/status`: `inactive` is a sleeping wallet. */
export interface WalletStatusRequest {
  status: 'active' | 'inactive'
}

/** `GET /wallet/{id}/snapshot`: the running balance after the last transaction. */
export interface WalletSnapshotDto {
  id: string
  wallet: string
  wallet_transaction: string
  /** An envelope sealed for `(wallet_snapshots, wallet, balance, wallet, revision)`. */
  balance: string
  /** The snapshot's number within its wallet: 1, 2, … */
  revision: number
  created_at: string
  updated_at: string
}
