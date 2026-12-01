import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { AuthFailure } from '../../../domain/model/AuthError'
import { registrationSecrets } from '../../registrationSecrets'
import { useRegistrationStore } from '../../stores/registration'
import RegisterPage from '../RegisterPage.vue'

const push = vi.fn<(to: unknown) => Promise<void>>(async () => {})

vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => ({ push }),
}))

const useCases = vi.hoisted(() => ({
  reserveEmail: vi.fn<(email: string) => Promise<null>>(async () => null),
  discard: vi.fn<() => void>(),
}))
vi.mock('@/features/auth/di', () => ({ registrationUseCases: useCases }))

beforeEach(() => {
  setActivePinia(createPinia())
  registrationSecrets.clear()
})

afterEach(() => {
  vi.clearAllMocks()
})

function mountRegister() {
  return mount(RegisterPage, { global: { stubs: { RouterLink: RouterLinkStub } } })
}

async function submit(wrapper: ReturnType<typeof mountRegister>) {
  await wrapper.get('#name').setValue(' Budi ')
  await wrapper.get('#email').setValue(' Budi@Uangku.ID ')
  await wrapper.get('#password').setValue('a-password')
  await wrapper.get('#password-confirmation').setValue('a-password')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

const alerts = (wrapper: ReturnType<typeof mountRegister>) =>
  wrapper.findAll('[role="alert"]').map((alert) => alert.text())

describe('RegisterPage', () => {
  it('asks for every field before any request', async () => {
    const wrapper = mountRegister()

    await wrapper.get('form').trigger('submit')

    expect(alerts(wrapper)).toEqual([
      'Name is required',
      'Email is required',
      'Password is required',
      'Please confirm your password',
    ])
    expect(useCases.reserveEmail).not.toHaveBeenCalled()
  })

  it('reserves the email and moves on to the Secret Key', async () => {
    await submit(mountRegister())

    expect(useCases.reserveEmail).toHaveBeenCalledExactlyOnceWith('budi@uangku.id')
    expect(useRegistrationStore()).toMatchObject({
      name: 'Budi',
      email: 'budi@uangku.id',
      stage: 'key',
    })
    expect(registrationSecrets.password).toBe('a-password')
    expect(push).toHaveBeenCalledExactlyOnceWith({ name: 'secret-key' })
  })

  it('does not reserve the same email twice', async () => {
    await submit(mountRegister())
    await submit(mountRegister())

    expect(useCases.reserveEmail).toHaveBeenCalledOnce()
    expect(push).toHaveBeenCalledTimes(2)
  })

  it('shows a taken email on its field until it is changed', async () => {
    useCases.reserveEmail.mockRejectedValueOnce(new AuthFailure({ kind: 'emailTaken' }))
    const wrapper = mountRegister()

    await submit(wrapper)

    expect(alerts(wrapper)).toEqual(['This email already has an account. Sign in instead.'])
    expect(push).not.toHaveBeenCalled()
    await wrapper.get('#email').setValue('other@uangku.id')
    expect(alerts(wrapper)).toEqual([])
  })

  it('explains a failed request and stays', async () => {
    useCases.reserveEmail.mockRejectedValueOnce(new AuthFailure({ kind: 'unreachable' }))
    const wrapper = mountRegister()

    await submit(wrapper)

    expect(alerts(wrapper)).toEqual([
      "We couldn't reach Uangku. Check your connection and try again.",
    ])
    expect(push).not.toHaveBeenCalled()
  })
})
