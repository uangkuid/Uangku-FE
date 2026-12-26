import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { OFFLINE_PREVIEW_KEY } from '@/core/platform/offlineMode'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '../../../domain/model/AuthError'
import LoginPage from '../LoginPage.vue'

const KEY = 'UANGKU-ABC123-DEF456-GH789-JK012-MN345'

const replace = vi.fn<(to: unknown) => Promise<void>>(async () => {})
const route = { query: {} as Record<string, string> }

vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRouter: () => ({ replace }),
  useRoute: () => route,
}))

const useCases = vi.hoisted(() => ({
  restoreSession: vi.fn<() => Promise<null>>(),
  signIn: vi.fn<(input: unknown) => Promise<unknown>>(async () => ({})),
  signOut: vi.fn<() => Promise<void>>(async () => {}),
  hasRememberedSecretKey: vi.fn<(email: string) => boolean>(() => false),
  isTrustedDevice: vi.fn<(email: string) => boolean>(() => false),
}))
vi.mock('@/features/auth/di', () => ({ authUseCases: useCases }))

beforeEach(() => {
  setActivePinia(createPinia())
})

afterEach(() => {
  vi.clearAllMocks()
  useCases.hasRememberedSecretKey.mockReturnValue(false)
  useCases.isTrustedDevice.mockReturnValue(false)
  localStorage.clear()
  route.query = {}
})

function mountLogin() {
  return mount(LoginPage, { global: { stubs: { RouterLink: RouterLinkStub } } })
}

async function goToUnlockStep() {
  const wrapper = mountLogin()
  await wrapper.get('#email').setValue('  orata@email.com ')
  await wrapper.get('form').trigger('submit')
  return wrapper
}

