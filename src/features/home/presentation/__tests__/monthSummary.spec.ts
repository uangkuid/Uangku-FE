import { describe, expect, it } from 'vitest'
import { monthPeriod } from '@/core/common/date'
import { transfer, userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { toTransactionEntry } from '@/features/transaction/presentation/transactionEntry'
import { greetingAt, summarizeMonth } from '../monthSummary'

const summarize = (...transactions: Partial<UserTransaction>[]) =>
  summarizeMonth(
    transactions.map((fields, index) => toTransactionEntry(userTransaction(`t${index}`, fields))),
    monthPeriod('2025-01-05'),
  )

describe('summarizeMonth', () => {
  it('counts the whole month and nothing around it', () => {
    const { income, spending } = summarize(
      { date: '2024-12-31' },
      { date: '2025-01-01', amount: 10 },
      { date: '2025-01-31', amount: 5 },
      { date: '2025-02-01' },
      { date: '2025-01-02', type: 'income', amount: 30 },
    )
    expect([income, spending]).toEqual([30, 15])
  })

  it('has no share of an income that is not there, and one above 100 when it is overspent', () => {
    expect(summarize({ amount: 10 }).spentPercent).toBeNull()
    expect(summarize({ amount: 10 }, { type: 'income', amount: 5 }).spentPercent).toBe(200)
  })

  it('adds up each category and keeps the three largest', () => {
    const top = summarize(
      { categoryName: 'Food', amount: 10 },
      { categoryName: 'Bills', amount: 15 },
      { categoryName: 'Food', amount: 10 },
      { categoryName: 'Health', amount: 4 },
      { categoryName: 'Others', amount: 1 },
      { categoryName: 'Salary', type: 'income', amount: 100 },
    ).topSpending
    expect(top.map(({ name, amount, percent }) => [name, amount, percent])).toEqual([
      ['Food', 20, 50],
      ['Bills', 15, 37.5],
      ['Health', 4, 10],
    ])
  })

  it('says what it leaves out because it did not open', () => {
    const summary = summarize({ amount: 10 }, { amount: null, notes: null })
    expect(summary.spending).toBe(10)
    expect(summary.uncounted).toBe("Not counting 1 that can't be opened")
    expect(summary.change).toBeNull()
  })

  it('counts a transfer as neither income nor spending', () => {
    const { out, in: into } = transfer('x')
    const summary = summarize(out, into, { amount: 10 })
    expect(summary).toMatchObject({ income: 0, spending: 10, change: -10, uncounted: '' })
    expect(summary.topSpending.map(({ name }) => name)).toEqual(['Food'])
  })

  it('has a transfer to a wallet that is not here in the change of the total', () => {
    expect(summarize(transfer('x').out, { amount: 10 }).change).toBe(-100_010)
  })
})

it.each([
  [3, 'Good evening'],
  [4, 'Good morning'],
  [12, 'Good afternoon'],
  [18, 'Good evening'],
])('greets at %i with "%s"', (hour, greeting) => {
  expect(greetingAt(hour)).toBe(greeting)
})
