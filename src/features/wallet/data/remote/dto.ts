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

/** `POST /wallet` (`docs/api-contract.md` §4.10). `name` and `amount` are envelopes. */
export interface CreateWalletRequest {
  name: string
  /** The starting balance. */
  amount: string
}

/** What `POST /wallet` answers with: the wallet's id is the one every screen uses. */
export interface CreatedWalletDto {
  id: string
  name: string
  amount: string
}

/** `PUT /wallet/{id}`. Personal wallets only: a family wallet also needs its `family_id`. */
export interface RenameWalletRequest {
  /** An envelope. */
  name: string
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
  /** An envelope. */
  balance: string
  created_at: string
  updated_at: string
}
