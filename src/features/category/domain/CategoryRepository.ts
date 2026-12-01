import type { Category, SubCategory } from '@/core/model'

export interface CategoryRepository {
  /** Every category, income and expense, in no particular order. */
  getCategories(): Promise<Category[]>
  /** The signed-in user's own subcategories of one category. */
  getSubCategories(categoryId: string): Promise<SubCategory[]>
}
