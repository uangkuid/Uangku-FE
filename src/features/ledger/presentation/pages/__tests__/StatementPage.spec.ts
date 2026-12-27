import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import {
  createMemoryHistory,
  createRouter,
  RouterView,
  type RouteLocationNormalized,
} from 'vue-router'
import StatementPage from '../StatementPage.vue'
import type { User } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { CATEGORIES } from '@/features/category/__tests__/fixtures'
import { FamilyKeyError } from '@/features/family/domain/model/familyKeys'
import { fakeFamilyUseCases } from '@/features/family/presentation/__tests__/fakeFamily'
import { transfer, userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { userWallet } from '@/features/wallet/__tests__/fixtures'
import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'

const walletUseCases = vi.hoisted(() => ({
  getWallets: vi.fn<() => Promise<UserWallet[]>>(),
  getFamilyWallets: vi.fn<() => Promise<UserWallet[]>>(),
  readBalance: vi.fn<(id: string) => Promise<number>>(),
}))
vi.mock('@/features/wallet/di', () => ({ walletUseCases }))
const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)
vi.mock('@/features/auth/di', () => ({
  authUseCases: { readIncomeDay: async () => ({ state: 'unset' }) },
}))
vi.mock('@/features/category/di', () => ({
  categoryUseCases: { getCategories: async () => CATEGORIES },
}))
const transactionUseCases = vi.hoisted(() => ({
  getTransactions: vi.fn<() => Promise<UserTransaction[]>>(),
  getFamilyTransactions: vi.fn<() => Promise<UserTransaction[]>>(),
}))
vi.mock('@/features/transaction/di', () => ({ transactionUseCases }))
vi.mock('../../export/reportPdf', async (original) => ({
  ...(await original<object>()),
  loadReportPdf: async () => () => new Blob(),
}))

const moved = transfer('move', { date: '2025-01-03', notes: 'Top up' })
const RECORDED = [
  userTransaction('salary', {
    date: '2025-01-02',
    type: 'income',
    categoryId: 'income-salary',
    categoryName: 'Salary',
    notes: 'January salary',
    amount: 1_000_000,
  }),
  userTransaction('dinner', { date: '2025-01-04', notes: 'Dinner', amount: 300_000 }),
  userTransaction('before', { date: '2024-12-05', notes: 'Party', amount: 200_000 }),
  moved.out,
  moved.in,
]
const CASH = { ...userWallet('w-cash', 'Cash', 900_000), startingBalance: 500_000 }
const PERMATA = userWallet('w-permata', 'Bank Permata', 100_000)
const SHARED = userTransaction('shared', {
  date: '2025-01-05',
  walletId: 'w-family',
  family: true,
  recordedBy: 'u2',
  notes: 'Listrik',
  amount: 400_000,
})
const IN_FAMILY: User['family'] = { id: 'f1', role: 'Owner' }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 0, 5, 19) })
  walletUseCases.getWallets.mockReset().mockResolvedValue([CASH, PERMATA])
  walletUseCases.getFamilyWallets
    .mockReset()
    .mockResolvedValue([userWallet('w-family', 'Family Cash', -400_000, { family: true })])
  walletUseCases.readBalance.mockReset().mockRejectedValue(new Error('offline'))
  transactionUseCases.getTransactions.mockReset().mockResolvedValue(RECORDED)
  transactionUseCases.getFamilyTransactions.mockReset().mockResolvedValue([SHARED])
})
let unmount = () => {}
afterEach(() => {
  unmount()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function open(path: string, userFamily: User['family'] = null, keyFailure?: Error) {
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
  const page = { template: '<div />' }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      ...(['trial-balance', 'profit-and-loss', 'balance-sheet'] as const).map((report) => ({
        path: `/report/${report}`,
        name: report,
        component: StatementPage,
        props: ({ query }: RouteLocationNormalized) => ({ report, book: query.book }),
        meta: { section: 'report' as const },
      })),
      { path: '/report/ledger/:account?', name: 'ledger', component: page },
      ...['home', 'transactions', 'wallets', 'report', 'family'].map((name) => ({
        path: `/${name}`,
        name,
        component: page,
      })),
    ],
  })
  await router.push(path)
  const wrapper = mount(RouterView, { global: { plugins: [pinia, router] } })
  unmount = () => wrapper.unmount()
  await flushPromises()
  const press = async (text: string) => {
    await wrapper
      .findAll('button, a')
      .find((item) => item.text().startsWith(text) || item.attributes('aria-label') === text)!
      .trigger('click')
    await flushPromises()
  }
  const linesOf = (section: string) =>
    wrapper
      .findAll(`section[aria-label="${section}"] li`)
      .map((row) => row.text().replace(/\s+/g, ' '))
  const region = (name: string) => wrapper.get(`section[aria-label="${name}"]`)
  return { wrapper, router, press, region, linesOf }
}

