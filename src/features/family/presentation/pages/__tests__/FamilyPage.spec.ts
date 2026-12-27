import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import FamilyPage from '../FamilyPage.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'
import { CATEGORIES } from '@/features/category/__tests__/fixtures'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import type { UserTransaction } from '@/features/transaction/domain/model/UserTransaction'
import { useTransactionFiltersStore } from '@/features/transaction/presentation/stores/transactionFilters'
import { useTransactionsStore } from '@/features/transaction/presentation/stores/transactions'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import { FamilyKeyError } from '@/features/family/domain/model/familyKeys'
import type { FamilyMember } from '@/features/family/domain/model/familyMembers'
import {
  DETAILS,
  KEY_STATE,
  MEMBERS,
  fakeFamilyUseCases,
} from '@/features/family/presentation/__tests__/fakeFamily'
import type { FamilyRole } from '@/core/model'
import { familySecrets } from '@/features/family/presentation/familySecrets'
import { useFamilyStore } from '@/features/family/presentation/stores/family'

const getFamilyWallets = vi.hoisted(() => vi.fn<() => Promise<UserWallet[]>>())
const getWallets = vi.hoisted(() => vi.fn<() => Promise<UserWallet[]>>())
vi.mock('@/features/wallet/di', () => ({
  walletUseCases: {
    getWallets,
    getFamilyWallets,
    readBalance: () => Promise.reject(new Error('offline')),
  },
}))
const readIncomeDay = vi.hoisted(() => vi.fn<() => Promise<unknown>>())
vi.mock('@/features/auth/di', () => ({ authUseCases: { readIncomeDay } }))
vi.mock('@/features/category/di', () => ({
  categoryUseCases: { getCategories: async () => CATEGORIES },
}))
const transactionUseCases = vi.hoisted(() => ({
  getTransactions: async () => [],
  getFamilyTransactions: vi.fn<() => Promise<UserTransaction[]>>(),
  remove: vi.fn<() => Promise<number>>(),
}))
vi.mock('@/features/transaction/di', () => ({ transactionUseCases }))

const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)

const router = vi.hoisted(() => ({
  push: vi.fn<(to: unknown) => Promise<void>>(() => Promise.resolve()),
  replace: vi.fn<(to: unknown) => Promise<void>>(() => Promise.resolve()),
}))
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => router,
}))

async function mountPage(role: FamilyRole = 'Owner') {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().unlock({
    id: 'u1',
    name: 'Orata',
    email: 'orata@uangku.id',
    avatar: null,
    isPinEnabled: false,
    family: { id: 'f1', role },
  })
  const wrapper = mount(FamilyPage, {
    attachTo: document.body,
    global: { plugins: [pinia], stubs: { RouterLink: RouterLinkStub } },
  })
  await flushPromises()
  return wrapper
}

// Sheets are teleported to the end of the body: theirs comes after one of the page's own.
const button = (text: string) =>
  [...document.body.querySelectorAll('button')]
    .reverse()
    .find((item) => item.textContent?.trim() === text)
const click = async (text: string) => {
  button(text)!.click()
  await flushPromises()
}
const openSettings = async (label: string) => {
  document.body.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click()
  await flushPromises()
}

/** The member list is a sheet, opened from the family's settings. */
async function openMembers(role: FamilyRole = 'Owner') {
  const admin = role !== 'Member'
  await openSettings(admin ? 'Edit family' : 'Family settings')
  // A member's row also says why they would go there.
  await click(admin ? 'Manage members' : 'Verify membersTo read what others wrote')
}
const sheetText = () => document.body.textContent ?? ''
const inBody = <T extends Element>(selector: string) => document.body.querySelector<T>(selector)
const buttonsCalled = (text: string) =>
  [...document.body.querySelectorAll('button')].filter((item) => item.textContent?.trim() === text)

