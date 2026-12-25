import {
  TRANSFER_CATEGORY,
  type Transfer,
  type UserTransaction,
} from '../domain/model/UserTransaction'
import { toTransactionEntry, type TransactionEntry } from '../presentation/transactionEntry'

/** An expense of Rp 45.000 on Food from the Cash wallet, unless `fields` says otherwise. */
export function userTransaction(id: string, fields: Partial<UserTransaction> = {}) {
  return {
    id,
    walletId: 'w-cash',
    type: 'expense',
    transfer: null,
    categoryId: 'expense-food',
    categoryName: 'Food',
    subCategory: null,
    amount: 45_000,
    notes: 'Warteg',
    date: '2025-01-01',
    revision: 1,
    family: false,
    recordedBy: 'u1',
    recordedAt: '2025-01-01T08:00:00+07:00',
    unverified: false,
    ...fields,
  } satisfies UserTransaction as UserTransaction
}

/** Both sides of a transfer of Rp 100.000 from the Cash to another personal wallet, unless `fields` say otherwise. */
export function transfer(
  id: string,
  fields: Partial<UserTransaction> = {},
  into: Partial<UserTransaction> = {},
): Transfer {
  const shared = {
    type: null,
    categoryId: TRANSFER_CATEGORY.id,
    categoryName: TRANSFER_CATEGORY.name,
    amount: 100_000,
    notes: 'Savings',
    ...fields,
  }
  const out = userTransaction(`${id}-out`, shared)
  const other = userTransaction(`${id}-in`, { ...shared, walletId: 'w-permata', ...into })
  const to = ({ id: transactionId, walletId }: UserTransaction) => ({ transactionId, walletId })
  return {
    out: { ...out, transfer: { id, direction: 'out', counterpart: to(other) } },
    in: { ...other, transfer: { id, direction: 'in', counterpart: to(out) } },
  }
}

function entry(
  id: string,
  day: number,
  categoryName: string,
  notes: string,
  wallet: string,
  amount: number,
): TransactionEntry {
  const date = `2025-01-${String(day).padStart(2, '0')}`
  const type = amount < 0 ? 'expense' : 'income'
  const walletId = `w-${wallet.toLowerCase()}`
  return {
    ...toTransactionEntry(
      userTransaction(id, { type, categoryName, notes, walletId, date, amount: Math.abs(amount) }),
    ),
    wallet,
  }
}

/** Transactions as the screens draw them. */
export const ledger: TransactionEntry[] = [
  entry('t1', 1, 'Food', 'Warteg', 'Cash', -45_000),
  entry('t3a', 3, 'Bonus', 'Year-end bonus', 'Permata', 1_500_000),
  entry('t3b', 3, 'Transportation', 'Grab', 'Cash', -35_000),
  entry('t4', 4, 'Food', 'Mie Gacoan', 'Cash', -15_000),
  entry('t5a', 5, 'Salary', 'Salary', 'Cash', 2_500_000),
  entry('t5b', 5, 'Investment', 'Bitcoin', 'Cash', -2_500_000),
  entry('t5c', 5, 'Investment', 'Bitcoin', 'Jago', -2_500_000),
  entry('t7', 7, 'Telecommunication', 'Phone credit', 'Dana', -100_000),
  entry('t26', 26, 'Investment', 'Dividend', 'Jago', 250_000),
]
