import { formatShortDate } from '@/core/common/date'
import { categoryKeyFor } from '@/core/designsystem/category-icon/categoryIcons'
import type { TransactionDetail } from '@/core/layout/transactionDetail'
import type { Category, CategoryType } from '@/core/model'
import type { WalletAccount } from '@/features/wallet/presentation/walletAccount'
import type { UserTransaction } from '../domain/model/UserTransaction'

/** What stands in for the notes of a transaction that does not open. */
export const UNREADABLE_TRANSACTION = "Can't be opened on this device"

/** A transaction as the screens draw it. */
export interface TransactionEntry extends TransactionDetail {
  walletId: string
  type: CategoryType | null
  iconUrl: string | null
  /** It did not open with the user's keys: it has no amount, and cannot be changed. */
  unreadable: boolean
}

/** Its wallet and category come from their own lists, which may still be on their way. */
export function toTransactionEntry(
  transaction: UserTransaction,
  wallet?: WalletAccount,
  category?: Category,
): TransactionEntry {
  const { id, walletId, type, categoryName, subCategory, amount, notes, date } = transaction
  const unreadable = type === null || amount === null || notes === null
  return {
    id,
    walletId,
    type,
    date,
    category: categoryKeyFor(categoryName),
    categoryName,
    subCategoryName: subCategory?.name,
    iconUrl: category?.iconUrl ?? null,
    notes: unreadable ? UNREADABLE_TRANSACTION : notes,
    wallet: wallet?.name ?? '…',
    family: wallet?.family ?? false,
    amount: unreadable ? 0 : type === 'income' ? amount : -amount,
    unreadable,
  }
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
