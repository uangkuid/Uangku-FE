import { formatDayMonth, toIso, type DateRange } from '@/core/common/date'
import { formatDigits, formatRupiah } from '@/core/common/rupiah'
import { generalLedger, trialBalance, type Reconciliation } from '../../domain/balances'
import type { Ledger, UnpostedTransaction } from '../../domain/buildLedger'
import { naturalBalance, walletAccountId, type Account } from '../../domain/model/Account'
import {
  balanceSheet,
  profitAndLoss,
  yearStart,
  type CategoryResults,
} from '../../domain/statements'
import {
  accountGroups,
  accountKind,
  accountName,
  counterAccounts,
  differenceText,
  entryTitle,
  findAccount,
  fullDate,
  rangeText,
  unpostedText,
} from '../ledgerView'
import {
  mismatch,
  netProfitName,
  sinceText,
  trialBalanceGroups,
  uncheckedText,
} from '../statementView'

/* What a report has in a file: the same figures as its screen, for `reportPdf` and `reportCsv`. */

export type ExportTarget =
  | { report: 'trial-balance' | 'profit-and-loss' | 'balance-sheet' | 'journal' }
  /** Every account without `accountId`. */
  | { report: 'general-ledger'; accountId?: string }

export interface ExportSource {
  ledger: Ledger
  range: DateRange
  /** "month", say. */
  unit: string
  /** The family's name; the user's own book has none. */
  familyName: string | null
  /** Of the wallets whose balance is sure; a file says so of the others. */
  checks: Reconciliation[]
}

export interface ReportColumn {
  label: string
  /** In px of an A4 page of 794; the one without takes what is left. */
  width?: number
  /** Amounts stand at the end of their column. */
  amount?: boolean
}

export interface ReportLine {
  cells: string[]
  /** The column whose text is set in, as the credit of an entry is. */
  indented?: number
}

export interface ReportGroup {
  title?: string
  /** A row has one line, or one for each side of an entry. */
  rows: ReportLine[][]
  total?: string[]
}

export interface ReportTable {
  /** The account it is of. */
  caption?: { name: string; kind: string }
  columns: ReportColumn[]
  /** Without its columns' names, which the table before it has. */
  continued?: boolean
  /** Over and under the text of a row, in px. */
  padding: number
  /** The last column is the one that matters. */
  strong: boolean
  groups: ReportGroup[]
  total: string[]
}

export type CsvCell = string | number

export interface ReportFile {
  report: ExportTarget['report']
  title: string
  /** Without the extension. */
  name: string
  period: string
  book: string
  /** What the figures leave out or differ by. */
  notes: { title: string; text: string }[]
  /** The same in a few words, empty when there is nothing to say. */
  summary: string
  tables: ReportTable[]
  /** The names of the columns first. Amounts are plain numbers and dates `YYYY-MM-DD`. */
  csv: CsvCell[][]
}

const TITLES: Record<ExportTarget['report'], string> = {
  'trial-balance': 'Trial balance',
  'profit-and-loss': 'Profit and loss',
  'balance-sheet': 'Balance sheet',
  'general-ledger': 'General ledger',
  journal: 'Journal',
}

/** Without "Rp", which the page says once. Null where there is nothing. */
function amount(value: number | null) {
  if (value === null) return '-'
  return `${value < 0 ? '−' : ''}${formatDigits(Math.abs(value))}`
}

const line = (...cells: string[]): ReportLine[] => [{ cells }]
const text = (label: string, width?: number): ReportColumn => ({ label, width })
const figure = (label: string, width: number): ReportColumn => ({ label, width, amount: true })

type Content = Pick<ReportFile, 'tables' | 'csv'>

