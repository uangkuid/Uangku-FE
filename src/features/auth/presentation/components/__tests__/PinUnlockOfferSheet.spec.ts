import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { AuthFailure } from '@/features/auth/domain/model/AuthError'
import { usePinUnlockOfferStore } from '@/features/auth/presentation/stores/pinUnlockOffer'
import PinUnlockOfferSheet from '../PinUnlockOfferSheet.vue'

const { enrolUnlock, declineUnlock } = vi.hoisted(() => ({
  enrolUnlock: vi.fn<(pin: string) => Promise<void>>(),
  declineUnlock: vi.fn<() => void>(),
}))
vi.mock('@/features/auth/di', () => ({ pinUseCases: { enrolUnlock, declineUnlock } }))

enableAutoUnmount(afterEach)

beforeEach(() => {
  setActivePinia(createPinia())
  usePinUnlockOfferStore().open()
  enrolUnlock.mockReset().mockResolvedValue(undefined)
  declineUnlock.mockReset()
})

const mountSheet = () => mount(PinUnlockOfferSheet, { attachTo: document.body })
const button = (wrapper: VueWrapper, text: string) =>
  wrapper.findAll('button').find((candidate) => candidate.text() === text)!
async function submit(wrapper: VueWrapper, pin = '246810') {
  await wrapper.get('input').setValue(pin)
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

describe('PinUnlockOfferSheet', () => {
  it('enrols the device with the PIN and closes', async () => {
    const wrapper = mountSheet()
    expect(document.activeElement).toBe(wrapper.get('input').element)

    await submit(wrapper)

    expect(enrolUnlock).toHaveBeenCalledExactlyOnceWith('246810')
    expect(usePinUnlockOfferStore().isOpen).toBe(false)
    expect(declineUnlock).not.toHaveBeenCalled()
  })

  it('clears a wrong PIN and says how many tries are left', async () => {
    enrolUnlock.mockRejectedValueOnce(new AuthFailure({ kind: 'wrongPin', attemptsLeft: 1 }))
    const wrapper = mountSheet()

    await submit(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toBe("That PIN isn't right. You have 1 try left.")
    expect(wrapper.get<HTMLInputElement>('input').element.value).toBe('')
    expect(usePinUnlockOfferStore().isOpen).toBe(true)
  })

  it('takes no more PINs once it is blocked, and offers it again after the next sign-in', async () => {
    enrolUnlock.mockRejectedValueOnce(new AuthFailure({ kind: 'pinBlocked' }))
    const wrapper = mountSheet()

    await submit(wrapper)
    expect(wrapper.get('[role="alert"]').text()).toContain('Too many wrong PINs')
    expect(button(wrapper, 'Use PIN').attributes('disabled')).toBeDefined()

    await button(wrapper, 'Close').trigger('click')
    expect(usePinUnlockOfferStore().isOpen).toBe(false)
    expect(declineUnlock).not.toHaveBeenCalled()
  })

  it('remembers "Not now"', async () => {
    const wrapper = mountSheet()

    await button(wrapper, 'Not now').trigger('click')

    expect(declineUnlock).toHaveBeenCalledOnce()
    expect(usePinUnlockOfferStore().isOpen).toBe(false)
  })

  it('cannot be left while the device is being enrolled', async () => {
    enrolUnlock.mockReturnValueOnce(new Promise(() => {}))
    const wrapper = mountSheet()

    await submit(wrapper)
    await wrapper.get('[data-testid="scrim"]').trigger('click')

    expect(usePinUnlockOfferStore().isOpen).toBe(true)
    expect(declineUnlock).not.toHaveBeenCalled()
  })
})
