import type { CategoryType } from '@/core/model'

/**
 * A transaction from the backend, opened on this device: one the signed-in user recorded in a personal
 * wallet, or anyone's in a family wallet they were added to.
 */
export interface UserTransaction {
  id: string
  walletId: string
  /** Null for a kind of transaction this app does not know. */
  type: CategoryType | null
  categoryId: string
  categoryName: string
  subCategory: { id: string; name: string } | null
  /** Whole rupiah, never negative: `type` gives the direction. Null when it did not open. */
  amount: number | null
  /** Empty without a note. Null when it did not open. */
  notes: string | null
  /** `YYYY-MM-DD`, the day it happened. */
  date: string
  /** The version its envelopes are sealed for; a change names the next one. */
  revision: number
  /** It is in a family wallet. */
  family: boolean
  /** The id of the user who recorded it. */
  recordedBy: string
  /** ISO 8601, to order the transactions of a day. */
  recordedAt: string
  /** A family member whose keys are not verified on this device wrote it: it does not open. */
  unverified: boolean
}

/** A transaction as the form fills it in. */
export interface TransactionDraft {
  /** Made on the device and kept over every try to save, so that a retry never records it twice. */
  id: string
  walletId: string
  type: CategoryType
  /** The backend's id of `type`. */
  typeId: string
  categoryId: string
  categoryName: string
  subCategory: { id: string; name: string } | null
  /** Whole rupiah, above 0. */
  amount: number
  notes: string
  date: string
}

/** What a change can touch: the backend keeps a transaction's wallet and type. */
export type TransactionChanges = Pick<
  TransactionDraft,
  'categoryId' | 'categoryName' | 'subCategory' | 'amount' | 'notes' | 'date'
>
