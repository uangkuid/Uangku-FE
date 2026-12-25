/** Names one of the vector icons in `designsystem/category-icon`. */
export type CategoryKey =
  | 'salary'
  | 'investment'
  | 'bonus'
  | 'other-income'
  | 'food'
  | 'transportation'
  | 'shopping'
  | 'bills'
  | 'entertainment'
  | 'health'
  | 'education'
  | 'others'
  | 'telecommunication'
  | 'meals'
  | 'clothes'
  | 'beauty'
  | 'vacation'
  | 'pet'
  | 'sport'
  | 'technology'
  | 'insurance'
  | 'donation'
  | 'transfer'

export type CategoryType = 'income' | 'expense'

/** A transaction category, managed by Uangku's admins. */
export interface Category {
  id: string
  name: string
  type: CategoryType
  /** The backend's id of `type`, which a new transaction names. */
  typeId: string
  /** A temporary URL of the category's picture; null when it has none. */
  iconUrl: string | null
}

/** A user's own finer split of a category. */
export interface SubCategory {
  id: string
  name: string
  categoryId: string
  /** The family it is shared with; null for a personal one. */
  familyId: string | null
}
