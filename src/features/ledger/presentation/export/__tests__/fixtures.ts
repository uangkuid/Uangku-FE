import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { vi } from 'vitest'
import { transfer, userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { reconcile } from '../../../domain/balances'
import { buildLedger, type Book, type LedgerWallet } from '../../../domain/buildLedger'
import type { ExportSource } from '../reportFile'

export const DECEMBER = { from: '2024-12-01', to: '2024-12-31' }

function wallet(id: string, name: string, balance: number | null, family = false): LedgerWallet {
  return { id, name, balance, startingBalance: 500_000, family, createdAt: '2024-11-01T08:00:00Z' }
}

const moved = transfer('move', { date: '2024-12-03', notes: 'Top up' })
export const RECORDED: UserTransaction[] = [
  userTransaction('salary', {
    date: '2024-12-02',
    type: 'income',
    categoryId: 'income-salary',
    categoryName: 'Salary',
    notes: 'December salary',
    amount: 1_000_000,
  }),
  userTransaction('dinner', { date: '2024-12-04', notes: 'Dinner', amount: 300_000 }),
  moved.out,
  moved.in,
]

/** What the pages give the export, by default the user's own December in two wallets. */
export function exportSource(
  fields: Partial<ExportSource> & {
    book?: Book
    wallets?: LedgerWallet[]
    transactions?: UserTransaction[]
  } = {},
): ExportSource {
  const {
    book = 'personal',
    transactions = RECORDED,
    wallets = [
      wallet('w-cash', 'Cash', 1_100_000),
      wallet('w-permata', 'Bank Permata', 600_000),
      wallet('w-family', 'Family Cash', 500_000, true),
    ],
    ...rest
  } = fields
  const ledger = buildLedger({ book, wallets, transactions })
  return {
    ledger,
    range: DECEMBER,
    unit: 'month',
    familyName: null,
    checks: reconcile(ledger, wallets).filter(({ difference }) => difference !== null),
    unreadable: [],
    ...rest,
  }
}

/** Serves the fonts from the source, as the dev server would. */
export function serveFonts() {
  const fetchFont = vi.fn<(url: string) => Promise<Response>>(
    async (url) => new Response(new Uint8Array(await readFile(join(process.cwd(), url)))),
  )
  vi.stubGlobal('fetch', fetchFont)
  return fetchFont
}
