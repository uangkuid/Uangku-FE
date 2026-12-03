import { describe, it, expect, vi } from 'vitest'

import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import HomePage from '../HomePage.vue'
import { useTransactionFormStore } from '@/core/layout/transactionForm'
import { useSessionStore } from '@/core/session/sessionStore'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'

const getWallets = vi.hoisted(() => vi.fn<() => Promise<UserWallet[]>>())
vi.mock('@/features/wallet/di', () => ({ walletUseCases: { getWallets } }))

/** `firstRead` answers the read made on mount; every later read finds the wallets. */
function mountHome(firstRead?: () => Promise<UserWallet[]>) {
  getWallets.mockReset().mockResolvedValue(WALLETS)
  if (firstRead) getWallets.mockImplementationOnce(firstRead)
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().unlock({
    id: 'u1',
    name: 'Orata',
    email: 'orata@uangku.id',
    avatar: null,
    isPinEnabled: false,
    family: null,
  })
  return mount(HomePage, { global: { plugins: [pinia], stubs: { RouterLink: RouterLinkStub } } })
}

describe('HomePage', () => {
  it('shows the greeting, balance and recent transactions', async () => {
    const wrapper = mountHome()
    expect(wrapper.get('[data-testid="total-balance"]').text()).toBe('Rp –')
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('Good evening, Orata')
    // Every wallet counts towards the total, a sleeping one too.
    expect(wrapper.get('[data-testid="total-balance"]').text()).toBe('Rp 8.000.000')
    expect(wrapper.text()).toContain('All 4 wallets')
    // The card previews the wallets that are awake.
    expect(wrapper.text()).toContain('Family Cash')
    expect(wrapper.text()).not.toContain('Gopay')
    expect(wrapper.text()).toContain('−Rp 460.000')
    expect(wrapper.text()).toContain('+Rp 2.500.000')
  })

  it('offers a Retry when the wallets cannot be read', async () => {
    const wrapper = mountHome(() => Promise.reject(new Error('offline')))
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toBe("Couldn't load your wallets")
    expect(wrapper.get('[data-testid="total-balance"]').text()).toBe('Rp –')

    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Retry')!
      .trigger('click')
    await flushPromises()

    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="total-balance"]').text()).toBe('Rp 8.000.000')
  })

  it('hides and shows the balances', async () => {
    const wrapper = mountHome()
    await flushPromises()
    vi.useFakeTimers()

    await wrapper.get('[aria-label="Hide balance"]').trigger('click')
    // The reels turn to the mask first.
    await vi.runAllTimersAsync()
    expect(wrapper.get('[data-testid="total-balance"]').text()).toBe('Rp ••••••••')
    expect(wrapper.text()).not.toContain('Rp 1.250.000')

    await wrapper.get('[aria-label="Show balance"]').trigger('click')
    expect(wrapper.text()).toContain('Rp 1.250.000')
    vi.useRealTimers()
  })

  it('opens the new transaction form from the navigation', async () => {
    const wrapper = mountHome()
    const transactionForm = useTransactionFormStore()
    expect(transactionForm.isOpen).toBe(false)

    await wrapper.get('[aria-label="New transaction"]').trigger('click')

    expect(transactionForm.isOpen).toBe(true)
  })

  it('expands and collapses the navigation', async () => {
    const wrapper = mountHome()
    expect(wrapper.get('nav').text()).not.toContain('Shared')

    await wrapper.get('[aria-label="Expand navigation"]').trigger('click')
    expect(wrapper.get('nav').text()).toContain('Shared')

    await wrapper.get('[aria-label="Collapse navigation"]').trigger('click')
    expect(wrapper.get('nav').text()).not.toContain('Shared')
  })

  it('has the notifications and the account at the end of the header', () => {
    const header = mountHome().get('main header')

    expect(header.find('[aria-label="Notifications, 1 unread"]').exists()).toBe(true)
    expect(header.get('[aria-label="Account, Orata"]').text()).toBe('O')
  })
})
