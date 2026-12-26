import { toIso } from '@/core/common/date'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'
import {
  categoryAccountId,
  OPENING_BALANCES,
  OUTSIDE_TRANSFERS,
  UNMATCHED_TRANSFERS,
  walletAccountId,
  type Account,
} from './model/Account'
import { journalEntry, type JournalEntry } from './model/JournalEntry'

/** The user's own money and their family's are kept apart, like two companies. */
export type Book = 'personal' | 'family'

export type LedgerWallet = Pick<
  UserWallet,
  'id' | 'name' | 'balance' | 'startingBalance' | 'family' | 'createdAt'
>

/** A transaction without an amount here, so that no entry could be made from it. */
export interface UnpostedTransaction {
  transactionId: string
  walletId: string
  date: string
  /** `unverified`: written by a family member whose keys are not verified on this device. */
  reason: 'unreadable' | 'unverified'
}

export interface Ledger {
  book: Book
  /** Every wallet of the book, and the other accounts that have entries. */
  accounts: Map<string, Account>
  /** The oldest first. */
  entries: JournalEntry[]
  unposted: UnpostedTransaction[]
  /** The wallets whose starting balance did not open: it is missing from the entries. */
  walletsWithoutOpening: string[]
}

export interface LedgerInput {
  book: Book
  /** Of both books, which tells a transfer to the other one apart. */
  wallets: LedgerWallet[]
  /** Of both books and all time: a balance needs everything before it. */
  transactions: UserTransaction[]
}

type Posted = UserTransaction & { amount: number }

/**
 * Writes what the user recorded as double entries. Nothing is stored: the ledger is worked out on the
 * device from the wallets and transactions, which the server cannot read.
 */
export function buildLedger({ book, wallets, transactions }: LedgerInput): Ledger {
  const inBook = ({ family }: { family: boolean }) => family === (book === 'family')
  const accounts = new Map<string, Account>()
  const entries: JournalEntry[] = []
  const unposted: UnpostedTransaction[] = []
  const walletsWithoutOpening: string[] = []

  /** Adds the account unless it is there, and returns its id for a line. */
  function use(account: Account): string {
    if (!accounts.has(account.id)) accounts.set(account.id, account)
    return account.id
  }
  const useWallet = (id: string) => use({ id: walletAccountId(id), type: 'asset', name: null })

  const ownWallets = wallets.filter(inBook)
  for (const { id, name } of ownWallets) use({ id: walletAccountId(id), type: 'asset', name })

  const own = transactions.filter(inBook)
  const firstDates = new Map<string, string>()
  for (const { walletId, date } of own) {
    const first = firstDates.get(walletId)
    if (!first || date < first) firstDates.set(walletId, date)
  }

  for (const { id, startingBalance, createdAt } of ownWallets) {
    if (startingBalance === null) walletsWithoutOpening.push(id)
    if (!startingBalance) continue
    // A transaction may be dated before the day its wallet was made here.
    const made = toIso(new Date(createdAt))
    const first = firstDates.get(id)
    entries.push(
      journalEntry({
        id: `opening:${id}`,
        date: first && first < made ? first : made,
        source: 'opening',
        transactionIds: [],
        recordedAt: createdAt,
        notes: '',
        lines: [
          { accountId: useWallet(id), amount: startingBalance },
          { accountId: use(OPENING_BALANCES), amount: 0 - startingBalance },
        ],
      }),
    )
  }

  const byId = new Map(transactions.map((transaction) => [transaction.id, transaction]))
  const walletsById = new Map(wallets.map((wallet) => [wallet.id, wallet]))

  /** The other side, when the two agree and make one entry. */
  function matching(side: Posted): UserTransaction | null {
    const link = side.transfer!
    const other = link.counterpart && byId.get(link.counterpart.transactionId)
    if (!other || !inBook(other) || other.transfer?.id !== link.id) return null
    if (other.transfer.direction === link.direction) return null
    // Unless both name each other, the other side would be posted a second time on its own.
    if (other.transfer.counterpart?.transactionId !== side.id) return null
    return other.amount === side.amount && other.date === side.date ? other : null
  }

  function leavesBook({ transfer }: Posted): boolean {
    const counterpart = transfer!.counterpart
    if (!counterpart) return true
    const other = byId.get(counterpart.transactionId) ?? walletsById.get(counterpart.walletId)
    return !other || !inBook(other)
  }

  /** The debit for money that came in, or the credit for money that went out. */
  function post(
    side: Posted,
    incoming: boolean,
    source: JournalEntry['source'],
    against: string,
    transactionIds = [side.id],
  ) {
    const amount = incoming ? side.amount : 0 - side.amount
    entries.push(
      journalEntry({
        id: `${source}:${side.id}`,
        date: side.date,
        source,
        transactionIds,
        recordedAt: side.recordedAt,
        notes: side.notes ?? '',
        lines: [
          { accountId: useWallet(side.walletId), amount },
          { accountId: against, amount: 0 - amount },
        ],
      }),
    )
  }

  for (const transaction of own) {
    const { id, walletId, date, type, transfer, categoryId, categoryName, amount } = transaction
    if (amount === null || (!type && !transfer)) {
      useWallet(walletId)
      const reason = transaction.unverified ? 'unverified' : 'unreadable'
      unposted.push({ transactionId: id, walletId, date, reason })
      continue
    }
    const side: Posted = { ...transaction, amount }
    if (transfer) {
      const incoming = transfer.direction === 'in'
      const other = matching(side)
      if (!other) {
        const against = leavesBook(side) ? OUTSIDE_TRANSFERS : UNMATCHED_TRANSFERS
        post(side, incoming, 'transfer', use(against))
      } else if (!incoming) {
        // The side that left stands for both.
        post(side, false, 'transfer', useWallet(other.walletId), [id, other.id])
      }
    } else if (type) {
      const account = use({ id: categoryAccountId(type, categoryId), type, name: categoryName })
      post(side, type === 'income', 'transaction', account)
    }
  }

  return {
    book,
    accounts,
    entries: entries.sort(inOrder),
    unposted,
    walletsWithoutOpening,
  }
}

/** By day, and within one the opening balances first and then as recorded. */
function inOrder(a: JournalEntry, b: JournalEntry): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1
  const opening = Number(b.source === 'opening') - Number(a.source === 'opening')
  // 0, which goes on to the id, also when a time does not parse.
  return opening || Date.parse(a.recordedAt) - Date.parse(b.recordedAt) || (a.id < b.id ? -1 : 1)
}
