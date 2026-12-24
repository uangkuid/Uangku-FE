/**
 * An item of `GET /transaction` (`docs/api-contract.md` §4.11). `amount` and `note` are envelopes v3
 * sealed for the context `(transactions, id, amount|note, wallet id, revision)`.
 */
export interface TransactionDto {
  id: string
  /** The user who recorded it; another member may have changed it since. */
  recorded_by: string
  categories: { id: string; name: string | null }
  transaction_type: { id: string; name: string | null }
  amount: string
  note: string | null
  /** `YYYY-MM-DD`. */
  transaction_date: string
  revision: number
  sub_categories: { id: string; name: string } | null
  /**
   * Both null for a personal wallet. `key_version` is the family key's version that the envelopes of
   * a family wallet are sealed to.
   */
  wallet: { id: string; family_id: string | null; key_version: number | null }
  created_at: string
}

/** The wallet's next balance, which every write carries (`docs/api-contract.md` §5.5). */
export interface BalanceBody {
  /** The last snapshot, which the balance builds on; null while the wallet has none. */
  snapshot_id: string | null
  /** An envelope sealed for the snapshot after that one. */
  balance: string
  /** The family key's version the envelopes are sealed to; only for a family wallet. */
  key_version?: number
}

export interface CreateTransactionRequest extends BalanceBody {
  transaction_id: string
  /** Only for a family wallet. */
  family_id?: string
  wallet: string
  category: string
  transaction_type: string
  amount: string
  description: string | null
  transaction_date: string
  sub_category_id: string | null
}

/** Both envelopes are sealed again for `revision`, which must be the stored one + 1. */
export interface UpdateTransactionRequest extends BalanceBody {
  wallet: string
  category: string
  revision: number
  amount: string
  /** Null clears the note. */
  description: string | null
  transaction_date: string
  /** Null clears the subcategory, and leaving it out keeps it. */
  sub_category_id?: string | null
}

export interface DeleteTransactionRequest extends BalanceBody {
  wallet: string
}
