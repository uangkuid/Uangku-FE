import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useOverlayStore } from '@/core/designsystem/overlay/overlays'
import type { Category, SubCategory } from '@/core/model'
import { ApiError } from '@/core/network/ApiError'
import { useSessionStore } from '@/core/session/sessionStore'
import { CATEGORIES, subCategory, user } from '../../../__tests__/fixtures'
import CategoryListSheet from '../CategoryListSheet.vue'

const useCases = vi.hoisted(() => ({
  getCategories: vi.fn<() => Promise<Category[]>>(),
  getSubCategories: vi.fn<(categoryId: string) => Promise<SubCategory[]>>(),
  createSubCategory: vi.fn<(categoryId: string, name: string) => Promise<SubCategory>>(),
  renameSubCategory: vi.fn<(renamed: SubCategory, name: string) => Promise<SubCategory>>(),
}))
vi.mock('@/features/category/di', () => ({ categoryUseCases: useCases }))

const SALARY = 'income-salary'
let saved: SubCategory[]

enableAutoUnmount(afterEach)

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().unlock(user('orata'))
  saved = [subCategory(SALARY, 'Company')]
  useCases.getCategories.mockResolvedValue(CATEGORIES)
  useCases.getSubCategories.mockImplementation(async () => [...saved])
  useCases.createSubCategory.mockImplementation(async (categoryId, name) => {
    const made = subCategory(categoryId, name)
    saved.push(made)
    return made
  })
})

afterEach(() => {
  vi.resetAllMocks()
  document.body.innerHTML = ''
})

/** The sheets are teleported to the body. */
const page = () => new DOMWrapper(document.body)
const dialog = (title: string) => {
  const found = page()
    .findAll('[role="dialog"]')
    .find((sheet) => sheet.find('h2').text() === title)
  if (!found) throw new Error(`no sheet ${title}`)
  return found
}
const titles = () =>
  page()
    .findAll('[role="dialog"] h2')
    .map((title) => title.text())
const button = (title: string, text: string) => {
  const found = dialog(title)
    .findAll('button')
    .find((candidate) => candidate.text() === text)
  if (!found) throw new Error(`no button ${text}`)
  return found
}
const rows = (title: string, list: string) =>
  dialog(title)
    .findAll(`ul[aria-label="${list}"] li`)
    .map((row) => row.text())

async function openList() {
  const wrapper = mount(CategoryListSheet, { attachTo: document.body })
  await flushPromises()
  return wrapper
}

async function openSalary() {
  const wrapper = await openList()
  await button('Category', 'Salary').trigger('click')
  await flushPromises()
  return wrapper
}

async function save(title: string, name: string) {
  await dialog(title).get('input').setValue(name)
  await dialog(title).get('form').trigger('submit')
  await flushPromises()
}

describe('CategoryListSheet', () => {
  it('lists every category, telling apart two of the same name', async () => {
    await openList()

    const listed = rows('Category', 'Categories')
    expect(listed).toHaveLength(CATEGORIES.length)
    expect(listed[0]).toBe('Salary')
    expect(listed.filter((row) => row.startsWith('Investment'))).toEqual([
      'InvestmentIncome',
      'InvestmentExpense',
    ])

    await dialog('Category').get('input[type="search"]').setValue('foo')
    expect(rows('Category', 'Categories')).toEqual(['Food'])
    await dialog('Category').get('input[type="search"]').setValue('zzz')
    expect(dialog('Category').text()).toContain('No category matches your search.')
  })

  it('offers to try again when the list does not arrive', async () => {
    useCases.getCategories.mockRejectedValueOnce(new Error('offline'))
    await openList()
    expect(dialog('Category').text()).toContain('Couldn’t load the categories.')

    await button('Category', 'Retry').trigger('click')
    await flushPromises()
    expect(rows('Category', 'Categories')).toHaveLength(CATEGORIES.length)
  })

  it('adds a subcategory, and tells the sheets stacked over it', async () => {
    const wrapper = await openSalary()
    expect(rows('Salary', 'Sub categories')).toEqual(['Company'])

    await button('Salary', 'Sub Category').trigger('click')
    expect(titles()).toEqual(['Category', 'Salary', 'New Sub Category'])
    expect(wrapper.emitted('stacked')).toContainEqual([2])
    await save('New Sub Category', '  Freelance  ')

    expect(useCases.createSubCategory).toHaveBeenCalledWith(SALARY, 'Freelance')
    expect(titles()).toEqual(['Category', 'Salary'])
    expect(rows('Salary', 'Sub categories')).toEqual(['Company', 'Freelance'])
  })

  it('asks for a name that is not there yet', async () => {
    await openSalary()
    await button('Salary', 'Sub Category').trigger('click')

    await save('New Sub Category', '   ')
    expect(dialog('New Sub Category').text()).toContain('Enter a sub category name.')
    await save('New Sub Category', 'company')
    expect(dialog('New Sub Category').text()).toContain('Sub category company already exists.')
    expect(useCases.createSubCategory).not.toHaveBeenCalled()
  })

  it("says in its own words why the backend's refusal or a lost answer failed it", async () => {
    await openSalary()
    await button('Salary', 'Sub Category').trigger('click')

    useCases.createSubCategory.mockRejectedValueOnce(
      new ApiError(400, 'Sub category Gig already exists'),
    )
    await save('New Sub Category', 'Gig')
    expect(dialog('New Sub Category').get('[role="alert"]').text()).toBe(
      'Sub category Gig already exists.',
    )

    useCases.createSubCategory.mockRejectedValueOnce(new ApiError(0, 'Network error'))
    await save('New Sub Category', 'Gig')
    expect(dialog('New Sub Category').get('[role="alert"]').text()).toContain('connection')
  })

  it('renames one, and stays open while it is saved', async () => {
    let answer: (renamed: SubCategory) => void = () => {}
    useCases.renameSubCategory.mockImplementation(
      () => new Promise((resolve) => (answer = resolve)),
    )
    await openSalary()
    await button('Salary', 'Company').trigger('click')
    expect(dialog('Edit Sub Category').get('input').element.value).toBe('Company')

    await save('Edit Sub Category', 'Office')
    expect(dialog('Edit Sub Category').get('input').element.readOnly).toBe(true)
    useOverlayStore().closeTop()
    await button('Edit Sub Category', 'Cancel').trigger('click')
    expect(titles()).toContain('Edit Sub Category')

    saved = [{ ...saved[0]!, name: 'Office' }]
    answer(saved[0]!)
    await flushPromises()
    expect(titles()).toEqual(['Category', 'Salary'])
    expect(rows('Salary', 'Sub categories')).toEqual(['Office'])
  })

  it('sends the old name after a rename that failed, which may have gone through', async () => {
    useCases.renameSubCategory.mockRejectedValueOnce(new ApiError(0, 'Network error'))
    await openSalary()
    await button('Salary', 'Company').trigger('click')
    await save('Edit Sub Category', 'Office')

    useCases.renameSubCategory.mockResolvedValueOnce(saved[0]!)
    await save('Edit Sub Category', 'Company')

    expect(useCases.renameSubCategory).toHaveBeenLastCalledWith(saved[0], 'Company')
    expect(titles()).toEqual(['Category', 'Salary'])
  })

  it('has its own words for a category without any', async () => {
    saved = []
    await openSalary()
    expect(dialog('Salary').text()).toContain('No Data Yet')
  })
})