beforeEach(() => {
  router.push.mockClear()
  router.replace.mockClear()
  familySecrets.clear()
  document.body.innerHTML = ''
  getWallets.mockReset().mockResolvedValue(WALLETS.filter((wallet) => !wallet.family))
  getFamilyWallets.mockReset().mockResolvedValue(WALLETS.filter((wallet) => wallet.family))
  transactionUseCases.getFamilyTransactions.mockReset().mockResolvedValue([])
  Object.assign(family, fakeFamilyUseCases())
})

describe('FamilyPage, real data', () => {
  it('shows the family name, its member count and its members', async () => {
    const wrapper = await mountPage()

    expect(wrapper.get('h1').text()).toBe('Oratakashi Family')
    expect(wrapper.text()).toContain('Family · 2 members')
    expect(wrapper.get('[aria-label="Members"]').text()).toContain('Utami')
    // The list itself is a sheet, not a part of the page.
    expect(wrapper.text()).not.toContain('Orata (you)')
    await openMembers()
    expect(inBody('[aria-label="Family members"]')!.textContent).toContain('Orata (you)')
  })

  it('opens the family key and reads the family once', async () => {
    await mountPage()

    expect(family.familyKeyUseCases.openFamilyKey).toHaveBeenCalledWith('f1')
    expect(family.familyMemberUseCases.getFamily).toHaveBeenCalledWith('f1')
  })

  it('draws a name whose writer is not verified as a placeholder, and says why', async () => {
    family.familyMemberUseCases.getFamily.mockResolvedValue({
      ...DETAILS,
      name: { state: 'unverified', writerId: 'u9' },
    })
    const wrapper = await mountPage()

    expect(wrapper.get('h1').text()).toBe('Family')
    expect(wrapper.text()).toContain("name was written by someone you haven't verified")
  })

  it('calls a family without a name "Your family"', async () => {
    family.familyMemberUseCases.getFamily.mockResolvedValue({ ...DETAILS, name: { state: 'none' } })
    const wrapper = await mountPage()

    expect(wrapper.get('h1').text()).toBe('Your family')
  })

  it('counts one member in the singular', async () => {
    family.familyMemberUseCases.getFamily.mockResolvedValue({ ...DETAILS, memberCount: 1 })
    const wrapper = await mountPage()

    expect(wrapper.text()).toContain('Family · 1 member')
    expect(wrapper.text()).not.toContain('1 members')
  })

  it('asks for the user’s name when none is accepted, and seals it', async () => {
    family.familyMemberUseCases.refreshOwnName.mockResolvedValue('nameNeeded')
    const wrapper = await mountPage()
    expect(wrapper.text()).toContain("Your family can't see your name yet")

    await wrapper.get('form input').setValue('Orata Baru')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(family.familyMemberUseCases.setDisplayName).toHaveBeenCalledWith('f1', 'Orata Baru')
    expect(wrapper.text()).not.toContain("Your family can't see your name yet")
  })

  it('does not ask for a name that is already accepted', async () => {
    const wrapper = await mountPage()

    expect(wrapper.text()).not.toContain("can't see your name")
  })

  it('tells an admin that the family key should be rotated, and only an admin', async () => {
    family.familyKeyUseCases.openFamilyKey.mockResolvedValue({
      ...KEY_STATE,
      rotationRequired: true,
    })

    expect((await mountPage('Admin')).text()).toContain('Rotate the family key')
    expect((await mountPage('Member')).text()).not.toContain('Rotate the family key')
  })

  it('removes a member, then rotates the key without them', async () => {
    await mountPage()
    await openMembers()
    inBody<HTMLButtonElement>('[aria-label="Remove Utami"]')!.click()
    await flushPromises()
    expect(family.familyMemberUseCases.removeMember).not.toHaveBeenCalled()
    family.familyMemberUseCases.getMembers.mockResolvedValue([MEMBERS[0]!])
    await click('Remove')

    expect(family.familyMemberUseCases.removeMember).toHaveBeenCalledWith('f1', 'u2')
    expect(document.body.textContent).toContain('Utami was removed')
    await click('Rotate key')
    expect(family.familyKeyUseCases.rotateFamilyKey.mock.calls[0]!.slice(0, 2)).toEqual(['f1', []])
    expect(document.body.textContent).toContain('The family key was rotated.')
  })

  it('changes a member’s admin role from their row', async () => {
    await mountPage()
    await openMembers()
    const row = [...document.body.querySelectorAll('li button')].find((item) =>
      item.textContent?.includes('Utami'),
    ) as HTMLButtonElement
    row.click()
    await flushPromises()
    await click('Make admin')

    expect(family.familyMemberUseCases.setAdmin).toHaveBeenCalledWith('f1', 'u2', true)
  })

  it('greys out removing those who cannot be removed', async () => {
    await mountPage()
    await openMembers()

    expect(inBody<HTMLButtonElement>('[aria-label="Remove Orata"]')!.disabled).toBe(true)
    expect(inBody<HTMLButtonElement>('[aria-label="Remove Utami"]')!.disabled).toBe(false)
  })

  it('lets a plain member verify, but neither remove nor invite', async () => {
    await mountPage('Member')
    await openMembers('Member')

    expect(buttonsCalled('Verify')).toHaveLength(1)
    expect(inBody('[aria-label^="Remove "]')).toBeNull()
    expect(inBody('[aria-label="Member"]')).toBeNull()
  })

  it('invites from the member list', async () => {
    await mountPage()
    await openMembers()
    inBody<HTMLButtonElement>('[aria-label="Member"]')!.click()
    await flushPromises()

    expect(sheetText()).toContain('Invite a New Member')
    // The list made way for it.
    expect(inBody('[aria-label="Family members"]')).toBeNull()
  })

  it('offers to cancel a rotation that is already running, and asks twice', async () => {
    family.familyKeyUseCases.openFamilyKey.mockResolvedValue({
      ...KEY_STATE,
      rotationRequired: true,
    })
    family.familyKeyUseCases.rotateFamilyKey.mockRejectedValue(
      new FamilyKeyError({ reason: 'rotationInProgress', startedBy: null, expiresAt: null }),
    )
    await mountPage()
    await openSettings('Edit family')
    await click('Rotate family key')
    await click('Rotate key')

    await click('Cancel the running rotation')
    expect(family.familyKeyUseCases.abortRotation).not.toHaveBeenCalled()
    await click('Yes, cancel the running rotation')
    expect(family.familyKeyUseCases.abortRotation).toHaveBeenCalledWith('f1')
  })

  it('renames the family from its own sheet', async () => {
    await mountPage()
    await openSettings('Edit family')
    const row = [...document.body.querySelectorAll('button')].find((item) =>
      item.textContent?.trim().startsWith('Family name'),
    )!
    row.click()
    await flushPromises()
    const input = document.body.querySelector('input')!
    input.value = 'New name'
    input.dispatchEvent(new Event('input'))
    await flushPromises()
    await click('Save')

    expect(family.familyMemberUseCases.renameFamily).toHaveBeenCalledWith('f1', 'New name')
    expect(document.body.textContent).toContain('The family was renamed.')
  })

  it('keeps a new Family Secret Key for its kit', async () => {
    await mountPage()
    await openSettings('Edit family')
    await click('New Family Secret Key')
    await click('Make new key')

    expect(familySecrets.secretKey).toBe('UANGKU-N3WK-EY000-00000-00000-00000')
    expect(familySecrets.replaced).toBe(true)
    // The app opens the kit (`usePendingFamilyKit`).
    expect(useFamilyStore().secretWaiting).toBe(true)
  })

  it('says so and offers a retry when a saved change cannot be read back', async () => {
    await mountPage()
    family.familyMemberUseCases.getFamily.mockRejectedValueOnce(new Error('offline'))
    await useFamilyStore().rename('New name')
    await flushPromises()

    expect(document.body.textContent).toContain('may be out of date')
    await click('Retry')
    expect(document.body.textContent).not.toContain('may be out of date')
  })

  it('ignores a leave answered after the account signed in again', async () => {
    await mountPage('Member')
    const session = useSessionStore()
    let answer = () => {}
    family.familyMemberUseCases.leaveFamily.mockReturnValue(
      new Promise<void>((resolve) => (answer = resolve)),
    )
    const leaving = useFamilyStore().leave()
    const user = session.user!
    session.setFamily(user.id, { id: 'f2', role: 'Member' })
    answer()
    await leaving

    expect(session.user?.family?.id).toBe('f2')
  })

  it('lets a member leave, after asking', async () => {
    await mountPage('Member')
    await openSettings('Family settings')
    expect(button('Rotate family key')).toBeUndefined()

    await click('Leave family')
    expect(family.familyMemberUseCases.leaveFamily).not.toHaveBeenCalled()
    await click('Leave')

    expect(family.familyMemberUseCases.leaveFamily).toHaveBeenCalledWith('f1')
    expect(useSessionStore().user?.family).toBeNull()
    expect(router.replace).toHaveBeenCalledWith({ name: 'family-start' })
  })

  it('shows the Family Key panel, not the family, while the key is pending', async () => {
    family.familyKeyUseCases.openFamilyKey.mockRejectedValue(
      new FamilyKeyError({ reason: 'pending' }),
    )
    const wrapper = await mountPage()

    expect(wrapper.get('h1').text()).toBe('Family')
    expect(wrapper.find('[aria-label="Family balance"]').exists()).toBe(false)
    // The member count is not known before the family is read.
    expect(wrapper.text()).not.toContain('0 members')
  })

  it('offers the invitation to admins only', async () => {
    const buttons = (wrapper: Awaited<ReturnType<typeof mountPage>>) =>
      wrapper.findAll('button').filter((button) => button.text() === 'Invite member')

    expect(buttons(await mountPage('Owner'))).toHaveLength(1)
    expect(buttons(await mountPage('Admin'))).toHaveLength(1)
    expect(buttons(await mountPage('Member'))).toHaveLength(0)
  })

  it('does not offer the invitation while the family could not be read', async () => {
    family.familyKeyUseCases.openFamilyKey.mockRejectedValue(new Error('offline'))
    const wrapper = await mountPage('Owner')

    expect(wrapper.findAll('button').some((button) => button.text() === 'Invite member')).toBe(
      false,
    )
  })

  it('reads the members again when the invitation is closed, for those who joined meanwhile', async () => {
    const wrapper = await mountPage('Owner')
    family.familyMemberUseCases.getMembers.mockClear()

    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Invite member')!
      .trigger('click')
    await flushPromises()
    const done = [...document.body.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Done',
    )
    done!.click()
    await flushPromises()

    expect(family.familyMemberUseCases.getMembers).toHaveBeenCalledTimes(1)
  })
})

