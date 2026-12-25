import { formatShortDate, type IsoDate } from '@/core/common/date'
import { categoryKeyFor } from '@/core/designsystem/category-icon/categoryIcons'
import type { Category, CategoryType, Transaction } from '@/core/model'
import type { WalletAccount } from '@/features/wallet/presentation/walletAccount'
import type { TransferLink, UserTransaction } from '../domain/model/UserTransaction'

/** What stands in for the notes of a transaction that does not open. */
export const UNREADABLE_TRANSACTION = "Can't be opened on this device"

/** And for one written by a family member whose keys are not verified here. */
export const UNVERIFIED_TRANSACTION = "Written by someone you haven't verified"

/** A transaction as the detail sheet shows it. */
export interface TransactionDetail extends Omit<Transaction, 'date'> {
  id: string
  date: IsoDate
  subCategoryName?: string
}

/** A transaction as the screens draw it. */
export interface TransactionEntry extends TransactionDetail {
  walletId: string
  type: CategoryType | null
  /** Null for anything but one side of a transfer, whose amount is negative where it left. */
  transfer: TransferLink | null
  iconUrl: string | null
  /** It did not open with the user's keys: it has no amount, and cannot be changed. */
  unreadable: boolean
  /** That is because of who wrote it: a family member whose keys are not verified here. */
  unverified: boolean
  /** The id of the user who recorded it. */
  recordedBy: string
}

/** Its wallet and category come from their own lists, which may still be on their way. */
export function toTransactionEntry(
  transaction: UserTransaction,
  wallet?: WalletAccount,
  category?: Category,
): TransactionEntry {
  const { id, walletId, type, transfer, categoryName, subCategory, amount, notes } = transaction
  const { date, family, unverified, recordedBy } = transaction
  const unreadable = (type === null && !transfer) || amount === null || notes === null
  const incoming = transfer ? transfer.direction === 'in' : type === 'income'
  return {
    id,
    walletId,
    type,
    transfer,
    date,
    category: categoryKeyFor(categoryName),
    categoryName,
    subCategoryName: subCategory?.name,
    iconUrl: category?.iconUrl ?? null,
    notes: unverified ? UNVERIFIED_TRANSACTION : unreadable ? UNREADABLE_TRANSACTION : notes,
    wallet: wallet?.name ?? '…',
    family,
    amount: unreadable ? 0 : incoming ? amount : -amount,
    unreadable,
    unverified,
    recordedBy,
  }
}

/**
 * Those that count as income or spending: a transfer only moves money between wallets, so every total,
 * and what it says about the amounts it leaves out, goes without it.
 */
export function counted<Entry extends Pick<TransactionEntry, 'transfer'>>(
  entries: Entry[],
): Entry[] {
  return entries.filter((entry) => !entry.transfer)
}

/** Says how many amounts a total leaves out because they did not open; empty when it has them all. */
export function uncountedText(entries: { unreadable: boolean }[]): string {
  const count = entries.filter((entry) => entry.unreadable).length
  return count ? `Not counting ${count} that can't be opened` : ''
}

/** The props of an entry's `TransactionRow`: the row passes anything more on to its button. */
export function rowOf(entry: TransactionEntry) {
  const { category, categoryName, iconUrl, notes, amount, wallet, family, unreadable } = entry
  const date = formatShortDate(entry.date)
  return { category, categoryName, iconUrl, notes, amount, wallet, family, unreadable, date }
}
