import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { CATEGORIES } from '@/features/category/__tests__/fixtures'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { useTransactionFiltersStore } from '@/features/transaction/presentation/stores/transactionFilters'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import WalletSummary from '../WalletSummary.vue'

vi.mock('@/features/wallet/di', () => ({
  walletUseCases: { getWallets: async () => WALLETS, getFamilyWallets: async () => [] },
}))
vi.mock('@/features/category/di', () => ({
  categoryUseCases: { getCategories: async () => CATEGORIES },
}))
const uc = vi.hoisted(() => ({
  getTransactions: vi.fn<(from: string, to: string) => Promise<UserTransaction[]>>(),
  remove: vi.fn<() => Promise<number>>(),
}))
vi.mock('@/features/transaction/di', () => ({ transactionUseCases: uc }))

const RECORDED = [
  userTransaction('t1', { date: '2025-01-05', amount: 300_000 }),
  userTransaction('t2', { date: '2025-01-04', type: 'income', amount: 1_000_000 }),
  userTransaction('t3', { date: '2025-01-03', walletId: 'w-permata', amount: 77_000 }),
  userTransaction('t4', { date: '2024-12-31', notes: 'New year', amount: 70_000 }),
]

let wrapper: VueWrapper

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 0, 5, 19) })
  uc.getTransactions
    .mockReset()
    .mockImplementation(async (from, to) =>
      RECORDED.filter(({ date }) => date >= from && date <= to),
    )
  uc.remove.mockReset()
})
afterEach(() => {
  wrapper.unmount()
  vi.useRealTimers()
})

async function open(id = 'w-cash', hidden = false) {
  setActivePinia(createPinia())
  const wallets = useWalletsStore()
  await wallets.load()
  wrapper = mount(WalletSummary, {
    props: { wallet: wallets.find(id)!, hidden },
    attachTo: document.body,
    global: { stubs: { RouterLink: RouterLinkStub } },
  })
  await flushPromises()
}

const list = () => wrapper.get('[aria-labelledby="last-title"]')
const button = (text: string) => wrapper.findAll('button').find((item) => item.text() === text)

describe('WalletSummary', () => {
  it("adds up this wallet's month and lists its latest, from last year too when few", async () => {
    await open()

    const balance = wrapper.get('[aria-label="Balance"]').text()
    expect(balance).toContain('+Rp 1.000.000')
    expect(balance).toContain('−Rp 300.000')
    expect(wrapper.find('[aria-label="Cumulative income and expenses in January"]').exists()).toBe(
      true,
    )
    expect(list().text()).toContain('31 Dec 24')
    // Another wallet's.
    expect(wrapper.text()).not.toContain('77.000')
  })

  it('says so when the wallet has none', async () => {
    await open('w-gopay')

    expect(list().text()).toContain('No recent transactions in this wallet.')
    expect(list().text()).not.toContain('See all')
  })

  it('offers to try again when they cannot be read, with no amounts made up', async () => {
    uc.getTransactions.mockRejectedValueOnce(new Error('Failed to fetch'))
    await open()

    expect(list().get('[role="alert"]').text()).toBe("Couldn't load your transactions")
    expect(wrapper.get('[aria-label="Balance"]').text()).not.toContain('Rp 0')
    expect(wrapper.text()).not.toContain('Failed to fetch')

    await button('Retry')!.trigger('click')
    await flushPromises()
    expect(list().text()).toContain('−Rp 300.000')
  })

  it('opens a transaction, and drops it from the month once it is deleted', async () => {
    uc.remove.mockResolvedValue(1_550_000)
    await open()
    await list().get('button').trigger('click')
    await flushPromises()
    const dialog = () => document.body.querySelector('[role="dialog"]')
    expect(dialog()?.textContent).toContain('300.000')

    const press = (text: string) =>
      [...document.body.querySelectorAll('button')]
        .filter((item) => item.textContent?.trim() === text)
        .pop()!
        .click()
    press('Delete')
    await flushPromises()
    if (!uc.remove.mock.calls.length) press('Delete')
    await flushPromises()

    expect(uc.remove).toHaveBeenCalledOnce()
    expect(wrapper.get('[aria-label="Balance"]').text()).not.toContain('300.000')
    expect(useWalletsStore().find('w-cash')?.balance).toBe(1_550_000)
  })

  it('filters the transactions screen by this wallet from See all', async () => {
    await open()
    const filters = useTransactionFiltersStore()
    filters.search = 'coffee'

    await list().getComponent(RouterLinkStub).trigger('click')

    expect(filters.applied.wallets).toEqual(['w-cash'])
    expect(filters.search).toBe('')
  })

  it('hides every amount', async () => {
    await open('w-cash', true)

    expect(list().text()).not.toMatch(/\d{3}\.\d{3}/)
    await list().get('button').trigger('click')
    await flushPromises()
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog?.textContent).toContain('••••')
    expect(dialog?.textContent).not.toMatch(/\d{3}\.\d{3}/)
  })

  it("does not claim to know a family wallet's transactions", async () => {
    await open('w-family')

    expect(list().text()).toContain("can't be shown here yet")
    expect(wrapper.get('[aria-label="Balance"]').text()).toContain('–')
    expect(wrapper.find('[role="radiogroup"]').exists()).toBe(false)
  })
})
