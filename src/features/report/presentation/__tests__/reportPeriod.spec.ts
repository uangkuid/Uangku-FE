import { describe, expect, it } from 'vitest'
import {
  comparedPeriod,
  periodName,
  periodOf,
  periodTitle,
  shiftPeriod,
  trendPeriods,
  trendLabel,
} from '../reportPeriod'

describe('periodOf', () => {
  it('finds the week from Monday, the month and the year of a day', () => {
    expect(periodOf('weekly', '2027-01-01')).toEqual({ from: '2026-12-28', to: '2027-01-03' })
    expect(periodOf('monthly', '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(periodOf('yearly', '2026-12-24')).toEqual({ from: '2026-01-01', to: '2026-12-31' })
  })
})

describe('shiftPeriod', () => {
  it.each([
    ['weekly', '2027-01-01', -1, '2026-12-21', '2026-12-27'],
    ['monthly', '2027-01-31', -1, '2026-12-01', '2026-12-31'],
    ['monthly', '2026-12-31', 1, '2027-01-01', '2027-01-31'],
    ['yearly', '2026-12-24', -1, '2025-01-01', '2025-12-31'],
  ] as const)('moves a %s period of %s by %i', (period, date, count, from, to) => {
    expect(shiftPeriod(period, periodOf(period, date), count)).toEqual({ from, to })
  })
})

describe('comparedPeriod', () => {
  const compare = (period: 'weekly' | 'monthly' | 'yearly', date: string, until = date) =>
    comparedPeriod(period, periodOf(period, date), until)

  it('takes only as much of the period before as this one has passed', () => {
    expect(compare('weekly', '2026-12-24')).toEqual({ from: '2026-12-14', to: '2026-12-17' })
    expect(compare('monthly', '2026-12-24')).toEqual({ from: '2026-11-01', to: '2026-11-24' })
    expect(compare('yearly', '2026-12-24')).toEqual({ from: '2025-01-01', to: '2025-12-24' })
  })

  it('stops at the end of a month that is shorter', () => {
    expect(compare('monthly', '2026-03-30')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(compare('yearly', '2028-02-29')).toEqual({ from: '2027-01-01', to: '2027-02-28' })
  })

  it('takes all of it once this one is over', () => {
    const november = { from: '2026-11-01', to: '2026-11-30' }
    expect(compare('monthly', '2026-12-05', '2027-02-01')).toEqual(november)
    expect(compare('monthly', '2026-12-31')).toEqual(november)
  })
})

describe('names', () => {
  it('titles a period', () => {
    expect(periodTitle('weekly', periodOf('weekly', '2026-12-24'))).toBe('21–27 Dec 2026')
    expect(periodTitle('weekly', periodOf('weekly', '2027-01-01'))).toBe('28 Dec – 3 Jan 2027')
    expect(periodTitle('monthly', periodOf('monthly', '2026-12-24'))).toBe('December 2026')
    expect(periodTitle('yearly', periodOf('yearly', '2026-12-24'))).toBe('2026')
  })

  it('names a whole period in short, and says which days a part of one has', () => {
    expect(periodName('monthly', { from: '2026-11-01', to: '2026-11-30' })).toBe('Nov')
    expect(periodName('monthly', { from: '2026-11-01', to: '2026-11-24' })).toBe('1–24 Nov')
    expect(periodName('monthly', { from: '2026-11-01', to: '2026-11-01' })).toBe('1 Nov')
    expect(periodName('yearly', { from: '2025-01-01', to: '2025-12-31' })).toBe('2025')
    expect(periodName('yearly', { from: '2025-01-01', to: '2025-12-24' })).toBe(
      '1 Jan – 24 Dec 2025',
    )
  })
})

describe('trendPeriods', () => {
  it('ends with the period on show, and splits a year into its months', () => {
    const months = trendPeriods('monthly', periodOf('monthly', '2026-02-10'))
    expect(months.map(({ from }) => from.slice(0, 7))).toEqual([
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ])
    const year = trendPeriods('yearly', periodOf('yearly', '2026-02-10'))
    expect(year).toHaveLength(12)
    expect(year[11]).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  })
})

describe('a month from payday', () => {
  const range = periodOf('monthly', '2025-01-05', 25)

  it('runs from payday to the day before the next one', () => {
    expect(range).toEqual({ from: '2024-12-25', to: '2025-01-24' })
    expect(shiftPeriod('monthly', range, -1, 25)).toEqual({ from: '2024-11-25', to: '2024-12-24' })
  })

  it("goes by the current month's name, counted from today's day", () => {
    const today = '2025-01-05'
    expect(periodTitle('monthly', range, today, 25)).toBe('January 2025')
    expect(periodName('monthly', range, 25, today)).toBe('Jan')
    expect(trendLabel('monthly', range, today, 25)).toBe('Jan')
    // In the same period, before the year turned.
    expect(periodTitle('monthly', range, '2024-12-26', 25)).toBe('December 2024')
  })

  it('is compared with as much of the one before as has passed', () => {
    expect(comparedPeriod('monthly', range, '2025-01-05', 25)).toEqual({
      from: '2024-11-25',
      to: '2024-12-05',
    })
    expect(comparedPeriod('monthly', range, range.to, 25)).toEqual({
      from: '2024-11-25',
      to: '2024-12-24',
    })
  })
})
