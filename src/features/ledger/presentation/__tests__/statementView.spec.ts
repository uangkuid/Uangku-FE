import { describe, expect, it } from 'vitest'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import { userWallet } from '@/features/wallet/__tests__/fixtures'
import { trialBalance } from '../../domain/balances'
import { buildLedger } from '../../domain/buildLedger'
import { balanceSheet, profitAndLoss } from '../../domain/statements'
import {
  balanceSheetView,
  mismatch,
  profitAndLossView,
  trialBalanceView,
  uncheckedText,
} from '../statementView'

const JANUARY = { from: '2025-01-01', to: '2025-01-31' }
/** A month that starts on the 25th. */
const PAYDAY = { from: '2024-12-25', to: '2025-01-24' }
const ledger = buildLedger({
  book: 'personal',
  wallets: [
    { ...userWallet('w-cash', 'Cash', 0), startingBalance: 100_000, createdAt: '2024-12-01' },
    userWallet('w-permata', 'Bank Permata', 0),
  ],
  transactions: [
    userTransaction('lunch', { date: '2025-01-02', amount: 145_000 }),
    userTransaction('pay', {
      date: '2025-01-03',
      type: 'income',
      categoryId: 'salary',
      categoryName: 'Salary',
      amount: 20_000,
    }),
    userTransaction('pet', { date: '2024-12-30', categoryId: 'pet', categoryName: 'Pet' }),
  ],
})

describe('trialBalanceView', () => {
  it('writes both sides of an account, and a loss with a minus sign', () => {
    const { groups, total } = trialBalanceView(trialBalance(ledger, JANUARY), ledger)
    expect(groups.map(({ title, rows }) => [title, rows.map(({ cells }) => cells)])).toEqual([
      ['Wallets', [['Rp 55.000', 'Rp 20.000', 'Rp 145.000', '−Rp 70.000']]],
      ['Income', [['Rp 0', '–', 'Rp 20.000', 'Rp 20.000']]],
      ['Expense', [['Rp 0', 'Rp 145.000', '–', 'Rp 145.000']]],
      [
        'Equity',
        [
          ['Rp 100.000', '–', '–', 'Rp 100.000'],
          ['−Rp 45.000', '–', '–', '−Rp 45.000'],
        ],
      ],
    ])
    expect(total.cells).toEqual(['', 'Rp 165.000', 'Rp 165.000', ''])
  })

  it('gives large amounts a line each on a narrow screen', () => {
    const large = (amount: number) => {
      const [account] = ledger.accounts.values()
      const rows = [{ account: account!, opening: 0, debit: amount, credit: amount, closing: 0 }]
      const totals = { debit: amount, credit: amount }
      return trialBalanceView({ rows, totals }, ledger).groups[0]!.rows[0]!.notes
    }
    expect(large(1_000)).toEqual(['Debit Rp 1.000 · Credit Rp 1.000'])
    expect(large(3_000_000_000)).toEqual(['Debit Rp 3.000.000.000', 'Credit Rp 3.000.000.000'])
  })
})

describe('profitAndLossView', () => {
  it('has the period and the year so far', () => {
    const view = profitAndLossView(profitAndLoss(ledger, JANUARY), JANUARY, 'month')
    expect(view.columns).toEqual(['This month', 'Year to date'])
    expect(view.total.cells).toEqual(['−Rp 125.000', '−Rp 125.000'])
  })

  it('has one column for a year', () => {
    const year = { from: '2025-01-01', to: '2025-12-31' }
    const view = profitAndLossView(profitAndLoss(ledger, year), year, 'year')
    expect(view.columns).toEqual(['This year'])
    expect(view.groups[1]!.rows[0]).toMatchObject({ cells: ['Rp 145.000'], notes: [] })
    expect(view.total.lines).toHaveLength(1)
  })

  it('names the day the year started in a month that crosses into the next', () => {
    const view = profitAndLossView(profitAndLoss(ledger, PAYDAY), PAYDAY, 'month')
    expect(view.columns[1]).toBe('Since 1 Jan 2024')
  })
})

describe('balanceSheetView', () => {
  const equity = (range: typeof JANUARY) =>
    balanceSheetView(balanceSheet(ledger, range), 'personal', range)[1]!

  it('says where the equity came from', () => {
    expect(equity(JANUARY).rows.map(({ name, note, amount }) => [name, note, amount])).toEqual([
      ['Opening balances', 'Held at the start', 'Rp 100.000'],
      ['Retained earnings', 'From before 2025', '−Rp 45.000'],
      ['Net profit this year', '1 to 31 Jan 2025', '−Rp 125.000'],
    ])
    expect(equity(JANUARY).total).toBe('−Rp 70.000')
  })

  it('does not call it one year when the period crosses into the next', () => {
    expect(equity(PAYDAY).rows[1]).toMatchObject({
      name: 'Net profit to date',
      note: '1 Jan 2024 to 24 Jan 2025',
    })
  })
})

it('counts the wallets that could not be checked, or names the only one', () => {
  expect(uncheckedText([])).toBe('')
  expect(uncheckedText(['Locked wallet'])).toContain('balance of Locked wallet, so it may')
  expect(uncheckedText(['Locked wallet', 'Locked wallet'])).toContain('of 2 wallets, so they may')
})

describe('mismatch', () => {
  const check = (walletId: string, posted: number, stored: number) => ({
    walletId,
    posted,
    stored,
    difference: stored - posted,
    unposted: 0,
    openingMissing: false,
  })
  const book = {
    accounts: ledger.accounts,
    unposted: [
      {
        transactionId: 't',
        walletId: 'w-cash',
        date: '2025-01-01',
        reason: 'unreadable' as const,
      },
    ],
  }

  it('is silent when every wallet agrees', () => {
    expect(mismatch([check('w-cash', 5, 5)], book)).toBeNull()
  })

  it('adds the wallets up, and says why', () => {
    expect(
      mismatch([check('w-cash', 90_000, 0), check('w-permata', 10_000, 10_000)], book),
    ).toEqual({
      title: 'Rp 90.000 difference',
      text:
        'Your wallets show Rp 10.000, but in this ledger they add up to Rp 100.000. ' +
        "1 transaction couldn't be opened on this device, so it isn't counted here.",
    })
  })

  it('names the wallets whose differences cancel each other out', () => {
    const found = mismatch([check('w-cash', 5, 0), check('w-permata', 0, 5)], book)
    expect(found).toMatchObject({ title: "2 wallets don't match" })
    expect(found!.text).toContain('Cash, Bank Permata show other balances')
  })
})
