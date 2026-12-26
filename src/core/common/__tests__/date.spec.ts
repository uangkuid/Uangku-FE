import { describe, expect, it } from 'vitest'
import { monthPeriod, periodMonth, shiftMonthPeriod, formatSavedAt } from '../date'

describe('monthPeriod', () => {
  it.each([
    ['2025-01-05', 1, '2025-01-01', '2025-01-31'],
    ['2025-01-24', 25, '2024-12-25', '2025-01-24'],
    ['2025-01-25', 25, '2025-01-25', '2025-02-24'],
    // A month too short for the day starts on its last.
    ['2025-02-27', 31, '2025-01-31', '2025-02-27'],
    ['2025-02-28', 31, '2025-02-28', '2025-03-30'],
  ])('puts %s, counted from day %d, between %s and %s', (date, startDay, from, to) => {
    expect(monthPeriod(date, startDay)).toEqual({ from, to })
  })

  it('moves a whole month at a time, keeping the day', () => {
    const january = monthPeriod('2025-01-31', 31)

    expect(shiftMonthPeriod(january, 1, 31)).toEqual({ from: '2025-02-28', to: '2025-03-30' })
    expect(shiftMonthPeriod(january, 2, 31)).toEqual({ from: '2025-03-31', to: '2025-04-29' })
    expect(shiftMonthPeriod(january, -1, 31)).toEqual({ from: '2024-12-31', to: '2025-01-30' })
  })

  it('names the current month after today, and the others month by month', () => {
    const range = monthPeriod('2025-01-05', 25)

    expect(periodMonth(range, '2025-01-05', 25)).toEqual({ year: 2025, month: 0 })
    expect(periodMonth(range, '2024-12-26', 25)).toEqual({ year: 2024, month: 11 })
    expect(periodMonth(shiftMonthPeriod(range, -1, 25), '2025-01-05', 25)).toEqual({
      year: 2024,
      month: 11,
    })
  })

  it('never names two periods alike, short months included', () => {
    const today = '2025-03-28'
    const current = monthPeriod(today, 31)
    const months = [-2, -1, 0, 1].map(
      (count) => periodMonth(shiftMonthPeriod(current, count, 31), today, 31).month,
    )

    expect(months).toEqual([0, 1, 2, 3])
  })
})

describe('formatSavedAt', () => {
  it('names the time, and the day unless it is today', () => {
    const at = new Date(2026, 11, 24, 9, 5).getTime()
    expect(formatSavedAt(at, '2026-12-24')).toBe('today at 09:05')
    expect(formatSavedAt(at, '2026-12-26')).toBe('on 24 Dec 2026 at 09:05')
  })
})