describe('FamilyPage, members', () => {
  const WAITING: FamilyMember = {
    userId: 'u3',
    name: { state: 'unverified', writerId: 'u3' },
    avatar: null,
    role: 'Member',
    keyStatus: 'pending',
    joinedAt: '2026-12-03T00:00:00Z',
  }

  it('lets an admin verify a member who waits, and give the key to those verified', async () => {
    family.familyMemberUseCases.getMembers.mockResolvedValue([...MEMBERS, WAITING])
    family.familyKeyUseCases.grantPendingMembers.mockResolvedValue(['u3'])
    await mountPage('Owner')
    await openMembers()
    expect(sheetText()).toContain('Waiting for the family key')
    // A name that cannot be trusted is never drawn.
    expect(sheetText()).toContain('Family member')

    await click('Give key to 1 waiting')

    expect(family.familyKeyUseCases.grantPendingMembers).toHaveBeenCalledWith('f1')
    expect(sheetText()).toContain('Gave the family key to 1 member.')
  })

  it('says so when no one could be given the key yet', async () => {
    family.familyMemberUseCases.getMembers.mockResolvedValue([...MEMBERS, WAITING])
    await mountPage('Owner')
    await openMembers()

    await click('Give key to 1 waiting')

    expect(sheetText()).toContain('No one could be given the key yet')
  })

  it('does not offer to give the key to a plain member', async () => {
    family.familyMemberUseCases.getMembers.mockResolvedValue([...MEMBERS, WAITING])
    await mountPage('Member')
    await openMembers('Member')

    expect(sheetText()).not.toContain('Give key to')
  })

  it('lets the user verify any other member, whatever their name says', async () => {
    family.familyMemberUseCases.getMembers.mockResolvedValue([
      MEMBERS[0]!,
      { ...MEMBERS[1]!, name: { state: 'none' } },
    ])
    await mountPage('Member')
    await openMembers('Member')

    expect(buttonsCalled('Verify')).toHaveLength(1)
  })

  it('opens the family again once an admin gave the key', async () => {
    family.familyKeyUseCases.openFamilyKey.mockRejectedValueOnce(
      new FamilyKeyError({ reason: 'pending' }),
    )
    const wrapper = await mountPage()
    expect(wrapper.find('[aria-label="Family balance"]').exists()).toBe(false)

    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'An admin gave me the key')!
      .trigger('click')
    await flushPromises()

    expect(wrapper.find('[aria-label="Family balance"]').exists()).toBe(true)
  })

  it('lets the user verify the admin who gave the key when that admin is not trusted', async () => {
    family.familyKeyUseCases.openFamilyKey.mockRejectedValueOnce(
      new FamilyKeyError({ reason: 'untrustedGranter', userId: 'u7' }),
    )
    const wrapper = await mountPage('Member')

    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Verify admin')!
      .trigger('click')
    await flushPromises()
    expect(family.familyKeyUseCases.memberSafetyNumber).toHaveBeenCalledWith('u7')

    // The sheet is teleported to the body.
    const confirm = [...document.body.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'The numbers match',
    )!
    confirm.click()
    await flushPromises()

    expect(family.familyKeyUseCases.openFamilyKey).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[aria-label="Family balance"]').exists()).toBe(true)
  })

  it('opens the safety number of a member to verify', async () => {
    family.familyMemberUseCases.getMembers.mockResolvedValue([...MEMBERS, WAITING])
    await mountPage('Owner')
    await openMembers()

    // Everyone else can be verified; the member who waits is the last row.
    buttonsCalled('Verify').reverse()[0]!.click()
    await flushPromises()

    expect(family.familyKeyUseCases.memberSafetyNumber).toHaveBeenCalledWith('u3')
  })
})

