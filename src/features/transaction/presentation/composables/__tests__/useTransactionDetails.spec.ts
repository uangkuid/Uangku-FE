import { beforeEach, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope } from 'vue'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { useTransactionsStore } from '../../stores/transactions'
import { useTransactionDetails } from '../useTransactionDetails'

const uc = vi.hoisted(() => ({
  getTransactions: vi.fn<() => Promise<UserTransaction[]>>(),
  remove: vi.fn<() => Promise<number>>(),
}))
vi.mock('@/features/transaction/di', () => ({ transactionUseCases: uc }))
vi.mock('@/features/category/di', () => ({ categoryUseCases: {} }))
vi.mock('@/features/wallet/di', () => ({ walletUseCases: {} }))

beforeEach(() => setActivePinia(createPinia()))

it('shows a deletion on its way only for the transaction it is about', async () => {
  uc.getTransactions.mockResolvedValue([userTransaction('a'), userTransaction('b')])
  let finish = (_balance: number) => {}
  uc.remove.mockReturnValue(new Promise((resolve) => (finish = resolve)))
  await useTransactionsStore().load([2025])
  const scope = effectScope()
  const details = scope.run(() => useTransactionDetails())!

  details.open('a')
  void details.remove()
  expect(details.removing).toBe(true)

  details.open('b')
  expect(details.removing).toBe(false)

  finish(0)
  await flushPromises()
  // Only the deleted one is gone; the other's details stay open.
  expect(details.entry?.id).toBe('b')
  scope.stop()
})
