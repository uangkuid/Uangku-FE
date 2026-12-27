import { dateParts, type DateRange } from '@/core/common/date'
import { formatRupiah } from '@/core/common/rupiah'
import type { AccountActivity, Reconciliation, TrialBalance } from '../domain/balances'
import type { Book, Ledger } from '../domain/buildLedger'
import {
  naturalBalance,
  OPENING_BALANCES,
  OUTSIDE_TRANSFERS,
  RETAINED_EARNINGS,
  UNMATCHED_TRANSFERS,
  walletAccountId,
  type Account,
  type AccountType,
} from '../domain/model/Account'
import {
  yearStart,
  type BalanceSheet,
  type CategoryResults,
  type ProfitAndLoss,
  type ResultTotals,
} from '../domain/statements'
import { accountName, balanceText, fullDate, rangeText, unpostedText } from './ledgerView'

/* The statements as `StatementTable` and `BalanceSides` draw them. */

const NONE = '–'
/** From how many characters on a phone's row has no room for both sides of an account. */
const ONE_LINE = 42

export interface StatementRow {
  /** Of the account it opens; a total opens nothing. */
  accountId?: string
  name: string
  /** One amount per column. */
  cells: string[]
  /** What a narrow screen shows instead: one amount, and the rest under it. */
  main: string
  notes: string[]
}

export interface StatementGroup {
  title: string
  rows: StatementRow[]
  total?: StatementRow
}

export interface Statement {
  columns: string[]
  /** The index of the column that matters most. */
  strong: number
  /** What the one amount of a narrow screen is. */
  caption: string
  groups: StatementGroup[]
  total: {
    name: string
    /** Empty where a column has no total. */
    cells: string[]
    /** The same on a narrow screen. */
    lines: { label: string; amount: string }[]
  }
}

const GROUPS: { type: AccountType; title: string }[] = [
  { type: 'asset', title: 'Wallets' },
  { type: 'income', title: 'Income' },
  { type: 'expense', title: 'Expense' },
  { type: 'equity', title: 'Equity' },
]

const crossesYear = ({ from, to }: DateRange) => dateParts(from).year !== dateParts(to).year

/** A month that starts on payday can begin in one year and end in the next. */
export function sinceText(range: DateRange) {
  return crossesYear(range) ? `Since ${fullDate(yearStart(range))}` : 'Year to date'
}

/** The trial balance by kind of account, in the order every screen and file has it. */
export function trialBalanceGroups(
  { rows }: Pick<TrialBalance, 'rows'>,
  { accounts }: Pick<Ledger, 'accounts'>,
): { title: string; rows: AccountActivity[] }[] {
  // The wallets keep the order they have everywhere else.
  const order = [...accounts.keys()]
  return GROUPS.map(({ type, title }) => ({
    title,
    rows: rows
      .filter(({ account }) => account.type === type)
      .sort((a, b) =>
        type === 'asset' ? order.indexOf(a.account.id) - order.indexOf(b.account.id) : 0,
      ),
  })).filter((group) => group.rows.length)
}

export function trialBalanceView(
  { rows, totals }: TrialBalance,
  ledger: Pick<Ledger, 'accounts'>,
): Statement {
  const groups = trialBalanceGroups({ rows }, ledger).map((group) => ({
    title: group.title,
    rows: group.rows.map(({ account, opening, debit, credit, closing }) => {
      const after = balanceText(naturalBalance(account, closing))
      const sides = [
        debit ? `Debit ${formatRupiah(debit)}` : '',
        credit ? `Credit ${formatRupiah(credit)}` : '',
      ].filter(Boolean)
      const line = sides.join(' · ') || 'No entries'
      return {
        accountId: account.id,
        name: accountName(account),
        cells: [
          balanceText(naturalBalance(account, opening)),
          debit ? formatRupiah(debit) : NONE,
          credit ? formatRupiah(credit) : NONE,
          after,
        ],
        main: after,
        notes: line.length > ONE_LINE ? sides : [line],
      }
    }),
  }))
  const debit = formatRupiah(totals.debit)
  const credit = formatRupiah(totals.credit)
  return {
    columns: ['Opening balance', 'Debit', 'Credit', 'Closing balance'],
    strong: 3,
    caption: 'Closing balance',
    groups,
    total: {
      name: 'Total',
      cells: ['', debit, credit, ''],
      lines: [
        { label: 'Debit', amount: debit },
        { label: 'Credit', amount: credit },
      ],
    },
  }
}

