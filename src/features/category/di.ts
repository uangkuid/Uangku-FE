import { CategoryRepositoryImpl } from './data/CategoryRepositoryImpl'
import {
  createSubCategoryUseCase,
  getCategoriesUseCase,
  getSubCategoriesUseCase,
  renameSubCategoryUseCase,
} from './domain/usecase/categories'

/** The category feature's composition root. Tests mock this module to pass fakes. */
const categoryRepository = new CategoryRepositoryImpl()

export const categoryUseCases = {
  getCategories: getCategoriesUseCase(categoryRepository),
  getSubCategories: getSubCategoriesUseCase(categoryRepository),
  createSubCategory: createSubCategoryUseCase(categoryRepository),
  renameSubCategory: renameSubCategoryUseCase(categoryRepository),
}

export type CategoryUseCases = typeof categoryUseCases
