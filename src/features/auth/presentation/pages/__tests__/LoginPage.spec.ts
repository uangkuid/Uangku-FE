import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { OFFLINE_PREVIEW_KEY } from '@/core/platform/offlineMode'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '../../../domain/model/AuthError'
import { usePinUnlockOfferStore } from '../../stores/pinUnlockOffer'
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
const pinUseCases = vi.hoisted(() => ({
  canUnlock: vi.fn<() => boolean>(() => false),
  unlock: vi.fn<(pin: string) => Promise<unknown>>(async () => ({})),
  shouldOfferUnlock: vi.fn<() => boolean>(() => false),
}))
vi.mock('@/features/auth/di', () => ({ authUseCases: useCases, pinUseCases }))

beforeEach(() => {
  setActivePinia(createPinia())
})

afterEach(() => {
  vi.clearAllMocks()
  useCases.hasRememberedSecretKey.mockReturnValue(false)
  useCases.isTrustedDevice.mockReturnValue(false)
  pinUseCases.canUnlock.mockReturnValue(false)
  pinUseCases.shouldOfferUnlock.mockReturnValue(false)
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

describe('LoginPage with the PIN', () => {
  function mountLocked() {
    pinUseCases.canUnlock.mockReturnValue(true)
    const session = useSessionStore()
    session.setAccessToken('access')
    session.lock({
      id: 'u1',
      name: 'Budi',
      email: 'budi@uangku.id',
      avatar: null,
      isPinEnabled: true,
      family: null,
    })
    return mountLogin()
  }
  const pinInput = (wrapper: ReturnType<typeof mountLogin>) =>
    wrapper.get<HTMLInputElement>('input[inputmode="numeric"]')
  const button = (wrapper: ReturnType<typeof mountLogin>, text: string) =>
    wrapper.findAll('button').find((candidate) => candidate.text() === text)!
  async function type(wrapper: ReturnType<typeof mountLogin>, digits: string) {
    await pinInput(wrapper).setValue(digits)
    await flushPromises()
  }

  it('unlocks with the last digit and goes back to the page', async () => {
    route.query = { redirect: '/report' }
    const wrapper = mountLocked()
    expect(wrapper.find('#password').exists()).toBe(false)
    // The PIN does go to the server.
    expect(wrapper.text()).not.toContain('never sent')

    await type(wrapper, '24681')
    expect(pinUseCases.unlock).not.toHaveBeenCalled()
    await type(wrapper, '246810')

    expect(pinUseCases.unlock).toHaveBeenCalledExactlyOnceWith('246810')
    expect(replace).toHaveBeenCalledExactlyOnceWith('/report')
    expect(usePinUnlockOfferStore().isOpen).toBe(false)
  })

  it('clears a wrong PIN and says how many tries are left', async () => {
    pinUseCases.unlock.mockRejectedValueOnce(new AuthFailure({ kind: 'wrongPin', attemptsLeft: 4 }))
    const wrapper = mountLocked()

    await type(wrapper, '000000')

    expect(wrapper.get('[role="alert"]').text()).toBe(
      "That PIN isn't right. You have 4 tries left.",
    )
    expect(pinInput(wrapper).element.value).toBe('')
    expect(replace).not.toHaveBeenCalled()
  })

  it('asks for the password once the PIN cannot be used, and says why', async () => {
    const wrapper = mountLocked()
    pinUseCases.unlock.mockImplementationOnce(async () => {
      pinUseCases.canUnlock.mockReturnValue(false)
      throw new AuthFailure({ kind: 'pinBlocked' })
    })

    await type(wrapper, '000000')

    expect(wrapper.find('#password').exists()).toBe(true)
    expect(wrapper.get('[role="alert"]').text()).toContain('Too many wrong PINs')
    expect(button(wrapper, 'Use PIN instead')).toBeUndefined()
  })

  it('keeps a PIN that was not checked, to try again', async () => {
    pinUseCases.unlock.mockRejectedValueOnce(new AuthFailure({ kind: 'unreachable' }))
    const wrapper = mountLocked()
    await type(wrapper, '246810')
    expect(wrapper.get('[role="alert"]').text()).toContain("couldn't reach Orata")

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(pinUseCases.unlock).toHaveBeenCalledTimes(2)
    expect(replace).toHaveBeenCalledOnce()
  })

  it('switches to the password and back', async () => {
    const wrapper = mountLocked()

    await button(wrapper, 'Use password instead').trigger('click')
    expect(wrapper.find('#password').exists()).toBe(true)
    await button(wrapper, 'Use PIN instead').trigger('click')

    expect(wrapper.find('#password').exists()).toBe(false)
  })

  it('offers the PIN after a sign-in with the password, once the page has changed', async () => {
    pinUseCases.shouldOfferUnlock.mockReturnValue(true)
    replace.mockImplementationOnce(async () => {
      expect(usePinUnlockOfferStore().isOpen).toBe(false)
    })

    await signIn(await goToUnlockStep())

    expect(usePinUnlockOfferStore().isOpen).toBe(true)
  })
})
