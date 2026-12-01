import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { CodeTicket } from '../../../domain/RegistrationRepository'
import { AuthFailure } from '../../../domain/model/AuthError'
import { useRegistrationStore } from '../../stores/registration'
import VerifyEmailPage from '../VerifyEmailPage.vue'

const replace = vi.fn<(to: unknown) => Promise<void>>(async () => {})

vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => ({ replace }),
  onBeforeRouteLeave: () => {},
}))

const useCases = vi.hoisted(() => ({
  sendCode: vi.fn<(email: string) => Promise<CodeTicket>>(),
  createAccount: vi.fn<(account: unknown) => Promise<unknown>>(),
  discard: vi.fn<() => void>(),
}))
vi.mock('@/features/auth/di', () => ({ registrationUseCases: useCases }))

enableAutoUnmount(afterEach)

beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  const registration = useRegistrationStore()
  registration.start({ name: 'Budi', email: 'budi@uangku.id', password: 'a-password' })
  registration.keysReady('KEY')
  useCases.sendCode.mockImplementation(async () => ({ uuid: 'uuid-1', sentAt: Date.now() }))
  useCases.createAccount.mockResolvedValue({})
})

afterEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
})

async function open() {
  const wrapper = mount(VerifyEmailPage, { global: { stubs: { RouterLink: RouterLinkStub } } })
  await flushPromises()
  return wrapper
}

type Page = Awaited<ReturnType<typeof open>>

async function submit(wrapper: Page, code = '123456') {
  await wrapper.get('input').setValue(code)
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

const resend = (wrapper: Page) =>
  wrapper.findAll('button').find((button) => button.text().startsWith('Resend code'))!

describe('VerifyEmailPage', () => {
  it('sends a code on arrival and counts down before another', async () => {
    const wrapper = await open()

    expect(useCases.sendCode).toHaveBeenCalledExactlyOnceWith('budi@uangku.id')
    expect(resend(wrapper).text()).toBe('Resend code (60s)')
    expect(resend(wrapper).attributes('disabled')).toBeDefined()

    await vi.advanceTimersByTimeAsync(60_000)
    expect(resend(wrapper).text()).toBe('Resend code')
    await resend(wrapper).trigger('click')
    await flushPromises()

    expect(useCases.sendCode).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('New code sent. Check your inbox.')
  })

  it('does not send again while the last code is still good', async () => {
    useRegistrationStore().codeSent({ uuid: 'uuid-0', sentAt: Date.now() })

    await open()

    expect(useCases.sendCode).not.toHaveBeenCalled()
  })

  it('needs all six digits', async () => {
    const wrapper = await open()

    await submit(wrapper, '123')

    expect(wrapper.get('[role="alert"]').text()).toBe('Enter all 6 digits of the code')
    expect(useCases.createAccount).not.toHaveBeenCalled()
  })

  it('creates the account and shows the Emergency Kit', async () => {
    const wrapper = await open()

    await submit(wrapper)

    expect(useCases.createAccount).toHaveBeenCalledExactlyOnceWith({
      name: 'Budi',
      email: 'budi@uangku.id',
      code: '123456',
      uuid: 'uuid-1',
    })
    expect(useRegistrationStore().stage).toBe('kit')
    expect(replace).toHaveBeenCalledExactlyOnceWith({ name: 'emergency-kit' })
  })

  it('shows a wrong code on the field', async () => {
    useCases.createAccount.mockRejectedValueOnce(new AuthFailure({ kind: 'wrongCode' }))
    const wrapper = await open()

    await submit(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toContain("That code isn't right")
    expect(replace).not.toHaveBeenCalled()
  })

  it('offers a new code at once when this one can no longer be used', async () => {
    useCases.createAccount.mockRejectedValueOnce(new AuthFailure({ kind: 'codeExpired' }))
    const wrapper = await open()

    await submit(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toContain('Request a new one')
    expect(resend(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('goes back to the first step when the email has an account', async () => {
    useCases.createAccount.mockRejectedValueOnce(new AuthFailure({ kind: 'emailTaken' }))
    const wrapper = await open()

    await submit(wrapper)

    expect(useRegistrationStore().takenEmail).toBe('budi@uangku.id')
    expect(replace).toHaveBeenCalledExactlyOnceWith({ name: 'register' })
  })
})
