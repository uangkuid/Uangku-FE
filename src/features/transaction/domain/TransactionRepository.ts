import type {
  TransactionChanges,
  TransactionDraft,
  Transfer,
  TransferChanges,
  TransferDirection,
  TransferDraft,
  UserTransaction,
} from './model/UserTransaction'

/** A write's outcome: what is stored now, and the balance it left the wallet with. */
export interface SavedTransaction {
  transaction: UserTransaction
  balance: number
}

/** A transfer's outcome in each of its wallets. */
export type SavedTransfer = Record<TransferDirection, SavedTransaction>

/**
 * Awaited right before a request that can store something is sent, each time; when it rejects, nothing
 * is sent.
 */
export type BeforeSend = () => Promise<void>

/** Told how many of the transactions read so far are open: that takes much longer than reading them. */
export type OnOpened = (opened: number, total: number) => void

/** Writes seal to the family's key when the wallet is a family's. They fail with `TransactionError` or the request's own error. */
export interface TransactionRepository {
  /** What the user recorded in personal wallets from `from` to `to`, both days included, the latest first. */
  getTransactions(from: string, to: string, onOpened?: OnOpened): Promise<UserTransaction[]>

  /**
   * The same days in the wallets of the user's family that they were added to, whoever recorded it.
   */
  getFamilyTransactions(
    familyId: string,
    from: string,
    to: string,
    onOpened?: OnOpened,
  ): Promise<UserTransaction[]>

  record(draft: TransactionDraft, beforeSend?: BeforeSend): Promise<SavedTransaction>

  update(stored: UserTransaction, changes: TransactionChanges): Promise<SavedTransaction>

  /** Deletes it and returns the balance the wallet goes back to. */
  remove(stored: UserTransaction): Promise<number>

  /** Both wallets change, or neither does. The same goes for a change and a deletion. */
  recordTransfer(draft: TransferDraft, beforeSend?: BeforeSend): Promise<SavedTransfer>

  updateTransfer(stored: Transfer, changes: TransferChanges): Promise<SavedTransfer>

  /** Deletes both sides and returns the balances the wallets go back to. */
  removeTransfer(stored: Transfer): Promise<Record<TransferDirection, number>>
}
