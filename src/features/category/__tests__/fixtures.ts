import type { Category, CategoryType, SubCategory, User } from '@/core/model'

export function category(
  type: CategoryType,
  name: string,
  iconUrl: string | null = null,
): Category {
  const id = `${type}-${name.toLowerCase().replace(/\s+/g, '-')}`
  return { id, name, type, typeId: `type-${type}`, iconUrl }
}

/** The names of some of the backend's categories, in the order the use case returns them. */
export const CATEGORIES: Category[] = [
  ...['Salary', 'Investment', 'Bonus', 'Other Income'].map((name) => category('income', name)),
  ...[
    'Food',
    'Transportation',
    'Shopping',
    'Bills',
    'Entertainment',
    'Health',
    'Education',
    'Others',
    'Investment',
    'Telecommunication',
  ].map((name) => category('expense', name)),
]

export function subCategory(categoryId: string, name: string): SubCategory {
  return { id: `${categoryId}-${name.toLowerCase()}`, name, categoryId, familyId: null }
}

export function user(id: string): User {
  return { id, name: id, email: `${id}@email.com`, avatar: null, isPinEnabled: false, family: null }
}
