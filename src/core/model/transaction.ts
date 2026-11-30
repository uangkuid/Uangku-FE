import type { Category } from './category'

export interface Transaction {
  category: Category
  categoryName: string
  notes: string
  date: string
  wallet: string
  family?: boolean
  /** Positive for income, negative for spending. */
  amount: number
}
