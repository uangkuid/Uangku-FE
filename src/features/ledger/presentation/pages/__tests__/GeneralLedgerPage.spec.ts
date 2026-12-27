import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import GeneralLedgerPage from '../GeneralLedgerPage.vue'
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

async function open(
  path = '/report/ledger',
  userFamily: User['family'] = null,
  keyFailure?: Error,
) {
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
      {
        path: '/report/ledger/:account?',
        name: 'ledger',
        component: GeneralLedgerPage,
        props: ({ params, query }) => ({
          account: params.account || undefined,
          book: query.book,
          view: query.view,
        }),
        meta: { section: 'report' },
      },
      ...[
        'home',
        'transactions',
        'wallets',
        'report',
        'family',
        'trial-balance',
        'profit-and-loss',
        'balance-sheet',
      ].map((name) => ({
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
  const region = (name: string) => wrapper.get(`section[aria-label="${name}"]`)
  return { wrapper, router, press, region }
}

describe('GeneralLedgerPage', () => {
  it('opens on the first wallet, with its balance after every entry', async () => {
    const { wrapper, region } = await open()
    expect(wrapper.get('nav[aria-label="Accounts"] [aria-current="page"]').text()).toContain('Cash')

    const cash = region('Cash')
    expect(cash.text()).toContain('Wallet · 1 to 31 Jan 2025')
    expect(cash.text()).toContain('Matches wallet balance')
    expect(cash.get('dl').text()).toMatch(/Opening balance\s*Rp 300\.000/)
    expect(cash.findAll('li').map((row) => row.text().replace(/\s+/g, ' '))).toEqual([
      expect.stringMatching(/2 Jan ?January salary ?Salary.*Debit Rp 1\.000\.000.*Rp 1\.300\.000/),
      expect.stringMatching(/3 Jan ?Top up ?Bank Permata.*Credit Rp 100\.000.*Rp 1\.200\.000/),
      expect.stringMatching(/4 Jan ?Dinner ?Food.*Credit Rp 300\.000.*Rp 900\.000/),
    ])
  })

  it('opens the transaction behind an entry, a transfer from the side it is read in', async () => {
    const { press, region } = await open('/report/ledger/wallet:w-permata')
    await region('Bank Permata').get('li button').trigger('click')
    expect(document.body.textContent).toContain('Top up')
    await press('Food')
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  })

  it('shows another account, and another period', async () => {
    const { press, region, router } = await open()
    await press('Food')
    expect(router.currentRoute.value.params.account).toBe('expense:expense-food')
    expect(region('Food').get('dl').text()).toMatch(/Spent\s*Rp 300\.000/)

    await press('Previous month')
    expect(region('Food').get('dl').text()).toMatch(/Spent\s*Rp 200\.000/)
    await press('Previous month')
    expect(region('Food').text()).toContain('No entries this month')
  })

  it('keeps the period in the address, and opens on the one it is given', async () => {
    const { press, region, router } = await open()
    await press('Previous month')
    expect(router.currentRoute.value.query).toEqual({ day: '2024-12-01' })
    await press('Food')
    expect(router.currentRoute.value.query).toEqual({ day: '2024-12-01' })
    expect(region('Food').get('dl').text()).toMatch(/Spent\s*Rp 200\.000/)
    await press('Next month')
    expect(router.currentRoute.value.query).toEqual({})
    unmount()

    const yearly = await open('/report/ledger/expense:expense-food?period=yearly&day=2024-06-01')
    expect(yearly.region('Food').text()).toContain('1 Jan to 31 Dec 2024')
    unmount()
    const odd = await open('/report/ledger?period=daily&day=2024-13-41')
    expect(odd.region('Cash').text()).toContain('1 to 31 Jan 2025')
  })

  it('writes both sides of every entry in the journal, which add up to the same', async () => {
    const { press, region, router } = await open()
    await press('Journal')
    expect(router.currentRoute.value.query).toEqual({ view: 'journal' })
    const journal = region('Journal')
    expect(journal.findAll('li')[1]!.text()).toMatch(/Transfer.*Bank Permata.*Debit.*Cash.*Credit/s)
    expect(journal.get('dl').text()).toContain('Total · 3 entries')
    expect(
      journal
        .get('dl')
        .findAll('dd')
        .map((side) => side.text()),
    ).toEqual([expect.stringContaining('Rp 1.400.000'), expect.stringContaining('Rp 1.400.000')])
  })

  it('says what a wallet and its entries differ by, and why', async () => {
    transactionUseCases.getTransactions.mockResolvedValue([
      ...RECORDED,
      userTransaction('sealed', { date: '2025-01-04', amount: null, notes: null }),
    ])
    walletUseCases.getWallets.mockResolvedValue([{ ...CASH, balance: 810_000 }, PERMATA])
    const { region, press } = await open()
    expect(region('Cash').get('[role="status"]').text()).toContain('Rp 90.000 difference')
    expect(region('Cash').text()).toContain("1 transaction couldn't be opened on this device")
    expect(region('Cash').text()).not.toContain('Matches')

    await press('Journal')
    expect(region('Journal').element.previousElementSibling?.textContent).toContain('1 transaction')
  })

  it('reads a balance again before it lets an unexplained difference stand', async () => {
    walletUseCases.getWallets.mockResolvedValue([{ ...CASH, balance: 1_200_000 }, PERMATA])
    walletUseCases.readBalance.mockResolvedValue(900_000)
    const { region } = await open()
    expect(walletUseCases.readBalance.mock.calls).toEqual([['w-cash']])
    expect(region('Cash').text()).toContain('Matches wallet balance')
  })

  it("keeps the family's in a book of its own", async () => {
    expect((await open()).wrapper.find('[aria-label="Book"]').exists()).toBe(false)
    unmount()

    const { wrapper, press, region } = await open('/report/ledger', IN_FAMILY)
    expect(wrapper.text()).not.toContain('Family Cash')
    await press('Food')
    await wrapper
      .findAll('[role="radio"]')
      .find((item) => item.text() === 'Family')!
      .trigger('click')
    await flushPromises()
    expect(region('Family Cash').text()).toContain('Listrik')
    expect(wrapper.text()).not.toContain('Bank Permata')
  })

  it('says so when the family has no wallet for the user, in both views', async () => {
    walletUseCases.getFamilyWallets.mockResolvedValue([])
    transactionUseCases.getFamilyTransactions.mockResolvedValue([])
    const { wrapper, press } = await open('/report/ledger?book=family', IN_FAMILY)
    expect(wrapper.text()).toContain('No family wallet yet')
    expect(wrapper.find('nav[aria-label="Accounts"]').exists()).toBe(false)
    await press('Journal')
    expect(wrapper.text()).toContain('No family wallet yet')

    // The way back to the user's own stays.
    await wrapper
      .findAll('[role="radio"]')
      .find((item) => item.text() === 'Personal')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('January salary')
  })

  it('lists family wallets that nothing was recorded in yet', async () => {
    walletUseCases.getFamilyWallets.mockResolvedValue([
      userWallet('w-family', 'Family Cash', 0, { family: true }),
    ])
    transactionUseCases.getFamilyTransactions.mockResolvedValue([])
    const { region } = await open('/report/ledger?book=family', IN_FAMILY)
    expect(region('Family Cash').text()).toContain('No entries this month')
    expect(region('Family Cash').text()).toContain('Matches wallet balance')
  })

  it("opens the user's own book without a family, whatever the address says", async () => {
    const { wrapper, region } = await open('/report/ledger?book=family')
    expect(wrapper.find('[aria-label="Book"]').exists()).toBe(false)
    expect(region('Cash').text()).toContain('January salary')
  })

  it('says so when there is no wallet at all', async () => {
    walletUseCases.getWallets.mockResolvedValue([])
    transactionUseCases.getTransactions.mockResolvedValue([])
    expect((await open()).wrapper.text()).toContain('No wallets yet')
  })

  it('asks for the Family Secret Key first when the family is locked', async () => {
    const pending = new FamilyKeyError({ reason: 'pending' })
    const { wrapper } = await open('/report/ledger', IN_FAMILY, pending)
    await wrapper
      .findAll('[role="radio"]')
      .find((item) => item.text() === 'Family')!
      .trigger('click')
    await flushPromises()
    expect(document.body.textContent).toContain('Your Family Key is required')
    expect(wrapper.text()).toContain('Bank Permata')
  })

  it("does not wait for, or fail with, the family's when the book is personal", async () => {
    transactionUseCases.getFamilyTransactions.mockRejectedValue(new Error('offline'))
    const { wrapper, press } = await open('/report/ledger', IN_FAMILY)
    expect(wrapper.text()).toContain('Matches wallet balance')

    await wrapper
      .findAll('[role="radio"]')
      .find((item) => item.text() === 'Family')!
      .trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain("We couldn't load your ledger")
    transactionUseCases.getFamilyTransactions.mockResolvedValue([SHARED])
    await press('Try again')
    expect(wrapper.text()).toContain('Family Cash')
  })

  it('shows how far opening the transactions has come', async () => {
    transactionUseCases.getTransactions.mockImplementation((...args: unknown[]) => {
      ;(args[2] as (opened: number, total: number) => void)(2100, 5000)
      return new Promise(() => {})
    })
    const { wrapper } = await open()
    expect(wrapper.text()).toContain('2.100 of 5.000')
    expect(wrapper.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('2100')
  })

  it('gives an account a screen of its own on a phone', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('< 40rem'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const { wrapper, press, region } = await open()
    expect(wrapper.get('h1').text()).toBe('General ledger')
    expect(wrapper.find('section[aria-label="Cash"]').exists()).toBe(false)

    await press('Cash')
    expect(wrapper.get('h1').text()).toBe('Cash')
    expect(region('Cash').get('li').text()).toContain('Debit Rp 1.000.000')
    expect(wrapper.find('nav[aria-label="Accounts"]').exists()).toBe(false)

    await press('Back to accounts')
    expect(wrapper.get('h1').text()).toBe('General ledger')
  })
})

describe('the export', () => {
  const choices = () =>
    [...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input')]
      .map((input) => [input.closest('label')!.querySelector('.truncate')?.textContent, input])
      .filter((choice): choice is [string, HTMLInputElement] => !!choice[0])
      .map(([label, { checked }]) => (checked ? `${label} *` : label))

  it('starts with the account on show', async () => {
    const { press } = await open('/report/ledger/wallet:w-permata')
    await press('Export')
    expect(choices()).toEqual(['Bank Permata *', 'All accounts', 'Journal'])
  })

  it('starts with the journal when that is on show', async () => {
    const { press } = await open('/report/ledger?view=journal')
    await press('Export')
    expect(choices()).toEqual(['All accounts', 'Journal *'])
  })

  it('has no account to offer from the list of a phone', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('< 40rem'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const { press } = await open()
    await press('Export')
    expect(choices()).toEqual(['All accounts *', 'Journal'])
  })

  it('is left out while the family has no wallet for the user', async () => {
    walletUseCases.getFamilyWallets.mockResolvedValue([])
    transactionUseCases.getFamilyTransactions.mockResolvedValue([])
    const { wrapper } = await open('/report/ledger?book=family', IN_FAMILY)
    expect(wrapper.findAll('button').some((item) => item.text() === 'Export')).toBe(false)
  })
})
