import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { UangkuCryptoError, type UnlockedSession } from '@uangku/core-crypto'
import { keyring } from '@/core/crypto/keyring'
import type { User } from '@/core/model'
import { envelope, stubFetch, type FakeResponse } from '@/core/network/__tests__/fakeFetch'
import { useSessionStore } from '@/core/session/sessionStore'
import {
  PASSWORD_CHANGED_NOTICE,
  PasswordRepositoryImpl,
  SECRET_KEY_CHANGED_NOTICE,
} from '../PasswordRepositoryImpl'

const { crypto } = vi.hoisted(() => ({
  crypto: {
    defaultKdfIterations: 600_000,
    prepareLogin: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    completeLogin: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    changeCredentials: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    generateSecretKey: vi.fn<() => Promise<string>>(),
  },
}))
vi.mock('@/core/crypto/uangkuCrypto', () => ({ uangkuCrypto: () => crypto }))

const USER: User = {
  id: 'u1',
  name: 'Orata Kashi',
  email: 'orata@uangku.com',
  avatar: null,
  isPinEnabled: false,
  family: null,
}
const KEYS = {
  publicKey: 'public',
  wrappedPrivateKey: 'wrapped',
  signPublicKey: 'sign-public',
  wrappedSignPrivateKey: 'wrapped-sign',
}
const CHANGE = {
  currentProof: 'old-auth',
  newPassword: 'a new password',
  code: '654321',
  uuid: 'code-1',
}

const session = () =>
  ({ isDestroyed: false, destroy: vi.fn<() => void>() }) as unknown as UnlockedSession

const ok: FakeResponse = { body: envelope(null) }
const refused = (message: string, status = 400): FakeResponse => ({
  status,
  body: envelope(null, status, message),
})

/** `salt` is what the account has: the old one, unless a change went through. */
function server(answers: {
  change?: FakeResponse | Error
  salt?: () => string
  send?: FakeResponse
}) {
  return stubFetch((path) => {
    if (path === '/api/auth/salt') {
      return { body: envelope({ salt: answers.salt?.() ?? 'old-salt', iterations: 600_000 }) }
    }
    if (path === '/api/otp/send/change-password') {
      return answers.send ?? { body: envelope({ email: USER.email, uuid: 'code-1' }) }
    }
    if (path === '/api/auth/change-password') return answers.change ?? ok
    return ok
  })
}

const drop = vi.fn<(userId?: string) => void>()
const forget = vi.fn<(email: string) => Promise<void>>()
let passwords: PasswordRepositoryImpl
let unlocked: UnlockedSession

beforeEach(() => {
  setActivePinia(createPinia())
  const store = useSessionStore()
  store.setAccessToken('token')
  store.unlock(USER)
  unlocked = session()
  keyring.set(unlocked, USER.id, 'ORATA-KEY', KEYS)
  drop.mockReset()
  forget.mockReset().mockResolvedValue()
  passwords = new PasswordRepositoryImpl({ drop }, { forget })
  crypto.generateSecretKey.mockReset().mockResolvedValue('ORATA-NEW')
  crypto.prepareLogin.mockReset().mockResolvedValue({ authKey: 'old-auth', preparation: {} })
  crypto.completeLogin.mockReset().mockResolvedValue(session())
  crypto.changeCredentials.mockReset().mockResolvedValue({
    saltBase64: 'new-salt',
    iterations: 600_000,
    authKey: 'new-auth',
    wrappedPrivateKeyBase64: 'new-wrapped',
    wrappedSignPrivateKeyBase64: 'new-wrapped-sign',
    session: session(),
  })
})

afterEach(() => {
  keyring.clear()
  vi.unstubAllGlobals()
})

describe('PasswordRepositoryImpl.check', () => {
  it('opens the wrapped keys with the password, on the device, and gives its proof', async () => {
    server({})

    await expect(passwords.check('the password')).resolves.toBe('old-auth')

    expect(crypto.prepareLogin).toHaveBeenCalledWith(
      'the password',
      'ORATA-KEY',
      'old-salt',
      600_000,
    )
    expect(crypto.completeLogin).toHaveBeenCalledWith(
      {},
      'wrapped',
      'public',
      'wrapped-sign',
      'sign-public',
    )
    expect(keyring.session).toBe(unlocked)
  })

  it('takes the typed Secret Key after a sign-in with a passkey', async () => {
    server({})
    keyring.set(session(), USER.id, null, KEYS)

    await passwords.check('the password', 'TYPED-KEY')

    expect(crypto.prepareLogin.mock.calls[0]!.slice(0, 2)).toEqual(['the password', 'TYPED-KEY'])
  })

  it('says that the password is wrong when it opens nothing', async () => {
    server({})
    crypto.completeLogin.mockRejectedValue(
      Object.assign(Object.create(UangkuCryptoError.prototype) as UangkuCryptoError, {
        code: 'INTEGRITY_CHECK_FAILURE',
      }),
    )

    await expect(passwords.check('not it')).rejects.toMatchObject({
      error: { kind: 'wrongPassword' },
    })
  })
})

