import { describe, it, expect, vi } from 'vitest'

import { mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import HomePage from '../HomePage.vue'
import { useTransactionFormStore } from '@/core/layout/transactionForm'
import { useSessionStore } from '@/core/session/sessionStore'

function mountHome() {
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
  it('shows the greeting, balance and recent transactions', () => {
    const wrapper = mountHome()

    expect(wrapper.get('h1').text()).toBe('Good evening, Orata')
    expect(wrapper.get('[data-testid="total-balance"]').text()).toBe('Rp 10.000.000')
    expect(wrapper.text()).toContain('−Rp 460.000')
    expect(wrapper.text()).toContain('+Rp 2.500.000')
  })

  it('hides and shows the balances', async () => {
    vi.useFakeTimers()
    const wrapper = mountHome()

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
