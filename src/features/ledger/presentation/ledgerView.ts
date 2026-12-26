import { dateParts, formatDayMonth, type DateRange, type IsoDate } from '@/core/common/date'
import { formatRupiah, formatSignedRupiah } from '@/core/common/rupiah'
import { trialBalance, type AccountActivity, type Reconciliation } from '../domain/balances'
import type { Book, Ledger } from '../domain/buildLedger'
import {
  isTemporary,
  naturalBalance,
  RETAINED_EARNINGS,
  type Account,
  type AccountType,
} from '../domain/model/Account'
import type { JournalEntry } from '../domain/model/JournalEntry'

/* What the ledger's screens say about it, in the words of someone who is no accountant. */

export interface AccountRow {
  account: Account
  name: string
  /** A balance, or for income and expenses what the period added up to. */
  amount: number
}

export interface AccountGroup {
  type: AccountType
  title: string
  /** Whether the amounts are the period's rather than balances. */
  ofPeriod: boolean
  rows: AccountRow[]
}

const GROUPS: { type: AccountType; title: string }[] = [
  { type: 'asset', title: 'Wallets' },
  { type: 'income', title: 'Income' },
  { type: 'expense', title: 'Expense' },
  { type: 'equity', title: 'Equity' },
]

/** An amount as `formatRupiah` writes it, with a true minus sign when it is negative. */
export function balanceText(amount: number) {
  return amount < 0 ? formatSignedRupiah(amount) : formatRupiah(amount)
}

export function accountName({ name }: Account) {
  return name ?? 'Unknown wallet'
}

/**
 * What a book without a wallet says, which has no accounts at all. Joining a family gives access to
 * none of its own.
 */
export function noWallets(book: Book) {
  return book === 'family'
    ? { title: 'No family wallet yet', description: 'One shows here once its admin adds you.' }
    : { title: 'No wallets yet', description: 'Add a wallet and it shows up here.' }
}

/** An account of the ledger, or the one it works out instead of posting to it. */
export function findAccount(ledger: Ledger, id: string | undefined): Account | undefined {
  if (id === RETAINED_EARNINGS.id) return RETAINED_EARNINGS
  return id === undefined ? undefined : ledger.accounts.get(id)
}

/**
 * The accounts to choose from: every wallet, the categories that something was recorded in during the
 * period, the largest first, and the equity accounts that have a balance.
 */
export function accountGroups(ledger: Ledger, range: DateRange): AccountGroup[] {
  const active = trialBalance(ledger, range).rows
  const known = new Set(active.map(({ account }) => account.id))
  const idle = [...ledger.accounts.values()]
    .filter(({ id, type }) => type === 'asset' && !known.has(id))
    .map((account) => ({ account, opening: 0, debit: 0, credit: 0, closing: 0 }))
  // The wallets keep the order they have everywhere else.
  const order = [...ledger.accounts.keys()]
  const all = [...active, ...idle]
  return GROUPS.map(({ type, title }) => {
    const ofPeriod = type === 'income' || type === 'expense'
    const rows = all
      .filter(({ account }) => account.type === type)
      .filter(({ debit, credit }) => !ofPeriod || debit || credit)
      .map(({ account, debit, credit, closing }) => ({
        account,
        name: accountName(account),
        amount: naturalBalance(account, ofPeriod ? debit - credit : closing),
      }))
    if (ofPeriod) rows.sort((a, b) => b.amount - a.amount)
    if (type === 'asset') {
      rows.sort((a, b) => order.indexOf(a.account.id) - order.indexOf(b.account.id))
    }
    return { type, title, ofPeriod, rows }
  }).filter(({ rows }) => rows.length)
}

/** `1 Dec 2024` */
export const fullDate = (date: IsoDate) => `${formatDayMonth(date)} ${dateParts(date).year}`

/** `1 to 31 Dec 2024`, `25 Nov to 24 Dec 2024` or `30 Dec 2024 to 5 Jan 2025`. */
export function rangeText({ from, to }: DateRange) {
  if (from.slice(0, 4) !== to.slice(0, 4)) return `${fullDate(from)} to ${fullDate(to)}`
  const start = from.slice(0, 7) === to.slice(0, 7) ? dateParts(from).day : formatDayMonth(from)
  return `${start} to ${fullDate(to)}`
}

