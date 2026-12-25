import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'

import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Category, SubCategory } from '@/core/model'
import { useOverlayStore } from '@/core/designsystem/overlay/overlays'
import { useTransactionFormStore } from '@/core/layout/transactionForm'
import { useSessionStore } from '@/core/session/sessionStore'
import { CATEGORIES, subCategory, user } from '@/features/category/__tests__/fixtures'
import { fakeFamilyUseCases } from '@/features/family/presentation/__tests__/fakeFamily'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { ApiError } from '@/core/network/ApiError'
import { transfer, userTransaction } from '@/features/transaction/__tests__/fixtures'
import type {
  TransactionChanges,
  TransactionDraft,
  Transfer,
  TransferChanges,
  TransferDraft,
  UserTransaction,
} from '@/features/transaction/domain/model/UserTransaction'
import { TransactionError } from '@/features/transaction/domain/TransactionError'
import type {
  SavedTransaction,
  SavedTransfer,
} from '@/features/transaction/domain/TransactionRepository'
import { useTransactionsStore } from '../../stores/transactions'
import OraSheet from '@/core/designsystem/sheet/OraSheet.vue'
import NewTransactionSheet from '../NewTransactionSheet.vue'

const familyDi = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => familyDi)
const useCases = vi.hoisted(() => ({
  getCategories: vi.fn<() => Promise<Category[]>>(),
  getSubCategories: vi.fn<(categoryId: string) => Promise<SubCategory[]>>(),
}))
vi.mock('@/features/category/di', () => ({ categoryUseCases: useCases }))
const getWallets = vi.hoisted(() => vi.fn<() => Promise<UserWallet[]>>())
const setWalletSleeping = vi.hoisted(() => vi.fn<() => Promise<void>>())
const readBalance = vi.hoisted(() => vi.fn<() => Promise<number>>())
vi.mock('@/features/wallet/di', () => ({
  walletUseCases: {
    getWallets,
    getFamilyWallets: async () => WALLETS.filter((wallet) => wallet.family),
    setWalletSleeping,
    readBalance,
  },
}))
const transactionUseCases = vi.hoisted(() => ({
  getTransactions: vi.fn<(from: string, to: string) => Promise<UserTransaction[]>>(),
  record: vi.fn<(draft: TransactionDraft) => Promise<SavedTransaction>>(),
  update:
    vi.fn<(stored: UserTransaction, changes: TransactionChanges) => Promise<SavedTransaction>>(),
  remove: vi.fn<(stored: UserTransaction) => Promise<number>>(),
  recordTransfer: vi.fn<(draft: TransferDraft) => Promise<SavedTransfer>>(),
  updateTransfer: vi.fn<(stored: Transfer, changes: TransferChanges) => Promise<SavedTransfer>>(),
  removeTransfer: vi.fn<(stored: Transfer) => Promise<{ out: number; in: number }>>(),
}))
vi.mock('@/features/transaction/di', () => ({ transactionUseCases }))

// The form listens on `window`, so each test has to leave nothing behind.
enableAutoUnmount(afterEach)
beforeEach(() => {
  // The device's day; only the clock is faked, so promises and timers run as usual.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 0, 5, 12) })
  setActivePinia(createPinia())
  transactionUseCases.getTransactions.mockResolvedValue([])
  transactionUseCases.record.mockImplementation(async ({ typeId: _typeId, ...draft }) => ({
    transaction: { ...userTransaction(draft.id), ...draft },
    balance: 1_200_000,
  }))
  readBalance.mockResolvedValue(1_250_000)
  useCases.getCategories.mockResolvedValue(CATEGORIES)
  getWallets.mockResolvedValue(WALLETS)
  useCases.getSubCategories.mockImplementation(async (id) =>
    id === 'expense-bills' ? [subCategory(id, 'Water')] : [],
  )
})
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

/** The form once its categories have arrived. */
async function mountForm(editId?: string) {
  const wrapper = mount(NewTransactionSheet, { props: { editId }, attachTo: document.body })
  await flushPromises()
  return wrapper
}

const shortcuts = (wrapper: VueWrapper) =>
  wrapper.findAll('[role="radiogroup"][aria-labelledby] [role="radio"]').map((item) => item.text())

function button(wrapper: VueWrapper, text: string) {
  const found = wrapper.findAll('button').find((candidate) => candidate.text() === text)
  if (!found) throw new Error(`No button "${text}"`)
  return found
}

