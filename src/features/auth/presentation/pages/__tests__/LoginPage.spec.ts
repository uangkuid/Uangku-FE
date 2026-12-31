import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { OFFLINE_PREVIEW_KEY } from '@/core/platform/offlineMode'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '../../../domain/model/AuthError'
import type { RememberedAccount } from '../../../domain/RememberedAccountRepository'
import type { PasskeyPrompt, PasskeySignIn } from '../../../domain/PasskeyRepository'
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
  savedKeyOfflineUse: vi.fn<(email: string) => boolean | null>(() => true),
  rememberedAccount: vi.fn<() => RememberedAccount | null>(() => null),
  forgetAccount: vi.fn<(userId: string) => Promise<void>>(async () => {}),
}))
const pinUseCases = vi.hoisted(() => ({
  canUnlock: vi.fn<() => boolean>(() => false),
  unlock: vi.fn<(pin: string) => Promise<unknown>>(async () => ({})),
  shouldOfferUnlock: vi.fn<() => boolean>(() => false),
}))
const passkeyUseCases = vi.hoisted(() => ({
  isSupported: vi.fn<() => boolean>(() => false),
  canUnlock: vi.fn<() => boolean>(() => false),
  prepare: vi.fn<(purpose: string) => Promise<void>>(async () => {}),
  signIn: vi.fn<(prompt: PasskeyPrompt) => Promise<PasskeySignIn>>(),
  unlock: vi.fn<(prompt: PasskeyPrompt) => Promise<unknown>>(async () => ({})),
}))
const passkeyOfferUseCases = vi.hoisted(() => ({ isDue: vi.fn<() => boolean>(() => false) }))
vi.mock('@/features/auth/di', () => ({
  authUseCases: useCases,
  passkeyOfferUseCases,
  passkeyUseCases,
  pinUseCases,
}))

beforeEach(() => {
  setActivePinia(createPinia())
})