function trialBalanceContent({ ledger, range }: ExportSource): Content {
  const { rows, totals } = trialBalance(ledger, range)
  const groups = trialBalanceGroups({ rows }, ledger)
  const balances = groups.flatMap(({ title, rows }) =>
    rows.map(({ account, opening, debit, credit, closing }) => ({
      title,
      name: accountName(account),
      opening: naturalBalance(account, opening),
      debit,
      credit,
      closing: naturalBalance(account, closing),
    })),
  )
  return {
    tables: [
      {
        columns: [
          text('Account'),
          figure('Opening balance', 112),
          figure('Debit', 104),
          figure('Credit', 104),
          figure('Closing balance', 112),
        ],
        padding: 6,
        strong: true,
        groups: groups.map(({ title }) => ({
          title,
          rows: balances
            .filter((row) => row.title === title)
            .map(({ name, opening, debit, credit, closing }) =>
              line(
                name,
                amount(opening),
                amount(debit || null),
                amount(credit || null),
                amount(closing),
              ),
            ),
        })),
        total: ['Total', '', amount(totals.debit), amount(totals.credit), ''],
      },
    ],
    csv: [
      ['Group', 'Account', 'Opening balance', 'Debit', 'Credit', 'Closing balance'],
      ...balances.map((row) => [
        row.title,
        row.name,
        row.opening,
        row.debit,
        row.credit,
        row.closing,
      ]),
    ],
  }
}

function profitAndLossContent({ ledger, range, unit }: ExportSource): Content {
  const { income, expense, net } = profitAndLoss(ledger, range)
  // A year has no column for the year to date: it would be the same.
  const both = unit !== 'year'
  const names = [`This ${unit}`, ...(both ? [sinceText(range)] : [])]
  const amounts = (period: number | null, yearToDate: number) => [
    amount(period),
    ...(both ? [amount(yearToDate)] : []),
  ]
  const group = (title: string, name: string, { rows, total }: CategoryResults) => ({
    title,
    rows: rows.map(({ account, period, yearToDate }) =>
      line(accountName(account), ...amounts(period, yearToDate)),
    ),
    total: [name, ...amounts(total.period, total.yearToDate)],
  })
  const cells = (title: string, { rows }: CategoryResults) =>
    rows.map(({ account, period, yearToDate }) => [
      title,
      accountName(account),
      period ?? 0,
      ...(both ? [yearToDate] : []),
    ])
  return {
    tables: [
      {
        columns: [text('Category'), ...names.map((name) => figure(name, 140))],
        padding: 8,
        strong: true,
        groups: [
          group('Income', 'Total income', income),
          group('Expense', 'Total expenses', expense),
        ],
        total: ['Net profit', ...amounts(net.period, net.yearToDate)],
      },
    ],
    csv: [
      ['Group', 'Category', ...names],
      ...cells('Income', income),
      ...cells('Expense', expense),
    ],
  }
}

function balanceSheetContent({ ledger, range }: ExportSource): Content {
  const { assets, equity, netProfit, totals } = balanceSheet(ledger, range)
  const sides = [
    {
      title: 'Assets',
      rows: assets.map(({ account, balance }) => ({ name: accountName(account), balance })),
      total: totals.assets,
    },
    {
      title: 'Equity',
      rows: [
        ...equity.map(({ account, balance }) => ({ name: accountName(account), balance })),
        { name: netProfitName(range), balance: netProfit },
      ],
      total: totals.equity,
    },
  ]
  return {
    tables: sides.map(({ title, rows, total }, index) => ({
      columns: [text('Account'), figure('Balance', 160)],
      continued: index > 0,
      padding: 8,
      strong: true,
      groups: [{ title, rows: rows.map(({ name, balance }) => line(name, amount(balance))) }],
      total: [`Total ${title.toLowerCase()}`, amount(total)],
    })),
    csv: [
      ['Group', 'Account', 'Balance'],
      ...sides.flatMap(({ title, rows }) =>
        rows.map(({ name, balance }) => [title, name, balance]),
      ),
    ],
  }
}

