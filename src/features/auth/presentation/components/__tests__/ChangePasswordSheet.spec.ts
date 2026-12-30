import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '@/features/auth/domain/model/AuthError'
import type { PasswordChange } from '@/features/auth/domain/model/Password'
import type { PinCode } from '@/features/auth/domain/model/Pin'
import ChangePasswordSheet from '../ChangePasswordSheet.vue'

const { secretKey, check, requestCode, change } = vi.hoisted(() => ({
  secretKey: vi.fn<() => string | null>(),
  check: vi.fn<(password: string, secretKey: string | null) => Promise<string | null>>(),
  requestCode: vi.fn<() => Promise<PinCode>>(),
  change: vi.fn<(change: PasswordChange) => Promise<void>>(),
}))
vi.mock('@/features/auth/di', () => ({
  authUseCases: { secretKey },
  passwordUseCases: { check, requestCode, change },
}))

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
  secretKey.mockReset().mockReturnValue('ORATA-KEY')
  check.mockReset().mockResolvedValue('proof')
  requestCode.mockReset().mockResolvedValue({ email: 'orata@uangku.com', uuid: 'code-1' })
  change.mockReset().mockResolvedValue()
})

const mountSheet = () => mount(ChangePasswordSheet, { attachTo: document.body })

async function type(wrapper: VueWrapper, id: string, value: string) {
  await wrapper.get(`#${id}`).setValue(value)
}
async function submit(wrapper: VueWrapper) {
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}
const primary = (wrapper: VueWrapper) => wrapper.get('button[type="submit"]')
const button = (wrapper: VueWrapper, text: string) =>
  wrapper.findAll('button').find((candidate) => candidate.text() === text)!

async function toNewPassword(wrapper: VueWrapper) {
  await type(wrapper, 'current-password', 'old password')
  await submit(wrapper)
}
async function toCode(wrapper: VueWrapper) {
  await toNewPassword(wrapper)
  await type(wrapper, 'new-password', 'a new password')
  await type(wrapper, 'confirm-password', 'a new password')
  await submit(wrapper)
}
const codeField = (wrapper: VueWrapper) => wrapper.get('input[inputmode="numeric"]')

