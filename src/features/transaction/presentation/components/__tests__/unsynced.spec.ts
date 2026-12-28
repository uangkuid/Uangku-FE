import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h } from 'vue'
import type { Category } from '@/core/model'
import { reportAnswer, reportDevice } from '@/core/network/connection'
import { useSessionStore } from '@/core/session/sessionStore'
import { CATEGORIES, user } from '@/features/category/__tests__/fixtures'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import { queuedExpense, queuedTransaction } from '@/features/transaction/__tests__/fakeOutbox'
import type { QueuedTransaction } from '@/features/transaction/domain/model/QueuedTransaction'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { useTransactionDetails } from '../../composables/useTransactionDetails'
import { useOutboxStore } from '../../stores/outbox'
import { useTransactionsStore } from '../../stores/transactions'
import NewTransactionSheet from '../NewTransactionSheet.vue'
import TransactionDetails from '../TransactionDetails.vue'

vi.mock('@/core/platform/outboxLock', () => ({
  canLockOutbox: () => true,
  withOutboxLock: (_userId: string, task: () => Promise<unknown>) => task(),
}))
vi.mock('@/core/cache/OfflineCache', async () => {
  const { fakeOfflineCache } = await import('@/core/cache/__tests__/fakeOfflineCache')
  return { offlineCache: fakeOfflineCache() }
})
const queue = vi.hoisted(() => ({}) as { rows: QueuedTransaction[] })
vi.mock('@/features/transaction/outboxDi', async () => {
  const { fakeOutbox } = await import('@/features/transaction/__tests__/fakeOutbox')
  return Object.assign(queue, fakeOutbox())
})
const getTransactions = vi.hoisted(() => vi.fn<() => Promise<UserTransaction[]>>())
vi.mock('@/features/transaction/di', () => ({ transactionUseCases: { getTransactions } }))
vi.mock('@/features/category/di', () => ({
  categoryUseCases: {
    getCategories: async (): Promise<Category[]> => CATEGORIES,
    getSubCategories: async () => [],
  },
}))
// A family's among them too, as a list that was read before.
vi.mock('@/features/wallet/di', () => ({ walletUseCases: { getWallets: async () => WALLETS } }))
vi.mock('@/features/family/di', () => ({}))

enableAutoUnmount(afterEach)
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 0, 5, 12) })
  setActivePinia(createPinia())
  queue.rows.length = 0
  getTransactions.mockResolvedValue([userTransaction('stored')])
  useSessionStore().unlock({ ...user('orata'), id: 'u1' })
  useSessionStore().setAccessToken('token')
  await useWalletsStore().load()
  await useTransactionsStore().load([2025])
  reportDevice(false)
})
afterEach(() => {
  reportAnswer()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

const button = (text: string) =>
  [...document.querySelectorAll('button')].find((item) => item.textContent?.trim() === text)
async function press(text: string) {
  button(text)!.click()
  await flushPromises()
}
const text = () => document.body.textContent!.replace(/\s+/g, ' ')

async function mountForm(editId?: string, walletId?: string): Promise<VueWrapper> {
  const wrapper = mount(NewTransactionSheet, {
    props: { editId, walletId },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

/** Opens the details of one. */
async function openDetails(id: string) {
  await useOutboxStore().refresh()
  let details!: ReturnType<typeof useTransactionDetails>
  const Screen = defineComponent(() => {
    details = useTransactionDetails()
    return () => h(TransactionDetails, { details })
  })
  mount(Screen, { attachTo: document.body })
  details.open(id)
  await flushPromises()
}

describe('the form without a connection', () => {
  it('keeps the transaction on this device, and says so', async () => {
    const wrapper = await mountForm()
    expect(text()).toContain('It syncs when you’re back online.')
    expect(button('Cash')).toBeDefined()
    expect(button('Family Cash')).toBeUndefined()
    expect(text()).toContain('Family wallets need a connection.')

    await wrapper.get('input[inputmode="numeric"]').setValue('50000')
    await press('Food')
    await wrapper.get('[aria-label="More save options"]').trigger('click')
    await press('Save & add another')
    expect(wrapper.get('[role="status"]').text()).toContain(
      'Expense Rp 50.000 saved on this device · not synced yet',
    )
    expect(queue.rows).toHaveLength(1)

    await press('Undo')
    expect(queue.rows).toHaveLength(0)
  })

  it('asks for another wallet than the family’s it was opened from', async () => {
    const wrapper = await mountForm(undefined, 'w-family-cash')
    const family = WALLETS.find((wallet) => wallet.family)!
    await wrapper.setProps({ walletId: family.id })
    await wrapper.get('input[inputmode="numeric"]').setValue('50000')
    await press('Food')
    await press('Save')
    expect(wrapper.get('[role="alert"]').text()).toBe('Pick a wallet')
    expect(queue.rows).toHaveLength(0)

    await press('Cash')
    await press('Save')
    expect(queue.rows).toHaveLength(1)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('changes what is not synced, its wallet too', async () => {
    queue.rows.push(queuedTransaction(queuedExpense('q1')))
    await useOutboxStore().refresh()
    const wrapper = await mountForm('q1')
    expect(text()).toContain("isn't synced yet, so you can change its wallet too")

    await wrapper.get('input[inputmode="numeric"]').setValue('60000')
    await press('Bank Permata')
    await press('Save changes')
    expect(queue.rows).toMatchObject([
      { id: 'q1', content: { draft: { amount: 60_000, walletId: 'w-permata', type: 'expense' } } },
    ])
  })
})

describe('the details of a transaction', () => {
  it('say that it is not synced, and let it be dropped', async () => {
    queue.rows.push(queuedTransaction(queuedExpense('q1')))
    await openDetails('q1')
    expect(text()).toContain('Not synced')
    expect(text()).toContain('It syncs when you’re back online.')
    expect(button('Edit Transaction')).toBeDefined()

    await press('Delete')
    await press('Delete')
    expect(queue.rows).toHaveLength(0)
  })

  it('leave one that was sent alone until the answer is known', async () => {
    queue.rows.push(queuedTransaction(queuedExpense('q1'), { attempted: true }))
    await openDetails('q1')
    expect(text()).toContain('the answer is still to come')
    expect(button('Edit Transaction')).toBeUndefined()
  })

  it('still let it be deleted with a connection, which may bring the answer', async () => {
    queue.rows.push(queuedTransaction(queuedExpense('q1'), { attempted: true }))
    await openDetails('q1')
    expect(button('Delete')).toBeUndefined()

    reportAnswer()
    await flushPromises()
    expect(text()).toContain('the answer is still to come')
    expect(button('Edit Transaction')).toBeUndefined()
    expect(button('Delete')).toBeDefined()
  })

  it('say why one could not be synced, and send it again', async () => {
    queue.rows.push(queuedTransaction(queuedExpense('q1'), { state: 'failed', reason: 'tooLarge' }))
    await openDetails('q1')
    expect(text()).toContain("Couldn't sync")
    expect(text()).toContain('too large')
    await press('Try again')
    expect(queue.rows[0]!.state).toBe('pending')
    expect(text()).toContain('Not synced')
  })

  it('offer no change to a synced one until there is a connection', async () => {
    await openDetails('stored')
    expect(text()).toContain('Reconnect to change or delete this transaction.')
    expect(button('Edit Transaction')).toBeUndefined()

    reportAnswer()
    await flushPromises()
    expect(button('Edit Transaction')).toBeDefined()
  })
})
