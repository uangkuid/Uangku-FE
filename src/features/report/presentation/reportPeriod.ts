import {
  addDays,
  dateParts,
  formatDayMonth,
  FULL_MONTH_NAMES,
  MONTH_NAMES,
  monthPeriod,
  periodMonth,
  monthWeeks,
  shiftMonthPeriod,
  toIso,
  withMonth,
  type DateRange,
  type IsoDate,
} from '@/core/common/date'

export type Period = 'weekly' | 'monthly' | 'yearly'

export type { DateRange }

/** The first day of the month `months` away from the date's. */
function monthStart(date: IsoDate, months = 0) {
  const { year, month } = dateParts(date)
  return toIso(new Date(year, month + months, 1))
}

/**
 * The week (from Monday), month or year that a day is in. A month starts on `startDay`, here and in
 * the functions below.
 */
export function periodOf(period: Period, date: IsoDate, startDay = 1): DateRange {
  const { year, month } = dateParts(date)
  if (period === 'weekly') {
    const week = monthWeeks(year, month).find((days) => days.some((day) => day.date === date))!
    return { from: week[0]!.date, to: week[6]!.date }
  }
  if (period === 'monthly') {
    return monthPeriod(date, startDay)
  }
  return { from: `${year}-01-01`, to: `${year}-12-31` }
}

/** The same period, `count` of them later, or earlier when it is negative. */
export function shiftPeriod(
  period: Period,
  range: DateRange,
  count: number,
  startDay = 1,
): DateRange {
  const { from } = range
  if (period === 'weekly') return periodOf(period, addDays(from, count * 7))
  if (period === 'monthly') return shiftMonthPeriod(range, count, startDay)
  return periodOf(period, monthStart(from, count * 12))
}

export function contains({ from, to }: DateRange, date: IsoDate) {
  return date >= from && date <= to
}

/**
 * What to compare a period with: the one before it. While the period is not over, that is only as
 * much of it as has passed here by `until`: three days of a month say nothing next to a whole one.
 */
export function comparedPeriod(
  period: Period,
  range: DateRange,
  until: IsoDate,
  startDay = 1,
): DateRange {
  const before = shiftPeriod(period, range, -1, startDay)
  if (until >= range.to) return before
  if (period === 'weekly') return { from: before.from, to: addDays(until, -7) }
  // The same day a month, or a year, before.
  const { year, month } = dateParts(until)
  const to =
    period === 'yearly'
      ? withMonth(until, dateParts(before.from).year, month)
      : withMonth(until, year, month - 1)
  // A short month can put that day outside the period it should be in.
  return { from: before.from, to: to > before.to ? before.to : to < before.from ? before.from : to }
}

/** `1–24 Nov`, `29 Nov – 5 Dec` or, for one day, `1 Nov`. */
export function formatRange({ from, to }: DateRange) {
  if (from === to) return formatDayMonth(from)
  if (from.slice(0, 7) !== to.slice(0, 7)) return `${formatDayMonth(from)} – ${formatDayMonth(to)}`
  return `${dateParts(from).day}–${formatDayMonth(to)}`
}

/**
 * `21–27 Dec 2026`, `December 2026` or `2026`. A month goes by the name `periodMonth` gives it, here
 * and in the functions below; without `today`, by the month it starts in.
 */
export function periodTitle(period: Period, { from, to }: DateRange, today = from, startDay = 1) {
  const { year } = dateParts(from)
  if (period === 'yearly') return String(year)
  if (period === 'monthly') {
    const named = periodMonth({ from, to }, today, startDay)
    return `${FULL_MONTH_NAMES[named.month]} ${named.year}`
  }
  return `${formatRange({ from, to })} ${dateParts(to).year}`
}

/** A short name for a period, or for the part of one that `range` is: `Nov`, `1–24 Nov`, `2025`. */
export function periodName(period: Period, range: DateRange, startDay = 1, today = range.from) {
  const whole = periodOf(period, range.from, startDay)
  const { year } = dateParts(range.from)
  if (period === 'weekly') return formatRange(range)
  if (period === 'monthly') {
    // A part of a month is named by its days.
    if (range.to !== whole.to) return formatRange(range)
    return MONTH_NAMES[periodMonth(whole, today, startDay).month]!
  }
  return range.to === whole.to ? String(year) : `${formatRange(range)} ${year}`
}

const TREND_PERIODS = 6

/** The points of the trend chart: this week or month and the five before it, or the year's months. */
export function trendPeriods(period: Period, range: DateRange, startDay = 1): DateRange[] {
  if (period === 'yearly') {
    return Array.from({ length: 12 }, (_, month) =>
      periodOf('monthly', monthStart(range.from, month)),
    )
  }
  return Array.from({ length: TREND_PERIODS }, (_, index) =>
    shiftPeriod(period, range, index + 1 - TREND_PERIODS, startDay),
  )
}

/** The name of a point under the chart: a week goes by its Monday. */
export function trendLabel(period: Period, range: DateRange, today = range.from, startDay = 1) {
  if (period === 'weekly') return formatDayMonth(range.from)
  // A year's points are calendar months.
  const named = period === 'yearly' ? dateParts(range.from) : periodMonth(range, today, startDay)
  return MONTH_NAMES[named.month]!
}