describe('FamilyPage, transactions', () => {
  const shared = (id: string, fields: Partial<UserTransaction>) =>
    userTransaction(id, { walletId: 'w-family', family: true, recordedBy: 'u2', ...fields })

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2025, 0, 20, 12) })
    readIncomeDay.mockResolvedValue({ state: 'unset' })
  })
  afterEach(() => vi.useRealTimers())

  const top = (wrapper: Awaited<ReturnType<typeof mountPage>>) =>
    wrapper.get('[aria-labelledby="top-title"]')

  it('keeps the last days when only the rest of the month cannot be read', async () => {
    readIncomeDay.mockResolvedValue({ state: 'set', day: 25 })
    // 25 December to 24 January: last year is needed for the ranking alone.
    transactionUseCases.getFamilyTransactions.mockImplementation(async (...[, from]: string[]) => {
      if (from?.startsWith('2024')) throw new Error('offline')
      return [shared('a', { date: '2025-01-20', amount: 30_000 })]
    })
    const wrapper = await mountPage()

    expect(wrapper.text()).toContain('Out Rp 30.000')
    expect(top(wrapper).text()).toContain("Couldn't load this month's transactions")
  })

  it('adds up the last days and lists the biggest of the month', async () => {
    transactionUseCases.getFamilyTransactions.mockResolvedValue([
      shared('a', { date: '2025-01-20', amount: 30_000, notes: 'Small' }),
      shared('b', { date: '2025-01-14', amount: 200_000, type: 'income', notes: 'Middle' }),
      shared('c', { date: '2025-01-02', amount: 900_000, notes: 'Big' }),
      shared('d', { date: '2025-01-19', amount: null, notes: null, unverified: true }),
    ])
    const wrapper = await mountPage('Member')

    const balance = wrapper.get('[aria-label="Family balance"]').text()
    expect(balance).toMatch(/In Rp 200\.000.*Out Rp 30\.000.*last 7 days/)
    const rows = top(wrapper).findAll('li')
    expect(rows.map((row) => /Big|Middle|Small/.exec(row.text())?.[0])).toEqual([
      'Big',
      'Middle',
      'Small',
    ])
    expect(top(wrapper).text()).toContain("someone you haven't verified yet")
    expect(wrapper.text()).toContain("Not counting 1 that can't be opened")

    await rows[0]!.get('button').trigger('click')
    await flushPromises()
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(
      'Recorded byUtami',
    )
  })

  it('opens the transactions screen on the family wallets', async () => {
    transactionUseCases.getFamilyTransactions.mockResolvedValue([
      shared('a', { date: '2025-01-20' }),
    ])
    const wrapper = await mountPage()
    await top(wrapper).getComponent(RouterLinkStub).trigger('click')
    expect(useTransactionFiltersStore().applied.wallets).toEqual(['w-family'])
  })

  it('does not lead to everyone’s transactions while no family wallet opens', async () => {
    getFamilyWallets.mockResolvedValue(
      WALLETS.filter((wallet) => wallet.family).map((wallet) => ({ ...wallet, balance: null })),
    )
    transactionUseCases.getFamilyTransactions.mockResolvedValue([
      shared('a', { date: '2025-01-20' }),
    ])
    const wrapper = await mountPage()
    expect(top(wrapper).findAll('li')).toHaveLength(1)
    expect(top(wrapper).text()).not.toContain('See all')
  })

  it('does not call a month empty whose transactions do not open', async () => {
    transactionUseCases.getFamilyTransactions.mockResolvedValue([
      shared('a', { date: '2025-01-02', amount: null, notes: null }),
    ])
    const wrapper = await mountPage()
    expect(top(wrapper).text()).toContain("This month's transactions can't be opened")
    expect(top(wrapper).text()).not.toContain('No transactions')
  })

  it('says when a failed change left it in doubt', async () => {
    transactionUseCases.getFamilyTransactions.mockResolvedValueOnce([
      shared('a', { date: '2025-01-20' }),
    ])
    const wrapper = await mountPage()
    transactionUseCases.remove.mockRejectedValue(new Error('offline'))
    transactionUseCases.getFamilyTransactions.mockRejectedValue(new Error('offline'))
    const transactions = useTransactionsStore()
    await transactions.remove(transactions.get('a')!).catch(() => undefined)
    await flushPromises()
    expect(wrapper.text()).toContain('Your last change may not show here yet')
  })

  it('says so when there are none, or when they cannot be read', async () => {
    transactionUseCases.getFamilyTransactions.mockRejectedValueOnce(new Error('offline'))
    const wrapper = await mountPage()
    const chart = wrapper.get('[aria-labelledby="chart-title"]')
    expect(chart.get('[role="alert"]').text()).toBe("Couldn't load the family's transactions")
    expect(wrapper.text()).not.toContain('No income or spending in the family wallets')

    await chart.get('button').trigger('click')
    await flushPromises()
    expect(top(wrapper).text()).toContain('No income or spending in the family wallets this month.')
  })
})
