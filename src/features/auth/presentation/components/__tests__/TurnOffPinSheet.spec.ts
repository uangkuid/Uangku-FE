import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '@/features/auth/domain/model/AuthError'
import type { PinCode, PinRemoval } from '@/features/auth/domain/model/Pin'
import TurnOffPinSheet from '../TurnOffPinSheet.vue'

const { requestCode, disable } = vi.hoisted(() => ({
  requestCode: vi.fn<() => Promise<PinCode>>(),
  disable: vi.fn<(removal: PinRemoval) => Promise<void>>(),
}))
vi.mock('@/features/auth/di', () => ({ pinUseCases: { requestCode, disable } }))

enableAutoUnmount(afterEach)

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().unlock({
    id: 'u1',
    name: 'Orata Kashi',
    email: 'orata@uangku.com',
    avatar: null,
    isPinEnabled: true,
    family: null,
  })
  requestCode.mockReset()
  requestCode.mockResolvedValue({ email: 'orata@uangku.com', uuid: 'code-1' })
  disable.mockReset()
  disable.mockResolvedValue()
})

const mountSheet = () => mount(TurnOffPinSheet, { attachTo: document.body })

async function type(wrapper: VueWrapper, digits: string) {
  await wrapper.get('input').setValue(digits)
}
async function submit(wrapper: VueWrapper) {
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}
const button = (wrapper: VueWrapper, text: string) =>
  wrapper.findAll('button').find((candidate) => candidate.text() === text)!
const primary = (wrapper: VueWrapper) => wrapper.get('button[type="submit"]')

async function toCode(wrapper: VueWrapper) {
  await type(wrapper, '123456')
  await submit(wrapper)
}

describe('TurnOffPinSheet', () => {
  it('asks for the current PIN, masked, before it sends a code', async () => {
    const wrapper = mountSheet()
    expect(wrapper.text()).toContain('Step 1 of 2')
    expect(document.activeElement).toBe(wrapper.get('input').element)

    await type(wrapper, '12345')
    expect(primary(wrapper).attributes('disabled')).toBeDefined()
    await submit(wrapper)
    expect(requestCode).not.toHaveBeenCalled()

    await type(wrapper, '123456')
    expect(wrapper.text()).not.toContain('123456')
  })

  it('turns the PIN off with the current PIN and the emailed code', async () => {
    const wrapper = mountSheet()
    await toCode(wrapper)
    expect(wrapper.text()).toContain("We've sent a 6-digit code to orata@uangku.com")

    await type(wrapper, '654321')
    await submit(wrapper)

    expect(disable).toHaveBeenCalledExactlyOnceWith({
      pin: '123456',
      code: '654321',
      uuid: 'code-1',
    })
    expect(wrapper.emitted('done')).toHaveLength(1)
  })

  it('asks again for a wrong PIN only, and keeps the code', async () => {
    disable.mockRejectedValueOnce(new AuthFailure({ kind: 'wrongPin', attemptsLeft: 4 }))
    const wrapper = mountSheet()
    await toCode(wrapper)
    await type(wrapper, '654321')
    await submit(wrapper)

    expect(wrapper.text()).toContain('Step 1 of 2')
    expect(wrapper.get('[role="alert"]').text()).toBe(
      "That PIN isn't right. You have 4 tries left.",
    )
    expect(wrapper.get('input').element.value).toBe('')

    await type(wrapper, '246810')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    await submit(wrapper)
    await submit(wrapper)

    expect(requestCode).toHaveBeenCalledOnce()
    expect(disable).toHaveBeenLastCalledWith({ pin: '246810', code: '654321', uuid: 'code-1' })
  })

  it('says what to do once the PIN is blocked', async () => {
    disable.mockRejectedValueOnce(new AuthFailure({ kind: 'pinBlocked' }))
    const wrapper = mountSheet()
    await toCode(wrapper)
    await type(wrapper, '654321')
    await submit(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toContain('Log out and sign in with your password')
  })

  it('says that the code is wrong and takes another try', async () => {
    disable.mockRejectedValueOnce(new AuthFailure({ kind: 'wrongCode' }))
    const wrapper = mountSheet()
    await toCode(wrapper)

    await type(wrapper, '000000')
    await submit(wrapper)

    expect(wrapper.text()).toContain('Step 2 of 2')
    expect(wrapper.get('[role="alert"]').text()).toContain("That code isn't right.")
    expect(wrapper.emitted('done')).toBeUndefined()
  })

  it('cannot be left while the PIN is being turned off', async () => {
    let finish!: () => void
    disable.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    const wrapper = mountSheet()
    await toCode(wrapper)
    await type(wrapper, '654321')
    await submit(wrapper)

    await wrapper.get('[data-testid="scrim"]').trigger('click')
    await wrapper.get('[role="dialog"]').trigger('keydown', { key: 'Escape' })

    expect(wrapper.emitted('close')).toBeUndefined()
    expect(button(wrapper, 'Back').attributes('disabled')).toBeDefined()
    expect(primary(wrapper).text()).toBe('Turning off…')
    finish()
    await flushPromises()
    expect(wrapper.emitted('done')).toHaveLength(1)
  })
})
