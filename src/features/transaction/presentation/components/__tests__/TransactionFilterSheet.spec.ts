import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Category } from '@/core/model'
import { category } from '@/features/category/__tests__/fixtures'
import { MAX_AGE_MS } from '@/features/category/presentation/stores/categories'
import TransactionFilterSheet from '../TransactionFilterSheet.vue'

const getCategories = vi.hoisted(() => vi.fn<() => Promise<Category[]>>())
vi.mock('@/features/category/di', () => ({ categoryUseCases: { getCategories } }))
vi.mock('@/features/wallet/di', () => ({ walletUseCases: { getWallets: async () => [] } }))

enableAutoUnmount(afterEach)
beforeEach(() => setActivePinia(createPinia()))
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

function mountSheet() {
  return mount(TransactionFilterSheet, { attachTo: document.body })
}

describe('TransactionFilterSheet', () => {
  it('keeps a ticked category on offer when a refresh drops it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    getCategories.mockResolvedValueOnce([category('expense', 'Food'), category('expense', 'Pet')])
    const first = mountSheet()
    await flushPromises()
    first.unmount()

    // The list is old when the sheet opens again: it shows while the new one is on its way.
    vi.advanceTimersByTime(MAX_AGE_MS)
    let answer: (list: Category[]) => void = () => {}
    getCategories.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const wrapper = mountSheet()
    const section = wrapper.findAll('button').find((item) => item.text().startsWith('Category'))!
    await section.trigger('click')
    const box = (name: string) =>
      wrapper.findAll('[role="checkbox"]').find((item) => item.text() === name)
    await box('Pet')!.trigger('click')

    answer([category('expense', 'Food')])
    await flushPromises()

    expect(box('Pet')?.attributes('aria-checked')).toBe('true')
    await box('Pet')!.trigger('click')
    expect(box('Pet')).toBeUndefined()
  })
})
