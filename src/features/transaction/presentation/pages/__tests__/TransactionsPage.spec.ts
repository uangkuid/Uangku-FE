import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useTransactionFormStore } from '@/core/layout/transactionForm'
import type { IncomeDay } from '@/features/auth/domain/model/IncomeDay'
import type { User } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { CATEGORIES, user } from '@/features/category/__tests__/fixtures'
import { fakeFamilyUseCases } from '@/features/family/presentation/__tests__/fakeFamily'
import {
  noFilters,
  useTransactionFiltersStore,
} from '@/features/transaction/presentation/stores/transactionFilters'
import { transfer, userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { TransactionError } from '@/features/transaction/domain/TransactionError'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import TransactionsPage from '../TransactionsPage.vue'

const uc = vi.hoisted(() => ({
  getTransactions: vi.fn<() => Promise<UserTransaction[]>>(),
  getFamilyTransactions: vi.fn<() => Promise<UserTransaction[]>>(async () => []),
  remove: vi.fn<() => Promise<number>>(),
  removeTransfer: vi.fn<() => Promise<{ out: number; in: number }>>(),
}))
vi.mock('@/features/transaction/di', () => ({ transactionUseCases: uc }))
const readIncomeDay = vi.hoisted(() => vi.fn<() => Promise<IncomeDay>>())
vi.mock('@/features/auth/di', () => ({ authUseCases: { readIncomeDay } }))
vi.mock('@/features/category/di', () => ({
  categoryUseCases: { getCategories: async () => CATEGORIES },
}))
vi.mock('@/features/wallet/di', () => ({
  walletUseCases: { getWallets: async () => WALLETS, readBalance: async () => 0 },
}))

const familyDi = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => familyDi)

let wrapper: VueWrapper
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 0, 5, 12) })
  uc.getTransactions.mockResolvedValue([userTransaction('t1', { date: '2025-01-05' })])
})
afterEach(() => {
  wrapper.unmount()
  vi.useRealTimers()
  vi.resetAllMocks()
})

async function open(family?: User['family']) {
  const pinia = createPinia()
  setActivePinia(pinia)
  if (family) useSessionStore().unlock({ ...user('u1'), family })
  wrapper = mount(TransactionsPage, {
    attachTo: document.body,
    global: { plugins: [pinia], stubs: { RouterLink: RouterLinkStub } },
  })
  await flushPromises()
}

async function press(text: string) {
  // The sheets are teleported to the end of the body.
  const found = [...document.body.querySelectorAll('button')]
    .reverse()
    .find((item) => item.textContent?.includes(text))
  if (!found) throw new Error(`No button "${text}"`)
  found.click()
  await flushPromises()
}

