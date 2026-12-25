import type { CategoryKey, CategoryType } from '@/core/model'
import type { IsoDate } from '@/core/common/date'
import {
  counted,
  uncountedText,
  type TransactionEntry,
} from '@/features/transaction/presentation/transactionEntry'
import {
  comparedPeriod,
  contains,
  periodName,
  trendLabel,
  trendPeriods,
  type DateRange,
  type Period,
} from './reportPeriod'

export type ReportGroup = 'category' | 'wallet' | 'member'

export interface Totals {
  income: number
  expense: number
  net: number
}

export interface Change {
  text: string
  /** Whether it is good news: spending less is, and so is earning more. */
  trend: 'good' | 'bad' | 'flat'
}

/** What was spent on, or came in from, one category, wallet or member. */
export interface ReportRow {
  /** The category's name, or the id of the wallet or the member. */
  key: string
  amount: number
  /** Its share of the total, 0–100, not rounded. */
  percent: number
  /** What it was in the period compared with. */
  before: number
  /** For a category. */
  category: CategoryKey
  iconUrl: string | null
}

export interface TrendPoint extends Totals {
  label: string
}

export interface Report {
  range: DateRange
  totals: Totals
  /** The share of the income that was not spent, below 0 when more went out. Null without income. */
  savingsRate: number | null
  /**
   * What it is compared with, by name. `totals` is null when nothing that opens was recorded then;
   * `uncounted` is as below.
   */
  before: { name: string; range: DateRange; totals: Totals | null; uncounted: string }
  /** Whether both periods have amounts that are complete, so that a change between them is one. */
  comparable: boolean
  /** The largest first. */
  rows: Record<CategoryType, Record<ReportGroup, ReportRow[]>>
  biggest: TransactionEntry[]
  /** All the labels of the chart; `points` stop where a year has not got further. */
  trend: { labels: string[]; points: TrendPoint[]; uncounted: string }
  /** Says how many transactions the amounts leave out; empty when they have them all. */
  uncounted: string
}

const BIGGEST = 5
const GROUPS: ReportGroup[] = ['category', 'wallet', 'member']

function totalsOf(entries: TransactionEntry[]): Totals {
  let income = 0
  let expense = 0
  for (const { amount } of entries) {
    if (amount >= 0) income += amount
    else expense -= amount
  }
  return { income, expense, net: income - expense }
}

const keyOf: Record<ReportGroup, (entry: TransactionEntry) => string> = {
  category: (entry) => entry.categoryName,
  wallet: (entry) => entry.walletId,
  member: (entry) => entry.recordedBy,
}

function sumBy(entries: TransactionEntry[], key: (entry: TransactionEntry) => string) {
  const sums = new Map<string, number>()
  for (const entry of entries) {
    sums.set(key(entry), (sums.get(key(entry)) ?? 0) + Math.abs(entry.amount))
  }
  return sums
}

function rowsOf(
  group: ReportGroup,
  now: TransactionEntry[],
  before: TransactionEntry[],
): ReportRow[] {
  const key = keyOf[group]
  const earlier = sumBy(before, key)
  const total = now.reduce((sum, entry) => sum + Math.abs(entry.amount), 0)
  const first = new Map([...now].reverse().map((entry) => [key(entry), entry]))
  return [...sumBy(now, key)]
    .map(([name, amount]) => ({
      key: name,
      amount,
      percent: total ? (amount / total) * 100 : 0,
      before: earlier.get(name) ?? 0,
      category: first.get(name)!.category,
      iconUrl: first.get(name)!.iconUrl,
    }))
    .sort((a, b) => b.amount - a.amount)
}

/** The days whose transactions a report needs: its own, and those of its chart and comparison. */
export function reportSpan(period: Period, range: DateRange, startDay = 1): DateRange {
  const compared = comparedPeriod(period, range, range.to, startDay)
  const [first] = trendPeriods(period, range, startDay)
  return { from: compared.from < first!.from ? compared.from : first!.from, to: range.to }
}

/**
 * Adds up a period. `recorded` may hold more than that; transfers are left out, and those that do not
 * open are only counted.
 */
export function buildReport(
  recorded: TransactionEntry[],
  period: Period,
  range: DateRange,
  today: IsoDate,
  startDay = 1,
): Report {
  const entries = counted(recorded)
  const within = (days: DateRange) => entries.filter((entry) => contains(days, entry.date))
  const uncounted = uncountedText(within(range))
  const opened = entries.filter((entry) => !entry.unreadable)
  const openedIn = (days: DateRange) => opened.filter((entry) => contains(days, entry.date))
  const now = openedIn(range)

  // What is dated ahead counts too, so the period has got as far as its last entry.
  const until = now.reduce((last, { date }) => (date > last ? date : last), today)
  const compared = comparedPeriod(period, range, until, startDay)
  const before = openedIn(compared)
  const uncountedBefore = uncountedText(within(compared))

  const totals = totalsOf(now)
  const ofType = (list: TransactionEntry[], type: CategoryType) =>
    list.filter((entry) => entry.type === type)
  const rowsFor = (type: CategoryType) =>
    Object.fromEntries(
      GROUPS.map((group) => [group, rowsOf(group, ofType(now, type), ofType(before, type))]),
    ) as Record<ReportGroup, ReportRow[]>

  const points = trendPeriods(period, range, startDay).map((days) => ({
    days,
    label: trendLabel(period, days, today, startDay),
  }))
  return {
    range,
    totals,
    savingsRate: totals.income ? (totals.net / totals.income) * 100 : null,
    before: {
      name: periodName(period, compared, startDay, today),
      range: compared,
      totals: before.length ? totalsOf(before) : null,
      uncounted: uncountedBefore,
    },
    comparable: before.length > 0 && !uncounted && !uncountedBefore,
    rows: { expense: rowsFor('expense'), income: rowsFor('income') },
    biggest: ofType(now, 'expense')
      .sort((a, b) => a.amount - b.amount)
      .slice(0, BIGGEST),
    trend: {
      labels: points.map(({ label }) => label),
      points: points
        .filter(({ days }) => days.from <= until)
        .map(({ days, label }) => ({ label, ...totalsOf(openedIn(days)) })),
      uncounted: uncountedText(points.flatMap(({ days }) => within(days))),
    },
    uncounted,
  }
}

/** `▼ 8%`, `= same` or `new`. Null when there was nothing then and there is nothing now. */
export function changeOf(type: CategoryType, now: number, before: number): Change | null {
  if (!before) return now ? { text: 'new', trend: type === 'income' ? 'good' : 'flat' } : null
  const percent = Math.round((now / before - 1) * 100)
  if (!percent) return { text: '= same', trend: 'flat' }
  return {
    text: `${percent > 0 ? '▲' : '▼'} ${Math.abs(percent)}%`,
    trend: percent > 0 === (type === 'income') ? 'good' : 'bad',
  }
}

/** The expense category that grew by the most money, of those with spending in both periods. */
export function largestRise(rows: ReportRow[]): ReportRow | null {
  const risen = rows.filter(
    (row) => row.before && Math.round((row.amount / row.before - 1) * 100) > 0,
  )
  return risen.sort((a, b) => b.amount - b.before - (a.amount - a.before))[0] ?? null
}

/** The top of a chart whose axis is divided in three: a round number not below any value. */
export function chartMax(values: number[]): number {
  const step = Math.max(...values, 3) / 3
  const unit = 10 ** Math.floor(Math.log10(step))
  const factor = [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].find((candidate) => candidate * unit >= step)!
  return factor * unit * 3
}
