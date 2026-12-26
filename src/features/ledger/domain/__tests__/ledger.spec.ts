import { describe, expect, it } from 'vitest'
import { transfer, userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { userWallet } from '@/features/wallet/__tests__/fixtures'
import { generalLedger, reconcile, trialBalance } from '../balances'
import { buildLedger, type Book, type Ledger, type LedgerWallet } from '../buildLedger'
import { naturalBalance } from '../model/Account'
import { journalEntry } from '../model/JournalEntry'

const CASH = 'wallet:w-cash'
const PERMATA = 'wallet:w-permata'
const FAMILY = 'wallet:w-family'
const OPENING = 'equity:opening'
const OUTSIDE = 'equity:outside-transfers'
const UNMATCHED = 'equity:unmatched-transfers'
const RETAINED = 'equity:retained-earnings'

function wallet(id: string, balance: number | null, fields: Partial<LedgerWallet> = {}) {
  return { ...userWallet(id, id, balance), createdAt: '2025-01-01T12:00:00+07:00', ...fields }
}

const WALLETS = [
  wallet('w-cash', 0),
  wallet('w-permata', 0),
  wallet('w-family', 0, { family: true }),
]

const salary = (id: string, fields: Partial<UserTransaction> = {}) =>
  userTransaction(id, {
    type: 'income',
    categoryId: 'salary',
    categoryName: 'Salary',
    amount: 1_000_000,
    ...fields,
  })

function ledgerOf(
  transactions: UserTransaction[],
  { book = 'personal', wallets = WALLETS }: { book?: Book; wallets?: LedgerWallet[] } = {},
): Ledger {
  return buildLedger({ book, wallets, transactions })
}

const linesOf = (ledger: Ledger) =>
  ledger.entries.map(({ lines }) =>
    Object.fromEntries(lines.map(({ accountId, amount }) => [accountId, amount])),
  )

const sides = (moved: ReturnType<typeof transfer>) => [moved.out, moved.in]
const year = (of: number) => ({ from: `${of}-01-01`, to: `${of}-12-31` })

describe('journalEntry', () => {
  it('refuses an entry whose debits and credits differ', () => {
    const [entry] = ledgerOf([salary('t1')]).entries
    const lines = [{ accountId: CASH, amount: 1 }]
    expect(() => journalEntry({ ...entry!, lines })).toThrow('out of balance')
  })
})

describe('buildLedger', () => {
  it('debits the wallet for income and credits it for spending', () => {
    const ledger = ledgerOf([salary('t1'), userTransaction('t2', { date: '2025-01-02' })])

    expect(linesOf(ledger)).toEqual([
      { [CASH]: 1_000_000, 'income:salary': -1_000_000 },
      { [CASH]: -45_000, 'expense:expense-food': 45_000 },
    ])
    expect(ledger.accounts.get('income:salary')).toMatchObject({ type: 'income', name: 'Salary' })
  })

  it('keeps an income and an expense category of the same name apart', () => {
    const ledger = ledgerOf([
      salary('t1', { categoryId: 'c1', categoryName: 'Investment' }),
      userTransaction('t2', { categoryId: 'c2', categoryName: 'Investment' }),
    ])

    expect([...ledger.accounts.keys()]).toEqual(expect.arrayContaining(['income:c1', 'expense:c2']))
  })

  it('opens a wallet with its starting balance, no later than its first transaction', () => {
    const wallets = [
      wallet('w-cash', 0, { startingBalance: 500_000 }),
      wallet('w-permata', 0, { startingBalance: 200_000 }),
    ]
    const ledger = ledgerOf([userTransaction('t1', { date: '2024-12-30' })], { wallets })

    expect(ledger.entries.map(({ id, date }) => [id, date])).toEqual([
      ['opening:w-cash', '2024-12-30'],
      ['transaction:t1', '2024-12-30'],
      ['opening:w-permata', '2025-01-01'],
    ])
    expect(linesOf(ledger)[0]).toEqual({ [CASH]: 500_000, [OPENING]: -500_000 })
  })

  it('makes one entry of a transfer within the book', () => {
    const ledger = ledgerOf(sides(transfer('m')))

    expect(linesOf(ledger)).toEqual([{ [CASH]: -100_000, [PERMATA]: 100_000 }])
    expect(ledger.entries[0]!.transactionIds).toEqual(['m-out', 'm-in'])
  })

  it('posts a transfer to the family in each book against the outside', () => {
    const moved = sides(transfer('m', {}, { walletId: 'w-family', family: true }))

    expect(linesOf(ledgerOf(moved))).toEqual([{ [CASH]: -100_000, [OUTSIDE]: 100_000 }])
    expect(linesOf(ledgerOf(moved, { book: 'family' }))).toEqual([
      { [FAMILY]: 100_000, [OUTSIDE]: -100_000 },
    ])
  })

  it('posts a transfer with a wallet out of reach against the outside', () => {
    const { out } = transfer('m')
    const ledger = ledgerOf([{ ...out, transfer: { ...out.transfer!, counterpart: null } }])

    expect(linesOf(ledger)).toEqual([{ [CASH]: -100_000, [OUTSIDE]: 100_000 }])
  })

  it('shows the difference between sides that do not match', () => {
    const ledger = ledgerOf(sides(transfer('m', {}, { amount: 90_000 })))

    expect(trialBalance(ledger, year(2025)).rows).toContainEqual(
      expect.objectContaining({
        account: expect.objectContaining({ id: UNMATCHED }),
        closing: 10_000,
      }),
    )
  })

  it('posts the side of a transfer that opened, and lists the other', () => {
    const ledger = ledgerOf(sides(transfer('m', {}, { amount: null, notes: null })))

    expect(linesOf(ledger)).toEqual([{ [CASH]: -100_000, [UNMATCHED]: 100_000 }])
    expect(ledger.unposted).toEqual([
      { transactionId: 'm-in', walletId: 'w-permata', date: '2025-01-01', reason: 'unreadable' },
    ])
  })

  it('never merges a transfer into a side that names another counterpart', () => {
    const { out, in: into } = transfer('m')
    const astray = { ...into, transfer: { ...into.transfer!, counterpart: null } }
    const ledger = ledgerOf([out, astray])

    expect(linesOf(ledger)).toEqual([
      { [PERMATA]: 100_000, [OUTSIDE]: -100_000 },
      { [CASH]: -100_000, [UNMATCHED]: 100_000 },
    ])
  })

  it('lists what it could not post, and why', () => {
    const ledger = ledgerOf(
      [
        userTransaction('t1', {
          family: true,
          walletId: 'w-family',
          amount: null,
          unverified: true,
        }),
        userTransaction('t2', { family: true, walletId: 'w-family', type: null, amount: null }),
      ],
      { book: 'family' },
    )

    expect(ledger.entries).toEqual([])
    expect(ledger.unposted.map(({ reason }) => reason)).toEqual(['unverified', 'unreadable'])
  })

  it('orders a day as it was recorded, whatever the time zone it is written in', () => {
    const ledger = ledgerOf([
      userTransaction('later', { recordedAt: '2025-01-01T02:00:00Z' }),
      userTransaction('earlier', { recordedAt: '2025-01-01T08:00:00+07:00' }),
    ])

    expect(ledger.entries.map(({ id }) => id)).toEqual(['transaction:earlier', 'transaction:later'])
  })
})

describe('generalLedger', () => {
  const ledger = ledgerOf([
    salary('t1', { date: '2024-12-31' }),
    userTransaction('t2', { date: '2025-01-10' }),
    salary('t3', { date: '2025-02-01', amount: 300_000 }),
    userTransaction('t4', { date: '2025-02-28', amount: 100_000 }),
    userTransaction('t5', { date: '2025-03-01' }),
  ])
  const february = { from: '2025-02-01', to: '2025-02-28' }

  it('carries the balance on through the period, both days included', () => {
    const cash = generalLedger(ledger, CASH, february)!

    expect(cash).toMatchObject({
      opening: 955_000,
      debit: 300_000,
      credit: 100_000,
      closing: 1_155_000,
    })
    expect(cash.rows.map(({ amount, balance }) => [amount, balance])).toEqual([
      [300_000, 1_255_000],
      [-100_000, 1_155_000],
    ])
  })

  it('starts income and expenses over each year, and retains what came before', () => {
    expect(generalLedger(ledger, 'income:salary', february)!.opening).toBe(0)
    expect(generalLedger(ledger, 'expense:expense-food', february)!.opening).toBe(45_000)
    expect(generalLedger(ledger, RETAINED, february)).toMatchObject({
      opening: -1_000_000,
      closing: -1_000_000,
      rows: [],
    })
  })

  it('has nothing for an account that is not in the book', () => {
    expect(generalLedger(ledger, FAMILY, february)).toBeNull()
  })
})

describe('trialBalance', () => {
  it('balances for any period of a mixed book', () => {
    const transactions = Array.from({ length: 300 }, (_, index) => {
      const month = String((index % 12) + 1).padStart(2, '0')
      const date = `${2023 + (index % 3)}-${month}-${String((index % 28) + 1).padStart(2, '0')}`
      const amount = 1_000 + index * 37
      if (index % 5 === 0) return sides(transfer(`m${index}`, { date, amount }))
      if (index % 7 === 0) return sides(transfer(`x${index}`, { date }, { amount }))
      return index % 3
        ? [userTransaction(`t${index}`, { date, amount })]
        : [salary(`t${index}`, { date, amount })]
    }).flat()
    const wallets = [wallet('w-cash', 0, { startingBalance: 75_000 }), wallet('w-permata', 0)]
    const ledger = ledgerOf(transactions, { wallets })

    for (const range of [year(2023), year(2025), { from: '2024-05-17', to: '2025-02-03' }]) {
      const { rows, totals } = trialBalance(ledger, range)
      const sum = (field: 'opening' | 'closing') => rows.reduce((all, row) => all + row[field], 0)
      expect(rows.length).toBeGreaterThan(3)
      expect(totals.debit).toBe(totals.credit)
      expect(sum('opening')).toBe(0)
      expect(sum('closing')).toBe(0)
    }
  })

  it('leaves out accounts without a balance or movement', () => {
    const { rows } = trialBalance(ledgerOf([salary('t1')]), year(2025))
    expect(rows.map(({ account }) => account.id)).toEqual([CASH, 'income:salary'])
  })
})

describe('naturalBalance', () => {
  it('turns credit accounts positive', () => {
    const { accounts } = ledgerOf([salary('t1')])
    expect(naturalBalance(accounts.get(CASH)!, 500)).toBe(500)
    expect(naturalBalance(accounts.get('income:salary')!, -500)).toBe(500)
  })
})

describe('reconcile', () => {
  it('compares each wallet of the book with its stored balance', () => {
    const wallets = [
      wallet('w-cash', 1_000_000),
      wallet('w-permata', 30_000),
      wallet('w-locked', null, { startingBalance: null }),
      wallet('w-family', 0, { family: true }),
    ]
    const transactions = [
      salary('t1'),
      userTransaction('t2', { walletId: 'w-permata', amount: null, notes: null }),
    ]

    expect(reconcile(ledgerOf(transactions, { wallets }), wallets)).toEqual([
      {
        walletId: 'w-cash',
        posted: 1_000_000,
        stored: 1_000_000,
        difference: 0,
        unposted: 0,
        openingMissing: false,
      },
      {
        walletId: 'w-permata',
        posted: 0,
        stored: 30_000,
        difference: 30_000,
        unposted: 1,
        openingMissing: false,
      },
      {
        walletId: 'w-locked',
        posted: 0,
        stored: null,
        difference: null,
        unposted: 0,
        openingMissing: true,
      },
    ])
  })
})
