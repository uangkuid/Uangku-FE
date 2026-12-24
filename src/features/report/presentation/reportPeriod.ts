import {
  addDays,
  dateParts,
  formatDayMonth,
  FULL_MONTH_NAMES,
  MONTH_NAMES,
  monthWeeks,
  toIso,
  withMonth,
  type IsoDate,
} from '@/core/common/date'

export type Period = 'weekly' | 'monthly' | 'yearly'

export interface DateRange {
  from: IsoDate
  to: IsoDate
}

/** The first day of the month `months` away from the date's. */
function monthStart(date: IsoDate, months = 0) {
  const { year, month } = dateParts(date)
  return toIso(new Date(year, month + months, 1))
}

/** The week (from Monday), month or year that a day is in. */
export function periodOf(period: Period, date: IsoDate): DateRange {
  const { year, month } = dateParts(date)
  if (period === 'weekly') {
    const week = monthWeeks(year, month).find((days) => days.some((day) => day.date === date))!
    return { from: week[0]!.date, to: week[6]!.date }
  }
  if (period === 'monthly') {
    return { from: monthStart(date), to: addDays(monthStart(date, 1), -1) }
  }
  return { from: `${year}-01-01`, to: `${year}-12-31` }
}

/** The same period, `count` of them later, or earlier when it is negative. */
export function shiftPeriod(period: Period, { from }: DateRange, count: number): DateRange {
  if (period === 'weekly') return periodOf(period, addDays(from, count * 7))
  return periodOf(period, monthStart(from, count * (period === 'yearly' ? 12 : 1)))
}

export function contains({ from, to }: DateRange, date: IsoDate) {
  return date >= from && date <= to
}

/**
 * What to compare a period with: the one before it. While the period is not over, that is only as
 * much of it as has passed here by `until`: three days of a month say nothing next to a whole one.
 */
export function comparedPeriod(period: Period, range: DateRange, until: IsoDate): DateRange {
  const before = shiftPeriod(period, range, -1)
  if (until >= range.to) return before
  if (period === 'weekly') return { from: before.from, to: addDays(until, -7) }
  const { year, month } = dateParts(before.from)
  const to = withMonth(until, year, period === 'yearly' ? dateParts(until).month : month)
  return { from: before.from, to }
}

/** `1–24 Nov`, `29 Nov – 5 Dec` or, for one day, `1 Nov`. */
export function formatRange({ from, to }: DateRange) {
  if (from === to) return formatDayMonth(from)
  if (from.slice(0, 7) !== to.slice(0, 7)) return `${formatDayMonth(from)} – ${formatDayMonth(to)}`
  return `${dateParts(from).day}–${formatDayMonth(to)}`
}

/** `21–27 Dec 2026`, `December 2026` or `2026`. */
export function periodTitle(period: Period, { from, to }: DateRange) {
  const { year, month } = dateParts(from)
  if (period === 'yearly') return String(year)
  if (period === 'monthly') return `${FULL_MONTH_NAMES[month]} ${year}`
  return `${formatRange({ from, to })} ${dateParts(to).year}`
}

/** A short name for a period, or for the part of one that `range` is: `Nov`, `1–24 Nov`, `2025`. */
export function periodName(period: Period, range: DateRange) {
  const whole = periodOf(period, range.from)
  const { year, month } = dateParts(range.from)
  if (period === 'weekly') return formatRange(range)
  if (period === 'monthly') return range.to === whole.to ? MONTH_NAMES[month]! : formatRange(range)
  return range.to === whole.to ? String(year) : `${formatRange(range)} ${year}`
}

const TREND_PERIODS = 6

/** The points of the trend chart: this week or month and the five before it, or the year's months. */
export function trendPeriods(period: Period, range: DateRange): DateRange[] {
  if (period === 'yearly') {
    return Array.from({ length: 12 }, (_, month) =>
      periodOf('monthly', monthStart(range.from, month)),
    )
  }
  return Array.from({ length: TREND_PERIODS }, (_, index) =>
    shiftPeriod(period, range, index + 1 - TREND_PERIODS),
  )
}

/** The name of a point under the chart: a week goes by its Monday. */
export function trendLabel(period: Period, { from }: DateRange) {
  return period === 'weekly' ? formatDayMonth(from) : MONTH_NAMES[dateParts(from).month]!
}