/** `unit` is "month", say. A year has no column for the year to date: it would be the same. */
export function profitAndLossView(
  { income, expense, net }: ProfitAndLoss,
  range: DateRange,
  unit: string,
): Statement {
  const caption = `This ${unit}`
  const since = unit === 'year' ? null : sinceText(range)
  const amounts = (period: number | null, yearToDate: number) => {
    const main = period === null ? NONE : balanceText(period)
    const total = balanceText(yearToDate)
    return {
      cells: since ? [main, total] : [main],
      main,
      notes: since ? [`${since} ${total}`] : [],
    }
  }
  const group = (title: string, name: string, { rows, total }: CategoryResults) => ({
    title,
    rows: rows.map(({ account, period, yearToDate }) => ({
      accountId: account.id,
      name: accountName(account),
      ...amounts(period, yearToDate),
    })),
    total: { name, ...amounts(total.period, total.yearToDate) },
  })
  const lines = ({ period, yearToDate }: ResultTotals) => [
    { label: caption, amount: balanceText(period) },
    ...(since ? [{ label: since, amount: balanceText(yearToDate) }] : []),
  ]
  return {
    columns: since ? [caption, since] : [caption],
    strong: 0,
    caption,
    groups: [group('Income', 'Total income', income), group('Expense', 'Total expenses', expense)],
    total: {
      name: 'Net profit',
      cells: amounts(net.period, net.yearToDate).cells,
      lines: lines(net),
    },
  }
}

export interface BalanceRow {
  /** Null for the net profit, which is no account. */
  accountId: string | null
  name: string
  note: string
  amount: string
}

export interface BalanceSide {
  title: string
  total: string
  rows: BalanceRow[]
}

/** The one line of the equity that is no account. */
export function netProfitName(range: DateRange) {
  return crossesYear(range) ? 'Net profit to date' : 'Net profit this year'
}

function equityNote({ id }: Account, book: Book, range: DateRange) {
  const notes: Record<string, string> = {
    [OPENING_BALANCES.id]: 'Held at the start',
    [RETAINED_EARNINGS.id]: `From before ${dateParts(range.from).year}`,
    [OUTSIDE_TRANSFERS.id]: book === 'family' ? 'With personal wallets' : 'With family wallets',
    [UNMATCHED_TRANSFERS.id]: "Two sides that don't match",
  }
  return notes[id] ?? ''
}

export function balanceSheetView(
  { assets, equity, netProfit, totals }: BalanceSheet,
  book: Book,
  range: DateRange,
): BalanceSide[] {
  return [
    {
      title: 'Assets',
      total: balanceText(totals.assets),
      rows: assets.map(({ account, balance }) => ({
        accountId: account.id,
        name: accountName(account),
        note: '',
        amount: balanceText(balance),
      })),
    },
    {
      title: 'Equity',
      total: balanceText(totals.equity),
      rows: [
        ...equity.map(({ account, balance }) => ({
          accountId: account.id,
          name: accountName(account),
          note: equityNote(account, book, range),
          amount: balanceText(balance),
        })),
        {
          accountId: null,
          name: netProfitName(range),
          note: rangeText({ from: yearStart(range), to: range.to }),
          amount: balanceText(netProfit),
        },
      ],
    },
  ]
}

/** That some wallets have no balance to compare the ledger with. `names` are as their rows have them. */
export function uncheckedText(names: string[]) {
  if (!names.length) return ''
  const [which, they] = names.length > 1 ? [`${names.length} wallets`, 'they'] : [names[0], 'it']
  return `We couldn't check the balance of ${which}, so ${they} may hold more or less than shown here.`
}

/** How the wallets' own balances and the ledger differ, all wallets together. Null when they agree. */
export function mismatch(
  checks: Iterable<Reconciliation>,
  { accounts, unposted }: Pick<Ledger, 'accounts' | 'unposted'>,
) {
  const all = [...checks]
  const wrong = all.filter(({ difference }) => difference)
  if (!wrong.length) return null

  const ids = new Set(wrong.map(({ walletId }) => walletId))
  const causes = [
    unpostedText(unposted.filter(({ walletId }) => ids.has(walletId))),
    wrong.some(({ openingMissing }) => openingMissing)
      ? "A starting balance couldn't be opened on this device."
      : '',
  ].filter(Boolean)
  const cause = causes.length
    ? causes.join(' ')
    : 'Something may be missing here. Reload the page to check again.'

  const stored = all.reduce((sum, { stored }) => sum + stored!, 0)
  const posted = all.reduce((sum, { posted }) => sum + posted, 0)
  if (stored !== posted) {
    return {
      title: `${formatRupiah(Math.abs(stored - posted))} difference`,
      text: `Your wallets show ${balanceText(stored)}, but in this ledger they add up to ${balanceText(posted)}. ${cause}`,
    }
  }
  // They cancel each other out, so the totals would say that nothing is wrong.
  const names = wrong.map(({ walletId }) => accountName(accounts.get(walletAccountId(walletId))!))
  return {
    title: `${wrong.length} wallets don't match`,
    text: `${names.join(', ')} show other balances than this ledger. ${cause}`,
  }
}
