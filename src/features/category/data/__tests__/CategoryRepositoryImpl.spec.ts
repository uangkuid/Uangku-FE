import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { envelope, headersOf, stubFetch } from '@/core/network/__tests__/fakeFetch'
import { useSessionStore } from '@/core/session/sessionStore'
import { CategoryRepositoryImpl } from '../CategoryRepositoryImpl'

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().setAccessToken('token')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function list(data: unknown[], totalData = data.length) {
  return {
    body: { ...envelope(data), meta: { current_page: 1, total_data: totalData, total_page: 1 } },
  }
}

function dto(id: string, name: string, type: string | null, icon: string | null = null) {
  return { id, name, icon, transaction_types: { id: type && `type-${type}`, name: type } }
}

describe('CategoryRepositoryImpl', () => {
  it('reads every page of the categories, unfiltered', async () => {
    const first = Array.from({ length: 10 }, (_, index) => dto(`c${index}`, 'Food', 'Spending'))
    const fetchMock = stubFetch((path) =>
      list(path.endsWith('page=1') ? first : [dto('c10', 'Salary', 'Income')], 11),
    )

    const categories = await new CategoryRepositoryImpl().getCategories()

    expect(categories).toHaveLength(11)
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/categories?page=1',
      '/api/categories?page=2',
    ])
  })

  it('maps the type and the icon, and drops a type it does not know', async () => {
    stubFetch(() =>
      list([
        dto('1', 'Food', 'Spending', 'https://files.test/Food.png'),
        dto('2', 'Salary', 'Income', ''),
        dto('3', 'Loan', 'Transfer'),
        dto('4', 'Lost', null),
      ]),
    )

    expect(await new CategoryRepositoryImpl().getCategories()).toEqual([
      {
        id: '1',
        name: 'Food',
        type: 'expense',
        typeId: 'type-Spending',
        iconUrl: 'https://files.test/Food.png',
      },
      { id: '2', name: 'Salary', type: 'income', typeId: 'type-Income', iconUrl: null },
    ])
  })

  it("reads a category's subcategories as the signed-in user", async () => {
    const fetchMock = stubFetch(() => list([{ id: 's1', name: 'Coffee', families: null }]))

    const subCategories = await new CategoryRepositoryImpl().getSubCategories('c1')

    expect(subCategories).toEqual([{ id: 's1', name: 'Coffee', categoryId: 'c1', familyId: null }])
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/categories/c1?page=1')
    expect(headersOf(fetchMock.mock.calls[0]![1]).Authorization).toBe('Bearer token')
  })

  it('makes and renames a subcategory', async () => {
    const fetchMock = stubFetch((path) => ({
      body: envelope({ id: 's1', name: path.endsWith('s1') ? 'Beans' : 'Coffee' }),
    }))
    const repository = new CategoryRepositoryImpl()

    const made = await repository.createSubCategory('c1', 'Coffee')
    const renamed = await repository.renameSubCategory(made, 'Beans')

    expect(made).toEqual({ id: 's1', name: 'Coffee', categoryId: 'c1', familyId: null })
    expect(renamed.name).toBe('Beans')
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      ['/api/categories/c1', 'POST', '{"name":"Coffee"}'],
      ['/api/categories/c1/s1', 'PUT', '{"name":"Beans"}'],
    ])
  })

  it('fails on a server error sent with HTTP 200', async () => {
    stubFetch(() => ({ body: envelope(null, 500, 'SQLSTATE') }))

    await expect(new CategoryRepositoryImpl().getCategories()).rejects.toThrow('SQLSTATE')
  })
})
