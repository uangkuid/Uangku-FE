import { describe, expect, it } from 'vitest'
import { monthPeriod } from '@/core/common/date'
import { transfer, userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { toTransactionEntry } from '@/features/transaction/presentation/transactionEntry'
import { lastDays, walletMonth } from '../walletMonth'

const entry = (id: string, fields: Partial<UserTransaction>) =>
  toTransactionEntry(userTransaction(id, fields))

const JANUARY = monthPeriod('2025-01-04')

describe('walletMonth', () => {
  it('adds up the month day by day, from the 1st to today', () => {
    const month = walletMonth(
      [
        entry('a', { date: '2025-01-03', amount: 30_000 }),
        entry('b', { date: '2025-01-03', type: 'income', amount: 1_600_000 }),
        entry('c', { date: '2025-01-01', amount: 50_000 }),
        entry('d', { date: '2024-12-31', amount: 900_000 }),
      ],
      JANUARY,
      '2025-01-04',
    )

    expect(month).toMatchObject({ income: 1_600_000, spending: 80_000, uncounted: '' })
    expect(month.chart.days).toEqual(['1 Jan', '2 Jan', '3 Jan', '4 Jan'])
    expect(month.chart.income).toEqual([0, 0, 1_600_000, 1_600_000])
    expect(month.chart.spending).toEqual([50_000, 50_000, 80_000, 80_000])
    expect(month.chart.initialDay).toBe(3)
  })

  it('goes on to a transaction dated later in the month, with today selected', () => {
    const { chart } = walletMonth([entry('a', { date: '2025-01-06' })], JANUARY, '2025-01-04')

    expect(chart.days).toHaveLength(6)
    expect(chart.initialDay).toBe(3)
  })

  it('starts on payday, in the calendar month before', () => {
    const month = walletMonth(
      [entry('a', { date: '2024-12-24' }), entry('b', { date: '2024-12-25', amount: 10 })],
      monthPeriod('2025-01-04', 25),
      '2025-01-04',
    )

    expect(month.spending).toBe(10)
    expect(month.chart.days[0]).toBe('25 Dec')
    expect(month.chart.days).toHaveLength(11)
    expect(month.chart.initialDay).toBe(10)
  })

  it('leaves transfers out, also those that did not open', () => {
    const { out, in: into } = transfer('x', { date: '2025-01-06', amount: null })
    const entries = [toTransactionEntry(out), toTransactionEntry(into)]
    const month = walletMonth(entries, JANUARY, '2025-01-04')

    expect(month).toMatchObject({ income: 0, spending: 0, uncounted: '' })
    expect(month.chart.days).toHaveLength(4)
    expect(lastDays(entries, '2025-01-06', 7)).toMatchObject({ income: 0, spending: 0 })
  })

  it('says what it leaves out', () => {
    const month = walletMonth([entry('a', { amount: null })], JANUARY, '2025-01-04')

    expect(month.spending).toBe(0)
    expect(month.uncounted).toBe("Not counting 1 that can't be opened")
  })

  it.each([
    [0, 10_000, ['10 rb', '7,5 rb', '5 rb', '2,5 rb', '0']],
    [1_600_000, 2_000_000, ['2 jt', '1,5 jt', '1 jt', '500 rb', '0']],
    [2_000_001, 4_000_000, ['4 jt', '3 jt', '2 jt', '1 jt', '0']],
  ])('gives a peak of %d an axis in round steps', (amount, max, ticks) => {
    const { chart } = walletMonth([entry('a', { amount })], JANUARY, '2025-01-04')

    expect(chart.max).toBe(max)
    expect(chart.ticks.map((tick) => tick.replace(/\s/g, ' '))).toEqual(ticks)
  })
})

describe('lastDays', () => {
  it('adds up the days before today, over the end of a month', () => {
    const days = lastDays(
      [
        entry('a', { date: '2025-01-01', amount: 10 }),
        entry('b', { date: '2024-12-31', type: 'income', amount: 30 }),
        entry('c', { date: '2024-12-30', amount: 99 }),
        entry('d', { date: '2025-01-03', amount: 99 }),
      ],
      '2025-01-02',
      3,
    )
    expect(days).toMatchObject({ income: 30, spending: 10 })
    expect(days.chart).toMatchObject({
      days: ['31 Dec', '1 Jan', '2 Jan'],
      income: [30, 30, 30],
      spending: [0, 10, 10],
      initialDay: 2,
    })
  })
})
