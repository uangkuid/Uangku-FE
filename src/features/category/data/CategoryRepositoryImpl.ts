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

  async createSubCategory(categoryId: string, name: string): Promise<SubCategory> {
    const { data } = await categoryApi.createSubCategory(categoryId, name)
    return toSubCategory(data, categoryId)
  }

  async renameSubCategory(subCategory: SubCategory, name: string): Promise<SubCategory> {
    const { categoryId, id } = subCategory
    const { data } = await categoryApi.renameSubCategory(categoryId, id, name)
    return toSubCategory(data, categoryId)
  }
}
