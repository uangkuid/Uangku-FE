import { describe, expect, it } from 'vitest'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import { walletAccountId } from '../../../domain/model/Account'
import { reportFile } from '../reportFile'
import { exportSource, RECORDED } from './fixtures'

const SEALED = userTransaction('sealed', { date: '2024-12-05', amount: null, notes: null })
const CASH = walletAccountId('w-cash')

/** Cash holds less than its entries add up to: one of them did not open. */
function withDifference() {
  const source = exportSource({ transactions: [...RECORDED, SEALED] })
  const checks = source.checks.map((check) =>
    check.walletId === 'w-cash'
      ? { ...check, stored: check.stored! - 90_000, difference: -90_000, unposted: 1 }
      : check,
  )
  return { ...source, checks }
}

describe('what the reports have in a file', () => {
  it('is the trial balance with both sides of every account', () => {
    const file = reportFile({ report: 'trial-balance' }, exportSource())
    expect(file).toMatchObject({
      name: 'Orata-Trial-balance-2024-12',
      period: '1 to 31 Dec 2024',
      book: 'Personal',
      notes: [],
      summary: '',
    })
    expect(file.csv).toEqual([
      ['Group', 'Account', 'Opening balance', 'Debit', 'Credit', 'Closing balance'],
      ['Wallets', 'Cash', 500_000, 1_000_000, 400_000, 1_100_000],
      ['Wallets', 'Bank Permata', 500_000, 100_000, 0, 600_000],
      ['Income', 'Salary', 0, 0, 1_000_000, 1_000_000],
      ['Expense', 'Food', 0, 300_000, 0, 300_000],
      ['Equity', 'Opening balances', 1_000_000, 0, 0, 1_000_000],
    ])
    const [table] = file.tables
    expect(table!.groups[0]!.rows[1]![0]!.cells).toEqual([
      'Bank Permata',
      '500.000',
      '100.000',
      '-',
      '600.000',
    ])
    expect(table!.total).toEqual(['Total', '', '1.400.000', '1.400.000', ''])
  })

  it('is the profit and loss, with one column for a year', () => {
    const month = reportFile({ report: 'profit-and-loss' }, exportSource())
    expect(month.csv).toEqual([
      ['Group', 'Category', 'This month', 'Year to date'],
      ['Income', 'Salary', 1_000_000, 1_000_000],
      ['Expense', 'Food', 300_000, 300_000],
    ])
    expect(month.tables[0]!.total).toEqual(['Net profit', '700.000', '700.000'])

    const range = { from: '2024-01-01', to: '2024-12-31' }
    const year = reportFile({ report: 'profit-and-loss' }, exportSource({ range, unit: 'year' }))
    expect(year.name).toBe('Orata-Profit-and-loss-2024')
    expect(year.csv[0]).toEqual(['Group', 'Category', 'This year'])
  })

  it('is the balance sheet, whose sides are equal', () => {
    const file = reportFile({ report: 'balance-sheet' }, exportSource())
    expect(file.period).toBe('On 31 Dec 2024')
    expect(file.tables.map(({ total }) => total)).toEqual([
      ['Total assets', '1.700.000'],
      ['Total equity', '1.700.000'],
    ])
    expect(file.csv).toContainEqual(['Equity', 'Net profit this year', 700_000])
  })

  it('is one account of the general ledger, or all of them', () => {
    const one = reportFile({ report: 'general-ledger', accountId: CASH }, exportSource())
    expect(one.name).toBe('Orata-General-ledger-Cash-2024-12')
    expect(one.csv).toEqual([
      ['Account', 'Date', 'Description', 'Other account', 'Debit', 'Credit', 'Balance'],
      ['Cash', '2024-12-01', 'Opening balance', '', '', '', 500_000],
      ['Cash', '2024-12-02', 'December salary', 'Salary', 1_000_000, 0, 1_500_000],
      ['Cash', '2024-12-03', 'Top up', 'Bank Permata', 0, 100_000, 1_400_000],
      ['Cash', '2024-12-04', 'Dinner', 'Food', 0, 300_000, 1_100_000],
    ])
    const all = reportFile({ report: 'general-ledger' }, exportSource())
    expect(all.name).toBe('Orata-General-ledger-2024-12')
    expect(all.tables.map(({ caption }) => caption)).toEqual([
      { name: 'Cash', kind: 'Wallet' },
      { name: 'Bank Permata', kind: 'Wallet' },
      { name: 'Salary', kind: 'Income category' },
      { name: 'Food', kind: 'Expense category' },
      { name: 'Opening balances', kind: 'Equity' },
    ])
  })

  it('is the journal, with the credit under the debit', () => {
    const file = reportFile({ report: 'journal' }, exportSource())
    expect(file.csv.slice(0, 3)).toEqual([
      ['Date', 'Entry', 'Account', 'Debit', 'Credit'],
      ['2024-12-02', 'December salary', 'Cash', 1_000_000, 0],
      ['2024-12-02', 'December salary', 'Salary', 0, 1_000_000],
    ])
    expect(file.tables[0]!.groups[0]!.rows[0]).toEqual([
      { cells: ['2 Dec', 'December salary', 'Cash', '1.000.000', ''] },
      { cells: ['', '', 'Salary', '', '1.000.000'], indented: 2 },
    ])
    expect(file.tables[0]!.total).toEqual(['', 'Total', '3 entries', '1.400.000', '1.400.000'])
  })

  it("has only the family's, under its name", () => {
    const source = exportSource({ book: 'family', familyName: 'Oratakashi Family' })
    const file = reportFile({ report: 'balance-sheet' }, source)
    expect(file.name).toBe('Orata-Family-Balance-sheet-2024-12')
    expect(file.book).toBe('Oratakashi Family')
    expect(file.csv[1]).toEqual(['Assets', 'Family Cash', 500_000])
    expect(reportFile({ report: 'balance-sheet' }, { ...source, familyName: null }).book).toBe(
      'Family',
    )
  })

  it.each([
    [{ from: '2024-12-02', to: '2024-12-08' }, '2024-12-02-to-2024-12-08'],
    [{ from: '2024-11-25', to: '2024-12-24' }, '2024-11-25-to-2024-12-24'],
    [{ from: '2024-02-01', to: '2024-02-29' }, '2024-02'],
  ])('is called after its period', (range, name) => {
    expect(reportFile({ report: 'journal' }, exportSource({ range })).name).toBe(
      `Orata-Journal-${name}`,
    )
  })
})

