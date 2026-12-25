import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'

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
import { CATEGORIES } from '@/features/category/__tests__/fixtures'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { useTransactionsStore } from '@/features/transaction/presentation/stores/transactions'

const getWallets = vi.hoisted(() => vi.fn<() => Promise<UserWallet[]>>())
const readBalance = vi.hoisted(() => vi.fn<() => Promise<number>>())
vi.mock('@/features/wallet/di', () => ({
  walletUseCases: {
    getWallets,
    readBalance,
    getFamilyWallets: async () => WALLETS.filter((w) => w.family),
  },
}))

const readIncomeDay = vi.hoisted(() => vi.fn<() => Promise<unknown>>())
vi.mock('@/features/auth/di', () => ({ authUseCases: { readIncomeDay } }))

const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)

/** A member of a family whose key opens, unless a test says otherwise. */
const IN_FAMILY: User['family'] = { id: 'f1', role: 'Owner' }

vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => ({ push: vi.fn<() => void>() }),
}))

vi.mock('@/features/category/di', () => ({
  categoryUseCases: { getCategories: async () => CATEGORIES },
}))
const transactionUseCases = vi.hoisted(() => ({
  getTransactions: vi.fn<(from: string, to: string) => Promise<UserTransaction[]>>(),
  getFamilyTransactions: vi.fn<() => Promise<UserTransaction[]>>(),
  remove: vi.fn<() => Promise<number>>(),
}))
vi.mock('@/features/transaction/di', () => ({ transactionUseCases }))

const RECORDED = [
  userTransaction('t1', { date: '2025-01-05', amount: 300_000 }),
  userTransaction('t2', {
    date: '2025-01-04',
    type: 'income',
    categoryName: 'Salary',
    amount: 1e6,
  }),
  userTransaction('t3', { date: '2025-01-03', categoryName: 'Transportation', amount: 100_000 }),
  userTransaction('t4', { date: '2024-12-31', notes: 'New year', amount: 70_000 }),
]
/** The backend: what was recorded from the first to the last day asked for. */
function recorded(transactions: UserTransaction[]) {
  transactionUseCases.getTransactions.mockImplementation(async (from, to) =>
    transactions.filter(({ date }) => date >= from && date <= to),
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 0, 5, 19) })
  readIncomeDay.mockReset().mockResolvedValue({ state: 'unset' })
  transactionUseCases.getTransactions.mockReset()
  transactionUseCases.getFamilyTransactions.mockReset().mockResolvedValue([])
  recorded(RECORDED)
})
afterEach(() => {
  vi.useRealTimers()
})

