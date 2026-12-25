import { addDays, formatDayMonth, type DateRange, type IsoDate } from '@/core/common/date'
import {
  counted,
  uncountedText,
  type TransactionEntry,
} from '@/features/transaction/presentation/transactionEntry'

/** What some days did to a wallet, or several, with the data of its `CumulativeChart`. */
export interface WalletDays {
  income: number
  spending: number
  /** Says how many transactions the amounts leave out; empty when they have them all. */
  uncounted: string
  chart: {
    days: string[]
    income: number[]
    spending: number[]
    max: number
    ticks: string[]
    initialDay: number
  }
}

const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 })
const INTERVALS = 4
/** The top of an axis with little or nothing on it. */
const LOWEST_TOP = 10_000

/** An axis from 0 in round steps, the highest first, with room for `peak`. */
function axis(peak: number) {
  const least = Math.max(peak, LOWEST_TOP) / INTERVALS
  const unit = 10 ** Math.floor(Math.log10(least))
  const step = [1, 2, 2.5, 5, 10].map((times) => times * unit).find((size) => size >= least)!
  const ticks = Array.from({ length: INTERVALS + 1 }, (_, index) =>
    compact.format(step * (INTERVALS - index)),
  )
  return { max: step * INTERVALS, ticks }
}

/** Adds up `entries` day by day over `dates`, with the one at `initialDay` selected in the chart. */
function addUp(entries: TransactionEntry[], dates: IsoDate[], initialDay: number): WalletDays {
  let income = 0
  let spending = 0
  const totals = dates.map((date) => {
    for (const entry of entries) {
      if (entry.date !== date) continue
      if (entry.amount > 0) income += entry.amount
      else spending -= entry.amount
    }
    return { income, spending }
  })
  return {
    income,
    spending,
    uncounted: uncountedText(entries.filter((entry) => dates.includes(entry.date))),
    chart: {
      days: dates.map(formatDayMonth),
      income: totals.map((total) => total.income),
      spending: totals.map((total) => total.spending),
      ...axis(Math.max(income, spending)),
      initialDay,
    },
  }
}

/**
 * Adds up a wallet's `entries` in a month, day by day from its first to today, or to the last one
 * dated later in it: those count too, as on the other screens.
 */
export function walletMonth(
  entries: TransactionEntry[],
  { from, to }: DateRange,
  today: IsoDate,
): WalletDays {
  const inMonth = counted(entries).filter((entry) => entry.date >= from && entry.date <= to)
  const last = inMonth.reduce((latest, { date }) => (date > latest ? date : latest), today)
  const dates: IsoDate[] = []
  for (let date = from; date <= last; date = addDays(date, 1)) dates.push(date)
  return addUp(inMonth, dates, dates.indexOf(today))
}

/** Adds up `entries` over the last `count` days, up to and including today. */
export function lastDays(entries: TransactionEntry[], today: IsoDate, count: number): WalletDays {
  const dates = Array.from({ length: count }, (_, index) => addDays(today, index - count + 1))
  return addUp(counted(entries), dates, count - 1)
}
