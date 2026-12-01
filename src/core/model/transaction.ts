import type { CategoryKey } from './category'

export interface Transaction {
  category: CategoryKey
  categoryName: string
  notes: string
  date: string
  wallet: string
  family?: boolean
  /** Positive for income, negative for spending. */
  amount: number
}
