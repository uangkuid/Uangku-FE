/**
 * Prototype data for a wallet's page, taken from the design: its activity. The wallets and their members
 * come from the backend (`wallets` store, `useWalletMembers`).
 */
import type { CategoryKey } from '@/core/model'

export type MemberKey = 'O' | 'A' | 'R'

export interface WalletTransaction {
  category: CategoryKey
  categoryName: string
  notes: string
  amount: number
  date: string
  /** Who recorded it; shown on family wallets. */
  by: MemberKey
}

/** The design draws one wallet's activity; the prototype shows it for every wallet. */
export const walletActivity = {
  income: 1_600_000,
  spending: 1_500_000,
  /** Cumulative totals per day. */
  chart: {
    days: ['22 Jul', '23 Jul', '24 Jul', '25 Jul', '26 Jul', '27 Jul', '28 Jul', '29 Jul'],
    income: [100_000, 450_000, 700_000, 1_000_000, 1_600_000, 1_600_000, 1_600_000, 1_600_000],
    spending: [100_000, 100_000, 400_000, 650_000, 1_000_000, 1_000_000, 1_300_000, 1_500_000],
    max: 2_000_000,
    ticks: ['2 jt', '1,5 jt', '1 jt', '500 rb', '0'],
    initialDay: 4,
  },
  transactions: [
    {
      category: 'salary',
      categoryName: 'Salary',
      notes: 'Salary',
      amount: 2_500_000,
      date: '1 Jan 25',
      by: 'O',
    },
    {
      category: 'food',
      categoryName: 'Food',
      notes: 'GoFood',
      amount: -50_000,
      date: '1 Jan 25',
      by: 'A',
    },
    {
      category: 'transportation',
      categoryName: 'Transportation',
      notes: 'Go Car',
      amount: -80_000,
      date: '1 Jan 25',
      by: 'O',
    },
    {
      category: 'telecommunication',
      categoryName: 'Telecommunication',
      notes: 'iPhone',
      amount: -10_500_000,
      date: '1 Jan 25',
      by: 'R',
    },
    {
      category: 'salary',
      categoryName: 'Salary',
      notes: 'Salary',
      amount: 52_500_000,
      date: '1 Jan 25',
      by: 'A',
    },
    {
      category: 'bills',
      categoryName: 'Bills',
      notes: 'Electricity',
      amount: -350_000,
      date: '31 Dec 24',
      by: 'O',
    },
  ] satisfies WalletTransaction[],
}