const amount = (wrapper: VueWrapper) => wrapper.get<HTMLInputElement>('input[inputmode="numeric"]')
const alerts = (wrapper: VueWrapper) => wrapper.findAll('[role="alert"]').map((item) => item.text())
const status = (wrapper: VueWrapper) => wrapper.find('[role="status"]')

/** Fills in an expense of Rp 50.000 on Food. */
async function fillIn(wrapper: VueWrapper) {
  await amount(wrapper).setValue('50000')
  await button(wrapper, 'Food').trigger('click')
}

async function press(wrapper: VueWrapper, text: string) {
  await button(wrapper, text).trigger('click')
  await flushPromises()
}

async function saveAndAddAnother(wrapper: VueWrapper) {
  await wrapper.get('[aria-label="More save options"]').trigger('click')
  await press(wrapper, 'Save & add another')
}

async function pressEscape() {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await Promise.resolve()
}

describe('NewTransactionSheet', () => {
  it('offers the family’s wallets while the personal ones cannot be read', async () => {
    Object.assign(familyDi, fakeFamilyUseCases())
    useSessionStore().unlock({ ...user('u1'), family: { id: 'f1', role: 'Member' } })
    getWallets
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(WALLETS.filter((wallet) => !wallet.family))
    const wrapper = await mountForm()
    expect(alerts(wrapper)).toEqual(["Couldn't load all your wallets"])
    expect(button(wrapper, 'Family Cash').attributes('aria-pressed')).toBe('true')

    await press(wrapper, 'Retry')
    expect(alerts(wrapper)).toEqual([])
    expect(button(wrapper, 'Cash').attributes('aria-pressed')).toBe('true')
  })

  it.each([
    ['w-permata', 'Bank Permata'],
    // Asleep: it takes no transactions.
    ['w-gopay', 'Cash'],
    [undefined, 'Cash'],
  ])('opened from wallet %s, starts with %s', async (walletId, name) => {
    const wrapper = mount(NewTransactionSheet, { props: { walletId }, attachTo: document.body })
    await flushPromises()

    expect(button(wrapper, name).attributes('aria-pressed')).toBe('true')
  })

  it('lets a family wallet be picked, but picks none itself, while the personal ones load', async () => {
    Object.assign(familyDi, fakeFamilyUseCases())
    useSessionStore().unlock({ ...user('u1'), family: { id: 'f1', role: 'Member' } })
    let answer: (wallets: UserWallet[]) => void = () => {}
    getWallets.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const wrapper = await mountForm()
    const family = () => button(wrapper, 'Family Cash').attributes('aria-pressed')
    expect(wrapper.find('[aria-label="Loading wallet"]').exists()).toBe(true)
    expect(family()).toBe('false')

    await press(wrapper, 'Family Cash')
    answer(WALLETS.filter((wallet) => !wallet.family))
    await flushPromises()
    expect(wrapper.find('[aria-label="Loading wallet"]').exists()).toBe(false)
    expect(family()).toBe('true')
    expect(button(wrapper, 'Cash').attributes('aria-pressed')).toBe('false')
  })

  it('formats the amount as Rupiah digits and adds quick amounts', async () => {
    const wrapper = await mountForm()

    await amount(wrapper).setValue('00a25000')
    expect(amount(wrapper).element.value).toBe('25.000')

    await button(wrapper, '+100rb').trigger('click')
    expect(amount(wrapper).element.value).toBe('125.000')
  })

  it('rolls the digits that a quick amount changes, then shows the field again', async () => {
    const wrapper = await mountForm()
    vi.useFakeTimers()
    await amount(wrapper).setValue('680000')

    await button(wrapper, '+50rb').trigger('click')

    // The value is set at once. Only the digits that change turn: 6 up to 7, and 8 down to 3.
    expect(amount(wrapper).element.value).toBe('730.000')
    const reels = wrapper.findAll('[data-testid="reel"]')
    expect(reels.map((reel) => reel.attributes('data-direction'))).toEqual(['up', 'down'])
    expect(amount(wrapper).classes()).toContain('text-transparent')

    // Each strip runs from the old digit to the new one, with one more to overshoot into.
    // An upward strip starts at its top; a downward one starts at its bottom.
    const [growing = '', shrinking = ''] = reels.map((reel) => reel.text().replace(/\s/g, ''))
    expect([growing[0], growing[growing.length - 2]]).toEqual(['6', '7'])
    expect([shrinking[shrinking.length - 1], shrinking[1]]).toEqual(['8', '3'])

    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.find('[data-testid="reel"]').exists()).toBe(false)
    expect(amount(wrapper).classes()).not.toContain('text-transparent')
    vi.useRealTimers()
  })

  it('stops the roll as soon as the amount is typed', async () => {
    const wrapper = await mountForm()
    await button(wrapper, '+50rb').trigger('click')
    expect(wrapper.find('[data-testid="reel"]').exists()).toBe(true)

    await amount(wrapper).setValue('7000')

    expect(wrapper.find('[data-testid="reel"]').exists()).toBe(false)
    expect(amount(wrapper).classes()).not.toContain('text-transparent')
  })

  it("offers the user's wallets that are awake, the oldest first", async () => {
    const wrapper = await mountForm()

    const offered = wrapper.findAll('button[aria-pressed]').map((chip) => chip.text())
    expect(offered).toEqual(expect.arrayContaining(['Cash', 'Bank Permata']))
    expect(offered).not.toContain('Gopay')
    expect(offered).toContain('Family Cash')
    expect(button(wrapper, 'Cash').attributes('aria-pressed')).toBe('true')
  })

  it('starts with a personal wallet, also when the family ones are here first', async () => {
    getWallets.mockResolvedValue(WALLETS.filter((item) => item.family))
    const wrapper = await mountForm()
    expect(button(wrapper, 'Family Cash').attributes('aria-pressed')).toBe('true')

    const store = useWalletsStore()
    store.list = [
      ...store.list.map((item) => ({ ...item, id: 'w-cash', name: 'Cash', family: false })),
      ...store.list,
    ]
    await flushPromises()
    expect(button(wrapper, 'Cash').attributes('aria-pressed')).toBe('true')

    // A wallet that was picked stays, whatever arrives.
    await button(wrapper, 'Family Cash').trigger('click')
    store.list = [...store.list]
    await flushPromises()
    expect(button(wrapper, 'Family Cash').attributes('aria-pressed')).toBe('true')
  })

  it('records in a family wallet', async () => {
    const wrapper = await mountForm()
    await fillIn(wrapper)
    await button(wrapper, 'Family Cash').trigger('click')
    await press(wrapper, 'Save')
    expect(transactionUseCases.record).toHaveBeenCalledWith(
      expect.objectContaining({ walletId: 'w-family' }),
    )
  })

  it('picks another wallet when the one picked is put to sleep', async () => {
    const wrapper = await mountForm()

    setWalletSleeping.mockResolvedValue()
    await useWalletsStore().setSleeping('w-cash', true)
    await flushPromises()

    const offered = wrapper.findAll('button[aria-pressed]').map((chip) => chip.text())
    expect(offered).not.toContain('Cash')
    expect(button(wrapper, 'Bank Permata').attributes('aria-pressed')).toBe('true')
  })

  it('says so, and never confirms a save, when every wallet is asleep', async () => {
    getWallets.mockResolvedValue(WALLETS.map((item) => ({ ...item, sleeping: true })))
    const wrapper = await mountForm()

    expect(wrapper.findAll('button[aria-pressed]').map((chip) => chip.text())).not.toContain('Cash')
    expect(wrapper.text()).toContain('All your wallets are asleep')
    expect(wrapper.text()).toContain('Wake one up to record a transaction.')

    await amount(wrapper).setValue('50000')
    await button(wrapper, 'Food').trigger('click')
    await button(wrapper, 'Save').trigger('click')
    expect(transactionUseCases.record).not.toHaveBeenCalled()
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('offers to read the wallets again when they could not be read', async () => {
    getWallets.mockRejectedValueOnce(new Error('offline'))
    const wrapper = await mountForm()
    expect(alerts(wrapper)).toEqual(["Couldn't load wallets"])

    await button(wrapper, 'Retry').trigger('click')
    await flushPromises()

    expect(alerts(wrapper)).toEqual([])
    expect(button(wrapper, 'Cash').attributes('aria-pressed')).toBe('true')
  })

  it('asks for an amount and a category before saving', async () => {
    const wrapper = await mountForm()
    expect(alerts(wrapper)).toEqual([])

    await button(wrapper, 'Save').trigger('click')

    expect(alerts(wrapper)).toEqual(['Enter an amount above Rp 0', 'Choose a category'])
    expect(status(wrapper).exists()).toBe(false)
  })

  it('records the transaction, moves the balance and closes', async () => {
    const wrapper = await mountForm()
    await fillIn(wrapper)
    await wrapper.get('textarea').setValue('Lunch')
    await press(wrapper, 'Save')

    expect(transactionUseCases.record.mock.calls).toEqual([
      [
        {
          id: expect.stringMatching(/^[0-9a-f-]{36}$/),
          walletId: 'w-cash',
          type: 'expense',
          typeId: 'type-expense',
          categoryId: 'expense-food',
          categoryName: 'Food',
          subCategory: null,
          amount: 50_000,
          notes: 'Lunch',
          date: '2025-01-05',
        },
      ],
    ])
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(useWalletsStore().find('w-cash')?.balance).toBe(1_200_000)
    expect(useTransactionsStore().entries.map((entry) => entry.amount)).toEqual([-50_000])
  })

  it('stays open and empty for another one, and undoes the last', async () => {
    transactionUseCases.remove.mockResolvedValue(1_250_000)
    const wrapper = await mountForm()
    await fillIn(wrapper)
    await saveAndAddAnother(wrapper)

    expect(status(wrapper).text()).toContain('Expense Rp 50.000 saved')
    expect(amount(wrapper).element.value).toBe('')
    expect(alerts(wrapper)).toEqual([])
    expect(wrapper.emitted('close')).toBeUndefined()

    await press(wrapper, 'Undo')
    expect(status(wrapper).exists()).toBe(false)
    expect(useTransactionsStore().entries).toEqual([])
    expect(useWalletsStore().find('w-cash')?.balance).toBe(1_250_000)

    // Each transaction has its own id, and the confirmation leaves as the next one is filled in.
    await fillIn(wrapper)
    await saveAndAddAnother(wrapper)
    await button(wrapper, '+10rb').trigger('click')
    expect(status(wrapper).exists()).toBe(false)
    const ids = transactionUseCases.record.mock.calls.map(([draft]) => draft.id)
    expect(new Set(ids).size).toBe(2)
  })

  it('sends one request however often Save is pressed, and stays until it is answered', async () => {
    transactionUseCases.record.mockReturnValue(new Promise(() => {}))
    const wrapper = await mountForm()
    await fillIn(wrapper)
    await wrapper.get('form').trigger('submit')
    await wrapper.get('form').trigger('submit')
    await pressEscape()

    expect(transactionUseCases.record).toHaveBeenCalledTimes(1)
    expect(button(wrapper, 'Saving…').attributes('disabled')).toBeDefined()
    // Nothing can be typed that the answer would then clear.
    expect(wrapper.get('form').attributes('inert')).toBeDefined()
    wrapper.getComponent(OraSheet).vm.$emit('dismiss')
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('stays open on Back until the save is answered, but not when the session ends', async () => {
    transactionUseCases.record.mockReturnValueOnce(new Promise(() => {}))
    const form = useTransactionFormStore()
    const overlays = useOverlayStore()
    form.open()
    const wrapper = await mountForm()
    await fillIn(wrapper)
    await press(wrapper, 'Save')

    overlays.closeTop()
    expect(form.isOpen).toBe(true)
    overlays.closeAll()
    expect(form.isOpen).toBe(false)

    wrapper.unmount()
    form.open()
    overlays.closeTop()
    expect(form.isOpen).toBe(false)
  })

  it('confirms, and can undo, one whose answer was lost', async () => {
    transactionUseCases.record
      .mockRejectedValueOnce(new ApiError(0, 'Failed to fetch'))
      .mockRejectedValueOnce(new TransactionError('alreadySaved'))
    transactionUseCases.remove.mockResolvedValue(1_250_000)
    const wrapper = await mountForm()
    await fillIn(wrapper)
    await saveAndAddAnother(wrapper)
    await saveAndAddAnother(wrapper)

    expect(status(wrapper).text()).toContain('Expense Rp 50.000 saved')
    expect(document.activeElement).toBe(amount(wrapper).element)
    await press(wrapper, 'Undo')
    const [draft] = transactionUseCases.record.mock.calls[0]!
    expect(transactionUseCases.remove).toHaveBeenCalledWith(
      expect.objectContaining({ id: draft.id, amount: 50_000, revision: 1 }),
    )
  })

  it('keeps the draft and its id when saving fails, in our own words', async () => {
    transactionUseCases.record.mockRejectedValueOnce(new ApiError(0, 'Failed to fetch'))
    const wrapper = await mountForm()
    await fillIn(wrapper)
    await press(wrapper, 'Save')

    expect(alerts(wrapper).join()).toContain('Check your connection')
    expect(alerts(wrapper).join()).not.toContain('Failed to fetch')
    expect(amount(wrapper).element.value).toBe('50.000')

    await press(wrapper, 'Save')
    const [first, second] = transactionUseCases.record.mock.calls.map(([draft]) => draft.id)
    expect(second).toBe(first)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('takes a retry as saved when only the answer was lost', async () => {
    transactionUseCases.record
      .mockRejectedValueOnce(new ApiError(0, 'Failed to fetch'))
      .mockRejectedValueOnce(new TransactionError('alreadySaved'))
    const wrapper = await mountForm()
    await fillIn(wrapper)
    await press(wrapper, 'Save')
    await press(wrapper, 'Save')

    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('does not take changes made since the lost answer as saved', async () => {
    transactionUseCases.record
      .mockRejectedValueOnce(new ApiError(0, 'Failed to fetch'))
      .mockRejectedValueOnce(new ApiError(0, 'Failed to fetch'))
      .mockRejectedValueOnce(new TransactionError('alreadySaved'))
    const wrapper = await mountForm()
    await fillIn(wrapper)
    await press(wrapper, 'Save')
    await button(wrapper, '+10rb').trigger('click')
    await press(wrapper, 'Save')
    // The first or the second amount may be the one stored.
    await press(wrapper, 'Save')

    expect(alerts(wrapper).join()).toContain('An earlier try was saved')
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('changes a transaction without offering another type or wallet', async () => {
    const stored = userTransaction('t1', {
      date: '2025-01-03',
      amount: 45_000,
      notes: 'Warteg',
      subCategory: { id: 's1', name: 'Coffee' },
    })
    transactionUseCases.getTransactions.mockResolvedValue([stored])
    transactionUseCases.update.mockImplementation(async (original, changes) => ({
      transaction: { ...original, ...changes, revision: 2 },
      balance: 1_240_000,
    }))
    await useTransactionsStore().load([2025])
    const wrapper = await mountForm('t1')

    expect(wrapper.text()).toContain('Edit transaction')
    expect(wrapper.text()).toContain('Expense in Cash')
    expect(wrapper.find('[aria-label="Transaction type"]').exists()).toBe(false)
    expect(amount(wrapper).element.value).toBe('45.000')
    expect(button(wrapper, 'Fri, 3 Jan').attributes('aria-pressed')).toBe('true')
    expect(shortcuts(wrapper)).toContain('Coffee')

    await button(wrapper, '+10rb').trigger('click')
    await press(wrapper, 'Save changes')

    expect(transactionUseCases.update.mock.calls).toEqual([
      [
        stored,
        {
          categoryId: 'expense-food',
          categoryName: 'Food',
          subCategory: { id: 's1', name: 'Coffee' },
          amount: 55_000,
          notes: 'Warteg',
          date: '2025-01-03',
        },
      ],
    ])
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(useTransactionsStore().find('t1')?.amount).toBe(-55_000)
    expect(useWalletsStore().find('w-cash')?.balance).toBe(1_240_000)
  })

  it('offers other save options in a menu', async () => {
    const wrapper = await mountForm()
    await wrapper.get('[aria-label="More save options"]').trigger('click')
    expect(wrapper.findAll('[role="menuitem"]').map((item) => item.text())).toEqual([
      'Save & add another',
    ])

    await wrapper.get('[role="menu"]').trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[role="menu"]').exists()).toBe(false)
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('picks a category from the full list, including a subcategory', async () => {
    const wrapper = await mountForm()
    await button(wrapper, 'More').trigger('click')
    expect(button(wrapper, 'More').attributes('aria-expanded')).toBe('true')

    await wrapper.get('[aria-label="Expand Bills"]').trigger('click')
    await flushPromises()
    await button(wrapper, 'Water').trigger('click')

    expect(button(wrapper, 'More').attributes('aria-expanded')).toBe('false')
    // It takes the last place in the grid, so the choice stays visible.
    const checked = wrapper.get('[role="radiogroup"][aria-labelledby] [aria-checked="true"]')
    expect(checked.text()).toBe('Water')
  })

  it('offers the first categories of each type as shortcuts', async () => {
    const wrapper = await mountForm()
    expect(shortcuts(wrapper)).toEqual([
      'Food',
      'Transportation',
      'Shopping',
      'Bills',
      'Entertainment',
      'Health',
      'Education',
      'Others',
    ])

    await button(wrapper, '+ Income').trigger('click')

    expect(shortcuts(wrapper)).toEqual(['Salary', 'Investment', 'Bonus', 'Other Income'])
  })

  it('waits for the categories, and offers to try again when they fail', async () => {
    useCases.getCategories.mockRejectedValueOnce(new Error('offline'))
    const wrapper = mount(NewTransactionSheet, { attachTo: document.body })
    expect(wrapper.find('[aria-label="Loading categories"]').exists()).toBe(true)
    expect(button(wrapper, 'More').attributes('disabled')).toBeDefined()

    await flushPromises()
    expect(alerts(wrapper)).toEqual(["Couldn't load categories"])

    await button(wrapper, 'Retry').trigger('click')
    await flushPromises()
    expect(alerts(wrapper)).toEqual([])
    expect(shortcuts(wrapper)).toHaveLength(8)
    expect(button(wrapper, 'More').attributes('disabled')).toBeUndefined()
  })

  it('reads subcategories only for the categories that are opened', async () => {
    let answer: (items: SubCategory[]) => void = () => {}
    useCases.getSubCategories.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    )
    const wrapper = await mountForm()
    await button(wrapper, 'More').trigger('click')
    expect(useCases.getSubCategories).not.toHaveBeenCalled()

    const food = wrapper.get('[aria-label="Expand Food"]')
    await food.trigger('click')
    expect(wrapper.find('[aria-label="Loading subcategories"]').exists()).toBe(true)
    answer([])
    await flushPromises()
    expect(wrapper.text()).toContain('No subcategories')

    await wrapper.get('[aria-label="Collapse Food"]').trigger('click')
    expect(wrapper.text()).not.toContain('No subcategories')
    await wrapper.get('[aria-label="Expand Food"]').trigger('click')
    expect(useCases.getSubCategories.mock.calls).toEqual([['expense-food']])
  })

  it('offers to read subcategories again when they fail', async () => {
    useCases.getSubCategories.mockRejectedValueOnce(new Error('offline'))
    const wrapper = await mountForm()
    await button(wrapper, 'More').trigger('click')
    await wrapper.get('[aria-label="Expand Bills"]').trigger('click')
    await flushPromises()
    expect(alerts(wrapper)).toEqual(["Couldn't load subcategories"])

    await wrapper.get('[aria-label="Retry Bills subcategories"]').trigger('click')
    await flushPromises()

    expect(alerts(wrapper)).toEqual([])
    expect(button(wrapper, 'Water').exists()).toBe(true)
  })

  it("forgets a user's pick and subcategories when the session ends", async () => {
    const session = useSessionStore()
    session.unlock(user('orata'))
    const wrapper = await mountForm()
    await button(wrapper, 'More').trigger('click')
    await wrapper.get('[aria-label="Expand Bills"]').trigger('click')
    await flushPromises()
    await button(wrapper, 'Water').trigger('click')
    expect(shortcuts(wrapper)).toContain('Water')

    session.clear()
    await flushPromises()

    expect(shortcuts(wrapper)).not.toContain('Water')
    const grid = wrapper.get('[role="radiogroup"][aria-labelledby]')
    expect(grid.find('[aria-checked="true"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="Collapse Bills"]').exists()).toBe(false)
  })

  it('selects a date only once it is confirmed', async () => {
    let answer: (found: UserTransaction[]) => void = () => {}
    transactionUseCases.getTransactions.mockReturnValueOnce(
      new Promise((resolve) => (answer = resolve)),
    )
    const wrapper = await mountForm()
    await button(wrapper, 'Pick date…').trigger('click')
    // Not "no transactions" while that is not known.
    expect(wrapper.text()).toContain('Sun, 5 Jan 2025')
    expect(wrapper.text()).not.toContain('no transactions yet')
    answer([
      userTransaction('t1', { date: '2025-01-03' }),
      userTransaction('t2', { date: '2025-01-03', type: 'income' }),
    ])
    await flushPromises()
    expect(wrapper.text()).toContain('no transactions yet')
    await wrapper.get('[aria-label^="3 Jan 2025"]').trigger('click')
    expect(wrapper.text()).toContain('Fri, 3 Jan 2025 · has income & expense')
    expect(wrapper.text()).toContain('Pick date…')

    await button(wrapper, 'Confirm').trigger('click')

    expect(wrapper.find('[role="grid"]').exists()).toBe(false)
    expect(button(wrapper, 'Fri, 3 Jan').attributes('aria-pressed')).toBe('true')
  })

  it('puts Save and Cancel away while the calendar is open', async () => {
    const wrapper = await mountForm()
    const actions = () => wrapper.get('[data-testid="form-actions"]').attributes('inert')

    await button(wrapper, 'Pick date…').trigger('click')
    expect(actions()).toBeDefined()

    await button(wrapper, 'Confirm').trigger('click')
    expect(actions()).toBeUndefined()
  })

  it('walks the calendar with the arrow keys', async () => {
    const wrapper = await mountForm()
    await button(wrapper, 'Pick date…').trigger('click')

    await wrapper.get('[data-date="2025-01-05"]').trigger('keydown', { key: 'ArrowUp' })

    expect(wrapper.get('[role="grid"]').attributes('aria-label')).toBe('Dec 2024')
    expect(wrapper.get('[data-date="2024-12-29"]').attributes('aria-selected')).toBe('true')
  })

  it('asks to be closed by the Close and Cancel buttons', async () => {
    const wrapper = await mountForm()

    await wrapper.get('[aria-label="Close"]').trigger('click')
    await button(wrapper, 'Cancel').trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(2)
  })

  it('dismisses the top sheet on a tap outside it', async () => {
    const wrapper = await mountForm()
    const scrim = wrapper.get('[data-testid="scrim"]')
    await button(wrapper, 'More').trigger('click')

    await scrim.trigger('pointerdown')
    await scrim.trigger('click')
    expect(button(wrapper, 'More').attributes('aria-expanded')).toBe('false')
    expect(wrapper.emitted('close')).toBeUndefined()

    await scrim.trigger('pointerdown')
    await scrim.trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('only closes an open menu on the first tap outside', async () => {
    const wrapper = await mountForm()
    const scrim = wrapper.get('[data-testid="scrim"]')
    await button(wrapper, 'Pick date…').trigger('click')

    for (const opener of ['[aria-label="More save options"]', '[aria-haspopup="listbox"]']) {
      await wrapper.get(opener).trigger('click')

      await scrim.trigger('pointerdown')
      await scrim.trigger('click')

      expect(wrapper.find('[role="menu"], [role="listbox"]').exists()).toBe(false)
      expect(wrapper.emitted('close')).toBeUndefined()
    }
  })

  it('backs out one layer at a time with Escape', async () => {
    const wrapper = await mountForm()
    await button(wrapper, 'Pick date…').trigger('click')
    await button(wrapper, 'More').trigger('click')

    await pressEscape()
    expect(button(wrapper, 'More').attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('[role="grid"]').exists()).toBe(true)

    await pressEscape()
    expect(wrapper.find('[role="grid"]').exists()).toBe(false)
    expect(wrapper.emitted('close')).toBeUndefined()

    await pressEscape()
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})

describe('a transfer in the form', () => {
  const saved = ({ out, in: into }: Transfer) => ({
    out: { transaction: out, balance: 1 },
    in: { transaction: into, balance: 2 },
  })
  /** The chips under "From wallet" or "To wallet". */
  const chips = (wrapper: VueWrapper, label: string) => {
    const group = wrapper
      .findAll('[role="group"]')
      .find(
        (item) =>
          document.getElementById(item.attributes('aria-labelledby') ?? '')?.textContent === label,
      )
    if (!group) throw new Error(`No "${label}"`)
    return group.findAll('button')
  }
  const picked = (wrapper: VueWrapper) =>
    ['From wallet', 'To wallet'].map((label) =>
      chips(wrapper, label)
        .find((chip) => chip.attributes('aria-pressed') === 'true')
        ?.text(),
    )
  const pick = (wrapper: VueWrapper, label: string, name: string) =>
    chips(wrapper, label)
      .find((chip) => chip.text() === name)!
      .trigger('click')
  async function mountTransfer() {
    const wrapper = await mountForm()
    await press(wrapper, '⇄ Transfer')
    return wrapper
  }

  beforeEach(() => {
    transactionUseCases.recordTransfer.mockImplementation(async () => saved(transfer('x')))
  })

  it('moves money between two wallets, without a category', async () => {
    const wrapper = await mountTransfer()
    expect(wrapper.text()).not.toContain('Category')
    expect(picked(wrapper)).toEqual(['Cash', 'Bank Permata'])

    await amount(wrapper).setValue('50000')
    await press(wrapper, 'Save')

    const [draft] = transactionUseCases.recordTransfer.mock.calls[0]!
    expect(draft).toMatchObject({
      out: { walletId: 'w-cash' },
      in: { walletId: 'w-permata' },
      amount: 50_000,
      notes: '',
      date: '2025-01-05',
    })
    expect(new Set([draft.id, draft.out.transactionId, draft.in.transactionId]).size).toBe(3)
    expect(transactionUseCases.record).not.toHaveBeenCalled()
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('swaps the wallets, and refuses the same one twice', async () => {
    const wrapper = await mountTransfer()
    await press(wrapper, 'Swap wallets')
    expect(picked(wrapper)).toEqual(['Bank Permata', 'Cash'])

    await pick(wrapper, 'From wallet', 'Cash')
    expect(alerts(wrapper)).toEqual(['Pick two different wallets'])
    await amount(wrapper).setValue('50000')
    await press(wrapper, 'Save')
    expect(transactionUseCases.recordTransfer).not.toHaveBeenCalled()

    await pick(wrapper, 'To wallet', 'Bank Permata')
    expect(alerts(wrapper)).toEqual([])
  })

  it('keeps the destination it proposes apart from the wallet it starts from', async () => {
    const wrapper = await mountTransfer()
    await pick(wrapper, 'From wallet', 'Bank Permata')
    expect(picked(wrapper)).toEqual(['Bank Permata', 'Cash'])
  })

  it('needs an amount, and a second wallet that is awake', async () => {
    getWallets.mockResolvedValue(WALLETS.slice(0, 1))
    const wrapper = await mountTransfer()
    await press(wrapper, 'Save')
    expect(alerts(wrapper)).toEqual([
      'Enter an amount above Rp 0',
      'You need two wallets that are awake to transfer',
    ])
    await amount(wrapper).setValue('50000')
    await press(wrapper, 'Save')
    expect(transactionUseCases.recordTransfer).not.toHaveBeenCalled()
  })

  it('confirms one and can undo both sides', async () => {
    transactionUseCases.removeTransfer.mockResolvedValue({ out: 3, in: 4 })
    const wrapper = await mountTransfer()
    await amount(wrapper).setValue('50000')
    await saveAndAddAnother(wrapper)
    expect(status(wrapper).text()).toContain('Transfer Rp 50.000 saved')

    await press(wrapper, 'Undo')
    expect(transactionUseCases.removeTransfer).toHaveBeenCalledWith(
      transfer('x', {
        recordedAt: expect.any(String) as never,
      }),
    )
    expect(status(wrapper).exists()).toBe(false)
    expect(useTransactionsStore().entries).toEqual([])
  })

  it('takes a retry as saved when only the answer was lost', async () => {
    transactionUseCases.recordTransfer
      .mockRejectedValueOnce(new ApiError(0, 'Failed to fetch'))
      .mockRejectedValueOnce(new TransactionError('alreadySaved'))
    transactionUseCases.removeTransfer.mockResolvedValue({ out: 3, in: 4 })
    const wrapper = await mountTransfer()
    await amount(wrapper).setValue('50000')
    await press(wrapper, 'Save')
    expect(alerts(wrapper).join()).toContain('Couldn’t save the transfer')
    await saveAndAddAnother(wrapper)

    const [first, second] = transactionUseCases.recordTransfer.mock.calls.map(([draft]) => draft)
    expect(second).toEqual(first)
    expect(status(wrapper).text()).toContain('Transfer Rp 50.000 saved')
    await press(wrapper, 'Undo')
    const [undone] = transactionUseCases.removeTransfer.mock.calls[0]!
    expect(undone.out).toMatchObject({
      id: first!.out.transactionId,
      revision: 1,
      transfer: { id: first!.id, counterpart: first!.in },
    })
  })

  it('never records a second time what an expense with a lost answer may have stored', async () => {
    transactionUseCases.record.mockRejectedValueOnce(new ApiError(0, 'Failed to fetch'))
    transactionUseCases.recordTransfer.mockRejectedValueOnce(new TransactionError('alreadySaved'))
    const wrapper = await mountForm()
    await fillIn(wrapper)
    await press(wrapper, 'Save')
    await press(wrapper, '⇄ Transfer')
    await press(wrapper, 'Save')

    // The same id goes out, so the backend can tell.
    const [expense] = transactionUseCases.record.mock.calls[0]!
    const [sent] = transactionUseCases.recordTransfer.mock.calls[0]!
    expect(sent.out.transactionId).toBe(expense.id)
    expect(alerts(wrapper).join()).toContain('An earlier try was saved')
  })

  it('changes the amount, notes and date, and names the wallets it cannot', async () => {
    const original = transfer('x', { date: '2025-01-03' })
    transactionUseCases.getTransactions.mockResolvedValue([original.out, original.in])
    transactionUseCases.updateTransfer.mockResolvedValue(saved(original))
    await useTransactionsStore().load([2025])
    // Opened from either side.
    const wrapper = await mountForm('x-in')
    expect(wrapper.text()).toContain('Transfer from Cash to Bank Permata')
    expect(wrapper.text()).not.toContain('From wallet')
    expect(wrapper.text()).not.toContain('Category')

    await button(wrapper, '+10rb').trigger('click')
    await press(wrapper, 'Save changes')

    expect(transactionUseCases.updateTransfer.mock.calls).toEqual([
      [original, { amount: 110_000, notes: 'Savings', date: '2025-01-03' }],
    ])
    expect(transactionUseCases.update).not.toHaveBeenCalled()
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
