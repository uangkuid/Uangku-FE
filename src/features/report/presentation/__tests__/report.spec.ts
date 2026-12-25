import { describe, expect, it } from 'vitest'
import { transfer, userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { toTransactionEntry } from '@/features/transaction/presentation/transactionEntry'
import { buildReport, changeOf, chartMax, largestRise, reportSpan } from '../report'
import { periodOf, type Period } from '../reportPeriod'

const TODAY = '2026-12-24'
const spent = (id: string, date: string, amount: number, fields: Partial<UserTransaction> = {}) =>
  toTransactionEntry(userTransaction(id, { date, amount, ...fields }))
const earned = (id: string, date: string, amount: number) =>
  spent(id, date, amount, { type: 'income', categoryName: 'Salary' })

const report = (
  entries: ReturnType<typeof spent>[],
  { period = 'monthly' as Period, date = TODAY } = {},
) => buildReport(entries, period, periodOf(period, date), TODAY)

describe('buildReport', () => {
  it('adds up the period and nothing outside it', () => {
    const { totals, savingsRate, rows } = report([
      earned('a', '2026-12-01', 1000),
      spent('b', '2026-12-31', 300),
      spent('c', '2026-12-02', 100, { categoryName: 'Bills' }),
      spent('d', '2026-11-30', 999),
      spent('e', '2027-01-01', 999),
    ])
    expect(totals).toEqual({ income: 1000, expense: 400, net: 600 })
    expect(savingsRate).toBe(60)
    expect(rows.expense.category).toMatchObject([
      { key: 'Food', amount: 300, percent: 75 },
      { key: 'Bills', amount: 100, percent: 25 },
    ])
    expect(rows.income.category).toMatchObject([{ key: 'Salary', amount: 1000, percent: 100 }])
  })

  it('leaves transfers out of every figure', () => {
    const { out, in: into } = transfer('x', { date: '2026-12-02' })
    const earlier = transfer('y', { date: '2026-11-02' }).out
    const { totals, rows, biggest, before, trend } = report([
      ...[out, into, earlier].map((side) => toTransactionEntry(side)),
      spent('a', '2026-12-02', 10),
    ])
    expect(totals).toEqual({ income: 0, expense: 10, net: -10 })
    expect(rows.expense.wallet).toHaveLength(1)
    expect(rows.income.wallet).toEqual([])
    expect(biggest.map(({ id }) => id)).toEqual(['a'])
    expect(before.totals).toBeNull()
    expect(trend.points.reduce((sum, { expense }) => sum + expense, 0)).toBe(10)
  })

  it('groups by wallet and by who recorded it', () => {
    const { rows } = report([
      spent('a', TODAY, 10),
      spent('b', TODAY, 30, { walletId: 'w-family', family: true, recordedBy: 'u2' }),
      spent('c', TODAY, 5, { walletId: 'w-family', family: true }),
    ])
    expect(rows.expense.wallet.map(({ key, amount }) => [key, amount])).toEqual([
      ['w-family', 35],
      ['w-cash', 10],
    ])
    expect(rows.expense.member.map(({ key, amount }) => [key, amount])).toEqual([
      ['u2', 30],
      ['u1', 15],
    ])
  })

  it('compares a month that is not over with the same days of the one before', () => {
    const { before, rows } = report([
      spent('a', '2026-12-10', 80),
      spent('b', '2026-11-24', 100),
      spent('c', '2026-11-25', 1000),
    ])
    expect(before.name).toBe('1–24 Nov')
    expect(before.totals?.expense).toBe(100)
    expect(rows.expense.category[0]!.before).toBe(100)
  })

  it('reaches as far as what is dated ahead, which counts too', () => {
    const { before } = report([spent('a', '2026-12-28', 80), spent('b', '2026-11-26', 100)])
    expect(before.name).toBe('1–28 Nov')
    expect(before.totals?.expense).toBe(100)
  })

  it('compares a month that is over with a whole one', () => {
    const { before } = report([spent('a', '2026-10-31', 7)], { date: '2026-11-05' })
    expect(before).toMatchObject({ name: 'Oct', totals: { expense: 7 } })
  })

  it('has nothing to compare with, and no savings rate, when nothing was recorded', () => {
    const { before, savingsRate } = report([spent('a', TODAY, 5)])
    expect(before.totals).toBeNull()
    expect(savingsRate).toBeNull()
  })

  it('leaves out what does not open, and says so', () => {
    const { totals, uncounted, biggest } = report([
      spent('a', TODAY, 5),
      toTransactionEntry(userTransaction('b', { date: TODAY, amount: null, notes: null })),
      toTransactionEntry(userTransaction('c', { date: '2026-11-01', amount: null })),
    ])
    expect(totals.expense).toBe(5)
    expect(uncounted).toBe("Not counting 1 that can't be opened")
    expect(biggest.map(({ id }) => id)).toEqual(['a'])
  })

  it('says when what it compares with, or charts, is not complete', () => {
    const sealed = (id: string, date: string) =>
      toTransactionEntry(userTransaction(id, { date, amount: null }))
    const whole = report([spent('a', TODAY, 5), spent('b', '2026-11-01', 5)])
    expect(whole).toMatchObject({ comparable: true, before: { uncounted: '' } })
    expect(whole.trend.uncounted).toBe('')

    const partly = report([
      spent('a', TODAY, 5),
      spent('b', '2026-11-01', 5),
      sealed('c', '2026-11-02'),
      sealed('d', '2026-08-02'),
    ])
    expect(partly.comparable).toBe(false)
    expect(partly.uncounted).toBe('')
    expect(partly.before.uncounted).toBe("Not counting 1 that can't be opened")
    expect(partly.trend.uncounted).toBe("Not counting 2 that can't be opened")
    expect(report([spent('a', TODAY, 5), sealed('c', '2026-11-02')]).before.totals).toBeNull()
  })

  it('lists the five largest expenses', () => {
    const amounts = [10, 60, 30, 50, 20, 40]
    const { biggest } = report([
      ...amounts.map((amount) => spent(`e${amount}`, TODAY, amount)),
      earned('salary', TODAY, 1000),
    ])
    expect(biggest.map(({ id }) => id)).toEqual(['e60', 'e50', 'e40', 'e30', 'e20'])
  })

  it('draws six months, and of this year only the months so far', () => {
    const entries = [spent('a', '2026-07-15', 7), earned('b', '2026-12-01', 9)]
    const { trend } = report(entries)
    expect(trend.labels).toEqual(['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'])
    expect(trend.points[0]).toMatchObject({ expense: 7, income: 0 })
    expect(trend.points[5]).toMatchObject({ expense: 0, income: 9 })

    const year = buildReport(entries, 'yearly', periodOf('yearly', '2026-08-01'), '2026-08-01')
    expect(year.trend.labels).toHaveLength(12)
    // December's salary is dated ahead, so the year reaches that far.
    expect(year.trend.points).toHaveLength(12)
    const early = buildReport([entries[0]!], 'yearly', year.range, '2026-08-01')
    expect(early.trend.points).toHaveLength(8)
  })
})

describe('reportSpan', () => {
  it('covers the chart and the period before', () => {
    expect(reportSpan('monthly', periodOf('monthly', '2026-02-01'))).toEqual({
      from: '2025-09-01',
      to: '2026-02-28',
    })
    expect(reportSpan('yearly', periodOf('yearly', '2026-02-01'))).toEqual({
      from: '2025-01-01',
      to: '2026-12-31',
    })
  })
})

describe('changeOf', () => {
  it.each([
    ['expense', 92, 100, '▼ 8%', 'good'],
    ['expense', 135, 100, '▲ 35%', 'bad'],
    ['income', 125, 100, '▲ 25%', 'good'],
    ['income', 71, 100, '▼ 29%', 'bad'],
    ['expense', 1001, 1000, '= same', 'flat'],
    ['income', 5, 0, 'new', 'good'],
    ['expense', 5, 0, 'new', 'flat'],
  ] as const)('%s of %i after %i is %s', (type, now, before, text, trend) => {
    expect(changeOf(type, now, before)).toEqual({ text, trend })
  })

  it('has nothing to say about nothing', () => {
    expect(changeOf('income', 0, 0)).toBeNull()
  })
})

describe('largestRise', () => {
  it('goes by money, and skips what is new or fell', () => {
    const row = (key: string, amount: number, before: number) =>
      ({ key, amount, before, percent: 0, category: 'food', iconUrl: null }) as const
    const rows = [
      row('New', 900, 0),
      row('Less', 500, 800),
      row('Much', 300, 100),
      row('Double', 20, 10),
    ]
    expect(largestRise(rows)?.key).toBe('Much')
    expect(largestRise(rows.slice(0, 2))).toBeNull()
  })
})

describe('chartMax', () => {
  it('rounds up to a number that divides in three', () => {
    expect(chartMax([4_000_000, 3_400_000])).toBe(4_500_000)
    expect(chartMax([1_000_000])).toBe(1_200_000)
    expect(chartMax([0, 0])).toBe(3)
  })
})
