import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { CATEGORIES, user } from '@/features/category/__tests__/fixtures'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { useTransactionFiltersStore } from '@/features/transaction/presentation/stores/transactionFilters'
import { useSessionStore } from '@/core/session/sessionStore'
import { fakeFamilyUseCases } from '@/features/family/presentation/__tests__/fakeFamily'
import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import WalletSummary from '../WalletSummary.vue'

const getFamilyWallets = vi.hoisted(() => vi.fn<() => Promise<UserWallet[]>>())
vi.mock('@/features/wallet/di', () => ({
  walletUseCases: {
    getWallets: async () => WALLETS.filter((wallet) => !wallet.family),
    getFamilyWallets,
  },
}))
const familyDi = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => familyDi)
vi.mock('@/features/category/di', () => ({
  categoryUseCases: { getCategories: async () => CATEGORIES },
}))
const uc = vi.hoisted(() => ({
  getTransactions: vi.fn<(from: string, to: string) => Promise<UserTransaction[]>>(),
  getFamilyTransactions: vi.fn<() => Promise<UserTransaction[]>>(),
  remove: vi.fn<() => Promise<number>>(),
}))
vi.mock('@/features/transaction/di', () => ({ transactionUseCases: uc }))

const RECORDED = [
  userTransaction('t1', { date: '2025-01-05', amount: 300_000 }),
  userTransaction('t2', { date: '2025-01-04', type: 'income', amount: 1_000_000 }),
  userTransaction('t3', { date: '2025-01-03', walletId: 'w-permata', amount: 77_000 }),
  userTransaction('t4', { date: '2024-12-31', notes: 'New year', amount: 70_000 }),
]

const FAMILY_WALLETS = WALLETS.filter((wallet) => wallet.family)
const inFamily = { walletId: 'w-family', family: true }
const SHARED = [
  userTransaction('f1', { ...inFamily, date: '2025-01-05', amount: 120_000, recordedBy: 'u2' }),
  userTransaction('f2', { ...inFamily, date: '2025-01-04', amount: 80_000, recordedBy: 'u1' }),
  userTransaction('f3', { ...inFamily, date: '2025-01-03', recordedBy: 'gone', notes: 'Listrik' }),
  userTransaction('f4', {
    ...inFamily,
    date: '2025-01-02',
    amount: null,
    notes: null,
    unverified: true,
  }),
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
  uc.getFamilyTransactions.mockReset().mockResolvedValue(SHARED)
  getFamilyWallets.mockReset().mockResolvedValue(FAMILY_WALLETS)
  Object.assign(familyDi, fakeFamilyUseCases())
})
afterEach(() => {
  wrapper.unmount()
  vi.useRealTimers()
})

async function open(id = 'w-cash', hidden = false) {
  setActivePinia(createPinia())
  useSessionStore().unlock({ ...user('u1'), family: { id: 'f1', role: 'Member' } })
  const wallets = useWalletsStore()
  await wallets.load()
  await flushPromises()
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

  it('adds up what every member did in a family wallet, and says who', async () => {
    await open('w-family')

    const balance = wrapper.get('[aria-label="Balance"]').text()
    expect(balance).toContain('−Rp 245.000')
    expect(wrapper.text()).toContain("Not counting 1 that can't be opened")
    const rows = list()
      .findAll('button')
      .filter((row) => row.attributes('aria-haspopup'))
    expect(rows).toHaveLength(4)
    expect(rows[3]!.text()).toContain("Written by someone you haven't verified")

    const dialog = () => document.body.querySelector('[role="dialog"]')?.textContent
    const close = async () => {
      document.body.querySelector<HTMLElement>('[aria-label="Close detail"]')!.click()
      await flushPromises()
    }
    for (const [index, name] of ['Utami', 'You', 'Family member'].entries()) {
      await rows[index]!.trigger('click')
      await flushPromises()
      expect(dialog()).toContain(`Recorded by${name}`)
      await close()
    }
    await rows[3]!.trigger('click')
    await flushPromises()
    expect(dialog()).toContain('Verify the member who wrote this in the Family page’s settings')
  })

  it('reads a family wallet again when it is opened again', async () => {
    await open('w-family')
    // This year and, with so few, the one before.
    expect(uc.getFamilyTransactions).toHaveBeenCalledTimes(2)
    getFamilyWallets.mockResolvedValue(
      FAMILY_WALLETS.map((wallet) => ({ ...wallet, balance: 1_700_000 })),
    )

    const wallet = useWalletsStore().find('w-cash')!
    await wrapper.setProps({ wallet })
    await wrapper.setProps({ wallet: useWalletsStore().find('w-family')! })
    await flushPromises()
    expect(uc.getFamilyTransactions).toHaveBeenCalledTimes(4)
    expect(useWalletsStore().find('w-family')?.balance).toBe(1_700_000)
  })

  it('reads the wallet again when it is first opened, also one that did not open before', async () => {
    getFamilyWallets.mockResolvedValueOnce(
      FAMILY_WALLETS.map((wallet) => ({ ...wallet, balance: null, unverified: true })),
    )
    await open('w-family')
    expect(getFamilyWallets).toHaveBeenCalledTimes(2)
    const wallet = useWalletsStore().find('w-family')!
    expect(wallet.unreadable).toBeFalsy()
    expect(wallet.balance).toBe(FAMILY_WALLETS[0]!.balance)
  })

  it("does not wait for the family's to show a personal wallet's", async () => {
    uc.getFamilyTransactions.mockRejectedValue(new Error('offline'))
    await open()
    expect(list().text()).toContain('−Rp 300.000')
  })
})