const onPhone = () =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('< 40rem'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }))

describe('the trial balance', () => {
  it('has every account, and debits that equal the credits', async () => {
    const { wrapper, linesOf } = await open('/report/trial-balance')
    expect(wrapper.text()).toContain('1 to 31 Jan 2025')
    expect(wrapper.text()).toContain('Debits equal credits')
    expect(linesOf('Wallets')).toEqual([
      expect.stringMatching(/^Cash.*Rp 300\.000.*Rp 1\.000\.000.*Rp 400\.000.*Rp 900\.000$/),
      expect.stringMatching(/^Bank Permata.*Rp 0.*Rp 100\.000.*–.*Rp 100\.000$/),
    ])
    expect(linesOf('Equity')[1]).toMatch(/^Retained earnings.*−Rp 200\.000$/)
    expect(wrapper.text()).toMatch(/Total\s*Debit\s*Rp 1\.400\.000\s*Credit\s*Rp 1\.400\.000/)
  })

  it('opens an account in the same period, and keeps it on the way back', async () => {
    const { press, router, wrapper } = await open('/report/trial-balance')
    await press('Previous month')
    await press('Food')
    expect(router.currentRoute.value).toMatchObject({
      name: 'ledger',
      params: { account: 'expense:expense-food' },
      query: { day: '2024-12-01' },
    })
    await router.push('/report/trial-balance?day=2024-12-01')
    await flushPromises()
    expect(wrapper.text()).toContain('1 to 31 Dec 2024')
  })

  it('says what the wallets and the ledger differ by, and why', async () => {
    transactionUseCases.getTransactions.mockResolvedValue([
      ...RECORDED,
      userTransaction('sealed', { date: '2025-01-04', amount: null, notes: null }),
    ])
    walletUseCases.getWallets.mockResolvedValue([{ ...CASH, balance: 810_000 }, PERMATA])
    const { wrapper, router } = await open('/report/trial-balance')
    const status = () => wrapper.get('[role="status"]').text()
    expect(status()).toContain('Rp 90.000 difference')
    expect(status()).toContain('Your wallets show Rp 910.000')
    expect(status()).toContain("1 transaction couldn't be opened on this device")
    expect(wrapper.text()).not.toContain('Debits equal credits')

    await router.push('/report/balance-sheet')
    await flushPromises()
    expect(status()).toContain('Rp 90.000 difference')
    expect(wrapper.text()).not.toContain('Balanced')

    // It has no wallets to compare, but leaves the same transaction out.
    await router.push('/report/profit-and-loss')
    await flushPromises()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.text()).toContain("1 transaction couldn't be opened on this device")
  })
})

describe('a wallet that cannot be compared', () => {
  it('is not said to balance', async () => {
    walletUseCases.getWallets.mockResolvedValue([CASH, { ...PERMATA, balance: null }])
    const { wrapper, router } = await open('/report/balance-sheet')
    const why = "We couldn't check the balance of Locked wallet"
    expect(wrapper.text()).toContain(why)
    expect(wrapper.text()).not.toContain('Balanced')
    await router.push('/report/trial-balance')
    await flushPromises()
    expect(wrapper.text()).toContain(why)
    expect(wrapper.text()).not.toContain('Debits equal credits')
    // It compares no wallets, so that there is nothing to warn of.
    await router.push('/report/profit-and-loss')
    await flushPromises()
    expect(wrapper.text()).not.toContain(why)
  })

  it('keeps what it leaves out next to the difference of another', async () => {
    transactionUseCases.getTransactions.mockResolvedValue([
      ...RECORDED,
      userTransaction('sealed', {
        date: '2025-01-04',
        walletId: PERMATA.id,
        amount: null,
        notes: null,
      }),
    ])
    // What did not open cancels out in Bank Permata: only Cash differs.
    walletUseCases.getWallets.mockResolvedValue([{ ...CASH, balance: 810_000 }, PERMATA])
    const { wrapper } = await open('/report/trial-balance')
    expect(wrapper.get('[role="status"]').text()).not.toContain("couldn't be opened")
    expect(wrapper.text()).toContain("1 transaction couldn't be opened on this device")
  })
})

