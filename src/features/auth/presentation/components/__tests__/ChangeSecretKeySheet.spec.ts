import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '@/features/auth/domain/model/AuthError'
import type { SecretKeyChange } from '@/features/auth/domain/model/Password'
import type { PinCode } from '@/features/auth/domain/model/Pin'
import ChangeSecretKeySheet from '../ChangeSecretKeySheet.vue'

const NEW_KEY = 'ORATA-NEW123-DEF456-GH789-JK012-MN345'

const { secretKey, check, requestCode, createSecretKey, changeSecretKey } = vi.hoisted(() => ({
  secretKey: vi.fn<() => string | null>(),
  check: vi.fn<(password: string, secretKey: string | null) => Promise<string | null>>(),
  requestCode: vi.fn<() => Promise<PinCode>>(),
  createSecretKey: vi.fn<() => Promise<string>>(),
  changeSecretKey: vi.fn<(change: SecretKeyChange) => Promise<void>>(),
}))
vi.mock('@/features/auth/di', () => ({
  authUseCases: { secretKey },
  passwordUseCases: { check, requestCode, createSecretKey, changeSecretKey },
}))
const { writeKit, downloadFile } = vi.hoisted(() => ({
  writeKit: vi.fn<(kit: unknown) => Blob>(() => new Blob(['pdf'])),
  downloadFile: vi.fn<(blob: Blob, name: string) => void>(),
}))
vi.mock('@/features/auth/presentation/emergencyKitPdf', () => ({
  EMERGENCY_KIT_FILE: 'Orata-Emergency-Kit.pdf',
  loadEmergencyKitWriter: async () => writeKit,
}))
vi.mock('@/core/platform/files', () => ({ downloadFile }))
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => ({ resolve: () => ({ href: '/login' }) }),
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
  createSecretKey.mockReset().mockResolvedValue(NEW_KEY)
  changeSecretKey.mockReset().mockResolvedValue()
  writeKit.mockClear()
  downloadFile.mockClear()
})

const mountSheet = () => mount(ChangeSecretKeySheet, { attachTo: document.body })

async function submit(wrapper: VueWrapper) {
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}
const primary = (wrapper: VueWrapper) => wrapper.get('button[type="submit"]')
const button = (wrapper: VueWrapper, text: string) =>
  wrapper.findAll('button').find((candidate) => candidate.text() === text)!
const keyField = (wrapper: VueWrapper) => wrapper.get('textarea')
const codeField = (wrapper: VueWrapper) => wrapper.get('input[inputmode="numeric"]')

async function toNewKey(wrapper: VueWrapper) {
  await wrapper.get('#current-password').setValue('the password')
  await submit(wrapper)
}
async function toCode(wrapper: VueWrapper) {
  await toNewKey(wrapper)
  await wrapper.get('input[type="checkbox"]').setValue(true)
  await submit(wrapper)
}
async function changeWith(wrapper: VueWrapper, code = '654321') {
  await codeField(wrapper).setValue(code)
  await submit(wrapper)
}

