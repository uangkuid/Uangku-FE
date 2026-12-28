import { formatShortDate, type IsoDate } from '@/core/common/date'
import { categoryKeyFor } from '@/core/designsystem/category-icon/categoryIcons'
import type { Category, CategoryType, Transaction } from '@/core/model'
import type { WalletAccount } from '@/features/wallet/presentation/walletAccount'
import type { TransferLink, UserTransaction } from '../domain/model/UserTransaction'

/** What stands in for the notes of a transaction that does not open. */
export const UNREADABLE_TRANSACTION = "Can't be opened on this device"

/** And for one written by a family member whose keys are not verified here. */
export const UNVERIFIED_TRANSACTION = "Written by someone you haven't verified"

/** One end of a transfer, as the screens name it. */
export interface TransferEnd {
  wallet: string
  family: boolean
}

export interface TransferRoute {
  from: TransferEnd
  to: TransferEnd
}

/** A transaction as the detail sheet shows it. */
export interface TransactionDetail extends Omit<Transaction, 'date'> {
  id: string
  date: IsoDate
  subCategoryName?: string
  transfer?: TransferRoute | null
}

/** A transaction as the screens draw it. */
export interface TransactionEntry extends TransactionDetail {
  walletId: string
  type: CategoryType | null
  /** Null for anything but one side of a transfer, whose amount is negative where it left. */
  transfer: (TransferLink & TransferRoute) | null
  iconUrl: string | null
  /** It did not open with the user's keys: it has no amount, and cannot be changed. */
  unreadable: boolean
  /** That is because of who wrote it: a family member whose keys are not verified here. */
  unverified: boolean
  /** The id of the user who recorded it. */
  recordedBy: string
  /** See `UserTransaction`. */
  unsynced?: UserTransaction['unsynced']
}

/** What the tag of one that is only on this device says. */
export const UNSYNCED_TAG = { pending: 'Not synced', failed: "Couldn't sync" }

/** Its tag, if it needs one: not while it is only just being sent. */
export function tagOf({ unsynced }: Pick<UserTransaction, 'unsynced'>) {
  return unsynced === 'sending' ? undefined : unsynced
}

/**
 * Its wallet and category come from their own lists, which may still be on their way. So does
 * `otherWallet`, the one at the other end of a transfer.
 */
export function toTransactionEntry(
  transaction: UserTransaction,
  wallet?: WalletAccount,
  category?: Category,
  otherWallet?: WalletAccount,
): TransactionEntry {
  const { id, walletId, type, transfer, categoryName, subCategory, amount, notes } = transaction
  const { date, family, unverified, recordedBy } = transaction
  const unreadable = (type === null && !transfer) || amount === null || notes === null
  const incoming = transfer ? transfer.direction === 'in' : type === 'income'
  return {
    id,
    walletId,
    type,
    transfer: transfer && {
      ...transfer,
      ...routeOf(transfer, { wallet: wallet?.name ?? '…', family }, otherWallet),
    },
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
    ...(transaction.unsynced && { unsynced: transaction.unsynced }),
  }
}

function routeOf(
  { direction, counterpart }: TransferLink,
  own: TransferEnd,
  otherWallet?: WalletAccount,
): TransferRoute {
  const other: TransferEnd = {
    wallet: counterpart ? (otherWallet?.name ?? '…') : 'Another wallet',
    family: otherWallet?.family ?? false,
  }
  return direction === 'out' ? { from: own, to: other } : { from: other, to: own }
}

/** What a row says under its title: for a transfer the two wallets, and then its notes. */
export function rowNotes({ transfer, notes }: Pick<TransactionEntry, 'transfer' | 'notes'>) {
  if (!transfer) return notes
  const route = `${transfer.from.wallet} → ${transfer.to.wallet}`
  return [route, notes].filter(Boolean).join(' · ')
}

/**
 * One entry per transfer: where a list has both sides, the one in the wallet it left stands for them.
 * A list of a single wallet keeps its side, whichever that is.
 */
export function onePerTransfer(entries: TransactionEntry[]): TransactionEntry[] {
  const left = new Set(
    entries.flatMap(({ transfer }) => (transfer?.direction === 'out' ? transfer.id : [])),
  )
  return entries.filter(({ transfer }) => transfer?.direction !== 'in' || !left.has(transfer.id))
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
  const { category, categoryName, iconUrl, amount, wallet, family, unreadable } = entry
  const date = formatShortDate(entry.date)
  const notes = rowNotes(entry)
  const transfer = !!entry.transfer
  return {
    category,
    categoryName,
    iconUrl,
    notes,
    amount,
    wallet,
    family,
    unreadable,
    date,
    transfer,
    unsynced: tagOf(entry),
  }
}
