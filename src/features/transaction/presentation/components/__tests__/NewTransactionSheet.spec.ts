import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'

import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { Category, SubCategory } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { CATEGORIES, subCategory, user } from '@/features/category/__tests__/fixtures'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import NewTransactionSheet from '../NewTransactionSheet.vue'

const useCases = vi.hoisted(() => ({
  getCategories: vi.fn<() => Promise<Category[]>>(),
  getSubCategories: vi.fn<(categoryId: string) => Promise<SubCategory[]>>(),
}))
vi.mock('@/features/category/di', () => ({ categoryUseCases: useCases }))
const getWallets = vi.hoisted(() => vi.fn<() => Promise<UserWallet[]>>())
const setWalletSleeping = vi.hoisted(() => vi.fn<() => Promise<void>>())
vi.mock('@/features/wallet/di', () => ({ walletUseCases: { getWallets, setWalletSleeping } }))

// The form listens on `window`, so each test has to leave nothing behind.
enableAutoUnmount(afterEach)
beforeEach(() => {
  setActivePinia(createPinia())
  useCases.getCategories.mockResolvedValue(CATEGORIES)
  getWallets.mockResolvedValue(WALLETS)
  useCases.getSubCategories.mockImplementation(async (id) =>
    id === 'expense-bills' ? [subCategory(id, 'Water')] : [],
  )
})
afterEach(() => {
  vi.resetAllMocks()
})

/** The form once its categories have arrived. */
async function mountForm() {
  const wrapper = mount(NewTransactionSheet, { attachTo: document.body })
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

async function pressEscape() {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await Promise.resolve()
}

describe('NewTransactionSheet', () => {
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
    expect(offered).toEqual(expect.arrayContaining(['Cash', 'Bank Permata', 'Family Cash']))
    expect(offered).not.toContain('Gopay')
    expect(button(wrapper, 'Cash').attributes('aria-pressed')).toBe('true')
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
    expect(status(wrapper).exists()).toBe(false)

    await button(wrapper, '⇄ Transfer').trigger('click')
    expect(wrapper.text().match(/All your wallets are asleep/g)).toHaveLength(2)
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

  it('confirms a complete expense until it is undone or changed', async () => {
    const wrapper = await mountForm()
    await amount(wrapper).setValue('50000')
    await button(wrapper, 'Food').trigger('click')

    await button(wrapper, 'Save').trigger('click')
    expect(status(wrapper).text()).toContain('Expense Rp 50.000 saved')

    await button(wrapper, 'Undo').trigger('click')
    expect(status(wrapper).exists()).toBe(false)

    await button(wrapper, 'Save').trigger('click')
    await button(wrapper, '+10rb').trigger('click')
    expect(status(wrapper).exists()).toBe(false)
  })

  it('offers other save options in a menu', async () => {
    const wrapper = await mountForm()
    await wrapper.get('[aria-label="More save options"]').trigger('click')
    expect(wrapper.findAll('[role="menuitem"]').map((item) => item.text())).toEqual([
      'Save & add another',
      'Save as recurring',
    ])

    await wrapper.get('[role="menu"]').trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[role="menu"]').exists()).toBe(false)
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('needs two different wallets for a transfer, and no category', async () => {
    const wrapper = await mountForm()
    await button(wrapper, '⇄ Transfer').trigger('click')
    await amount(wrapper).setValue('1000')
    expect(wrapper.find('[role="radiogroup"][aria-labelledby]').exists()).toBe(false)

    // From the oldest wallet to the next one by default.
    const [from] = wrapper.findAll('[role="group"][aria-labelledby]')
    await from!.findAll('button')[1]!.trigger('click') // Bank Permata, the same as "To wallet"
    expect(alerts(wrapper)).toEqual(['Pick two different wallets'])
    await button(wrapper, 'Save').trigger('click')
    expect(status(wrapper).exists()).toBe(false)

    await from!.findAll('button')[0]!.trigger('click')
    await button(wrapper, 'Save').trigger('click')
    expect(status(wrapper).text()).toContain('Transfer Rp 1.000 saved')
  })

  it('warns that a family wallet is shared', async () => {
    const wrapper = await mountForm()
    expect(wrapper.text()).not.toContain('members will see this transaction')

    await button(wrapper, 'Family Cash').trigger('click')

    expect(wrapper.text()).toContain('Orata Family members will see this transaction')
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
    const wrapper = await mountForm()
    await button(wrapper, 'Pick date…').trigger('click')
    await wrapper.get('[aria-label^="3 Jan 2025"]').trigger('click')
    expect(wrapper.text()).toContain('Fri, 3 Jan 2025 · has income & expense')
    expect(wrapper.text()).toContain('Pick date…')

    await button(wrapper, 'Confirm').trigger('click')

    expect(wrapper.find('[role="grid"]').exists()).toBe(false)
    expect(button(wrapper, 'Fri, 3 Jan').attributes('aria-pressed')).toBe('true')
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
