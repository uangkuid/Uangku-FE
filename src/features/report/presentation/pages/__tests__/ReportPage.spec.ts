import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ReportPage from '../ReportPage.vue'
import type { User } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { CATEGORIES } from '@/features/category/__tests__/fixtures'
import { FamilyKeyError } from '@/features/family/domain/model/familyKeys'
import { fakeFamilyUseCases } from '@/features/family/presentation/__tests__/fakeFamily'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { useTransactionFiltersStore } from '@/features/transaction/presentation/stores/transactionFilters'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'

const getWallets = vi.hoisted(() => vi.fn<() => Promise<typeof WALLETS>>())
vi.mock('@/features/wallet/di', () => ({
  walletUseCases: {
    getWallets,
    getFamilyWallets: async () => WALLETS.filter((wallet) => wallet.family),
  },
}))
const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)
const readIncomeDay = vi.hoisted(() => vi.fn<() => Promise<unknown>>())
vi.mock('@/features/auth/di', () => ({ authUseCases: { readIncomeDay } }))
vi.mock('@/features/category/di', () => ({
  categoryUseCases: { getCategories: async () => CATEGORIES },
}))
const transactionUseCases = vi.hoisted(() => ({
  getTransactions: vi.fn<(from: string, to: string) => Promise<UserTransaction[]>>(),
  getFamilyTransactions: vi.fn<() => Promise<UserTransaction[]>>(),
}))
vi.mock('@/features/transaction/di', () => ({ transactionUseCases }))

const RECORDED = [
  userTransaction('salary', {
    date: '2025-01-02',
    type: 'income',
    categoryName: 'Salary',
    amount: 1_000_000,
  }),
  userTransaction('dinner', { date: '2025-01-04', notes: 'Dinner', amount: 300_000 }),
  userTransaction('train', {
    date: '2025-01-03',
    categoryName: 'Transportation',
    notes: '',
    walletId: 'w-permata',
    amount: 100_000,
  }),
  userTransaction('before', { date: '2024-12-05', amount: 200_000 }),
  userTransaction('later', { date: '2024-12-20', amount: 900_000 }),
]
const SHARED = userTransaction('shared', {
  date: '2025-01-05',
  walletId: 'w-family',
  family: true,
  recordedBy: 'u2',
  notes: 'Listrik',
  amount: 400_000,
})

beforeEach(() => {
  readIncomeDay.mockReset().mockResolvedValue({ state: 'unset' })
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 0, 5, 19) })
  getWallets.mockReset().mockResolvedValue(WALLETS.filter((wallet) => !wallet.family))
  transactionUseCases.getTransactions
    .mockReset()
    .mockImplementation(async (from, to) =>
      RECORDED.filter(({ date }) => date >= from && date <= to),
    )
  transactionUseCases.getFamilyTransactions.mockReset().mockResolvedValue([SHARED])
})
afterEach(() => {
  vi.useRealTimers()
})

async function mountReport(userFamily: User['family'] = null, keyFailure?: Error) {
  Object.assign(family, fakeFamilyUseCases())
  if (keyFailure) family.familyKeyUseCases.openFamilyKey.mockRejectedValue(keyFailure)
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
  const wrapper = mount(ReportPage, {
    global: { plugins: [pinia], stubs: { RouterLink: RouterLinkStub } },
  })
  await flushPromises()
  const part = (id: string) => wrapper.get(`[aria-labelledby="${id}-title"]`)
  const press = async (text: string) => {
    await wrapper
      .findAll('button')
      .find((button) => button.text() === text || button.attributes('aria-label') === text)!
      .trigger('click')
    await flushPromises()
  }
  return { wrapper, part, press }
}
const IN_FAMILY: User['family'] = { id: 'f1', role: 'Owner' }

