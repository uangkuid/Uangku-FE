import { describe, it, expect, vi } from 'vitest'

import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import HomePage from '../HomePage.vue'
import { useTransactionFormStore } from '@/core/layout/transactionForm'
import { useSessionStore } from '@/core/session/sessionStore'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'
import { FamilyKeyError } from '@/features/family/domain/model/familyKeys'
import { fakeFamilyUseCases } from '@/features/family/presentation/__tests__/fakeFamily'
import type { User } from '@/core/model'

const getWallets = vi.hoisted(() => vi.fn<() => Promise<UserWallet[]>>())
vi.mock('@/features/wallet/di', () => ({
  walletUseCases: { getWallets, getFamilyWallets: async () => WALLETS.filter((w) => w.family) },
}))

const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)

/** A member of a family whose key opens, unless a test says otherwise. */
const IN_FAMILY: User['family'] = { id: 'f1', role: 'Owner' }

/** The query of the page, which picks the prototype's account state. */
const route = vi.hoisted(() => ({ query: {} as Record<string, string> }))
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRoute: () => ({ query: route.query }),
  useRouter: () => ({ push: vi.fn<() => void>() }),
}))

/** `firstRead` answers the read made on mount; every later read finds the wallets. */
function mountHome(
  query: Record<string, string> = {},
  firstRead?: () => Promise<UserWallet[]>,
  userFamily: User['family'] = IN_FAMILY,
  keyPending = false,
) {
  route.query = query
  Object.assign(family, fakeFamilyUseCases())
  if (keyPending) {
    family.familyKeyUseCases.openFamilyKey.mockRejectedValue(
      new FamilyKeyError({ reason: 'pending' }),
    )
  }
  // Without a family the fixtures' family wallet stands in the one list the backend answers.
  getWallets
    .mockReset()
    .mockResolvedValue(userFamily ? WALLETS.filter((wallet) => !wallet.family) : WALLETS)
  if (firstRead) getWallets.mockImplementationOnce(firstRead)
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().unlock({
    id: 'u1',
    name: 'Orata',
    email: 'orata@uangku.id',
    avatar: null,
    isPinEnabled: false,
    family: userFamily,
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

  it('draws a new account with empty states and no comparison', async () => {
    const wrapper = mountHome({ scenario: 'new-account' })
    await flushPromises()

    expect(wrapper.text()).toContain('No transactions yet')
    expect(wrapper.text()).toContain('No spending yet')
    expect(wrapper.text()).toContain('Nothing recorded this month yet.')
    // There is nothing to compare with yet, so the monthly change tag is left out.
    expect(wrapper.text()).not.toMatch(/\+Rp [\d.]+ this month/)
  })

  it('keeps the family out while the member holds no key yet', async () => {
    const wrapper = mountHome({}, undefined, IN_FAMILY, true)
    await flushPromises()

    expect(wrapper.text()).toContain('Family data unavailable')
    expect(wrapper.text()).toContain('Enter Family Key')
    expect(wrapper.text()).not.toContain('+Rp 2.500.000')
  })

  it('shows personal data only for a user who has no family', async () => {
    const wrapper = mountHome({}, undefined, null)
    await flushPromises()

    expect(family.familyKeyUseCases.openFamilyKey).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('Family data unavailable')
    expect(wrapper.text()).not.toContain('+Rp 2.500.000')
    expect(wrapper.get('[data-testid="total-balance"]').text()).toBe('Rp 6.000.000')
  })

  it('keeps the family out until its key is entered', async () => {
    const wrapper = mountHome({ scenario: 'family-key' })
    await flushPromises()

    expect(wrapper.text()).toContain('Family data unavailable')
    expect(wrapper.text()).toContain('Enter Family Key')
    // Personal data only: the family salary and the recalculated month.
    expect(wrapper.text()).not.toContain('+Rp 2.500.000')
    expect(wrapper.text()).toContain('50%')

    await wrapper.get('[aria-label="Dismiss"]').trigger('click')
    expect(wrapper.text()).not.toContain('Family data unavailable')
  })

  it('shows personal data only for an account without a family', async () => {
    const wrapper = mountHome({ scenario: 'no-family' })
    await flushPromises()

    expect(wrapper.text()).not.toContain('Family data unavailable')
    expect(wrapper.text()).not.toContain('+Rp 2.500.000')
    // The family's wallet is out of the total and the preview.
    expect(wrapper.get('[data-testid="total-balance"]').text()).toBe('Rp 6.000.000')
    expect(wrapper.text()).not.toContain('Family Cash')
  })

  it('offers a Retry when the wallets cannot be read', async () => {
    const wrapper = mountHome({}, () => Promise.reject(new Error('offline')))
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toBe("Couldn't load your wallets")
    // Not the loading placeholder, and nothing to hide.
    expect(wrapper.get('[data-testid="total-balance"]').text()).toBe('Unavailable')
    expect(wrapper.find('[aria-label="Hide balance"]').exists()).toBe(false)

    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Retry')!
      .trigger('click')
    await flushPromises()

    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="total-balance"]').text()).toBe('Rp 8.000.000')
  })

  it('calls the total partial when a wallet does not open', async () => {
    const wrapper = mountHome({}, () =>
      Promise.resolve([...WALLETS.slice(0, 1), { ...WALLETS[1]!, name: null, balance: null }]),
    )
    await flushPromises()

    expect(wrapper.text()).toContain('Partial balance')
    expect(wrapper.text()).not.toContain('Total balance')
  })

  it('hides and shows the balances', async () => {
    const wrapper = mountHome()
    await flushPromises()
    vi.useFakeTimers()

    await wrapper.get('[aria-label="Hide balance"]').trigger('click')
    // The reels turn to the mask first. The wavy month ring never stops moving, so the timers
    // are advanced by a span instead of being run dry.
    await vi.advanceTimersByTimeAsync(2000)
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
