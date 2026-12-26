import { describe, expect, it } from 'vitest'
import { transfer, userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { userWallet } from '@/features/wallet/__tests__/fixtures'
import { buildLedger, type LedgerWallet } from '../buildLedger'
import { balanceSheet, profitAndLoss } from '../statements'

const wallet = (id: string, fields: Partial<LedgerWallet> = {}): LedgerWallet => ({
  ...userWallet(id, id, 0),
  createdAt: '2023-01-01T12:00:00+07:00',
  ...fields,
})
const WALLETS = [
  wallet('w-idle'),
  wallet('w-cash', { startingBalance: 500_000 }),
  wallet('w-permata'),
  wallet('w-family', { family: true }),
]
const salary = (id: string, date: string, amount: number) =>
  userTransaction(id, {
    type: 'income',
    categoryId: 'salary',
    categoryName: 'Salary',
    date,
    amount,
  })
const spent = (id: string, date: string, amount: number, name = 'Food') =>
  userTransaction(id, { categoryId: name, categoryName: name, date, amount })
const ledgerOf = (transactions: UserTransaction[], book: 'personal' | 'family' = 'personal') =>
  buildLedger({ book, wallets: WALLETS, transactions })

const moved = transfer('move', { date: '2025-01-03', amount: 70_000 })
const RECORDED = [
  salary('old', '2024-12-30', 1_000_000),
  spent('party', '2024-12-31', 400_000),
  salary('january', '2025-01-02', 900_000),
  spent('lunch', '2025-01-05', 50_000),
  spent('bus', '2025-02-01', 80_000, 'Bus'),
  spent('dinner', '2025-02-10', 30_000),
  moved.out,
  moved.in,
]
const FEBRUARY = { from: '2025-02-01', to: '2025-02-28' }

describe('profitAndLoss', () => {
  it('tells the period from the year so far, without transfers or the years before', () => {
    const { income, expense, net } = profitAndLoss(ledgerOf(RECORDED), FEBRUARY)
    const named = ({ rows }: typeof income) =>
      rows.map(({ account, period, yearToDate }) => [account.name, period, yearToDate])

    expect(named(income)).toEqual([['Salary', null, 900_000]])
    expect(named(expense)).toEqual([
      ['Bus', 80_000, 80_000],
      ['Food', 30_000, 80_000],
    ])
    expect(expense.total).toEqual({ period: 110_000, yearToDate: 160_000 })
    expect(net).toEqual({ period: -110_000, yearToDate: 740_000 })
  })

  it('has nothing in a year without income or expenses', () => {
    const { income, expense } = profitAndLoss(ledgerOf(RECORDED), {
      from: '2026-01-01',
      to: '2026-01-31',
    })
    expect([income.rows, expense.rows]).toEqual([[], []])
  })
})

describe('balanceSheet', () => {
  it('sets every wallet against where the money came from', () => {
    const { assets, equity, netProfit, totals } = balanceSheet(ledgerOf(RECORDED), FEBRUARY)
    const named = (rows: typeof assets) =>
      rows.map(({ account, balance }) => [account.name, balance])

    expect(named(assets)).toEqual([
      ['w-idle', 0],
      ['w-cash', 1_770_000],
      ['w-permata', 70_000],
    ])
    expect(named(equity)).toEqual([
      ['Opening balances', 500_000],
      ['Retained earnings', 600_000],
    ])
    expect(netProfit).toBe(740_000)
    expect(totals).toEqual({ assets: 1_840_000, equity: 1_840_000 })
  })

  it('is as of the last day of the period', () => {
    const { netProfit, totals } = balanceSheet(ledgerOf(RECORDED), {
      from: '2025-01-01',
      to: '2025-01-04',
    })
    expect(netProfit).toBe(900_000)
    expect(totals).toEqual({ assets: 2_000_000, equity: 2_000_000 })
  })

  it('balances for any period, in both books, whatever could not be read', () => {
    const half = transfer('half', { date: '2024-05-05' }, { amount: null, notes: null })
    const across = transfer(
      'across',
      { date: '2024-07-07' },
      { walletId: 'w-family', family: true },
    )
    const mixed = [
      ...RECORDED,
      half.out,
      half.in,
      across.out,
      across.in,
      ...Array.from({ length: 200 }, (_, index) => {
        const month = String((index % 12) + 1).padStart(2, '0')
        const day = String((index % 28) + 1).padStart(2, '0')
        const date = `${2023 + (index % 3)}-${month}-${day}`
        const amount = index % 17 ? 1_000 + index * 37 : null
        const transaction = index % 4 ? spent(`e${index}`, date, 0) : salary(`i${index}`, date, 0)
        const shared = index % 5 === 0 && { walletId: 'w-family', family: true }
        return { ...transaction, amount, ...shared }
      }),
    ]
    for (const book of ['personal', 'family'] as const) {
      const ledger = ledgerOf(mixed, book)
      for (const range of [
        FEBRUARY,
        { from: '2024-12-30', to: '2025-01-05' },
        { from: '2024-12-25', to: '2025-01-24' },
        { from: '2023-01-01', to: '2023-12-31' },
      ]) {
        const { totals } = balanceSheet(ledger, range)
        expect(totals.assets).toBe(totals.equity)
        expect(totals.assets).not.toBe(0)
      }
    }
  })
})
