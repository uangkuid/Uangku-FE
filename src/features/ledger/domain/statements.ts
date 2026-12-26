import { dateParts, type DateRange } from '@/core/common/date'
import { trialBalance, type AccountActivity } from './balances'
import type { Ledger } from './buildLedger'
import { naturalBalance, type Account } from './model/Account'

/* The statements drawn up from the trial balance, so that they always agree with it. Amounts are
   already turned to the side where their account normally stands. */

export interface CategoryResult {
  account: Account
  /** Null when nothing was recorded in the period itself. */
  period: number | null
  /** Since the start of the accounting year. */
  yearToDate: number
}

export interface ResultTotals {
  period: number
  yearToDate: number
}

export interface CategoryResults {
  /** The largest of the period first, then the largest of the year. */
  rows: CategoryResult[]
  total: ResultTotals
}

export interface ProfitAndLoss {
  income: CategoryResults
  expense: CategoryResults
  /** Negative for a loss. */
  net: ResultTotals
}

function resultsOf(activities: AccountActivity[], type: 'income' | 'expense'): CategoryResults {
  const rows = activities
    .filter(({ account }) => account.type === type)
    .map(({ account, debit, credit, closing }) => ({
      account,
      period: debit || credit ? naturalBalance(account, debit - credit) : null,
      yearToDate: naturalBalance(account, closing),
    }))
    .sort((a, b) => (b.period ?? 0) - (a.period ?? 0) || b.yearToDate - a.yearToDate)
  return {
    rows,
    total: {
      period: rows.reduce((sum, { period }) => sum + (period ?? 0), 0),
      yearToDate: rows.reduce((sum, { yearToDate }) => sum + yearToDate, 0),
    },
  }
}

/** What came in and went out by category. Transfers are neither. */
export function profitAndLoss(ledger: Ledger, range: DateRange): ProfitAndLoss {
  const { rows } = trialBalance(ledger, range)
  const income = resultsOf(rows, 'income')
  const expense = resultsOf(rows, 'expense')
  return {
    income,
    expense,
    net: {
      period: income.total.period - expense.total.period,
      yearToDate: income.total.yearToDate - expense.total.yearToDate,
    },
  }
}

export interface AccountBalance {
  account: Account
  balance: number
}

export interface BalanceSheet {
  /** Every wallet, also an empty one. */
  assets: AccountBalance[]
  /** The opening balances, and the others that are not zero. */
  equity: AccountBalance[]
  /** The income less the expenses of the accounting year so far, which is equity too. */
  netProfit: number
  /** Equal in every book: an entry that does not balance is never posted. */
  totals: { assets: number; equity: number }
}

const sumOf = (rows: AccountBalance[]) => rows.reduce((sum, { balance }) => sum + balance, 0)

/** What there is on the last day of a period, and where it came from. */
export function balanceSheet(ledger: Ledger, range: DateRange): BalanceSheet {
  const { rows } = trialBalance(ledger, range)
  const closing = new Map(rows.map((row) => [row.account.id, row.closing]))
  const balanceOf = (account: Account) => ({
    account,
    balance: naturalBalance(account, closing.get(account.id) ?? 0),
  })
  // The wallets keep the order they have everywhere else.
  const assets = [...ledger.accounts.values()].filter(({ type }) => type === 'asset').map(balanceOf)
  const equity = rows
    .map(({ account }) => account)
    .filter(({ type }) => type === 'equity')
    .map(balanceOf)
    .filter(({ balance }) => balance)
  const netProfit = profitAndLoss(ledger, range).net.yearToDate
  return {
    assets,
    equity,
    netProfit,
    totals: { assets: sumOf(assets), equity: sumOf(equity) + netProfit },
  }
}

/** The first day of the accounting year a period belongs to, the calendar year it starts in. */
export const yearStart = ({ from }: DateRange) => `${dateParts(from).year}-01-01`
