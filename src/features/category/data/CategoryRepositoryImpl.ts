import type { Category, SubCategory } from '@/core/model'
import { fetchAllPages } from '@/core/network/pagination'
import type { CategoryRepository } from '../domain/CategoryRepository'
import { categoryApi } from './remote/categoryApi'
import { toCategory, toSubCategory } from './remote/mappers'

export class CategoryRepositoryImpl implements CategoryRepository {
  async getCategories(): Promise<Category[]> {
    const dtos = await fetchAllPages(categoryApi.categories)
    return dtos.flatMap((dto) => toCategory(dto) ?? [])
  }

  async getSubCategories(categoryId: string): Promise<SubCategory[]> {
    const dtos = await fetchAllPages((page) => categoryApi.subCategories(categoryId, page))
    return dtos.map((dto) => toSubCategory(dto, categoryId))
  }
}
