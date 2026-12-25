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
  /** Null for a personal wallet. */
  family_id: string | null
  /** The family key version the envelopes are sealed to; null for a personal wallet. */
  key_version: number | null
  /** The caller's role in this wallet. */
  role: 'Admin' | 'Member'
  status: 'active' | 'inactive'
  /** Asleep, without transactions, and the caller is its admin. */
  can_request_delete?: boolean
  /** A deletion request is waiting for our staff. */
  delete_requested?: boolean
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
  /** For a family wallet: both envelopes are then sealed to the family key of `key_version`. */
  family_id?: string
  key_version?: number
}

/** What `POST /wallet` answers with. */
export interface CreatedWalletDto {
  id: string
  name: string
  amount: string
  revision: number
}

/**
 * `PUT /wallet/{id}`. Both envelopes are sealed again for `revision`, which must be the stored one + 1
 * (409 otherwise). A family wallet also names its family and the key version it was sealed to.
 */
export interface RenameWalletRequest {
  name: string
  amount: string
  revision: number
  family_id?: string
  key_version?: number
}

/** An item of `GET /wallet/{id}/member`. Its `email` is the server's ciphertext: not read. */
export interface WalletMemberDto {
  /** The user's id. */
  id: string
  avatar: string | null
  role: 'Admin' | 'Member'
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