describe('the profit and loss', () => {
  it('takes the expenses from the income, for the period and the year', async () => {
    const { wrapper, linesOf, press } = await open('/report/profit-and-loss')
    expect(linesOf('Income')[0]).toMatch(/^Salary.*Rp 1\.000\.000.*Rp 1\.000\.000$/)
    expect(linesOf('Expense')[1]).toMatch(/^Total expenses.*Rp 300\.000/)
    expect(wrapper.text()).toMatch(/Net profit\s*This month\s*Rp 700\.000/)

    await press('Previous month')
    expect(wrapper.text()).toMatch(/Net profit\s*This month\s*−Rp 200\.000/)
    await press('Previous month')
    expect(wrapper.text()).toContain('No income or expenses this year')
  })

  it('has one column for a year', async () => {
    const { wrapper } = await open('/report/profit-and-loss?period=yearly')
    expect(wrapper.text()).toContain('This year')
    expect(wrapper.text()).not.toContain('Year to date')
  })
})

describe('the balance sheet', () => {
  it('sets the wallets against where the money came from', async () => {
    const { wrapper, linesOf, press, router, region } = await open('/report/balance-sheet')
    expect(wrapper.text()).toContain('On 31 Jan 2025')
    expect(wrapper.text()).toContain('Balanced')
    expect(region('Assets').text()).toMatch(/^Assets\s*Rp 1\.000\.000/)
    expect(region('Equity').text()).toMatch(/^Equity\s*Rp 1\.000\.000/)
    expect(linesOf('Equity')).toEqual([
      expect.stringMatching(/^Opening balances ?Held at the start ?Rp 500\.000$/),
      expect.stringMatching(/^Retained earnings ?From before 2025 ?−Rp 200\.000$/),
      expect.stringMatching(/^Net profit this year ?1 to 31 Jan 2025 ?Rp 700\.000$/),
    ])
    await press('Net profit this year')
    expect(router.currentRoute.value.name).toBe('profit-and-loss')
    expect(wrapper.get('h1').text()).toBe('Profit and loss')
  })
})

