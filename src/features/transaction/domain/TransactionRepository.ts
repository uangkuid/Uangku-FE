import type { TransactionChanges, TransactionDraft, UserTransaction } from './model/UserTransaction'

/** A write's outcome: what is stored now, and the balance it left the wallet with. */
export interface SavedTransaction {
  transaction: UserTransaction
  balance: number
}

/** Writes are for personal wallets. They fail with `TransactionError` or the request's own error. */
export interface TransactionRepository {
  /** What the user recorded from `from` to `to`, both days included, the latest first. */
  getTransactions(from: string, to: string): Promise<UserTransaction[]>

  record(draft: TransactionDraft): Promise<SavedTransaction>

  update(stored: UserTransaction, changes: TransactionChanges): Promise<SavedTransaction>

  /** Deletes it and returns the balance the wallet goes back to. */
  remove(stored: UserTransaction): Promise<number>
}
