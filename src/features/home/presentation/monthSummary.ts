import type { CategoryKey } from '@/core/model'
import type { DateRange } from '@/core/common/date'
import {
  counted,
  uncountedText,
  type TransactionEntry,
} from '@/features/transaction/presentation/transactionEntry'

export interface SpendingCategory {
  category: CategoryKey
  name: string
  iconUrl: string | null
  amount: number
  /** Share of the month's spending, 0–100, not rounded. */
  percent: number
}

export interface MonthSummary {
  income: number
  spending: number
  /**
   * What it did to the total of the wallets. Unlike the other amounts it has the transfers: those with
   * a wallet that is not among them do change it. Null when one of the month did not open.
   */
  change: number | null
  /** Not rounded, and above 100 when more went out than came in. Null without any income. */
  spentPercent: number | null
  /** The categories most was spent on, the largest first. */
  topSpending: SpendingCategory[]
  /** Says how many transactions the amounts leave out; empty when they have them all. */
  uncounted: string
}

const TOP_CATEGORIES = 3

/** Adds up a month, like the transactions screen: also what is dated later in it than today. */
export function summarizeMonth(entries: TransactionEntry[], { from, to }: DateRange): MonthSummary {
  const inMonth = entries.filter((entry) => entry.date >= from && entry.date <= to)
  const totalled = counted(inMonth)
  let income = 0
  let spending = 0
  const categories = new Map<string, SpendingCategory>()
  for (const { amount, category, categoryName: name, iconUrl } of totalled) {
    if (amount >= 0) {
      income += amount
      continue
    }
    spending -= amount
    const known = categories.get(name) ?? { category, name, iconUrl, amount: 0, percent: 0 }
    categories.set(name, { ...known, amount: known.amount - amount })
  }
  return {
    income,
    spending,
    change: inMonth.some((entry) => entry.unreadable)
      ? null
      : inMonth.reduce((sum, { amount }) => sum + amount, 0),
    spentPercent: income ? (spending / income) * 100 : null,
    topSpending: [...categories.values()]
      .sort((a, b) => b.amount - a.amount)
      .slice(0, TOP_CATEGORIES)
      .map((item) => ({ ...item, percent: (item.amount / spending) * 100 })),
    uncounted: uncountedText(totalled),
  }
}

export function greetingAt(hour: number): string {
  if (hour >= 4 && hour < 12) return 'Good morning'
  return hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening'
}
