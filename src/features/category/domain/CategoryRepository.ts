import type { Category, SubCategory } from '@/core/model'

export interface CategoryRepository {
  /** Every category, income and expense, in no particular order. */
  getCategories(): Promise<Category[]>
  /** The signed-in user's own subcategories of one category. */
  getSubCategories(categoryId: string): Promise<SubCategory[]>
  /** A personal one. The name is stored as it is, unencrypted (`docs/api-contract.md` §4.9). */
  createSubCategory(categoryId: string, name: string): Promise<SubCategory>
  renameSubCategory(subCategory: SubCategory, name: string): Promise<SubCategory>
}
