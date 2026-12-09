import { apiRequest } from '@/core/network/apiClient'
import { sendRequest } from '@/core/network/http'
import type { CategoryDto, SubCategoryDto } from './dto'

/** The category endpoints, like a Retrofit service interface. */
export const categoryApi = {
  /** Public. Not filtered: the backend's `filter` takes a type's name and the app wants them all. */
  categories(page: number) {
    return sendRequest<CategoryDto[]>(`/categories?page=${page}`)
  },

  subCategories(categoryId: string, page: number) {
    const id = encodeURIComponent(categoryId)
    return apiRequest<SubCategoryDto[]>(`/categories/${id}?page=${page}`)
  },
}
