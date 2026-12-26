import { describe, expect, it } from 'vitest'
import { transfer, userTransaction } from '@/features/transaction/__tests__/fixtures'
import { userWallet } from '@/features/wallet/__tests__/fixtures'
import { generalLedger } from '../../domain/balances'
import { buildLedger } from '../../domain/buildLedger'
import {
  accountFigures,
  accountGroups,
  differenceText,
  entryKind,
  entryTitle,
  rangeText,
  unpostedText,
} from '../ledgerView'

const JANUARY = { from: '2025-01-01', to: '2025-01-31' }
const WALLETS = [
  { ...userWallet('w-cash', 'Cash', 0), startingBalance: 100_000, createdAt: '2024-12-01' },
  userWallet('w-permata', 'Bank Permata', 0),
]
const moved = transfer('move', { date: '2025-01-03', notes: '' })
const ledger = buildLedger({
  book: 'personal',
  wallets: WALLETS,
  transactions: [
    userTransaction('lunch', { date: '2025-01-02', notes: '' }),
    userTransaction('bus', {
      date: '2025-01-02',
      categoryId: 'expense-bus',
      categoryName: 'Transportation',
      amount: 90_000,
    }),
    userTransaction('last', { date: '2024-12-30', categoryId: 'expense-old', categoryName: 'Pet' }),
    moved.out,
    moved.in,
  ],
})

describe('accountGroups', () => {
  it('lists every wallet, the categories used in the period and the equity with a balance', () => {
    const groups = accountGroups(ledger, JANUARY).map(({ title, rows }) => [
      title,
      rows.map(({ name, amount }) => [name, amount]),
    ])
    expect(groups).toEqual([
      [
        'Wallets',
        [
          ['Cash', -180_000],
          ['Bank Permata', 100_000],
        ],
      ],
      [
        'Expense',
        [
          ['Transportation', 90_000],
          ['Food', 45_000],
        ],
      ],
      [
        'Equity',
        [
          ['Opening balances', 100_000],
          ['Retained earnings', -45_000],
        ],
      ],
    ])
  })

  it('keeps a wallet that nothing was recorded in, in its own place', () => {
    const idle = buildLedger({
      book: 'personal',
      wallets: [...WALLETS].reverse(),
      transactions: [],
    })
    expect(accountGroups(idle, JANUARY)[0]!.rows.map(({ name }) => name)).toEqual([
      'Bank Permata',
      'Cash',
    ])
  })
})

describe('accountFigures', () => {
  const figures = (id: string) =>
    accountFigures(generalLedger(ledger, id, JANUARY)!, JANUARY, 'month').map(
      ({ label, amount, note }) => [label, amount, note],
    )

  it('says what came into and went out of a wallet', () => {
    expect(figures('wallet:w-cash')).toEqual([
      ['Opening balance', 55_000, 'On 1 Jan 2025'],
      ['Money in', 0, 'Debit'],
      ['Money out', 235_000, 'Credit'],
      ['Closing balance', -180_000, 'On 31 Jan 2025'],
    ])
  })

  it('adds a category up over the year', () => {
    expect(figures('expense:expense-food')).toEqual([
      ['Before this month', 0, 'From 1 Jan 2025'],
      ['Spent', 45_000, 'Debit'],
      ['Returned', 0, 'Credit'],
      ['Year to date', 45_000, 'On 31 Jan 2025'],
    ])
  })
})

it('names entries without notes by what they are', () => {
  expect(
    ledger.entries.map((entry) => [entryTitle(ledger, entry), entryKind(ledger, entry)]),
  ).toEqual([
    ['Opening balance', 'Opening'],
    ['Warteg', 'Expense'],
    ['Warteg', 'Expense'],
    ['Food', 'Expense'],
    ['Transfer', 'Transfer'],
  ])
})

it('writes a range as briefly as it can', () => {
  expect(rangeText(JANUARY)).toBe('1 to 31 Jan 2025')
  expect(rangeText({ from: '2024-11-25', to: '2024-12-24' })).toBe('25 Nov to 24 Dec 2024')
  expect(rangeText({ from: '2024-12-30', to: '2025-01-05' })).toBe('30 Dec 2024 to 5 Jan 2025')
})

describe('what is missing', () => {
  const unposted = (reason: 'unreadable' | 'unverified', walletId = 'w-cash') => ({
    transactionId: 't',
    walletId,
    date: '2025-01-01',
    reason,
  })
  const check = {
    walletId: 'w-cash',
    posted: 590_000,
    stored: 500_000,
    difference: -90_000,
    unposted: 1,
    openingMissing: false,
  }

  it('says why, and of how many', () => {
    expect(unpostedText([])).toBe('')
    expect(unpostedText([unposted('unverified')])).toContain("someone you haven't verified")
    expect(unpostedText([unposted('unverified'), unposted('unreadable')])).toBe(
      "2 transactions couldn't be opened on this device, so they aren't counted here.",
    )
  })

  it("explains a difference with the wallet's own transactions only", () => {
    expect(differenceText(check, [unposted('unreadable'), unposted('unreadable', 'w-dana')])).toBe(
      'The wallet shows Rp 500.000, but this ledger ends at Rp 590.000. ' +
        "1 transaction couldn't be opened on this device, so it isn't counted here.",
    )
    expect(differenceText({ ...check, openingMissing: true }, [])).toContain('starting balance')
    expect(differenceText(check, [])).toContain('Something may be missing')
  })
})