function generalLedgerContent({ ledger, range }: ExportSource, accounts: Account[]): Content {
  const tables: ReportTable[] = []
  const csv: CsvCell[][] = [
    ['Account', 'Date', 'Description', 'Other account', 'Debit', 'Credit', 'Balance'],
  ]
  for (const account of accounts) {
    const { opening, debit, credit, closing, rows } = generalLedger(ledger, account.id, range)!
    const name = accountName(account)
    const before = naturalBalance(account, opening)
    const entries = rows.map(({ entry, amount: moved, balance }) => ({
      date: entry.date,
      title: entryTitle(ledger, entry),
      counter: counterAccounts(ledger, entry, account.id),
      debit: Math.max(moved, 0),
      credit: Math.max(-moved, 0),
      balance: naturalBalance(account, balance),
    }))
    tables.push({
      caption: { name, kind: accountKind(account) },
      columns: [
        text('Date', 52),
        text('Description'),
        text('Other account', 120),
        figure('Debit', 88),
        figure('Credit', 88),
        figure('Balance', 88),
      ],
      padding: 6,
      strong: true,
      groups: [
        {
          rows: [
            line('', 'Opening balance', '', '', '', amount(before)),
            ...entries.map((entry) =>
              line(
                formatDayMonth(entry.date),
                entry.title,
                entry.counter,
                amount(entry.debit || null),
                amount(entry.credit || null),
                amount(entry.balance),
              ),
            ),
          ],
        },
      ],
      total: [
        '',
        'Closing balance',
        '',
        amount(debit),
        amount(credit),
        amount(naturalBalance(account, closing)),
      ],
    })
    csv.push(
      [name, range.from, 'Opening balance', '', '', '', before],
      ...entries.map((entry) => [
        name,
        entry.date,
        entry.title,
        entry.counter,
        entry.debit,
        entry.credit,
        entry.balance,
      ]),
    )
  }
  return { tables, csv }
}

function journalContent({ ledger, range }: ExportSource): Content {
  const entries = ledger.entries
    .filter(({ date }) => date >= range.from && date <= range.to)
    .map((entry) => ({
      date: entry.date,
      title: entryTitle(ledger, entry),
      // The debit first, as an accountant writes it.
      lines: [...entry.lines]
        .sort((a, b) => b.amount - a.amount)
        .map(({ accountId, amount: moved }) => ({
          name: accountName(ledger.accounts.get(accountId)!),
          debit: Math.max(moved, 0),
          credit: Math.max(-moved, 0),
        })),
    }))
  const total = entries.flatMap(({ lines }) => lines).reduce((sum, { debit }) => sum + debit, 0)
  return {
    tables: [
      {
        columns: [
          text('Date', 52),
          text('Entry'),
          text('Account', 150),
          figure('Debit', 96),
          figure('Credit', 96),
        ],
        padding: 5,
        strong: false,
        groups: [
          {
            rows: entries.map(({ date, title, lines }) =>
              lines.map(({ name, debit, credit }, index) => ({
                cells: [
                  index ? '' : formatDayMonth(date),
                  index ? '' : title,
                  name,
                  debit ? amount(debit) : '',
                  credit ? amount(credit) : '',
                ],
                ...(credit && { indented: 2 }),
              })),
            ),
          },
        ],
        total: [
          '',
          'Total',
          `${formatDigits(entries.length)} ${entries.length === 1 ? 'entry' : 'entries'}`,
          amount(total),
          amount(total),
        ],
      },
    ],
    csv: [
      ['Date', 'Entry', 'Account', 'Debit', 'Credit'],
      ...entries.flatMap(({ date, title, lines }) =>
        lines.map(({ name, debit, credit }) => [date, title, name, debit, credit]),
      ),
    ],
  }
}

/** Whoever reads the file has another device, and no page to reload. */
const forFile = (note: string) =>
  note
    .replace(/on this device/g, 'on the device that made this file')
    .replace(' Reload the page to check again.', '')