describe('PasswordRepositoryImpl.requestCode', () => {
  it('opens a session and has the code sent', async () => {
    const fetchMock = server({})

    await expect(passwords.requestCode()).resolves.toEqual({ email: USER.email, uuid: 'code-1' })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/auth/pre-change-password',
      '/api/otp/send/change-password',
    ])
  })
})

describe('PasswordRepositoryImpl.change', () => {
  it('sends the keys wrapped under the new password and signs this device out', async () => {
    const fetchMock = server({})

    await passwords.change(CHANGE)

    expect(crypto.changeCredentials).toHaveBeenCalledWith(
      unlocked,
      'a new password',
      'ORATA-KEY',
      600_000,
    )
    const [, init] = fetchMock.mock.calls.find(([url]) => url === '/api/auth/change-password')!
    expect(JSON.parse(String(init?.body))).toEqual({
      old_auth_key: 'old-auth',
      new_salt: 'new-salt',
      new_iterations: 600_000,
      new_auth_key: 'new-auth',
      new_wrapped_private_key: 'new-wrapped',
      new_wrapped_sign_private_key: 'new-wrapped-sign',
      otp: '654321',
      uuid: 'code-1',
    })
    const store = useSessionStore()
    expect(store.status).toBe('signedOut')
    expect(store.confirmation).toBe(PASSWORD_CHANGED_NOTICE)
    expect(keyring.session).toBeNull()
    expect(drop).toHaveBeenCalledWith(USER.id)
  })

  it.each([
    ['Invalid OTP!', 'wrongCode'],
    ['Illegal OTP access!', 'wrongCode'],
    ['Too many invalid OTP attempts, please request a new OTP!', 'codeExpired'],
    ['Change credentials session expired please try again!', 'codeExpired'],
    ['Wrong current password or secret key!', 'wrongPassword'],
  ])('maps "%s" and stays signed in', async (message, kind) => {
    server({ change: refused(message) })

    await expect(passwords.change(CHANGE)).rejects.toMatchObject({ error: { kind } })

    expect(useSessionStore().status).toBe('unlocked')
    expect(keyring.session).toBe(unlocked)
    expect(drop).not.toHaveBeenCalled()
  })

  it('takes a lost answer for success when the account has the new salt', async () => {
    server({ change: new TypeError('connection reset'), salt: () => 'new-salt' })

    await passwords.change(CHANGE)

    expect(useSessionStore().confirmation).toBe(PASSWORD_CHANGED_NOTICE)
  })

  it('takes a 409 for success when the account has the new salt', async () => {
    server({ change: refused('Failed to change password', 409), salt: () => 'new-salt' })

    await passwords.change(CHANGE)

    expect(useSessionStore().status).toBe('signedOut')
  })

  it('reports a lost answer when the account still has the old salt', async () => {
    server({ change: new TypeError('connection reset') })

    await expect(passwords.change(CHANGE)).rejects.toMatchObject({
      error: { kind: 'unreachable' },
    })
    expect(useSessionStore().status).toBe('unlocked')
  })

  /** The change's answer is lost, and the salt can't be read until `reachable` says so. */
  function lostServer() {
    const state = { reachable: false, salt: 'new-salt' }
    const fetchMock = stubFetch((path) => {
      if (path === '/api/auth/change-password') return new TypeError('connection reset')
      if (path !== '/api/auth/salt') return ok
      if (!state.reachable) return new TypeError('connection reset')
      return { body: envelope({ salt: state.salt, iterations: 600_000 }) }
    })
    const sentChanges = () =>
      fetchMock.mock.calls.filter(([url]) => url === '/api/auth/change-password').length
    return { state, sentChanges }
  }

  it('settles an unknown outcome before another change is made', async () => {
    const { state, sentChanges } = lostServer()

    await expect(passwords.change(CHANGE)).rejects.toMatchObject({
      error: { kind: 'unreachable' },
    })
    await expect(passwords.change(CHANGE)).rejects.toMatchObject({
      error: { kind: 'unreachable' },
    })
    expect(useSessionStore().status).toBe('unlocked')
    state.reachable = true
    await passwords.change(CHANGE)

    expect(crypto.changeCredentials).toHaveBeenCalledOnce()
    expect(sentChanges()).toBe(1)
    expect(useSessionStore().confirmation).toBe(PASSWORD_CHANGED_NOTICE)
    expect(drop).toHaveBeenCalledWith(USER.id)
  })

  it('tries again once the earlier change turns out not to have been made', async () => {
    const { state, sentChanges } = lostServer()
    await expect(passwords.change(CHANGE)).rejects.toMatchObject({ error: { kind: 'unreachable' } })

    state.reachable = true
    state.salt = 'old-salt'
    await expect(passwords.change(CHANGE)).rejects.toMatchObject({ error: { kind: 'unreachable' } })

    expect(sentChanges()).toBe(2)
    expect(useSessionStore().status).toBe('unlocked')
  })

  it('settles an unknown outcome when the current password is checked again', async () => {
    const { state } = lostServer()
    await expect(passwords.change(CHANGE)).rejects.toMatchObject({ error: { kind: 'unreachable' } })

    state.reachable = true
    await expect(passwords.check('the old password')).resolves.toBeNull()

    expect(useSessionStore().confirmation).toBe(PASSWORD_CHANGED_NOTICE)
    expect(crypto.completeLogin).not.toHaveBeenCalled()
  })

  it('forgets an unknown outcome at the next unlock', async () => {
    const { state } = lostServer()
    await expect(passwords.change(CHANGE)).rejects.toMatchObject({ error: { kind: 'unreachable' } })

    keyring.set(session(), USER.id, 'ORATA-KEY', KEYS)
    state.reachable = true
    await expect(passwords.check('the new password')).resolves.toBe('old-auth')

    expect(useSessionStore().status).toBe('unlocked')
  })

  it('leaves another account that signed in meanwhile alone', async () => {
    stubFetch((path) => {
      if (path === '/api/auth/change-password') useSessionStore().unlock({ ...USER, id: 'u2' })
      return ok
    })

    await passwords.change(CHANGE)

    expect(useSessionStore().user?.id).toBe('u2')
    expect(useSessionStore().confirmation).toBeNull()
  })
})