describe('ChangeSecretKeySheet', () => {
  it('checks the password, then shows a new key, masked', async () => {
    const wrapper = mountSheet()
    expect(wrapper.text()).toContain('Step 1 of 3')
    expect(primary(wrapper).attributes('disabled')).toBeDefined()
    expect(createSecretKey).not.toHaveBeenCalled()

    await toNewKey(wrapper)

    expect(check).toHaveBeenCalledExactlyOnceWith('the password', null)
    expect(wrapper.text()).toContain('Step 2 of 3')
    expect((keyField(wrapper).element as HTMLTextAreaElement).value).toBe(
      'ORATA-••••••-••••••-•••••-•••••-•••••',
    )
    expect(document.activeElement).toBe(keyField(wrapper).element)
    await wrapper.get('[aria-label="Show new Secret Key"]').trigger('click')
    expect((keyField(wrapper).element as HTMLTextAreaElement).value).toBe(NEW_KEY)
  })

  it('stays on the password when it is wrong', async () => {
    check.mockRejectedValueOnce(new AuthFailure({ kind: 'wrongPassword' }))
    const wrapper = mountSheet()

    await toNewKey(wrapper)

    expect(wrapper.text()).toContain('Step 1 of 3')
    expect(wrapper.get('[role="alert"]').text()).toBe('Current password is incorrect.')
    expect(createSecretKey).not.toHaveBeenCalled()
  })

  it('asks for the current Secret Key too when the tab was unlocked with a passkey', async () => {
    secretKey.mockReturnValue(null)
    const wrapper = mountSheet()
    await wrapper.get('#current-password').setValue('the password')
    expect(primary(wrapper).attributes('disabled')).toBeDefined()

    await wrapper.get('input[placeholder="Enter your Secret Key"]').setValue('ORATA-TYPED')
    await submit(wrapper)

    expect(check).toHaveBeenCalledWith('the password', 'ORATA-TYPED')
  })

  it('goes on only once the user says the new key is saved', async () => {
    const wrapper = mountSheet()
    await toNewKey(wrapper)
    expect(primary(wrapper).attributes('disabled')).toBeDefined()

    await submit(wrapper)
    expect(requestCode).not.toHaveBeenCalled()

    await wrapper.get('input[type="checkbox"]').setValue(true)
    await submit(wrapper)
    expect(wrapper.text()).toContain('Step 3 of 3')
  })

  it('downloads an Emergency Kit with the new key', async () => {
    const wrapper = mountSheet()
    await toNewKey(wrapper)

    await button(wrapper, 'Download Emergency Kit').trigger('click')
    await flushPromises()

    expect(writeKit).toHaveBeenCalledWith(expect.objectContaining({ secretKey: NEW_KEY }))
    expect(downloadFile).toHaveBeenCalledOnce()
  })

  it('keeps the same new key when the password is checked again', async () => {
    const wrapper = mountSheet()
    await toNewKey(wrapper)
    await button(wrapper, 'Back').trigger('click')

    await submit(wrapper)

    expect(wrapper.text()).toContain('Step 2 of 3')
    expect(createSecretKey).toHaveBeenCalledOnce()
  })

  it('changes to the new key with the checked password and the emailed code', async () => {
    const wrapper = mountSheet()
    await toCode(wrapper)
    expect(wrapper.text()).toContain('Changing your Secret Key signs you out on every device')
    await codeField(wrapper).setValue('654321')
    expect(primary(wrapper).text()).toBe('Change Secret Key')

    await submit(wrapper)

    expect(changeSecretKey).toHaveBeenCalledExactlyOnceWith({
      currentProof: 'proof',
      password: 'the password',
      secretKey: null,
      newSecretKey: NEW_KEY,
      code: '654321',
      uuid: 'code-1',
    })
  })

  it('says to keep both keys when the change could not be confirmed', async () => {
    changeSecretKey.mockRejectedValueOnce(new AuthFailure({ kind: 'changeUnconfirmed' }))
    const wrapper = mountSheet()
    await toCode(wrapper)

    await changeWith(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toContain('Keep both Secret Keys for now.')
    expect(primary(wrapper).attributes('disabled')).toBeUndefined()
    expect(useSessionStore().notice).toBeNull()
  })

  it('says it on the login screen when the session ended before the answer', async () => {
    const session = useSessionStore()
    let fail!: (error: AuthFailure) => void
    changeSecretKey.mockReturnValueOnce(new Promise<void>((_, reject) => (fail = reject)))
    const wrapper = mountSheet()
    await toCode(wrapper)
    await changeWith(wrapper)

    // The server ended the session, which closes the sheet.
    session.clear(null, true)
    wrapper.unmount()
    fail(new AuthFailure({ kind: 'changeUnconfirmed' }))
    await flushPromises()

    expect(session.notice).toContain('Keep both Secret Keys for now.')
  })

  it('cannot be left while the key is being changed', async () => {
    let finish!: () => void
    changeSecretKey.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)))
    const wrapper = mountSheet()
    await toCode(wrapper)
    await changeWith(wrapper)

    await wrapper.get('[data-testid="scrim"]').trigger('click')

    expect(wrapper.emitted('close')).toBeUndefined()
    expect(primary(wrapper).text()).toBe('Changing key…')
    finish()
    await flushPromises()
  })
})