async function signIn(wrapper: ReturnType<typeof mountLogin>, key = KEY) {
  await wrapper.get('#password').setValue('example-password')
  if (key) await wrapper.get('#secret-key').setValue(key)
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

describe('LoginPage', () => {
  it('requires a well-formed email before step 2', async () => {
    const wrapper = mountLogin()

    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('[role="alert"]').text()).toBe('Email is required')

    await wrapper.get('#email').setValue('orata@email')
    expect(wrapper.get('[role="alert"]').text()).toContain('Email is invalid')
    expect(wrapper.find('#password').exists()).toBe(false)
  })

  it('shows the locked, trimmed email on step 2', async () => {
    const wrapper = await goToUnlockStep()

    const locked = wrapper.get<HTMLInputElement>('#locked-email')
    expect(locked.element.value).toBe('orata@email.com')
    expect(locked.attributes('readonly')).toBeDefined()
  })

  it('requires a password and a well-formed secret key', async () => {
    const wrapper = await goToUnlockStep()

    await wrapper.get('form').trigger('submit')
    expect(wrapper.findAll('[role="alert"]').map((alert) => alert.text())).toEqual([
      'Password is required',
      'Secret key is required',
    ])

    await wrapper.get('#secret-key').setValue('UANGKU-7KQ2-M9XD')
    expect(wrapper.text()).toContain('Secret key is invalid')
    expect(useCases.signIn).not.toHaveBeenCalled()
  })

  it('uppercases the secret key as it is typed', async () => {
    const wrapper = await goToUnlockStep()

    await wrapper.get('#secret-key').setValue(KEY.toLowerCase())

    expect(wrapper.get<HTMLInputElement>('#secret-key').element.value).toBe(KEY)
  })

  it('signs in and opens home', async () => {
    const wrapper = await goToUnlockStep()
    await wrapper.get('input[type="checkbox"]').setValue(true)

    await signIn(wrapper)

    expect(useCases.signIn).toHaveBeenCalledWith({
      email: 'orata@email.com',
      password: 'example-password',
      secretKey: KEY,
      remember: true,
    })
    expect(replace).toHaveBeenCalledExactlyOnceWith({ name: 'home' })
  })

  it('returns to the page that asked for sign-in, but never outside the app', async () => {
    route.query = { redirect: '/wallets?tab=member' }
    await signIn(await goToUnlockStep())
    expect(replace).toHaveBeenLastCalledWith('/wallets?tab=member')

    route.query = { redirect: '//evil.example' }
    await signIn(await goToUnlockStep())
    expect(replace).toHaveBeenLastCalledWith({ name: 'home' })
  })

  it('explains a failed sign-in and stays', async () => {
    useCases.signIn.mockRejectedValueOnce(new AuthFailure({ kind: 'invalidCredentials' }))
    const wrapper = await goToUnlockStep()

    await signIn(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toBe('Email, password or Secret Key is incorrect.')
    expect(replace).not.toHaveBeenCalled()
  })

  it('only asks for the password when the secret key is saved on this device', async () => {
    useCases.hasRememberedSecretKey.mockReturnValue(true)
    const wrapper = await goToUnlockStep()

    expect(wrapper.find('#secret-key').exists()).toBe(false)
    expect(wrapper.text()).toContain('Secret Key saved on this device')
    await signIn(wrapper, '')

    expect(useCases.signIn).toHaveBeenCalledWith(
      expect.objectContaining({ secretKey: null, remember: false }),
    )
  })

  it('asks for the key again when the saved one can no longer be read', async () => {
    useCases.hasRememberedSecretKey.mockReturnValue(true)
    useCases.signIn.mockRejectedValueOnce(new AuthFailure({ kind: 'savedSecretKeyLost' }))
    const wrapper = await goToUnlockStep()

    await signIn(wrapper, '')

    expect(wrapper.find('#secret-key').exists()).toBe(true)
    expect(wrapper.findAll('[role="alert"]').map((alert) => alert.text())).toEqual([
      "The Secret Key saved on this device can't be read anymore. Enter it again.",
    ])
  })

  it('lets the user type another key instead of the saved one', async () => {
    useCases.hasRememberedSecretKey.mockReturnValue(true)
    const wrapper = await goToUnlockStep()

    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Use another')!
      .trigger('click')

    expect(wrapper.find('#secret-key').exists()).toBe(true)
  })

  it('opens on the unlock step for a locked session, and signs out to change account', async () => {
    useSessionStore().lock({
      id: 'u1',
      name: 'Budi',
      email: 'budi@uangku.id',
      avatar: null,
      isPinEnabled: false,
      family: null,
    })
    const wrapper = mountLogin()

    expect(wrapper.get<HTMLInputElement>('#locked-email').element.value).toBe('budi@uangku.id')
    expect(wrapper.find('[aria-label="Back to email"]').exists()).toBe(false)

    await wrapper.get('[aria-label="Not you? Sign out"]').trigger('click')
    await flushPromises()

    expect(useCases.signOut).toHaveBeenCalled()
    expect(wrapper.get<HTMLInputElement>('#email').element.value).toBe('')
  })

  it('asks to trust the device in offline mode, also when its key was saved before', async () => {
    localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
    useCases.hasRememberedSecretKey.mockReturnValue(true)
    const wrapper = await goToUnlockStep()

    expect(wrapper.get('label:has(input[type="checkbox"])').text()).toBe('Trust this device')
    await wrapper.get('input[type="checkbox"]').setValue(true)
    await signIn(wrapper, '')

    expect(useCases.signIn).toHaveBeenCalledWith(
      expect.objectContaining({ secretKey: null, remember: true }),
    )
  })

  it('does not opt in by default when signing in with a previously saved key', async () => {
    localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
    useCases.hasRememberedSecretKey.mockReturnValue(true)
    const wrapper = await goToUnlockStep()

    expect(wrapper.get<HTMLInputElement>('input[type="checkbox"]').element.checked).toBe(false)
    await signIn(wrapper, '')

    expect(useCases.signIn).toHaveBeenCalledWith(
      expect.objectContaining({ secretKey: null, remember: false }),
    )
  })

  it('does not ask again on a trusted device, and keeps the tick for another key', async () => {
    localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
    useCases.hasRememberedSecretKey.mockReturnValue(true)
    useCases.isTrustedDevice.mockReturnValue(true)
    const wrapper = await goToUnlockStep()
    expect(wrapper.find('input[type="checkbox"]').exists()).toBe(false)

    const another = wrapper.findAll('button').find((button) => button.text() === 'Use another')!
    await another.trigger('click')

    expect(wrapper.get<HTMLInputElement>('input[type="checkbox"]').element.checked).toBe(true)
  })

  it('says when it unlocks without a connection', () => {
    useSessionStore().lock({
      id: 'u1',
      name: 'Budi',
      email: 'budi@uangku.id',
      avatar: null,
      isPinEnabled: false,
      family: null,
    })

    expect(mountLogin().text()).toContain('unlock Orata on this device without a connection')
  })

  it('shows why the last session ended', () => {
    useSessionStore().clear('Akun Anda telah dinonaktifkan.')

    expect(mountLogin().text()).toContain('Akun Anda telah dinonaktifkan.')
  })

  it('toggles password visibility', async () => {
    const wrapper = await goToUnlockStep()

    expect(wrapper.get('#password').attributes('type')).toBe('password')
    await wrapper.get('[aria-label="Show password"]').trigger('click')
    expect(wrapper.get('#password').attributes('type')).toBe('text')
  })

  it('clears the credentials when going back to the email step', async () => {
    const wrapper = await goToUnlockStep()
    await wrapper.get('#password').setValue('example-password')
    await wrapper.get('#secret-key').setValue('example-key')

    await wrapper.get('[aria-label="Change email"]').trigger('click')
    await wrapper.get('form').trigger('submit')

    expect(wrapper.get<HTMLInputElement>('#password').element.value).toBe('')
    expect(wrapper.get<HTMLInputElement>('#secret-key').element.value).toBe('')
  })
})
