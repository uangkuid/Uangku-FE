import { categoryKeyFor } from '@/core/designsystem/category-icon/categoryIcons'
import type { Category, CategoryKey, CategoryType, SubCategory } from '@/core/model'

/** A category or one of its subcategories, as the form selects it. */
export interface CategoryChoice {
  /** The category's id, followed by `/` and the subcategory's id for one of those. */
  key: string
  categoryId: string
  subCategoryId?: string
  name: string
  icon: CategoryKey
  iconUrl: string | null
}

/** How many categories the form's grid shows. */
export const GRID_SIZE: Record<CategoryType, number> = { expense: 8, income: 4 }

export function categoryChoice(category: Category, subCategory?: SubCategory): CategoryChoice {
  return {
    key: subCategory ? `${category.id}/${subCategory.id}` : category.id,
    categoryId: category.id,
    subCategoryId: subCategory?.id,
    name: subCategory?.name ?? category.name,
    icon: categoryKeyFor(category.name),
    iconUrl: category.iconUrl,
  }
}

/**
 * The grid's shortcuts: the first `size` categories. A selection from elsewhere in the list takes
 * the last place, so that it stays visible.
 */
export function gridChoices(categories: Category[], size: number, selected?: CategoryChoice) {
  const choices = categories.slice(0, size).map((category) => categoryChoice(category))
  if (!selected || choices.some((choice) => choice.key === selected.key)) return choices

  // The picture's address comes from the list, which may have been read again since the pick.
  const category = categories.find((candidate) => candidate.id === selected.categoryId)
  if (category) choices[choices.length - 1] = { ...selected, iconUrl: category.iconUrl }
  return choices
}
