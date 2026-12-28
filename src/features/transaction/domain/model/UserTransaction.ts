import type { CategoryType } from '@/core/model'

/** What the form can record, and the filter tells apart. */
export type TransactionKind = CategoryType | 'transfer'

export type TransferDirection = 'out' | 'in'

/** Ties the two transactions of a transfer: one in the wallet it left, one in the wallet it reached. */
export interface TransferLink {
  /** The transfer's own id, the same on both. */
  id: string
  direction: TransferDirection
  /** The one in the other wallet; null when the user has no access to that wallet. */
  counterpart: { transactionId: string; walletId: string } | null
}

/**
 * A transaction from the backend, opened on this device: one the signed-in user recorded in a personal
 * wallet, or anyone's in a family wallet they were added to.
 */
export interface UserTransaction {
  id: string
  walletId: string
  /** Null for a transfer, which is neither, and for a kind of transaction this app does not know. */
  type: CategoryType | null
  /** Null for anything but one side of a transfer. */
  transfer: TransferLink | null
  categoryId: string
  categoryName: string
  subCategory: { id: string; name: string } | null
  /** Whole rupiah, never negative: `type` or `transfer` gives the direction. Null when it did not open. */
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
  /**
   * Recorded on this device, and not confirmed by the backend: `sending` only just now, which the
   * screens do not mention yet, and `failed` needs the user.
   */
  unsynced?: 'sending' | 'pending' | 'failed'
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

/** The category the backend gives both sides of every transfer. No other transaction can have it. */
export const TRANSFER_CATEGORY = { id: '8b7d4e19-2c35-4f6a-b1d8-0e9a6c3f5247', name: 'Transfer' }

/** Both sides of a stored transfer, which only change together. */
export type Transfer = Record<TransferDirection, UserTransaction>

/** A transfer as the form fills it in. Its ids are kept over every try to save, like a draft's. */
export interface TransferDraft extends Record<
  TransferDirection,
  { transactionId: string; walletId: string }
> {
  id: string
  /** Whole rupiah, above 0: what leaves the one wallet reaches the other. */
  amount: number
  /** Kept with both sides. */
  notes: string
  date: string
}

/** What a change can touch: the backend keeps a transfer's wallets. */
export type TransferChanges = Pick<TransferDraft, 'amount' | 'notes' | 'date'>

/** Both sides of `draft` as they are once stored. `family` tells which wallets are a family's. */
export function recordedTransfer(
  draft: TransferDraft,
  family: Record<TransferDirection, boolean>,
  recordedBy: string,
): Transfer {
  const { id, amount, notes, date } = draft
  const recordedAt = new Date().toISOString()
  const side = (direction: TransferDirection): UserTransaction => ({
    id: draft[direction].transactionId,
    walletId: draft[direction].walletId,
    type: null,
    transfer: { id, direction, counterpart: { ...draft[direction === 'out' ? 'in' : 'out'] } },
    categoryId: TRANSFER_CATEGORY.id,
    categoryName: TRANSFER_CATEGORY.name,
    subCategory: null,
    amount,
    notes,
    date,
    revision: 1,
    family: family[direction],
    recordedBy,
    recordedAt,
    unverified: false,
  })
  return { out: side('out'), in: side('in') }
}