afterEach(() => {
  vi.clearAllMocks()
  useCases.hasRememberedSecretKey.mockReturnValue(false)
  useCases.savedKeyOfflineUse.mockReturnValue(true)
  useCases.rememberedAccount.mockReturnValue(null)
  pinUseCases.canUnlock.mockReturnValue(false)
  pinUseCases.shouldOfferUnlock.mockReturnValue(false)
  passkeyOfferUseCases.isDue.mockReturnValue(false)
  passkeyUseCases.isSupported.mockReturnValue(false)
  passkeyUseCases.canUnlock.mockReturnValue(false)
  passkeyUseCases.signIn.mockReset()
  vi.useRealTimers()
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

  it('offers a passkey on the way, and leaves the PIN for another time', async () => {
    route.query = { redirect: '/wallets' }
    passkeyOfferUseCases.isDue.mockReturnValue(true)
    pinUseCases.shouldOfferUnlock.mockReturnValue(true)

    await signIn(await goToUnlockStep())

    expect(replace).toHaveBeenCalledExactlyOnceWith({
      name: 'passkey-offer',
      query: { redirect: '/wallets' },
    })
    expect(usePinUnlockOfferStore().isOpen).toBe(false)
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
      offlineUse: null,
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

    expect(useCases.signIn).toHaveBeenCalledWith(expect.objectContaining({ secretKey: null }))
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
    useCases.signOut.mockImplementationOnce(async () => useSessionStore().clear())
    const wrapper = mountLogin()

    expect(wrapper.text()).toContain('budi@uangku.id')
    expect(wrapper.find('#locked-email').exists()).toBe(false)
    expect(wrapper.get<HTMLInputElement>('input[name="username"]').element.value).toBe(
      'budi@uangku.id',
    )
    expect(wrapper.find('[aria-label="Back to email"]').exists()).toBe(false)

    await wrapper.get('[aria-label="Not you? Sign out"]').trigger('click')
    await flushPromises()

    expect(useCases.signOut).toHaveBeenCalled()
    expect(wrapper.get<HTMLInputElement>('#email').element.value).toBe('')
  })

  it('asks nothing for offline mode, and says what a remembered key means then', async () => {
    localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
    const wrapper = await goToUnlockStep()
    const box = wrapper.get<HTMLInputElement>('input[type="checkbox"]')

    expect(wrapper.get('label:has(input[type="checkbox"])').text()).toBe(
      'Remember Secret Key on this device',
    )
    expect(box.element.checked).toBe(false)
    expect(wrapper.get(`#${box.attributes('aria-describedby')}`).text()).toContain(
      'even without a connection',
    )
  })

  it('asks for no tick with a saved key, and keeps it for another one', async () => {
    localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
    useCases.hasRememberedSecretKey.mockReturnValue(true)
    const wrapper = await goToUnlockStep()
    expect(wrapper.find('input[type="checkbox"]').exists()).toBe(false)

    const another = wrapper.findAll('button').find((button) => button.text() === 'Use another')!
    await another.trigger('click')

    expect(wrapper.get<HTMLInputElement>('input[type="checkbox"]').element.checked).toBe(true)
  })

  it('asks once whether a key saved before offline mode may unlock without a connection', async () => {
    useCases.hasRememberedSecretKey.mockReturnValue(true)
    useCases.savedKeyOfflineUse.mockReturnValue(null)
    expect((await goToUnlockStep()).text()).not.toContain('Also use it without a connection')

    localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
    const wrapper = await goToUnlockStep()
    expect(wrapper.text()).toContain('Also use it without a connection')
    const box = wrapper.get<HTMLInputElement>('input[type="checkbox"]')
    expect(box.element.checked).toBe(false)
    await signIn(wrapper, '')
    expect(useCases.signIn).toHaveBeenLastCalledWith(
      expect.objectContaining({ secretKey: null, offlineUse: false }),
    )

    await box.setValue(true)
    await signIn(wrapper, '')
    expect(useCases.signIn).toHaveBeenLastCalledWith(expect.objectContaining({ offlineUse: true }))

    useCases.savedKeyOfflineUse.mockReturnValue(false)
    const answered = await goToUnlockStep()
    expect(answered.text()).not.toContain('Also use it without a connection')
    await signIn(answered, '')
    expect(useCases.signIn).toHaveBeenLastCalledWith(expect.objectContaining({ offlineUse: null }))
  })

  it('has the key typed without a connection when the saved one may not be used', async () => {
    localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
    useCases.hasRememberedSecretKey.mockReturnValue(true)
    useCases.savedKeyOfflineUse.mockReturnValue(null)
    useCases.signIn.mockRejectedValueOnce(new AuthFailure({ kind: 'secretKeyNeeded' }))
    const wrapper = await goToUnlockStep()
    await signIn(wrapper, '')

    expect(wrapper.text()).toContain('Enter your Secret Key to unlock without a connection')
    expect(wrapper.find('input[type="checkbox"]').exists()).toBe(false)
    await signIn(wrapper)
    expect(useCases.signIn).toHaveBeenLastCalledWith(
      expect.objectContaining({ secretKey: KEY, remember: null, offlineUse: null }),
    )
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

  it('confirms a changed password once', () => {
    const session = useSessionStore()
    session.clear()
    session.confirm('Password changed. Sign in again.')

    const wrapper = mountLogin()

    expect(wrapper.get('[role="status"]').text()).toContain('Password changed. Sign in again.')
    wrapper.unmount()
    expect(session.confirmation).toBeNull()
  })

  it('dismisses a confirmation that arrives while it is open', async () => {
    vi.useFakeTimers()
    const session = useSessionStore()
    const wrapper = mountLogin()

    session.confirm('Password changed. Sign in again.')
    await nextTick()
    expect(wrapper.text()).toContain('Password changed. Sign in again.')

    vi.advanceTimersByTime(8_000)
    expect(session.confirmation).toBeNull()
    vi.useRealTimers()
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
  function lockSession() {
    useSessionStore().lock({
      id: 'u1',
      name: 'Budi',
      email: 'budi@uangku.id',
      avatar: null,
      isPinEnabled: true,
      family: null,
    })
  }
  function mountLocked() {
    pinUseCases.canUnlock.mockReturnValue(true)
    useSessionStore().setAccessToken('access')
    lockSession()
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

  describe('opened without a connection', () => {
    function mountOffline() {
      const session = useSessionStore()
      lockSession()
      pinUseCases.canUnlock.mockImplementation(() => !session.offline)
      const wrapper = mountLogin()
      expect(wrapper.find('#password').exists()).toBe(true)
      expect(button(wrapper, 'Use PIN instead')).toBeUndefined()
      return wrapper
    }

    it('asks for the PIN once the server answers', async () => {
      const wrapper = mountOffline()

      useSessionStore().setAccessToken('token')
      await flushPromises()

      expect(wrapper.find('#password').exists()).toBe(false)
      expect(pinInput(wrapper).element.value).toBe('')
    })

    it('keeps a password that is being typed, and offers the PIN beside it', async () => {
      const wrapper = mountOffline()
      await wrapper.get('#password').setValue('half-a-pass')

      useSessionStore().setAccessToken('token')
      await flushPromises()

      expect(wrapper.get<HTMLInputElement>('#password').element.value).toBe('half-a-pass')
      expect(button(wrapper, 'Use PIN instead')).toBeDefined()
    })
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

const LOCKED_USER = {
  id: 'u1',
  name: 'Budi',
  email: 'budi@uangku.id',
  avatar: null,
  isPinEnabled: false,
  family: null,
}
const buttonNamed = (wrapper: ReturnType<typeof mountLogin>, name: string) =>
  wrapper.findAll('button').find((button) => button.text() === name)
const failWith = (error: ConstructorParameters<typeof AuthFailure>[0]) => new AuthFailure(error)

describe('signing in with a passkey', () => {
  beforeEach(() => passkeyUseCases.isSupported.mockReturnValue(true))

  async function press(wrapper: ReturnType<typeof mountLogin>) {
    await buttonNamed(wrapper, 'Sign in with passkey')!.trigger('click')
    await flushPromises()
  }

  it('is not offered by a browser without passkeys', () => {
    passkeyUseCases.isSupported.mockReturnValue(false)
    const wrapper = mountLogin()

    expect(buttonNamed(wrapper, 'Sign in with passkey')).toBeUndefined()
    expect(wrapper.text()).not.toContain('OR')
    expect(passkeyUseCases.prepare).not.toHaveBeenCalled()
  })

  it('gets the challenge ahead, says what it waits for, and opens home', async () => {
    let finish!: (result: PasskeySignIn) => void
    let used!: () => void
    passkeyUseCases.signIn.mockImplementation(({ onUsed }) => {
      used = onUsed!
      return new Promise((resolve) => (finish = resolve))
    })
    const wrapper = mountLogin()
    expect(passkeyUseCases.prepare).toHaveBeenCalledExactlyOnceWith('signIn')

    await press(wrapper)
    expect(wrapper.get('[role="status"]').text()).toBe('Waiting for your passkey…')
    expect(wrapper.find('a').exists()).toBe(true)
    used()
    await nextTick()
    expect(wrapper.get('[role="status"]').text()).toBe('Unlocking your data…')
    expect(buttonNamed(wrapper, 'Continue')!.attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('Create account')
    expect(wrapper.find('a').exists()).toBe(false)

    finish({ kind: 'signedIn', user: LOCKED_USER })
    await flushPromises()
    expect(replace).toHaveBeenCalledExactlyOnceWith({ name: 'home' })
    expect(pinUseCases.shouldOfferUnlock).not.toHaveBeenCalled()
  })

  it.each([
    [{ kind: 'passkeyFailed' }, "Passkey sign-in didn't finish. Try again, or use your email."],
    [
      { kind: 'passkeyUnknown' },
      'That passkey no longer works with Orata. Sign in with your email instead.',
    ],
    [{ kind: 'unreachable' }, "We couldn't reach Orata. Check your connection and try again."],
  ] as const)('explains %o and can be tried again', async (error, text) => {
    passkeyUseCases.signIn.mockRejectedValue(failWith(error))
    const wrapper = mountLogin()

    await press(wrapper)

    expect(wrapper.get('[role="alert"]').text()).toBe(text)
    expect(passkeyUseCases.prepare).toHaveBeenCalledTimes(2)
    await press(wrapper)
    expect(passkeyUseCases.signIn).toHaveBeenCalledTimes(2)
  })

  it('rests for as long as the server asks after too many tries', async () => {
    vi.useFakeTimers()
    passkeyUseCases.signIn.mockRejectedValue(failWith({ kind: 'rateLimited', retryAfter: 30 }))
    const wrapper = mountLogin()

    await press(wrapper)
    expect(wrapper.get('[role="alert"]').text()).toBe(
      'Too many tries. Wait a minute, then try again.',
    )
    expect(buttonNamed(wrapper, 'Sign in with passkey')!.attributes('disabled')).toBeDefined()
    expect(passkeyUseCases.prepare).toHaveBeenCalledOnce()

    await vi.advanceTimersByTimeAsync(30_000)
    expect(buttonNamed(wrapper, 'Sign in with passkey')!.attributes('disabled')).toBeUndefined()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('asks for the password of the account whose passkey cannot open the data', async () => {
    passkeyUseCases.signIn.mockResolvedValue({ kind: 'passwordNeeded', email: 'budi@uangku.id' })
    const wrapper = mountLogin()

    await press(wrapper)

    expect(wrapper.get<HTMLInputElement>('#locked-email').element.value).toBe('budi@uangku.id')
    expect(wrapper.text()).toContain(
      "You're verified, but this passkey can't open your data here. Enter your password and Secret Key.",
    )
    await signIn(wrapper)
    expect(useCases.signIn).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'budi@uangku.id' }),
    )
  })

  it('closes the dialog when the user goes on with the email', async () => {
    let signal!: AbortSignal
    passkeyUseCases.signIn.mockImplementation((prompt) => {
      signal = prompt.signal!
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(failWith({ kind: 'passkeyFailed' }))),
      )
    })
    const wrapper = mountLogin()
    await press(wrapper)

    await wrapper.get('#email').setValue('orata@email.com')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(signal.aborted).toBe(true)
    expect(wrapper.find('#password').exists()).toBe(true)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('replaces the challenge while the page stays open', async () => {
    vi.useFakeTimers()
    const wrapper = mountLogin()
    await vi.advanceTimersByTimeAsync(240_000)
    expect(passkeyUseCases.prepare).toHaveBeenCalledTimes(3)

    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(240_000)
    expect(passkeyUseCases.prepare).toHaveBeenCalledTimes(3)
  })
})

describe('unlocking with a passkey', () => {
  beforeEach(() => {
    passkeyUseCases.isSupported.mockReturnValue(true)
    passkeyUseCases.canUnlock.mockReturnValue(true)
    const session = useSessionStore()
    session.setAccessToken('access')
    session.lock(LOCKED_USER)
  })

  it('comes before the PIN, and goes back to where the user was', async () => {
    pinUseCases.canUnlock.mockReturnValue(true)
    route.query = { redirect: '/wallets' }
    const wrapper = mountLogin()
    expect(passkeyUseCases.prepare).toHaveBeenCalledExactlyOnceWith('unlock')
    expect(wrapper.find('#password').exists()).toBe(false)
    expect(wrapper.text()).toContain('Use your passkey to unlock your data.')

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(passkeyUseCases.unlock).toHaveBeenCalledOnce()
    expect(replace).toHaveBeenCalledExactlyOnceWith('/wallets')
  })

  it('gives way to the PIN or the password, and back', async () => {
    const wrapper = mountLogin()

    await buttonNamed(wrapper, 'Use password instead')!.trigger('click')
    expect(wrapper.find('#password').exists()).toBe(true)
    await buttonNamed(wrapper, 'Use passkey instead')!.trigger('click')
    expect(buttonNamed(wrapper, 'Unlock with passkey')).toBeDefined()

    pinUseCases.canUnlock.mockReturnValue(true)
    const withPin = mountLogin()
    await buttonNamed(withPin, 'Use PIN instead')!.trigger('click')
    expect(withPin.text()).toContain('Enter your PIN to unlock it.')

    // Also after the password was chosen over the PIN in between.
    await buttonNamed(withPin, 'Use password instead')!.trigger('click')
    await buttonNamed(withPin, 'Use passkey instead')!.trigger('click')
    await buttonNamed(withPin, 'Use PIN instead')!.trigger('click')
    expect(withPin.text()).toContain('Enter your PIN to unlock it.')
  })

  it('stays after a failure that may pass', async () => {
    passkeyUseCases.unlock.mockRejectedValueOnce(failWith({ kind: 'passkeyFailed' }))
    const wrapper = mountLogin()

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toBe(
      "Your passkey didn't work. Try again, or use your password.",
    )
    expect(buttonNamed(wrapper, 'Unlock with passkey')).toBeDefined()
  })

  it('asks for the password once the passkey is of no use here', async () => {
    const wrapper = mountLogin()
    passkeyUseCases.unlock.mockRejectedValueOnce(failWith({ kind: 'passkeyUnknown' }))
    passkeyUseCases.canUnlock.mockReturnValue(false)

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('#password').exists()).toBe(true)
    expect(wrapper.get('[role="alert"]').text()).toContain('no longer works with Orata')
    expect(buttonNamed(wrapper, 'Use passkey instead')).toBeUndefined()
  })
})

describe('LoginPage with a remembered account', () => {
  const ACCOUNT = { userId: 'u1', name: 'Budi Santoso', email: 'budi@uangku.id' }
  beforeEach(() => useCases.rememberedAccount.mockReturnValue(ACCOUNT))

  const dialogButton = (text: string) =>
    [...document.body.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find(
      (button) => button.textContent?.trim() === text,
    )!

  it('asks only for what unlocks it, with the email masked', async () => {
    const wrapper = mountLogin()

    expect(wrapper.get('h1').text()).toBe('Welcome back')
    expect(wrapper.get('h1 + p').text()).toBe(
      'Enter your password and Secret Key to open your data.',
    )
    expect(wrapper.text()).toContain('Budi Santoso')
    expect(wrapper.text()).toContain('bu•••@uangku.id')
    expect(wrapper.text()).not.toContain('budi@uangku.id')
    expect(wrapper.find('#email').exists()).toBe(false)
    expect(wrapper.find('[aria-label="Back to email"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Step 2 of 2')

    await signIn(wrapper)

    expect(useCases.signIn).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'budi@uangku.id', secretKey: KEY }),
    )
  })

  it('asks only for the password when the Secret Key is saved', async () => {
    useCases.hasRememberedSecretKey.mockReturnValue(true)
    const wrapper = mountLogin()

    expect(wrapper.text()).toContain('Enter your password to open your data.')
    await signIn(wrapper, '')

    expect(useCases.signIn).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'budi@uangku.id', secretKey: null }),
    )
  })

  it('leaves it kept when another account signs in', async () => {
    const wrapper = mountLogin()
    await wrapper.get('#password').setValue('half-a-pass')

    await buttonNamed(wrapper, 'Use another account')!.trigger('click')

    expect(wrapper.get<HTMLInputElement>('#email').element.value).toBe('')
    expect(useCases.forgetAccount).not.toHaveBeenCalled()
    await wrapper.get('#email').setValue('other@email.com')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get<HTMLInputElement>('#password').element.value).toBe('')
    expect(wrapper.get<HTMLInputElement>('#locked-email').element.value).toBe('other@email.com')
  })

  it('removes it only once confirmed', async () => {
    const wrapper = mountLogin()

    await wrapper.get('[aria-label="Remove account"]').trigger('click')
    dialogButton('Cancel').click()
    await flushPromises()
    expect(useCases.forgetAccount).not.toHaveBeenCalled()

    useCases.forgetAccount.mockImplementationOnce(async () => {
      useCases.rememberedAccount.mockReturnValue(null)
    })
    await wrapper.get('[aria-label="Remove account"]').trigger('click')
    dialogButton('Remove').click()
    await flushPromises()

    expect(useCases.forgetAccount).toHaveBeenCalledExactlyOnceWith('u1')
    expect(wrapper.get<HTMLInputElement>('#email').element.value).toBe('')
    wrapper.unmount()
  })

  it('gives the focus back to Remove when the account is kept', async () => {
    const wrapper = mount(LoginPage, {
      attachTo: document.body,
      // The focus comes back once the dialog's exit transition has run.
      global: { stubs: { RouterLink: RouterLinkStub, transition: false } },
    })
    const remove = wrapper.get<HTMLButtonElement>('[aria-label="Remove account"]')
    remove.element.focus()

    await remove.trigger('click')
    await flushPromises()
    expect(document.activeElement).toBe(dialogButton('Cancel'))

    dialogButton('Cancel').click()
    await flushPromises()
    // Not while the dialog is still there.
    expect(document.activeElement).not.toBe(remove.element)

    await vi.waitFor(() => expect(document.activeElement).toBe(remove.element))
    wrapper.unmount()
  })

  it('shows the account that is remembered by the time Remove is confirmed', async () => {
    const wrapper = mountLogin()
    useCases.forgetAccount.mockImplementationOnce(async () => {
      useCases.rememberedAccount.mockReturnValue({
        userId: 'u2',
        name: 'Sari',
        email: 'sari@uangku.id',
      })
    })

    await wrapper.get('[aria-label="Remove account"]').trigger('click')
    dialogButton('Remove').click()
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('Welcome back')
    expect(wrapper.text()).toContain('Sari')
    expect(wrapper.text()).not.toContain('Budi Santoso')
    wrapper.unmount()
  })

  it('closes a waiting passkey dialog before removing the account', async () => {
    passkeyUseCases.isSupported.mockReturnValue(true)
    let signal!: AbortSignal
    passkeyUseCases.signIn.mockImplementation((prompt) => {
      signal = prompt.signal!
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(failWith({ kind: 'passkeyFailed' }))),
      )
    })
    let abortedFirst = false
    useCases.forgetAccount.mockImplementationOnce(async () => {
      abortedFirst = signal.aborted
      useCases.rememberedAccount.mockReturnValue(null)
    })
    const wrapper = mountLogin()
    await buttonNamed(wrapper, 'Sign in with passkey')!.trigger('click')

    await wrapper.get('[aria-label="Remove account"]').trigger('click')
    dialogButton('Remove').click()
    await flushPromises()

    expect(abortedFirst).toBe(true)
    expect(wrapper.find('#email').exists()).toBe(true)
    wrapper.unmount()
  })

  it('says why the last session ended, above the form', () => {
    useSessionStore().clear('Akun Anda telah dinonaktifkan.')

    expect(
      mountLogin()
        .findAll('[role="alert"]')
        .map((alert) => alert.text()),
    ).toEqual(['Akun Anda telah dinonaktifkan.'])
  })

  it('is shown again after signing out of a locked session', async () => {
    useSessionStore().lock({ ...LOCKED_USER })
    useCases.signOut.mockImplementationOnce(async () => useSessionStore().clear())
    const wrapper = mountLogin()
    expect(wrapper.text()).toContain('budi@uangku.id')

    await wrapper.get('[aria-label="Not you? Sign out"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('Welcome back')
    expect(wrapper.text()).toContain('bu•••@uangku.id')
  })

  it('takes over from a lock screen signed out in another tab', async () => {
    useSessionStore().lock({ ...LOCKED_USER })
    const wrapper = mountLogin()
    await wrapper.get('#password').setValue('half-a-pass')

    useSessionStore().clear()
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('Welcome back')
    expect(wrapper.text()).toContain('bu•••@uangku.id')
    expect(wrapper.get<HTMLInputElement>('#password').element.value).toBe('')
  })

  it('gives way to the lock screen of an account that signs in elsewhere', async () => {
    const wrapper = mountLogin()
    await wrapper.get('#password').setValue('half-a-pass')

    useSessionStore().lock({ ...LOCKED_USER, id: 'u2', name: 'Sari', email: 'sari@uangku.id' })
    await flushPromises()

    expect(wrapper.text()).toContain('sari@uangku.id')
    expect(wrapper.get<HTMLInputElement>('#password').element.value).toBe('')
    await signIn(wrapper)
    expect(useCases.signIn).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'sari@uangku.id' }),
    )
  })

  it('signs in with a passkey too, and leaves the card for another account', async () => {
    passkeyUseCases.isSupported.mockReturnValue(true)
    passkeyUseCases.signIn.mockResolvedValue({ kind: 'passwordNeeded', email: 'sari@uangku.id' })
    const wrapper = mountLogin()
    expect(passkeyUseCases.prepare).toHaveBeenCalledWith('signIn')

    await buttonNamed(wrapper, 'Sign in with passkey')!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).not.toContain('Budi Santoso')
    expect(wrapper.get<HTMLInputElement>('#locked-email').element.value).toBe('sari@uangku.id')
  })

  it('closes the passkey dialog when the password is used instead', async () => {
    passkeyUseCases.isSupported.mockReturnValue(true)
    let signal!: AbortSignal
    passkeyUseCases.signIn.mockImplementation((prompt) => {
      signal = prompt.signal!
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(failWith({ kind: 'passkeyFailed' }))),
      )
    })
    const wrapper = mountLogin()
    await buttonNamed(wrapper, 'Sign in with passkey')!.trigger('click')
    expect(wrapper.get('[role="status"]').text()).toBe('Waiting for your passkey…')

    await signIn(wrapper)

    expect(signal.aborted).toBe(true)
    expect(useCases.signIn).toHaveBeenCalledOnce()
  })
})
