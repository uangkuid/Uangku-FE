import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import FamilyPage from '../FamilyPage.vue'
import { useSessionStore } from '@/core/session/sessionStore'
import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'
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

const getWallets = vi.hoisted(() => vi.fn<() => Promise<UserWallet[]>>())
vi.mock('@/features/wallet/di', () => ({ walletUseCases: { getWallets } }))

const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)

vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ push: vi.fn<() => void>() }),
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
    global: { plugins: [pinia], stubs: { RouterLink: RouterLinkStub } },
  })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  getWallets.mockReset().mockResolvedValue(WALLETS)
  Object.assign(family, fakeFamilyUseCases())
})

describe('FamilyPage, real data', () => {
  it('shows the family name, its member count and its members', async () => {
    const wrapper = await mountPage()

    expect(wrapper.get('h1').text()).toBe('Oratakashi Family')
    expect(wrapper.text()).toContain('Family · 2 members')
    expect(wrapper.get('[aria-label="Members"]').text()).toContain('Utami')
    expect(wrapper.text()).toContain('Utami')
    expect(wrapper.text()).toContain('Orata (you)')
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

    expect((await mountPage('Admin')).text()).toContain('rotate the family key')
    expect((await mountPage('Member')).text()).not.toContain('rotate the family key')
  })

  it('shows the Family Key panel, not the family, while the key is pending', async () => {
    family.familyKeyUseCases.openFamilyKey.mockRejectedValue(
      new FamilyKeyError({ reason: 'pending' }),
    )
    const wrapper = await mountPage()

    expect(wrapper.get('h1').text()).toBe('Family')
    expect(wrapper.find('[aria-label="Family balance"]').exists()).toBe(false)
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
    const wrapper = await mountPage('Owner')
    expect(wrapper.text()).toContain('Waiting for the family key')
    // A name that cannot be trusted is never drawn.
    expect(wrapper.text()).toContain('Family member')

    const grant = wrapper.findAll('button').find((b) => b.text() === 'Give key to 1 waiting')!
    await grant.trigger('click')
    await flushPromises()

    expect(family.familyKeyUseCases.grantPendingMembers).toHaveBeenCalledWith('f1')
    expect(wrapper.text()).toContain('Gave the family key to 1 member.')
  })

  it('says so when no one could be given the key yet', async () => {
    family.familyMemberUseCases.getMembers.mockResolvedValue([...MEMBERS, WAITING])
    const wrapper = await mountPage('Owner')

    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Give key to 1 waiting')!
      .trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('No one could be given the key yet')
  })

  it('does not offer to give the key to a plain member', async () => {
    family.familyMemberUseCases.getMembers.mockResolvedValue([...MEMBERS, WAITING])
    const wrapper = await mountPage('Member')

    expect(wrapper.text()).not.toContain('Give key to')
  })

  it('opens the safety number of a member to verify', async () => {
    family.familyMemberUseCases.getMembers.mockResolvedValue([...MEMBERS, WAITING])
    const wrapper = await mountPage('Owner')

    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'Verify')!
      .trigger('click')
    await flushPromises()

    expect(family.familyKeyUseCases.memberSafetyNumber).toHaveBeenCalledWith('u3')
  })
})
