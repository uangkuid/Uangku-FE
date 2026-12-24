import { dateParts, formatDayMonth, type IsoDate } from '@/core/common/date'
import {
  uncountedText,
  type TransactionEntry,
} from '@/features/transaction/presentation/transactionEntry'

/** What a month did to a wallet, with the data of its `CumulativeChart`. */
export interface WalletMonth {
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

/**
 * Adds up a wallet's `entries` in the month `today` is in, day by day from the 1st to today, or to the
 * last one dated later in the month: those count too, as on the other screens.
 */
export function walletMonth(entries: TransactionEntry[], today: IsoDate): WalletMonth {
  const month = today.slice(0, 7)
  const inMonth = entries.filter((entry) => entry.date.startsWith(month))
  const now = dateParts(today).day
  const last = Math.max(now, ...inMonth.map((entry) => dateParts(entry.date).day))
  const dates = Array.from(
    { length: last },
    (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`,
  )

  let income = 0
  let spending = 0
  const totals = dates.map((date) => {
    for (const entry of inMonth) {
      if (entry.date !== date) continue
      if (entry.amount > 0) income += entry.amount
      else spending -= entry.amount
    }
    return { income, spending }
  })
  return {
    income,
    spending,
    uncounted: uncountedText(inMonth),
    chart: {
      days: dates.map(formatDayMonth),
      income: totals.map((total) => total.income),
      spending: totals.map((total) => total.spending),
      ...axis(Math.max(income, spending)),
      initialDay: now - 1,
    },
  }
}
