import type { TransactionDraft, TransferDraft } from './UserTransaction'

/** What the user recorded, as the form filled it in. The balances are worked out when it is sent. */
export type QueuedDraft =
  { kind: 'transaction'; draft: TransactionDraft } | { kind: 'transfer'; draft: TransferDraft }

/** Why the backend will not take it as it is. */
export type QueueFailure = 'tooLarge' | 'refused' | 'unknown'

/** Something recorded on this device that the backend has not confirmed. */
export interface QueuedTransaction {
  /** The transaction's or the transfer's own id: it stays the same over every try to send it. */
  id: string
  /** ISO 8601, when it was recorded. */
  createdAt: string
  /** `failed` waits for the user; `pending` is sent as soon as it can be. */
  state: 'pending' | 'failed'
  reason: QueueFailure | null
  /**
   * It was sent and there is no certain answer: the backend may have it, so it can be neither changed
   * nor dropped until that is known.
   */
  attempted: boolean
  /** When it was first sent, in milliseconds: the backend's balances from before that lack it. */
  attemptedAt?: number
  /** Null when it does not open with the user's keys. */
  content: QueuedDraft | null
  /** Tells this version from an edited one. */
  version: string
}