describe('TransactionsPage', () => {
  it('shows filtered dates without waiting for the income day', async () => {
    readIncomeDay.mockReturnValue(new Promise(() => {}))
    const pinia = createPinia()
    setActivePinia(pinia)
    useSessionStore().unlock({ ...user('u1'), family: null })
    useTransactionFiltersStore().apply({ ...noFilters(), from: '2025-01-01', to: '2025-01-31' })
    wrapper = mount(TransactionsPage, {
      attachTo: document.body,
      global: { plugins: [pinia], stubs: { RouterLink: RouterLinkStub } },
    })
    await flushPromises()

    expect(wrapper.text()).toContain('Filtered · 1 transaction')
  })

  it('lists the month from payday, and turns a whole one with the calendar', async () => {
    readIncomeDay.mockResolvedValue({ state: 'set', day: 25 })
    const recorded = ['2024-11-24', '2024-11-25', '2024-12-24', '2024-12-25', '2025-01-05'].map(
      (date) => userTransaction(date, { date }),
    )
    uc.getTransactions.mockImplementation(async (...[from = '', to = '']: string[]) =>
      recorded.filter(({ date }) => date >= from && date <= to),
    )
    const pinia = createPinia()
    setActivePinia(pinia)
    useSessionStore().unlock({ ...user('u1'), family: null })
    wrapper = mount(TransactionsPage, {
      attachTo: document.body,
      global: { plugins: [pinia], stubs: { RouterLink: RouterLinkStub } },
    })
    await flushPromises()

    // 25 Dec to 24 Jan: two of them, one from last year.
    expect(wrapper.text()).toContain('January 2025 · 2 transactions')

    // Picking a day after payday, then the whole month again, changes nothing about January.
    await wrapper.get('[aria-label^="26 January"]').trigger('click')
    await press('Show all January')
    expect(wrapper.text()).toContain('January 2025 · 2 transactions')
    await wrapper.get('[aria-label="Next month"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('February 2025 · 0 transactions')
  })

  it("lists today's transactions and opens the form to change one", async () => {
    await open()
    expect(wrapper.text()).toContain('January 2025 · 1 transaction')
    expect(wrapper.text()).toContain('−Rp 45.000')

    await press('Warteg')
    await press('Edit Transaction')

    expect(useTransactionFormStore().editId).toBe('t1')
    expect(document.body.textContent).not.toContain('Transaction Detail')
  })

  it('lists a transfer without counting it as money that came in or went out', async () => {
    const { out, in: into } = transfer('x', { date: '2025-01-04' })
    // An amount that does not open is missing from no total either.
    const closed = transfer('y', { date: '2025-01-04', amount: null, notes: null })
    uc.getTransactions.mockResolvedValue([
      out,
      into,
      closed.out,
      userTransaction('t1', { date: '2025-01-05' }),
    ])
    await open()
    await press('Show all January')
    const text = wrapper.text()
    // Its two sides are one transaction to the user.
    expect(text).toContain('January 2025 · 3 transactions')
    expect(text).toContain('Rp 100.000Cash → Bank Permata · Savings')
    expect(text).not.toMatch(/[+−]Rp 100\.000/)
    expect(text).toMatch(/In\s*Rp 0\s*Out\s*Rp 45\.000/)
    expect(text).not.toContain('Not counting')
    // The day with nothing else has no total.
    expect(
      wrapper.findAll('h2').map((heading) => heading.element.parentElement!.textContent),
    ).toEqual(expect.arrayContaining(['Yesterday']))

    useTransactionFiltersStore().apply({ ...noFilters(), wallets: ['w-cash'] })
    await flushPromises()
    expect(wrapper.text()).toMatch(/Net result\s*−Rp 45\.000/)
  })

  it('offers to try again when they cannot be read, and claims no empty month', async () => {
    uc.getTransactions.mockRejectedValueOnce(new Error('offline'))
    await open()
    expect(wrapper.get('[role="alert"]').text()).toBe("Couldn't load your transactions")
    expect(wrapper.text()).not.toContain('No transactions')

    await press('Retry')
    expect(wrapper.text()).toContain('−Rp 45.000')
  })

  it("keeps the personal ones, filtered too, when only the family's cannot be read", async () => {
    Object.assign(familyDi, fakeFamilyUseCases())
    familyDi.familyKeyUseCases.openFamilyKey.mockRejectedValue(new Error('offline'))
    await open({ id: 'f1', role: 'Member' })
    const failed = () => wrapper.get('[role="alert"]').text()
    expect(failed()).toBe("Couldn't load your family's transactions")
    expect(wrapper.text()).toContain('−Rp 45.000')

    useTransactionFiltersStore().apply({ ...noFilters(), types: ['expense'] })
    await flushPromises()
    expect(failed()).toBe("Couldn't load your family's transactions")
    expect(wrapper.text()).toContain('−Rp 45.000')
  })

  it('shows a transfer’s two wallets, and deletes both sides', async () => {
    const { out, in: into } = transfer('x', { date: '2025-01-05' })
    uc.getTransactions.mockResolvedValue([out, into])
    uc.removeTransfer.mockResolvedValue({ out: 1, in: 2 })
    await open()
    await press('Savings')
    const sheet = document.body.querySelector('[role="dialog"]')!
    expect([...sheet.querySelectorAll('dl > div')].map((row) => row.textContent?.trim())).toEqual([
      'Type Transfer',
      'From walletCash',
      'To walletBank Permata',
      'DateSunday, 5 Jan 2025',
    ])
    await press('Delete')
    expect(document.body.textContent).toContain('It goes from both wallets')
    await press('Delete')

    expect(uc.removeTransfer).toHaveBeenCalledWith({ out, in: into })
    expect(uc.remove).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('Transaction Detail')
    expect(wrapper.text()).toContain('January 2025 · 0 transactions')
  })

  it.each([
    ['is out of reach', null, 'Another wallet', "you don't have access to the other wallet"],
    [
      'is not on this device',
      undefined,
      'Bank Permata',
      "its other side isn't open on this device",
    ],
  ])('offers no change of a transfer whose other side %s', async (_, counterpart, name, why) => {
    const { out } = transfer('x', { date: '2025-01-05' })
    const link = { ...out.transfer!, ...(counterpart === null && { counterpart }) }
    uc.getTransactions.mockResolvedValue([{ ...out, transfer: link }])
    await open()
    await press('Savings')
    expect(document.body.textContent).toContain(why)
    expect(document.body.textContent).not.toContain('Edit Transfer')
    expect(document.body.textContent).toContain(`To wallet${name}`)
  })

  it('says in a transfer’s own words why deleting it failed', async () => {
    const { out, in: into } = transfer('x', { date: '2025-01-05' })
    uc.getTransactions.mockResolvedValue([out, into])
    uc.removeTransfer.mockRejectedValue(new TransactionError('busy'))
    await open()
    await press('Savings')
    await press('Delete')
    await press('Delete')
    expect(document.body.textContent).toContain('One of these wallets is being changed')
  })

  it('closes the details once deleted', async () => {
    uc.remove.mockResolvedValue(0)
    await open()
    await press('Warteg')
    await press('Delete')
    await press('Delete')

    expect(document.body.textContent).not.toContain('Transaction Detail')
    expect(wrapper.text()).toContain('January 2025 · 0 transactions')
  })

  it('says why a deletion failed and keeps the details open', async () => {
    uc.remove.mockRejectedValue(new TransactionError('busy'))
    await open()
    await press('Warteg')
    await press('Delete')
    await press('Delete')

    expect(document.body.textContent).toContain('being changed somewhere else')
    expect(document.body.textContent).toContain('Transaction Detail')
  })

  it('shows no amount and no way to change one that did not open', async () => {
    uc.getTransactions.mockResolvedValue([
      userTransaction('t1', { date: '2025-01-05', amount: null, notes: null }),
      userTransaction('t2', { date: '2025-01-05', notes: 'Grab' }),
    ])
    await open()
    // The day's total is unknown, and the month's says what it leaves out.
    expect(wrapper.text()).toContain("Not counting 1 that can't be opened")
    expect(wrapper.text().match(/−Rp 45\.000/g)).toHaveLength(1)
    expect(wrapper.get('[aria-label="Transaction list"]').text()).toContain("Can't be opened")

    await press("Can't be opened")
    expect(document.body.textContent).toContain("didn't open with your keys")
    expect(document.body.textContent).not.toContain('Edit Transaction')
  })
})
