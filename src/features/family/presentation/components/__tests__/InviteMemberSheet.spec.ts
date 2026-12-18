import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'
import { FamilyKeyError } from '@/features/family/domain/model/familyKeys'
import type { FamilyInvitation } from '@/features/family/domain/model/familyInvites'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import {
  fakeFamilyUseCases,
  fakeInvitation,
} from '@/features/family/presentation/__tests__/fakeFamily'
import InviteMemberSheet from '../InviteMemberSheet.vue'

const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)

async function mountSheet() {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().unlock({
    id: 'u1',
    name: 'Orata Account',
    email: 'orata@uangku.id',
    avatar: null,
    isPinEnabled: false,
    family: { id: 'f1', role: 'Owner' },
  })
  await useFamilyStore().load()
  return mount(InviteMemberSheet, { global: { plugins: [pinia] } })
}

/** The invitation that `createInvite` made last. */
async function opened(): Promise<FamilyInvitation> {
  const calls = family.familyInviteUseCases.createInvite.mock.results
  return await calls[calls.length - 1]!.value
}

async function create(wrapper: Awaited<ReturnType<typeof mountSheet>>) {
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

beforeEach(() => {
  Object.assign(family, fakeFamilyUseCases())
  // Only the clock and the interval: `flushPromises` still needs the real `setTimeout`.
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
  vi.setSystemTime(new Date('2026-12-18T10:00:10Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('InviteMemberSheet', () => {
  it('opens an invitation with the names of the family and of the inviter, without a key', async () => {
    const wrapper = await mountSheet()

    await create(wrapper)

    expect(family.familyInviteUseCases.createInvite).toHaveBeenCalledWith('f1', {
      familyName: 'Oratakashi Family',
      inviterName: 'Orata',
      secretKey: null,
    })
    expect(wrapper.get('[data-testid="invite-code"]').text()).toMatch(/^ABCD-\d{4}$/)
    expect(wrapper.find('svg').exists()).toBe(true)
    expect(wrapper.get('[role="timer"]').text()).toContain('05:00')
  })

  it('carries the Family Secret Key when the admin enters it, and does not keep it', async () => {
    const wrapper = await mountSheet()

    await wrapper.get('input').setValue('UANGKU-F3WN-P8LC-J6Y-2DA')
    await create(wrapper)

    expect(family.familyInviteUseCases.createInvite).toHaveBeenCalledWith(
      'f1',
      expect.objectContaining({ secretKey: 'UANGKU-F3WN-P8LC-J6Y-2DA' }),
    )
    expect(wrapper.find('input').exists()).toBe(false)
  })

  it('says why it could not open the invitation, and lets the admin try again', async () => {
    family.familyInviteUseCases.createInvite.mockRejectedValueOnce(
      new FamilyKeyError({ reason: 'wrongSecretKey' }),
    )
    const wrapper = await mountSheet()

    await wrapper.get('input').setValue('UANGKU-WRONG')
    await create(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toBe(
      'That isn’t this family’s Secret Key. Check it and try again.',
    )
    expect(wrapper.find('[data-testid="invite-code"]').exists()).toBe(false)

    await wrapper.get('input').setValue('UANGKU-F3WN-P8LC-J6Y-2DA')
    await create(wrapper)
    expect(wrapper.find('[data-testid="invite-code"]').exists()).toBe(true)
  })

  it('asks for the next code when the half minute is up', async () => {
    const wrapper = await mountSheet()
    await create(wrapper)
    const invitation = await opened()
    const first = wrapper.get('[data-testid="invite-code"]').text()
    expect(invitation.current).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(21_000)
    await flushPromises()

    expect(invitation.current).toHaveBeenCalledTimes(2)
    expect(wrapper.get('[data-testid="invite-code"]').text()).not.toBe(first)
  })

  it('does not say the new code was copied when the code changes after a copy', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined) },
    })
    const wrapper = await mountSheet()
    await create(wrapper)

    await wrapper.get('[aria-label="Copy invite code"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Code copied.')

    await vi.advanceTimersByTimeAsync(21_000)
    await flushPromises()

    expect(wrapper.text()).not.toContain('Code copied.')
  })

  it('ignores a clipboard write that finishes after the code changed', async () => {
    let finish!: () => void
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi
          .fn<(text: string) => Promise<void>>()
          .mockReturnValue(new Promise<void>((done) => (finish = done))),
      },
    })
    const wrapper = await mountSheet()
    await create(wrapper)

    await wrapper.get('[aria-label="Copy invite code"]').trigger('click')
    await vi.advanceTimersByTimeAsync(21_000)
    await flushPromises()
    finish()
    await flushPromises()

    expect(wrapper.text()).not.toContain('Code copied.')
  })

  it('ends the invitation when its five minutes are over', async () => {
    const wrapper = await mountSheet()
    await create(wrapper)
    const invitation = await opened()

    await vi.advanceTimersByTimeAsync(301_000)
    await flushPromises()

    expect(wrapper.text()).toContain('Invitation expired')
    expect(invitation.close).toHaveBeenCalled()
    expect(wrapper.get('[data-testid="invite-code"]').text()).toBe('••••-••••')
  })

  it('wipes the invitation from the device when the sheet closes', async () => {
    const wrapper = await mountSheet()
    await create(wrapper)
    const invitation = await opened()

    wrapper.unmount()

    expect(invitation.close).toHaveBeenCalledTimes(1)
  })

  it('ends an invitation that was still being made when the sheet closed', async () => {
    let resolve!: (value: FamilyInvitation) => void
    family.familyInviteUseCases.createInvite.mockReturnValueOnce(
      new Promise<FamilyInvitation>((done) => (resolve = done)),
    )
    const wrapper = await mountSheet()
    await wrapper.get('form').trigger('submit')

    wrapper.unmount()
    const late = fakeInvitation('f1')
    resolve(late)
    await flushPromises()

    expect(late.close).toHaveBeenCalledTimes(1)
    expect(late.current).not.toHaveBeenCalled()
  })
})
