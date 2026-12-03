/**
 * Prototype data for the home page, taken from the design. There is no API yet: replace this
 * module with real requests once it exists.
 */

import type { CategoryKey, Transaction } from '@/core/model'

export interface SpendingCategory {
  category: CategoryKey
  name: string
  amount: number
  /** Share of this month's spending, 0–100. */
  percent: number
}

export const homeData = {
  /** The family name the wallet picker shows; the family screens have their own prototype. */
  familyName: 'Orata Family',
  today: 'Sunday, 5 January 2025',
  greeting: 'Good evening',
  /** The total balance and the wallets come from the backend (`wallets` store). */
  monthlyChange: 3_000_000,
  month: {
    name: 'January',
    income: 3_500_000,
    spending: 500_000,
    /** As drawn in the design; it does not equal spending / income. */
    spentPercent: 12.5,
  },
  /** What the month looks like without the family's data (`Home — Family key required`). */
  personal: {
    monthlyChange: 500_000,
    month: { income: 1_000_000, spending: 500_000, spentPercent: 50 },
  },
  transactions: [
    {
      category: 'investment',
      categoryName: 'Investment',
      notes: 'Bitcoin',
      date: '5 Jan',
      wallet: 'Bank Jago',
      amount: -460_000,
    },
    {
      category: 'other-income',
      categoryName: 'Other Income',
      notes: 'Freelance fee',
      date: '4 Jan',
      wallet: 'Bank Permata',
      amount: 1_000_000,
    },
    {
      category: 'transportation',
      categoryName: 'Transportation',
      notes: 'Grab',
      date: '3 Jan',
      wallet: 'Cash',
      amount: -35_000,
    },
    {
      category: 'food',
      categoryName: 'Food',
      notes: 'Indomie',
      date: '3 Jan',
      wallet: 'Cash',
      amount: -5_000,
    },
    {
      category: 'salary',
      categoryName: 'Salary',
      notes: 'January salary',
      date: '1 Jan',
      wallet: 'Orata Family Cash',
      family: true,
      amount: 2_500_000,
    },
  ] satisfies Transaction[],
  topSpending: [
    { category: 'investment', name: 'Investment', amount: 460_000, percent: 92 },
    { category: 'transportation', name: 'Transportation', amount: 35_000, percent: 7 },
    { category: 'food', name: 'Food', amount: 5_000, percent: 1 },
  ] satisfies SpendingCategory[],
}