describe('ChangePasswordSheet', () => {
  it('checks the current password before asking for a new one', async () => {
    const wrapper = mountSheet()
    expect(wrapper.text()).toContain('Step 1 of 3')
    expect(document.activeElement).toBe(wrapper.get('#current-password').element)
    expect(primary(wrapper).attributes('disabled')).toBeDefined()

    await toNewPassword(wrapper)

    expect(check).toHaveBeenCalledExactlyOnceWith('old password', null)
    expect(wrapper.text()).toContain('Step 2 of 3')
    expect(document.activeElement).toBe(wrapper.get('#new-password').element)
  })

  it('says that the current password is incorrect until it is typed again', async () => {
    check.mockRejectedValueOnce(new AuthFailure({ kind: 'wrongPassword' }))
    const wrapper = mountSheet()

    await toNewPassword(wrapper)

    expect(wrapper.text()).toContain('Step 1 of 3')
    expect(wrapper.get('[role="alert"]').text()).toBe('Current password is incorrect.')
    expect(primary(wrapper).attributes('disabled')).toBeDefined()

    await type(wrapper, 'current-password', 'old password')
    await type(wrapper, 'current-password', 'another try')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(primary(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('asks for the Secret Key too when the tab was unlocked with a passkey', async () => {
    secretKey.mockReturnValue(null)
    check.mockRejectedValueOnce(new AuthFailure({ kind: 'invalidSecretKey' }))
    const wrapper = mountSheet()
    const key = wrapper.get('input[placeholder="Enter your Secret Key"]')
    await type(wrapper, 'current-password', 'old password')
    expect(primary(wrapper).attributes('disabled')).toBeDefined()

    await key.setValue('nonsense')
    await submit(wrapper)
    expect(key.attributes('aria-invalid')).toBe('true')

    check.mockRejectedValueOnce(new AuthFailure({ kind: 'wrongPassword' }))
    await key.setValue('ORATA-TYPED')
    await submit(wrapper)
    expect(check).toHaveBeenLastCalledWith('old password', 'ORATA-TYPED')
    expect(wrapper.text()).toContain('Current password or Secret Key is incorrect.')
  })

  it('does not go on with a Secret Key edited while another one was checked', async () => {
    secretKey.mockReturnValue(null)
    let answer!: (proof: string) => void
    check.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const wrapper = mountSheet()
    const key = wrapper.get('input[placeholder="Enter your Secret Key"]')
    await key.setValue('ORATA-CHECKED')
    await toNewPassword(wrapper)
    await key.setValue('ORATA-EDITED')
    answer('proof')
    await flushPromises()
    expect(wrapper.text()).toContain('Step 1 of 3')

    await submit(wrapper)
    expect(check).toHaveBeenLastCalledWith('old password', 'ORATA-EDITED')
    expect(wrapper.text()).toContain('Step 2 of 3')
  })

  it('takes a new password of 8 characters or more, typed the same twice', async () => {
    const wrapper = mountSheet()
    await toNewPassword(wrapper)

    await type(wrapper, 'new-password', 'short')
    await type(wrapper, 'confirm-password', 'short')
    expect(primary(wrapper).attributes('disabled')).toBeDefined()

    await type(wrapper, 'new-password', 'a new password')
    await type(wrapper, 'confirm-password', 'a new')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    await type(wrapper, 'confirm-password', 'a nex')
    expect(wrapper.get('[role="alert"]').text()).toBe("Passwords don't match.")
    expect(primary(wrapper).attributes('disabled')).toBeDefined()

    await type(wrapper, 'confirm-password', 'a new password')
    expect(primary(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('does not go on with passwords edited while the code was sent', async () => {
    let send!: (code: PinCode) => void
    requestCode.mockReturnValueOnce(new Promise<PinCode>((resolve) => (send = resolve)))
    const wrapper = mountSheet()
    await toCode(wrapper)

    await type(wrapper, 'new-password', 'another password')
    send({ email: 'orata@uangku.com', uuid: 'code-1' })
    await flushPromises()

    expect(wrapper.text()).toContain('Step 2 of 3')
    await type(wrapper, 'confirm-password', 'another password')
    await submit(wrapper)
    expect(wrapper.text()).toContain('Step 3 of 3')
    expect(requestCode).toHaveBeenCalledOnce()
  })

  it('emails the code and changes the password with it', async () => {
    const wrapper = mountSheet()
    await toCode(wrapper)
    expect(requestCode).toHaveBeenCalledOnce()
    expect(wrapper.text()).toContain("We've sent a 6-digit code to orata@uangku.com")
    expect(wrapper.text()).toContain('signs you out on every device')

    await codeField(wrapper).setValue('654321')
    expect(primary(wrapper).text()).toBe('Change password')
    await submit(wrapper)

    expect(change).toHaveBeenCalledExactlyOnceWith({
      currentProof: 'proof',
      newPassword: 'a new password',
      secretKey: null,
      code: '654321',
      uuid: 'code-1',
    })
  })

  it('says that the code is wrong and takes another try', async () => {
    change.mockRejectedValueOnce(new AuthFailure({ kind: 'wrongCode' }))
    const wrapper = mountSheet()
    await toCode(wrapper)

    await codeField(wrapper).setValue('000000')
    await submit(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toContain("That code isn't right.")
  })

  it('cannot be left while the password is being changed', async () => {
    let finish!: () => void
    change.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)))
    const wrapper = mountSheet()
    await toCode(wrapper)
    await codeField(wrapper).setValue('654321')
    await submit(wrapper)

    await wrapper.get('[data-testid="scrim"]').trigger('click')

    expect(wrapper.emitted('close')).toBeUndefined()
    expect(button(wrapper, 'Back').attributes('disabled')).toBeDefined()
    expect(primary(wrapper).text()).toBe('Changing password…')
    finish()
    await flushPromises()
  })

  it('stays on the new password when no code could be sent', async () => {
    requestCode.mockRejectedValueOnce(new AuthFailure({ kind: 'unreachable' }))
    const wrapper = mountSheet()

    await toCode(wrapper)

    expect(wrapper.text()).toContain('Step 2 of 3')
    expect(wrapper.get('[role="alert"]').text()).toContain("couldn't reach Orata")
  })
})
