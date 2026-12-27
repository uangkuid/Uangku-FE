import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '@/features/auth/domain/model/AuthError'
import type { NewPin, PinCode, PinEnableResult } from '@/features/auth/domain/model/Pin'
import SetPinSheet from '../SetPinSheet.vue'

const { requestCode, enable } = vi.hoisted(() => ({
  requestCode: vi.fn<() => Promise<PinCode>>(),
  enable: vi.fn<(pin: NewPin) => Promise<PinEnableResult>>(),
}))
vi.mock('@/features/auth/di', () => ({ pinUseCases: { requestCode, enable } }))

enableAutoUnmount(afterEach)

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().unlock({
    id: 'u1',
    name: 'Orata Kashi',
    email: 'orata@uangku.com',
    avatar: null,
    isPinEnabled: false,
    family: null,
  })
  requestCode.mockReset()
  requestCode.mockResolvedValue({ email: 'orata@uangku.com', uuid: 'code-1' })
  enable.mockReset()
  enable.mockResolvedValue('enabled')
})

afterEach(() => {
  vi.useRealTimers()
})

const mountSheet = () => mount(SetPinSheet, { attachTo: document.body })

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

/** Goes through both PIN steps to the emailed code. */
async function toCode(wrapper: VueWrapper) {
  await type(wrapper, '123456')
  await submit(wrapper)
  await type(wrapper, '123456')
  await submit(wrapper)
}

describe('SetPinSheet', () => {
  it('asks for the PIN, masked, before it can continue', async () => {
    const wrapper = mountSheet()
    expect(wrapper.text()).toContain('Step 1 of 3')
    expect(document.activeElement).toBe(wrapper.get('input').element)

    await type(wrapper, '12345')
    expect(primary(wrapper).attributes('disabled')).toBeDefined()

    await type(wrapper, '123456')
    expect(primary(wrapper).attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).toContain('••••••')
    expect(wrapper.text()).not.toContain('123456')
  })

  it('stops at a confirmation that differs, without sending a code', async () => {
    const wrapper = mountSheet()
    await type(wrapper, '123456')
    await submit(wrapper)

    await type(wrapper, '654321')

    expect(wrapper.get('[role="alert"]').text()).toBe("The two PINs don't match. Enter it again.")
    expect(primary(wrapper).attributes('disabled')).toBeDefined()
    await submit(wrapper)
    expect(requestCode).not.toHaveBeenCalled()
  })

  it('emails the code after the confirmation and turns the PIN on with it', async () => {
    const wrapper = mountSheet()
    await toCode(wrapper)
    expect(requestCode).toHaveBeenCalledOnce()
    expect(wrapper.text()).toContain("We've sent a 6-digit code to orata@uangku.com")

    await type(wrapper, '654321')
    await submit(wrapper)

    expect(enable).toHaveBeenCalledExactlyOnceWith({
      pin: '123456',
      code: '654321',
      uuid: 'code-1',
    })
    expect(wrapper.emitted('done')).toEqual([['enabled']])
  })

  it('stays on the confirmation when the code cannot be sent', async () => {
    requestCode.mockRejectedValueOnce(new AuthFailure({ kind: 'unreachable' }))
    const wrapper = mountSheet()

    await toCode(wrapper)

    expect(wrapper.text()).toContain('Step 2 of 3')
    expect(wrapper.get('[role="alert"]').text()).toContain("couldn't reach Orata")
    await submit(wrapper)
    expect(wrapper.text()).toContain('Step 3 of 3')
  })

  it('says that the code is wrong and takes another try', async () => {
    enable.mockRejectedValueOnce(new AuthFailure({ kind: 'wrongCode' }))
    const wrapper = mountSheet()
    await toCode(wrapper)

    await type(wrapper, '000000')
    await submit(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toContain("That code isn't right.")
    expect(wrapper.emitted('done')).toBeUndefined()
    await type(wrapper, '00000')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('offers only a new code once this one cannot be used', async () => {
    enable.mockRejectedValueOnce(new AuthFailure({ kind: 'codeExpired' }))
    requestCode.mockResolvedValueOnce({ email: 'orata@uangku.com', uuid: 'code-1' })
    requestCode.mockResolvedValueOnce({ email: 'orata@uangku.com', uuid: 'code-2' })
    const wrapper = mountSheet()
    await toCode(wrapper)
    await type(wrapper, '654321')
    await submit(wrapper)
    expect(primary(wrapper).attributes('disabled')).toBeDefined()

    await button(wrapper, 'Resend code').trigger('click')
    await flushPromises()

    expect(wrapper.get('[role="status"]').text()).toBe('A new code is on its way.')
    await type(wrapper, '111111')
    await submit(wrapper)
    expect(enable).toHaveBeenLastCalledWith({ pin: '123456', code: '111111', uuid: 'code-2' })
  })

  it('goes back a step, and sends no second code while the first one works', async () => {
    const wrapper = mountSheet()
    await toCode(wrapper)

    await button(wrapper, 'Back').trigger('click')
    expect(wrapper.text()).toContain('Step 2 of 3')
    await submit(wrapper)

    expect(wrapper.text()).toContain('Step 3 of 3')
    expect(requestCode).toHaveBeenCalledOnce()
  })

  it('sends another code after five minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const wrapper = mountSheet()
    await toCode(wrapper)
    await button(wrapper, 'Back').trigger('click')

    vi.setSystemTime(Date.now() + 5 * 60 * 1000)
    await submit(wrapper)

    expect(requestCode).toHaveBeenCalledTimes(2)
  })

  it('cannot be left while the PIN is being turned on', async () => {
    let finish!: (result: PinEnableResult) => void
    enable.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    const wrapper = mountSheet()
    await toCode(wrapper)
    await type(wrapper, '654321')
    await submit(wrapper)

    await wrapper.get('[data-testid="scrim"]').trigger('click')
    await wrapper.get('[role="dialog"]').trigger('keydown', { key: 'Escape' })

    expect(wrapper.emitted('close')).toBeUndefined()
    expect(button(wrapper, 'Back').attributes('disabled')).toBeDefined()
    expect(primary(wrapper).text()).toBe('Turning on…')
    finish('enabled')
    await flushPromises()
    expect(wrapper.emitted('done')).toEqual([['enabled']])
  })

  it('closes with Cancel on the first step', async () => {
    const wrapper = mountSheet()

    await button(wrapper, 'Cancel').trigger('click')

    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
