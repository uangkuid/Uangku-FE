import type { Category, CategoryType, SubCategory } from '@/core/model'
import type { CategoryDto, SubCategoryDto } from './dto'

/** The backend's transaction types, by name in lower case. */
const TYPES: Record<string, CategoryType> = { income: 'income', spending: 'expense' }

/** Null for a category of a transaction type the app does not know. */
export function toCategory(dto: CategoryDto): Category | null {
  const type = TYPES[dto.transaction_types.name?.toLowerCase() ?? '']
  const typeId = dto.transaction_types.id
  if (!type || !typeId) return null
  return { id: dto.id, name: dto.name, type, typeId, iconUrl: dto.icon || null }
}

export function toSubCategory(dto: SubCategoryDto, categoryId: string): SubCategory {
  return { id: dto.id, name: dto.name, categoryId, familyId: dto.families ?? null }
}