describe('PasswordRepositoryImpl.changeSecretKey', () => {
  const KEY_CHANGE = {
    currentProof: 'old-auth',
    password: 'the password',
    newSecretKey: 'ORATA-NEW',
    code: '654321',
    uuid: 'code-1',
  }

  it('makes a new key on the device', async () => {
    await expect(passwords.createSecretKey()).resolves.toBe('ORATA-NEW')
  })

  it('wraps the keys under the same password and the new key, and forgets the old one', async () => {
    server({})

    await passwords.changeSecretKey(KEY_CHANGE)

    expect(crypto.changeCredentials).toHaveBeenCalledWith(
      unlocked,
      'the password',
      'ORATA-NEW',
      600_000,
    )
    expect(forget).toHaveBeenCalledWith(USER.email)
    expect(drop).toHaveBeenCalledWith(USER.id)
    expect(useSessionStore().status).toBe('signedOut')
    expect(useSessionStore().confirmation).toBe(SECRET_KEY_CHANGED_NOTICE)
  })

  it('keeps the remembered key when the change is refused', async () => {
    server({ change: refused('Invalid OTP!') })

    await expect(passwords.changeSecretKey(KEY_CHANGE)).rejects.toMatchObject({
      error: { kind: 'wrongCode' },
    })

    expect(forget).not.toHaveBeenCalled()
    expect(useSessionStore().status).toBe('unlocked')
  })

  it('keeps the remembered key when a lost answer turns out not to have changed it', async () => {
    server({ change: new TypeError('connection reset') })

    await expect(passwords.changeSecretKey(KEY_CHANGE)).rejects.toMatchObject({
      error: { kind: 'unreachable' },
    })

    expect(forget).not.toHaveBeenCalled()
  })

  it('says that either key may work when nobody can tell, and forgets the remembered one', async () => {
    let reachable = false
    stubFetch((path) => {
      if (path === '/api/auth/change-password') return new TypeError('connection reset')
      if (path !== '/api/auth/salt') return ok
      if (!reachable) return new TypeError('connection reset')
      return { body: envelope({ salt: 'new-salt', iterations: 600_000 }) }
    })
    const unconfirmed = { error: { kind: 'changeUnconfirmed' } }

    await expect(passwords.changeSecretKey(KEY_CHANGE)).rejects.toMatchObject(unconfirmed)
    expect(forget).toHaveBeenCalledWith(USER.email)
    await expect(passwords.changeSecretKey(KEY_CHANGE)).rejects.toMatchObject(unconfirmed)
    expect(useSessionStore().status).toBe('unlocked')

    // Found out later, also from Change Password: the notice is about the Secret Key.
    reachable = true
    await expect(passwords.check('the password')).resolves.toBeNull()

    expect(crypto.changeCredentials).toHaveBeenCalledOnce()
    expect(useSessionStore().confirmation).toBe(SECRET_KEY_CHANGED_NOTICE)
  })
})
