import type { CategoryType } from '@/core/model'

/** A transaction the signed-in user recorded, read from the backend and opened on this device. */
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