/** `firstRead` answers the read made on mount; every later read finds the wallets. */
function mountHome(
  firstRead?: () => Promise<UserWallet[]>,
  userFamily: User['family'] = IN_FAMILY,
  keyFailure?: Error,
) {
  Object.assign(family, fakeFamilyUseCases())
  if (keyFailure) family.familyKeyUseCases.openFamilyKey.mockRejectedValue(keyFailure)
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
    expect(wrapper.text()).toContain('Sunday, 5 January 2025')
    expect(wrapper.text()).toContain('−Rp 300.000')
    expect(wrapper.text()).toContain('+Rp 1.000.000')
  })

  it('draws a new account with empty states and no comparison', async () => {
    recorded([])
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.text()).toContain('No transactions yet')
    expect(wrapper.text()).toContain('No spending yet')
    expect(wrapper.text()).toContain('Nothing recorded this month yet.')
    // There is nothing to compare with yet, so the monthly change tag is left out.
    expect(wrapper.text()).not.toMatch(/Rp [\d.]+ this month/)
  })

  it('adds up this month and lists the latest, from last year too when there are few', async () => {
    const wrapper = mountHome(undefined, null)
    await flushPromises()

    const month = wrapper.get('[aria-labelledby="month-title"]').text()
    expect(month).toContain('January so far')
    expect(month).toContain('Rp 1.000.000')
    expect(month).toContain('Rp 400.000')
    expect(month).toContain('40%')
    expect(month).toContain('Rp 600.000')
    const top = wrapper.findAll('[aria-labelledby="top-title"] li').map((item) => item.text())
    expect(top).toEqual([
      expect.stringMatching(/Food.*Rp 300\.000.*75%/),
      expect.stringMatching(/Transportation.*Rp 100\.000.*25%/),
    ])
    const recent = wrapper.findAll('[aria-labelledby="recent-title"] li')
    expect(recent.map((item) => item.text())).toHaveLength(4)
    expect(recent[3]!.text()).toContain('New year · 31 Dec')
  })

  it('counts what the family did, with its wallets in the total', async () => {
    transactionUseCases.getFamilyTransactions.mockResolvedValue([
      userTransaction('s1', {
        date: '2025-01-05',
        walletId: 'w-family',
        family: true,
        recordedBy: 'u2',
        amount: 50_000,
        notes: 'Listrik',
      }),
    ])
    const personal = mountHome(undefined, null)
    await flushPromises()
    expect(personal.text()).toContain('+Rp 600.000 this month')

    const shared = mountHome()
    await flushPromises()
    expect(shared.text()).toContain('+Rp 550.000 this month')
    expect(shared.get('[aria-labelledby="recent-title"]').text()).toContain('Listrik')
  })

  it('follows what is recorded meanwhile, and drops what is deleted from its details', async () => {
    transactionUseCases.remove.mockResolvedValue(0)
    const wrapper = mountHome()
    await flushPromises()

    await wrapper.get('[aria-labelledby="recent-title"] li button').trigger('click')
    const press = async (text: string) => {
      const buttons = [...document.body.querySelectorAll('button')].reverse()
      buttons.find((item) => item.textContent?.trim() === text)!.click()
      await flushPromises()
    }
    expect(document.body.textContent).toContain('Edit Transaction')
    await press('Delete')
    await press('Delete')

    expect(useTransactionsStore().find('t1')).toBeUndefined()
    expect(wrapper.get('[aria-labelledby="month-title"]').text()).toContain('10%')
    expect(wrapper.get('[aria-labelledby="recent-title"]').text()).not.toContain('−Rp 300.000')
    wrapper.unmount()
  })

  it('claims no month without spending when an entry does not open', async () => {
    recorded([userTransaction('t1', { date: '2025-01-02', amount: null, notes: null })])
    const wrapper = mountHome()
    await flushPromises()

    const top = wrapper.get('[aria-labelledby="top-title"]').text()
    expect(top).toContain("Not counting 1 that can't be opened.")
    expect(top).not.toContain('No spending yet')
    expect(top).not.toContain('first expense')
  })

  it('fills the list from last year only, whatever else was read', async () => {
    const old = ['a', 'b', 'c', 'd', 'e'].map((id) => userTransaction(id, { date: '2023-05-01' }))
    recorded([...RECORDED, ...old])
    const wrapper = mountHome()
    await useTransactionsStore().load([2023])
    await flushPromises()

    const recent = wrapper.findAll('[aria-labelledby="recent-title"] li')
    expect(recent).toHaveLength(4)
    expect(recent[3]!.text()).toContain('New year')
  })

  it("keeps this year's list when last year cannot be read, and offers a Retry", async () => {
    transactionUseCases.getTransactions
      .mockResolvedValueOnce(RECORDED.slice(0, 3))
      .mockRejectedValueOnce(new Error('offline'))
    const wrapper = mountHome()
    await flushPromises()
    const recent = wrapper.get('[aria-labelledby="recent-title"]')
    expect(recent.text()).toContain('−Rp 300.000')
    expect(recent.get('[role="alert"]').text()).toBe("Couldn't load last year's transactions")

    await recent
      .findAll('button')
      .find((button) => button.text() === 'Retry')!
      .trigger('click')
    await flushPromises()
    expect(recent.find('[role="alert"]').exists()).toBe(false)
    expect(recent.text()).toContain('New year')
  })

  it('offers a Retry on the month when only its other year cannot be read', async () => {
    readIncomeDay.mockResolvedValue({ state: 'set', day: 25 })
    // Enough from this year, so that the recent list never asks for the one before.
    const many = [1, 2, 3, 4, 5].map((n) => userTransaction(`n${n}`, { date: `2025-01-0${n}` }))
    let failures = 1
    transactionUseCases.getTransactions.mockImplementation(async (from) => {
      if (from.startsWith('2024') && failures-- > 0) throw new Error('offline')
      return from.startsWith('2025') ? many : []
    })
    const wrapper = mountHome(undefined, null)
    await flushPromises()
    const month = wrapper.get('[aria-labelledby="month-title"]')
    expect(month.text()).toContain("This month couldn't be loaded.")

    await month.get('button').trigger('click')
    await flushPromises()
    expect(month.text()).toContain('Income and spending this month.')
  })

  it('caps the ring at 100 when more went out than came in, but says how much', async () => {
    recorded([
      userTransaction('t1', { date: '2025-01-02', amount: 10 }),
      userTransaction('t2', { date: '2025-01-02', type: 'income', amount: 5 }),
    ])
    const wrapper = mountHome()
    await flushPromises()

    const ring = wrapper.get('[aria-labelledby="month-title"] [role="progressbar"]')
    expect(ring.attributes('aria-valuenow')).toBe('100')
    expect(ring.attributes('aria-label')).toBe('200% of income spent')
  })

  it('moves on to the next month while it stays open', async () => {
    const wrapper = mountHome()
    await flushPromises()

    vi.setSystemTime(new Date(2025, 1, 1, 8))
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('Good morning, Orata')
    expect(wrapper.text()).toContain('February so far')
    expect(wrapper.text()).toContain('Nothing recorded this month yet.')
  })

  it('says when a failed change left the amounts in doubt, until they are read', async () => {
    transactionUseCases.remove.mockRejectedValue(new Error('offline'))
    readBalance.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(900_000)
    const wrapper = mountHome(undefined, null)
    await flushPromises()
    const store = useTransactionsStore()

    await store.remove(store.get('t1')!).catch(() => {})
    await flushPromises()
    expect(wrapper.text()).toContain('could be out of date')

    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Refresh')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.text()).not.toContain('could be out of date')
    // Cash went from 1.250.000 to 900.000.
    expect(wrapper.get('[data-testid="total-balance"]').text()).toBe('Rp 5.650.000')
  })

  it('claims no empty month when the transactions cannot be read, and tries again', async () => {
    transactionUseCases.getTransactions.mockRejectedValueOnce(new Error('offline'))
    const wrapper = mountHome()
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toBe("Couldn't load your transactions")
    expect(wrapper.text()).toContain("This month couldn't be loaded.")
    expect(wrapper.text()).not.toContain('No spending yet')
    expect(wrapper.text()).not.toContain('Nothing recorded')

    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Retry')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('−Rp 300.000')
  })

  it('keeps the family out while the member holds no key yet', async () => {
    const wrapper = mountHome(undefined, IN_FAMILY, new FamilyKeyError({ reason: 'pending' }))
    await flushPromises()

    expect(wrapper.text()).toContain('Family data unavailable')
    expect(wrapper.text()).toContain('Enter Family Key')
    expect(wrapper.text()).not.toContain('Family Cash')

    await wrapper.get('[aria-label="Dismiss"]').trigger('click')
    expect(wrapper.text()).not.toContain('Family data unavailable')
  })

  it('shows what is personal when the family does not open, says so and tries again', async () => {
    const wrapper = mountHome(undefined, IN_FAMILY, new Error('offline'))
    await flushPromises()
    expect(wrapper.text()).toContain("Couldn't open your family")
    expect(wrapper.text()).toContain('−Rp 300.000')

    Object.assign(family, fakeFamilyUseCases())
    await wrapper
      .findAll('button')
      .find((item) => item.text() === 'Retry')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.text()).not.toContain("Couldn't open your family")
    expect(transactionUseCases.getFamilyTransactions).toHaveBeenCalled()
  })

  it('shows personal data only for a user who has no family', async () => {
    const wrapper = mountHome(undefined, null)
    await flushPromises()

    expect(family.familyKeyUseCases.openFamilyKey).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('Family data unavailable')
    expect(wrapper.text()).not.toContain('Family Cash')
    expect(wrapper.get('[data-testid="total-balance"]').text()).toBe('Rp 6.000.000')
  })

  it('offers a Retry when the wallets cannot be read', async () => {
    const wrapper = mountHome(() => Promise.reject(new Error('offline')))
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
    const wrapper = mountHome(() =>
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

    expect(header.find('[aria-label="Notifications"]').exists()).toBe(true)
    expect(header.get('[aria-label="Account, Orata"]').text()).toBe('O')
  })
})