describe('what a file says of its figures', () => {
  it('is what they differ by and leave out, as another device reads it', () => {
    const { notes, summary, csv } = reportFile({ report: 'trial-balance' }, withDifference())
    expect(summary).toBe('Rp 90.000 difference. 1 transaction not counted.')
    expect(notes).toEqual([
      {
        title: 'Rp 90.000 difference',
        text: expect.stringContaining("couldn't be opened on the device that made this file"),
      },
    ])
    expect(csv[csv.length - 1]).toEqual([expect.stringMatching(/^Rp 90\.000 difference\. Your/)])
  })

  it('leaves the difference out where no wallets are compared', () => {
    const { notes, summary } = reportFile({ report: 'profit-and-loss' }, withDifference())
    expect(summary).toBe('1 transaction not counted.')
    expect(notes.map(({ title }) => title)).toEqual([''])
  })

  it('is of the wallet alone when the file is', () => {
    const cash = reportFile({ report: 'general-ledger', accountId: CASH }, withDifference())
    expect(cash.summary).toBe('Rp 90.000 difference. 1 transaction not counted.')
    const other = { report: 'general-ledger', accountId: walletAccountId('w-permata') } as const
    expect(reportFile(other, withDifference()).summary).toBe('')
  })

  it('names the wallets that could not be checked', () => {
    const all = exportSource()
    const source = { ...all, checks: all.checks.filter(({ walletId }) => walletId !== 'w-cash') }
    const { notes, summary } = reportFile({ report: 'balance-sheet' }, source)
    expect(summary).toBe('1 wallet not checked.')
    expect(notes[0]!.text).toContain("We couldn't check the balance of Cash")
    const permata = { report: 'general-ledger', accountId: walletAccountId('w-permata') } as const
    expect(reportFile(permata, source).notes).toEqual([])
    // As when what was read may be behind: none of them is sure.
    const { notes: behind } = reportFile({ report: 'balance-sheet' }, { ...all, checks: [] })
    expect(behind[0]!.text).toContain("We couldn't check the balance of 2 wallets")
    expect(reportFile({ report: 'journal' }, source).notes).toEqual([])
  })
})
