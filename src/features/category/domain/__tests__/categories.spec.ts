import { describe, expect, it } from 'vitest'
import { category, subCategory } from '../../__tests__/fixtures'
import type { CategoryRepository } from '../CategoryRepository'
import { getCategoriesUseCase, getSubCategoriesUseCase } from '../usecase/categories'

const repository: CategoryRepository = {
  getCategories: async () => [
    category('expense', 'Vacation'),
    category('expense', 'Others'),
    category('income', 'Bonus'),
    category('expense', 'Beauty'),
    category('income', 'Salary'),
    category('expense', 'Food'),
  ],
  getSubCategories: async (id) => [subCategory(id, 'Restaurant'), subCategory(id, 'Coffee')],
}

describe('category use cases', () => {
  it("puts income first, then each type in the design's order and the rest by name", async () => {
    const categories = await getCategoriesUseCase(repository)()

    expect(categories.map((item) => item.name)).toEqual([
      'Salary',
      'Bonus',
      'Food',
      'Others',
      'Beauty',
      'Vacation',
    ])
  })

  it('sorts subcategories by name', async () => {
    const subCategories = await getSubCategoriesUseCase(repository)('food')

    expect(subCategories.map((item) => item.name)).toEqual(['Coffee', 'Restaurant'])
  })
})
