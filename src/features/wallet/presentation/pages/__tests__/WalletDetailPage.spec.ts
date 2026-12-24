import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { flushPromises, mount, RouterLinkStub, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import WalletDetailPage from '../WalletDetailPage.vue'
import { ApiError } from '@/core/network/ApiError'
import { useSessionStore } from '@/core/session/sessionStore'
import { fakeFamilyUseCases, MEMBERS } from '@/features/family/presentation/__tests__/fakeFamily'
import { userWallet } from '@/features/wallet/__tests__/fixtures'
import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'
import type { WalletMember } from '@/features/wallet/domain/model/WalletMember'

const uc = vi.hoisted(() => ({
  getWallets: vi.fn<() => Promise<UserWallet[]>>(),
  getFamilyWallets: vi.fn<() => Promise<UserWallet[]>>(),
  getMembers: vi.fn<() => Promise<WalletMember[]>>(),
  addMember: vi.fn<(walletId: string, userId: string) => Promise<void>>(),
  removeMember: vi.fn<(walletId: string, userId: string) => Promise<void>>(),
}))
vi.mock('@/features/wallet/di', () => ({ walletUseCases: uc }))

vi.mock('@/features/transaction/di', () => ({
  transactionUseCases: { getTransactions: async () => [], getFamilyTransactions: async () => [] },
}))
vi.mock('@/features/category/di', () => ({ categoryUseCases: { getCategories: async () => [] } }))

const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)

vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => ({ replace: vi.fn<() => void>() }),
}))

const OWNER: WalletMember = { userId: 'u1', admin: true, avatar: null }
const UTAMI: WalletMember = { userId: 'u2', admin: false, avatar: null }

let wrapper: VueWrapper

beforeEach(() => {
  Object.values(uc).forEach((fn) => fn.mockReset())
  Object.assign(family, fakeFamilyUseCases())
  uc.getWallets.mockResolvedValue([])
  uc.getMembers.mockResolvedValue([OWNER])
  uc.addMember.mockResolvedValue()
})

afterEach(() => wrapper.unmount())

async function open(canManage = true) {
  uc.getFamilyWallets.mockResolvedValue([
    { ...userWallet('f-1', 'House', 0, { family: true }), canManage },
  ])
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().unlock({
    id: 'u1',
    name: 'Orata',
    email: 'orata@uangku.id',
    avatar: null,
    isPinEnabled: false,
    family: { id: 'f1', role: 'Owner' },
  })
  wrapper = mount(WalletDetailPage, {
    props: { id: 'f-1', initialTab: 'member' },
    attachTo: document.body,
    global: { plugins: [pinia], stubs: { RouterLink: RouterLinkStub } },
  })
  await flushPromises()
}

const button = (text: string) =>
  [...document.body.querySelectorAll('button')].find((item) => item.textContent?.trim() === text)

async function pickUtami() {
  button('Add member')!.click()
  await flushPromises()
  const option = document.body.querySelector<HTMLElement>('[role="option"]')!
  expect(option.textContent).toContain('Utami')
  option.click()
  await flushPromises()
  button('Add 1')!.click()
  await flushPromises()
}

describe('WalletDetailPage, a family wallet', () => {
  it('names its members as the family knows them, and adds another', async () => {
    await open()
    expect(uc.getMembers).toHaveBeenCalledWith('f-1')
    expect(wrapper.text()).toContain('Members · 1')
    expect(wrapper.text()).toContain('Orata')

    uc.getMembers.mockResolvedValue([OWNER, UTAMI])
    await pickUtami()

    expect(uc.addMember).toHaveBeenCalledWith('f-1', 'u2')
    expect(wrapper.text()).toContain('Members · 2')
    expect(wrapper.text()).toContain('1 member added')
  })

  it('keeps the sheet open with our own words when adding fails', async () => {
    await open()
    uc.addMember.mockRejectedValue(new ApiError(0, 'Failed to fetch'))

    await pickUtami()

    expect(document.body.textContent).toContain('Check your connection')
    expect(document.body.textContent).not.toContain('Failed to fetch')
  })

  it('does not add someone twice when the list could not be read after a failure', async () => {
    const BUDI = { ...MEMBERS[1]!, userId: 'u3' }
    family.familyMemberUseCases.getMembers.mockResolvedValue([...MEMBERS, BUDI])
    await open()
    uc.addMember.mockResolvedValueOnce().mockRejectedValueOnce(new ApiError(0, 'Failed to fetch'))
    uc.getMembers.mockRejectedValue(new ApiError(0, 'Failed to fetch'))

    button('Add member')!.click()
    await flushPromises()
    document.body.querySelectorAll<HTMLElement>('[role="option"]').forEach((item) => item.click())
    await flushPromises()
    button('Add 2')!.click()
    await flushPromises()
    button('Add 1')!.click()
    await flushPromises()

    expect(uc.addMember.mock.calls.map(([, userId]) => userId)).toEqual(['u2', 'u3', 'u3'])
  })

  it('keeps a reopened sheet open when an earlier add finishes', async () => {
    await open()
    let finish = () => {}
    uc.addMember.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
    await pickUtami()
    button('Cancel')!.click()
    await flushPromises()
    button('Add member')!.click()
    await flushPromises()

    finish()
    await flushPromises()

    expect(document.body.querySelector('[role="listbox"]')).not.toBeNull()
  })

  it('takes someone off the wallet after asking, and never offers oneself', async () => {
    uc.getMembers.mockResolvedValue([OWNER, UTAMI])
    uc.removeMember.mockResolvedValue()
    await open()
    expect(document.body.querySelector('[aria-label="Remove Orata from this wallet"]')).toBeNull()

    document.body
      .querySelector<HTMLButtonElement>('[aria-label="Remove Utami from this wallet"]')!
      .click()
    await flushPromises()
    expect(uc.removeMember).not.toHaveBeenCalled()
    uc.getMembers.mockResolvedValue([OWNER])
    // The dialog is teleported to the end of the body, after the row's own button.
    ;[...document.body.querySelectorAll('button')]
      .filter((item) => item.textContent?.trim() === 'Remove')
      .reverse()[0]!
      .click()
    await flushPromises()

    expect(uc.removeMember).toHaveBeenCalledWith('f-1', 'u2')
    expect(wrapper.text()).toContain('Members · 1')
  })

  it('sends one removal for a member confirmed twice', async () => {
    uc.getMembers.mockResolvedValue([OWNER, UTAMI])
    uc.removeMember.mockReturnValue(new Promise<void>(() => {}))
    await open()
    for (let time = 0; time < 2; time++) {
      document.body
        .querySelector<HTMLButtonElement>('[aria-label="Remove Utami from this wallet"]')!
        .click()
      await flushPromises()
      ;[...document.body.querySelectorAll('button')]
        .filter((item) => item.textContent?.trim() === 'Remove')
        .reverse()[0]!
        .click()
      await flushPromises()
    }

    expect(uc.removeMember).toHaveBeenCalledTimes(1)
  })

  it('lets only the wallet admin add members', async () => {
    await open(false)

    expect(wrapper.text()).toContain('Members · 1')
    expect(button('Add member')).toBeUndefined()
  })
})