describe('the books', () => {
  const REPORTS = ['trial-balance', 'profit-and-loss', 'balance-sheet']

  it.each(REPORTS)("shows only the user's own in the %s without a family", async (report) => {
    const { wrapper } = await open(`/report/${report}?book=family`)
    expect(wrapper.find('[aria-label="Book"]').exists()).toBe(false)
    expect(wrapper.text()).toMatch(/Cash|Salary/)
  })

  it.each(REPORTS)('says in the %s that the family has no wallet for the user', async (report) => {
    walletUseCases.getFamilyWallets.mockResolvedValue([])
    transactionUseCases.getFamilyTransactions.mockResolvedValue([])
    const { wrapper } = await open(`/report/${report}?book=family`, IN_FAMILY)
    expect(wrapper.text()).toContain('No family wallet yet')
    expect(wrapper.find('[aria-label="Book"]').exists()).toBe(true)
  })

  it('has nothing to add up in family wallets without transactions', async () => {
    walletUseCases.getFamilyWallets.mockResolvedValue([
      userWallet('w-family', 'Family Cash', 0, { family: true }),
    ])
    transactionUseCases.getFamilyTransactions.mockResolvedValue([])
    const { wrapper, router } = await open('/report/trial-balance?book=family', IN_FAMILY)
    expect(wrapper.text()).toContain('Nothing to add up yet')
    await router.push('/report/profit-and-loss?book=family')
    await flushPromises()
    expect(wrapper.text()).toContain('No income or expenses this year')
    await router.push('/report/balance-sheet?book=family')
    await flushPromises()
    expect(wrapper.get('section[aria-label="Assets"]').text()).toMatch(/Family Cash\s*Rp 0/)
    expect(wrapper.text()).toContain('Balanced')
  })

  it("switches to the family's, which asks for its key when locked", async () => {
    const family = (wrapper: Awaited<ReturnType<typeof open>>['wrapper']) =>
      wrapper.findAll('[role="radio"]').find((item) => item.text() === 'Family')!
    const opened = await open('/report/balance-sheet', IN_FAMILY)
    await family(opened.wrapper).trigger('click')
    await flushPromises()
    expect(opened.router.currentRoute.value.query).toEqual({ book: 'family' })
    expect(opened.wrapper.text()).toContain('Family Cash')
    unmount()

    const pending = new FamilyKeyError({ reason: 'pending' })
    const locked = await open('/report/balance-sheet', IN_FAMILY, pending)
    await family(locked.wrapper).trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('Your Family Key is required')
    expect(locked.wrapper.text()).toContain('Bank Permata')
  })

  it('says so when there is no wallet at all', async () => {
    walletUseCases.getWallets.mockResolvedValue([])
    transactionUseCases.getTransactions.mockResolvedValue([])
    expect((await open('/report/balance-sheet')).wrapper.text()).toContain('No wallets yet')
  })
})

it('offers to try again after a failure', async () => {
  transactionUseCases.getTransactions.mockRejectedValue(new Error('offline'))
  const { wrapper, press } = await open('/report/balance-sheet')
  expect(wrapper.get('[role="alert"]').text()).toContain("We couldn't load your ledger")
  transactionUseCases.getTransactions.mockResolvedValue(RECORDED)
  await press('Try again')
  expect(wrapper.text()).toContain('Balanced')
})

it('shows one amount per account on a phone, with the others under it', async () => {
  onPhone()
  const { linesOf, router } = await open('/report/trial-balance')
  expect(linesOf('Wallets')[0]).toMatch(
    /^Cash ?Rp 900\.000 ?Debit Rp 1\.000\.000 · Credit Rp 400\.000$/,
  )
  await router.push('/report/profit-and-loss')
  await flushPromises()
  expect(linesOf('Expense')[0]).toMatch(/^Food ?Rp 300\.000 ?Year to date Rp 300\.000$/)
})

describe('the export', () => {
  const button = (wrapper: Awaited<ReturnType<typeof open>>['wrapper']) =>
    wrapper.findAll('button').filter((item) => item.text() === 'Export')

  it.each(['trial-balance', 'profit-and-loss', 'balance-sheet'])(
    'opens from the %s, with its book and period',
    async (report) => {
      const { wrapper, press } = await open(`/report/${report}?book=family`, IN_FAMILY)
      expect(button(wrapper)).toHaveLength(1)
      await press('Export')
      const sheet = document.querySelector('[role="dialog"]')!
      expect(sheet.textContent).toContain('Oratakashi Family')
      expect(sheet.textContent).toContain('31 Jan 2025')
      expect(sheet.textContent).not.toContain('What to export')
    },
  )

  it('is there on a phone too, once', async () => {
    onPhone()
    expect(button((await open('/report/trial-balance')).wrapper)).toHaveLength(1)
  })

  it('is left out where there is nothing to export', async () => {
    walletUseCases.getFamilyWallets.mockResolvedValue([])
    transactionUseCases.getFamilyTransactions.mockResolvedValue([])
    const { wrapper, router } = await open('/report/balance-sheet?book=family', IN_FAMILY)
    expect(button(wrapper)).toHaveLength(0)
    await router.push('/report/profit-and-loss?day=2023-01-01')
    await flushPromises()
    expect(button(wrapper)).toHaveLength(0)
    unmount()

    transactionUseCases.getTransactions.mockRejectedValue(new Error('offline'))
    expect(button((await open('/report/trial-balance')).wrapper)).toHaveLength(0)
  })
})