describe('ReportPage', () => {
  it('adds up the month so far, next to the same days of the one before', async () => {
    const { wrapper, part } = await mountReport()

    expect(wrapper.get('h1').text()).toBe('January 2025')
    expect(wrapper.text()).toContain('Report · so far')
    const summary = wrapper.get('dl').text()
    expect(summary).toContain('+Rp 600.000')
    expect(summary).toContain('60%')
    expect(summary).toContain('▲ 100% vs 1–5 Dec')
    expect(summary).toContain('1–5 Dec: Rp 0')
    expect(part('comparison').text()).toContain('Back to positive')

    const insight = part('insight').text()
    expect(insight).toContain('Food is your biggest spend at Rp 300.000 (75% of expenses)')
    expect(insight).toContain('50% higher than in 1–5 Dec')
    expect(insight).toContain('Without that rise your savings rate would be 70%.')
  })

  it('holds only the month back while the income day is being read', async () => {
    readIncomeDay.mockReturnValue(new Promise(() => {}))
    const { wrapper, press } = await mountReport()
    expect(wrapper.find('dl').exists()).toBe(false)

    await press('Weekly')
    expect(wrapper.get('dl').text()).toContain('Rp')
  })

  it('names the largest expenses, one without notes by its category, and opens one', async () => {
    const { wrapper, part } = await mountReport()
    const items = part('biggest').findAll('li')
    expect(items.map((item) => item.text())).toEqual([
      expect.stringMatching(/Dinner.*Food · Cash.*Rp 300\.000/),
      expect.stringMatching(/Transportation.*Bank Permata.*Rp 100\.000/),
    ])

    await items[0]!.get('button').trigger('click')
    expect(document.body.textContent).toContain('Edit Transaction')
    wrapper.unmount()
  })

  it('opens the transactions of a category or a wallet, in this period', async () => {
    const { part, press } = await mountReport()
    const filters = useTransactionFiltersStore()
    await part('breakdown').getComponent(RouterLinkStub).trigger('click')
    const month = { from: '2025-01-01', to: '2025-01-31', types: ['expense'] }
    expect(filters.applied).toEqual({ ...month, wallets: [], categories: ['Food'] })

    await press('Wallet')
    expect(part('breakdown').text()).toContain('Expense by wallet')
    await part('breakdown').findAllComponents(RouterLinkStub)[1]!.trigger('click')
    expect(filters.applied).toEqual({ ...month, wallets: ['w-permata'], categories: [] })
  })

  it('shows another period, and no later one than today', async () => {
    const { wrapper, part, press } = await mountReport()
    expect(wrapper.get('[aria-label="Next month"]').attributes('disabled')).toBeDefined()

    await press('Previous month')
    expect(wrapper.get('h1').text()).toBe('December 2024')
    expect(wrapper.text()).not.toContain('so far')
    expect(part('biggest').text()).toContain('Rp 900.000')
    expect(part('comparison').text()).toContain('Nothing recorded in Nov to compare with.')

    await press('Next month')
    await press('Weekly')
    expect(wrapper.get('h1').text()).toBe('30 Dec – 5 Jan 2025')
    await press('Yearly')
    expect(wrapper.get('h1').text()).toBe('2025')
    expect(wrapper.get('[aria-label="Next year"]').attributes('disabled')).toBeDefined()
  })

  it('says when there is nothing in a period', async () => {
    transactionUseCases.getTransactions.mockResolvedValue([])
    const { wrapper, part, press } = await mountReport()
    expect(part('breakdown').text()).toContain('No expenses')
    expect(wrapper.find('[aria-labelledby="insight-title"]').exists()).toBe(false)
    await press('Income')
    expect(part('breakdown').text()).toContain('No income')
  })

  it('counts the family, and groups by member only for who has one', async () => {
    const alone = await mountReport()
    expect(alone.wrapper.findAll('[role="radio"]').map((item) => item.text())).not.toContain(
      'Member',
    )

    const { part, press } = await mountReport(IN_FAMILY)
    await press('Member')
    const rows = part('breakdown').text()
    expect(rows).toMatch(/You.*50%/)
    expect(rows).toMatch(/Utami.*50%/)
    // The transactions screen has no filter for a member.
    expect(part('breakdown').findComponent(RouterLinkStub).exists()).toBe(false)
  })

  it('shows what is personal when the family fails, says so and tries again', async () => {
    transactionUseCases.getFamilyTransactions
      .mockResolvedValueOnce([SHARED])
      .mockRejectedValueOnce(new Error('offline'))
    const { wrapper, press } = await mountReport(IN_FAMILY)
    expect(wrapper.get('[role="alert"]').text()).toContain('This shows only what is personal.')
    // Half of the family's was read, and must not pass for all of it.
    expect(wrapper.get('dl').text()).toContain('Rp 400.000')

    await press('Retry')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.get('dl').text()).toContain('Rp 800.000')
  })

  it('keeps the figures when the wallets cannot be read, says so and tries again', async () => {
    getWallets.mockRejectedValueOnce(new Error('offline'))
    const { wrapper, part, press } = await mountReport()
    expect(wrapper.get('[role="alert"]').text()).toContain("Couldn't load your wallets")
    expect(wrapper.get('dl').text()).toContain('+Rp 600.000')

    await press('Retry')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    await press('Wallet')
    expect(part('breakdown').text()).toContain('Bank Permata')
  })

  it('claims no change from a period that does not open in full', async () => {
    const sealed = userTransaction('sealed', { date: '2024-12-02', amount: null, notes: null })
    transactionUseCases.getTransactions.mockImplementation(async (from, to) =>
      [...RECORDED, sealed].filter(({ date }) => date >= from && date <= to),
    )
    const { wrapper, part } = await mountReport()
    expect(wrapper.text()).toContain("1–5 Dec: Not counting 1 that can't be opened.")
    expect(part('insight').text()).toContain('Food is your biggest spend')
    expect(part('insight').text()).not.toContain('higher than')
    expect(part('insight').text()).not.toContain('went up')
    expect(part('trend').text()).toContain('Not counting 1')
  })

  it('does not call a period empty when nothing in it opens', async () => {
    transactionUseCases.getTransactions.mockImplementation(async (from, to) =>
      [
        userTransaction('now', { date: '2025-01-04', amount: 5 }),
        userTransaction('sealed', { date: '2024-12-02', amount: null, notes: null }),
      ].filter(({ date }) => date >= from && date <= to),
    )
    const { part } = await mountReport()
    expect(part('comparison').text()).toContain("can't be opened")
    expect(part('comparison').text()).not.toContain('Nothing recorded')
  })

  it('says that a locked family is not in it', async () => {
    const { wrapper } = await mountReport(IN_FAMILY, new FamilyKeyError({ reason: 'pending' }))
    expect(wrapper.text()).toContain('Your family is locked on this device.')
    expect(wrapper.get('dl').text()).toContain('Rp 400.000')
  })

  it('claims no figures when the transactions cannot be read, and tries again', async () => {
    transactionUseCases.getTransactions.mockRejectedValueOnce(new Error('offline'))
    const { wrapper, press } = await mountReport()
    expect(wrapper.get('[role="alert"]').text()).toBe("Couldn't load your transactions")
    expect(wrapper.find('dl').exists()).toBe(false)

    await press('Retry')
    expect(wrapper.get('dl').text()).toContain('+Rp 600.000')
  })
})
