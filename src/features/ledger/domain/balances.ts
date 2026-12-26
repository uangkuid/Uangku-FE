import { dateParts, type DateRange } from '@/core/common/date'
import type { Ledger, LedgerWallet } from './buildLedger'
import { isTemporary, RETAINED_EARNINGS, walletAccountId, type Account } from './model/Account'
import type { JournalEntry } from './model/JournalEntry'

/* Balances are signed like the journal's lines, debit positive; `naturalBalance` turns them for
   display. The accounting year is the calendar year. */

/** What an account did in a period. */
export interface AccountActivity {
  account: Account
  opening: number
  /** Both positive. */
  debit: number
  credit: number
  closing: number
}

export interface GeneralLedgerRow {
  entry: JournalEntry
  amount: number
  /** The account's balance after it. */
  balance: number
}

export interface GeneralLedger extends AccountActivity {
  /** The oldest first. */
  rows: GeneralLedgerRow[]
}

export interface TrialBalance {
  /** Only accounts with a balance or a movement. */
  rows: AccountActivity[]
  totals: { debit: number; credit: number }
}

/**
 * Every account's opening balance and movements in a period. Income and expenses of the years before
 * the one the period starts in are in the retained earnings, as if each year had been closed.
 */
function activities(ledger: Ledger, { from, to }: DateRange): Map<string, AccountActivity> {
  const yearStart = `${dateParts(from).year}-01-01`
  const found = new Map<string, AccountActivity>()
  for (const account of [...ledger.accounts.values(), RETAINED_EARNINGS]) {
    found.set(account.id, { account, opening: 0, debit: 0, credit: 0, closing: 0 })
  }
  const retained = found.get(RETAINED_EARNINGS.id)!
  for (const { date, lines } of ledger.entries) {
    if (date > to) break
    for (const { accountId, amount } of lines) {
      const own = found.get(accountId)!
      const activity = date < yearStart && isTemporary(own.account) ? retained : own
      if (date < from) activity.opening += amount
      else if (amount > 0) activity.debit += amount
      else activity.credit -= amount
      activity.closing += amount
    }
  }
  return found
}

/** One account's entries in a period with its running balance. Null for an account not in the book. */
export function generalLedger(
  ledger: Ledger,
  accountId: string,
  range: DateRange,
): GeneralLedger | null {
  const activity = activities(ledger, range).get(accountId)
  if (!activity) return null
  let balance = activity.opening
  const rows: GeneralLedgerRow[] = []
  for (const entry of ledger.entries) {
    if (entry.date < range.from || entry.date > range.to) continue
    for (const line of entry.lines) {
      if (line.accountId !== accountId) continue
      balance += line.amount
      rows.push({ entry, amount: line.amount, balance })
    }
  }
  return { ...activity, rows }
}

export function trialBalance(ledger: Ledger, range: DateRange): TrialBalance {
  const rows = [...activities(ledger, range).values()].filter(
    ({ opening, debit, credit }) => opening || debit || credit,
  )
  return {
    rows,
    totals: {
      debit: rows.reduce((sum, { debit }) => sum + debit, 0),
      credit: rows.reduce((sum, { credit }) => sum + credit, 0),
    },
  }
}

/** Whether a wallet's entries add up to the balance stored with its last transaction. */
export interface Reconciliation {
  walletId: string
  /** What the entries add up to, those dated ahead too. */
  posted: number
  /** Null when it did not open. */
  stored: number | null
  /** `stored` less `posted`; null without a stored balance. */
  difference: number | null
  /** What the difference may come from: amounts that did not open here. */
  unposted: number
  openingMissing: boolean
}

export function reconcile(ledger: Ledger, wallets: LedgerWallet[]): Reconciliation[] {
  const posted = new Map<string, number>()
  for (const { lines } of ledger.entries) {
    for (const { accountId, amount } of lines) {
      posted.set(accountId, (posted.get(accountId) ?? 0) + amount)
    }
  }
  return wallets
    .filter(({ family }) => family === (ledger.book === 'family'))
    .map(({ id, balance }) => {
      const sum = posted.get(walletAccountId(id)) ?? 0
      return {
        walletId: id,
        posted: sum,
        stored: balance,
        difference: balance === null ? null : balance - sum,
        unposted: ledger.unposted.filter(({ walletId }) => walletId === id).length,
        openingMissing: ledger.walletsWithoutOpening.includes(id),
      }
    })
}