/** What the screen says of the same figures. */
function notesOf(target: ExportTarget, source: ExportSource) {
  const { ledger, range, checks } = source
  const { report } = target
  const account = report === 'general-ledger' ? findAccount(ledger, target.accountId) : undefined
  const wallet = account?.type === 'asset' ? account : undefined

  // Balances carry everything before them, results the year's.
  const since = {
    'trial-balance': '',
    'balance-sheet': '',
    'profit-and-loss': yearStart(range),
    'general-ledger': range.from,
    journal: range.from,
  }[report]
  const left = ledger.unposted.filter(
    ({ walletId, date }) =>
      date >= since && date <= range.to && (!wallet || walletAccountId(walletId) === wallet.id),
  )

  const compares = report !== 'profit-and-loss' && report !== 'journal' && (!account || !!wallet)
  let difference: ReturnType<typeof mismatch> = null
  if (wallet) {
    const check = checks.find(({ walletId }) => walletAccountId(walletId) === wallet.id)
    if (check?.difference) {
      difference = {
        title: `${formatRupiah(Math.abs(check.difference))} difference`,
        text: differenceText(check, ledger.unposted),
      }
    }
  } else if (compares) {
    difference = mismatch(checks, ledger)
  }
  // The difference already says it of the wallets that it is about.
  const differs = new Set(
    checks.filter((check) => difference && check.difference).map(({ walletId }) => walletId),
  )
  const missing = left.filter(({ walletId }: UnpostedTransaction) => !differs.has(walletId))
  // Not only those that did not open: a screen says elsewhere that what it shows may be behind.
  const checked = new Set(checks.map(({ walletId }) => walletAccountId(walletId)))
  const unchecked = [...(compares ? ledger.accounts.values() : [])]
    .filter(({ id, type }) => type === 'asset' && !checked.has(id) && (!wallet || id === wallet.id))
    .map(accountName)

  const notes = [
    ...(difference ? [difference] : []),
    { title: '', text: unpostedText(missing) },
    { title: '', text: uncheckedText(unchecked) },
  ]
  const many = (count: number, one: string) =>
    `${formatDigits(count)} ${one}${count > 1 ? 's' : ''}`
  return {
    notes: notes
      .filter((note) => note.text)
      .map((note) => ({ title: note.title, text: forFile(note.text) })),
    summary: [
      difference ? `${difference.title}.` : '',
      left.length ? `${many(left.length, 'transaction')} not counted.` : '',
      unchecked.length ? `${many(unchecked.length, 'wallet')} not checked.` : '',
    ]
      .filter(Boolean)
      .join(' '),
  }
}

/** `2024-12`, `2024`, or for other periods both of their ends. */
function periodName({ from, to }: DateRange) {
  const [year, month] = from.split('-').map(Number)
  if (from === `${year}-01-01` && to === `${year}-12-31`) return String(year)
  const wholeMonth = from.endsWith('-01') && to === toIso(new Date(year!, month!, 0))
  return wholeMonth ? from.slice(0, 7) : `${from}-to-${to}`
}

/** What a file system takes of a name, in any script. */
const forFileName = (name: string) =>
  name
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)

export function reportFile(target: ExportTarget, source: ExportSource): ReportFile {
  const { ledger, range, familyName } = source
  const { report } = target
  const accounts = () => {
    const one = report === 'general-ledger' && findAccount(ledger, target.accountId)
    if (one) return [one]
    return accountGroups(ledger, range).flatMap(({ rows }) => rows.map(({ account }) => account))
  }
  const contents: Record<ExportTarget['report'], () => Content> = {
    'trial-balance': () => trialBalanceContent(source),
    'profit-and-loss': () => profitAndLossContent(source),
    'balance-sheet': () => balanceSheetContent(source),
    'general-ledger': () => generalLedgerContent(source, accounts()),
    journal: () => journalContent(source),
  }
  const { tables, csv } = contents[report]()
  const { notes, summary } = notesOf(target, source)
  const single = report === 'general-ledger' && target.accountId ? tables[0]?.caption?.name : ''
  return {
    report,
    title: TITLES[report],
    name: [
      'Orata',
      ledger.book === 'family' ? 'Family' : '',
      TITLES[report].replace(/ /g, '-'),
      forFileName(single ?? ''),
      periodName(range),
    ]
      .filter(Boolean)
      .join('-'),
    period: report === 'balance-sheet' ? `On ${fullDate(range.to)}` : rangeText(range),
    book: ledger.book === 'family' ? (familyName ?? 'Family') : 'Personal',
    notes,
    summary,
    tables,
    csv: [...csv, ...notes.map(({ title, text }) => [title ? `${title}. ${text}` : text])],
  }
}