export function accountKind({ type }: Account) {
  const kinds: Record<AccountType, string> = {
    asset: 'Wallet',
    liability: 'Liability',
    equity: 'Equity',
    income: 'Income category',
    expense: 'Expense category',
  }
  return kinds[type]
}

export interface Figure {
  label: string
  amount: number
  /** Its side of the ledger, or the day it is of. */
  note: string
  /** The one that matters most. */
  main?: boolean
}

/** The four figures over an account's entries. `unit` is "month", say. */
export function accountFigures(
  { account, opening, debit, credit, closing }: AccountActivity,
  { from, to }: DateRange,
  unit: string,
): Figure[] {
  const before = naturalBalance(account, opening)
  const after = naturalBalance(account, closing)
  if (isTemporary(account)) {
    const spent = account.type === 'expense'
    const added = spent
      ? { label: 'Spent', amount: debit, note: 'Debit', main: true }
      : { label: 'Earned', amount: credit, note: 'Credit', main: true }
    const undone = spent
      ? { label: 'Returned', amount: credit, note: 'Credit' }
      : { label: 'Returned', amount: debit, note: 'Debit' }
    return [
      { label: `Before this ${unit}`, amount: before, note: `From 1 Jan ${dateParts(from).year}` },
      added,
      undone,
      { label: 'Year to date', amount: after, note: `On ${fullDate(to)}` },
    ]
  }
  const wallet = account.type === 'asset'
  return [
    { label: 'Opening balance', amount: before, note: `On ${fullDate(from)}` },
    { label: wallet ? 'Money in' : 'Decrease', amount: debit, note: 'Debit' },
    { label: wallet ? 'Money out' : 'Increase', amount: credit, note: 'Credit' },
    { label: 'Closing balance', amount: after, note: `On ${fullDate(to)}`, main: true },
  ]
}

/** Income, Expense, Transfer or Opening. */
export function entryKind(ledger: Ledger, { source, lines }: JournalEntry) {
  if (source === 'opening') return 'Opening'
  if (source === 'transfer') return 'Transfer'
  const income = lines.some(({ accountId }) => ledger.accounts.get(accountId)?.type === 'income')
  return income ? 'Income' : 'Expense'
}

/** The notes, or without any what the entry is about. */
export function entryTitle(ledger: Ledger, entry: JournalEntry) {
  if (entry.notes) return entry.notes
  if (entry.source === 'opening') return 'Opening balance'
  if (entry.source === 'transfer') return 'Transfer'
  const accounts = entry.lines.map(({ accountId }) => ledger.accounts.get(accountId)!)
  return accountName(accounts.find(isTemporary) ?? accounts[0]!)
}

/** The accounts at the other end of an entry. */
export function counterAccounts(ledger: Ledger, entry: JournalEntry, accountId: string) {
  return entry.lines
    .filter((line) => line.accountId !== accountId)
    .map((line) => accountName(ledger.accounts.get(line.accountId)!))
    .join(', ')
}

/** Why some transactions are in none of the entries. */
export function unpostedText(unposted: Ledger['unposted']) {
  const count = unposted.length
  if (!count) return ''
  const many = count > 1
  const counted = many ? "they aren't counted here" : "it isn't counted here"
  const what = `${count} ${many ? 'transactions' : 'transaction'}`
  return unposted.every(({ reason }) => reason === 'unverified')
    ? `${what} ${many ? 'were' : 'was'} written by someone you haven't verified, so ${counted}.`
    : `${what} couldn't be opened on this device, so ${counted}.`
}

/** What a wallet's balance and its entries differ by, and what is known of the cause. */
export function differenceText(check: Reconciliation, unposted: Ledger['unposted']) {
  const causes = [
    unpostedText(unposted.filter(({ walletId }) => walletId === check.walletId)),
    check.openingMissing ? "Its starting balance couldn't be opened on this device." : '',
  ].filter(Boolean)
  return [
    `The wallet shows ${balanceText(check.stored!)}, but this ledger ends at ${balanceText(check.posted)}.`,
    ...(causes.length
      ? causes
      : ['Something may be missing here. Reload the page to check again.']),
  ].join(' ')
}
