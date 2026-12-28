import type { Category, CategoryType, SubCategory } from '@/core/model'
import type { CategoryRepository } from '../CategoryRepository'

/**
 * The categories that lead each type, in the design's order, so that the form's shortcuts are the
 * design's. The others follow by name.
 */
const LEADING: Record<CategoryType, string[]> = {
  income: ['Salary', 'Investment', 'Bonus', 'Other Income'],
  expense: [
    'Food',
    'Transportation',
    'Shopping',
    'Bills',
    'Entertainment',
    'Health',
    'Education',
    'Others',
  ],
}

const TYPES: CategoryType[] = ['income', 'expense']

function rank({ type, name }: Category) {
  const index = LEADING[type].indexOf(name)
  return index < 0 ? LEADING[type].length : index
}

/** The order subcategories are shown in. */
export function byName(a: { name: string }, b: { name: string }) {
  return a.name.localeCompare(b.name, 'en')
}

/** Every category: income first, then expense, each in the order the app shows them. */
export function getCategoriesUseCase(repository: CategoryRepository) {
  return async (): Promise<Category[]> =>
    [...(await repository.getCategories())].sort(
      (a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || rank(a) - rank(b) || byName(a, b),
    )
}

export function getSubCategoriesUseCase(repository: CategoryRepository) {
  return async (categoryId: string): Promise<SubCategory[]> =>
    [...(await repository.getSubCategories(categoryId))].sort(byName)
}

export function createSubCategoryUseCase(repository: CategoryRepository) {
  return (categoryId: string, name: string): Promise<SubCategory> =>
    repository.createSubCategory(categoryId, name.trim())
}

export function renameSubCategoryUseCase(repository: CategoryRepository) {
  return (subCategory: SubCategory, name: string): Promise<SubCategory> =>
    repository.renameSubCategory(subCategory, name.trim())
}
