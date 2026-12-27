import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { keyring } from '@/core/crypto/keyring'
import { envelope, headersOf, stubFetch } from '@/core/network/__tests__/fakeFetch'
import { OFFLINE_PREVIEW_KEY } from '@/core/platform/offlineMode'
import { useSessionStore } from '@/core/session/sessionStore'
import type { AuthError } from '../../domain/model/AuthError'
import { AuthFailure } from '../../domain/model/AuthError'
import { OfflineVault } from '../local/OfflineVault'
import { RegistrationRepositoryImpl } from '../RegistrationRepositoryImpl'
import { EMAIL_TAKEN, SIGN_UP_EXPIRED } from '../remote/mappers'

const crypto = vi.hoisted(() => {
  class UangkuCryptoError extends Error {
    constructor(readonly code: string) {
      super(code)
    }
  }
  const session = { isDestroyed: false, destroy: vi.fn<() => void>() }
  const result = {
    secretKey: 'UANGKU-ABC123-DEF456-GH789-JK012-MN345',
    saltBase64: 'SALT',
    iterations: 600000,
    authKey: 'AUTH',
    publicKeyBase64: 'PUB',
    wrappedPrivateKeyBase64: 'WRAPPED',
    signPublicKeyBase64: 'SIGN_PUB',
    wrappedSignPrivateKeyBase64: 'SIGN_WRAPPED',
    session,
  }
  return {
    UangkuCryptoError,
    session,
    result,
    prepareRegistration: vi.fn<(...args: unknown[]) => Promise<typeof result>>(async () => result),
  }
})

vi.mock('@uangku/core-crypto', () => ({
  UangkuCrypto: class {
    defaultKdfIterations = 600000
    prepareRegistration = crypto.prepareRegistration
  },
  UangkuCryptoError: crypto.UangkuCryptoError,
}))

const ACCOUNT = { name: 'Budi', email: 'budi@uangku.id', code: '123456', uuid: 'uuid-1' }
const PASSWORD = 'a-secret-password'

type Answer = { status?: number; body: unknown } | Error

/** Answers each path from its list, in order; the last answer repeats. */
function backend(answers: Record<string, Answer[]>) {
  return stubFetch((path) => {
    const queue = answers[path.replace('/api', '')]
    if (!queue) throw new Error(`unexpected ${path}`)
    return queue.length > 1 ? queue.shift()! : queue[0]!
  })
}

const ok = (data: unknown, status = 200) => ({ status, body: envelope(data, status) })
const refusal = (status: number, message: string, data: unknown = null) => ({
  status,
  body: { status, message, data },
})
const CODE_SENT = ok({ email: ACCOUNT.email, uuid: 'uuid-1' })
const CREATED = ok({ id: 'u1', token: 'access' }, 201)

const paths = (fetch: ReturnType<typeof backend>) =>
  fetch.mock.calls.map(([path]) => String(path).replace('/api', ''))

async function failureOf(run: Promise<unknown>): Promise<AuthError> {
  const error = await run.then(
    () => null,
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(AuthFailure)
  return (error as AuthFailure).error
}

async function prepared() {
  const repository = new RegistrationRepositoryImpl()
  await repository.prepareKeys(PASSWORD)
  return repository
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllGlobals()
  keyring.clear()
})

describe('reserveEmail', () => {
  it('opens a sign-up session without sending a code', async () => {
    const fetch = backend({ '/auth/pre-register': [ok({ email: ACCOUNT.email })] })

    await expect(new RegistrationRepositoryImpl().reserveEmail(ACCOUNT.email)).resolves.toBeNull()
    expect(paths(fetch)).toEqual(['/auth/pre-register'])
  })

  it('continues a pending session that the server calls taken', async () => {
    backend({
      '/auth/pre-register': [refusal(400, EMAIL_TAKEN)],
      '/otp/send/register': [CODE_SENT],
    })

    await expect(
      new RegistrationRepositoryImpl().reserveEmail(ACCOUNT.email),
    ).resolves.toMatchObject({ uuid: 'uuid-1' })
  })

  it('reports an email that no code can be sent to as taken', async () => {
    backend({
      '/auth/pre-register': [refusal(400, EMAIL_TAKEN)],
      '/otp/send/register': [refusal(400, SIGN_UP_EXPIRED)],
    })

    await expect(
      failureOf(new RegistrationRepositoryImpl().reserveEmail(ACCOUNT.email)),
    ).resolves.toEqual({ kind: 'emailTaken' })
  })

  it('passes on a rate limit', async () => {
    backend({ '/auth/pre-register': [{ status: 429, body: { message: 'Too Many Attempts.' } }] })

    await expect(
      failureOf(new RegistrationRepositoryImpl().reserveEmail(ACCOUNT.email)),
    ).resolves.toMatchObject({ kind: 'rateLimited' })
  })
})

describe('sendCode', () => {
  it('opens the sign-up session again when it expired', async () => {
    const fetch = backend({
      '/otp/send/register': [refusal(400, SIGN_UP_EXPIRED), CODE_SENT],
      '/auth/pre-register': [ok({ email: ACCOUNT.email })],
    })

    await expect(new RegistrationRepositoryImpl().sendCode(ACCOUNT.email)).resolves.toMatchObject({
      uuid: 'uuid-1',
    })
    expect(paths(fetch)).toEqual(['/otp/send/register', '/auth/pre-register', '/otp/send/register'])
  })
})

describe('createAccount', () => {
  // Contract change (envelope v3): register sends the signing keys and no longer makes the first
  // wallet, whose envelopes are signed with the user id that only exists afterwards. The use case
  // makes it (see registration.spec.ts).
  it('creates the account with both key pairs, and leaves the session unlocked', async () => {
    const fetch = backend({ '/auth/register': [CREATED] })
    const repository = await prepared()

    const user = await repository.createAccount(ACCOUNT)

    expect(crypto.prepareRegistration).toHaveBeenCalledWith(PASSWORD, null, 600000)
    const [, init] = fetch.mock.calls[0]!
    expect(headersOf(init)['X-Client-Type']).toBe('web')
    expect(JSON.parse(String(init!.body))).toEqual({
      name: 'Budi',
      email: 'budi@uangku.id',
      otp: '123456',
      uuid: 'uuid-1',
      salt: 'SALT',
      iterations: 600000,
      auth_key: 'AUTH',
      public_key: 'PUB',
      wrapped_private_key: 'WRAPPED',
      sign_public_key: 'SIGN_PUB',
      wrapped_sign_private_key: 'SIGN_WRAPPED',
    })
    expect(user).toMatchObject({ id: 'u1', name: 'Budi', email: 'budi@uangku.id' })
    const session = useSessionStore()
    expect(session.status).toBe('unlocked')
    expect(session.accessToken).toBe('access')
    expect(keyring.session).toBe(crypto.session)
    expect(keyring.userId).toBe('u1')
    expect(keyring.secretKey).toBe(crypto.result.secretKey)
    // The keyring owns the session now.
    repository.discard()
    expect(crypto.session.destroy).not.toHaveBeenCalled()
  })

  it('never sends the password or the Secret Key', async () => {
    const fetch = backend({
      '/auth/pre-register': [ok({ email: ACCOUNT.email })],
      '/otp/send/register': [CODE_SENT],
      '/auth/register': [CREATED],
    })
    const repository = new RegistrationRepositoryImpl()

    await repository.reserveEmail(ACCOUNT.email)
    await repository.sendCode(ACCOUNT.email)
    await repository.prepareKeys(PASSWORD)
    await repository.createAccount(ACCOUNT)

    const sent = JSON.stringify(fetch.mock.calls.map(([path, init]) => [path, init?.body]))
    expect(sent).not.toContain(PASSWORD)
    expect(sent).not.toContain(crypto.result.secretKey)
  })

  it.each([
    [refusal(409, 'Invalid OTP!'), 'wrongCode'],
    [refusal(409, 'Illegal OTP access!'), 'wrongCode'],
    [refusal(400, 'Invalid OTP!'), 'codeExpired'],
    [refusal(409, SIGN_UP_EXPIRED), 'codeExpired'],
    [refusal(409, 'Failed to create account SQLSTATE'), 'codeExpired'],
    [refusal(409, EMAIL_TAKEN), 'emailTaken'],
    [refusal(400, 'Failed to create account', { email: ['invalid'] }), 'unexpected'],
  ])('reports %j as %s, and keeps the keys for a retry', async (answer, kind) => {
    const fetch = backend({ '/auth/register': [answer, CREATED] })
    const repository = await prepared()

    await expect(failureOf(repository.createAccount(ACCOUNT))).resolves.toEqual({ kind })
    expect(useSessionStore().status).not.toBe('unlocked')
    expect(paths(fetch)).toEqual(['/auth/register'])

    await repository.createAccount(ACCOUNT)
    expect(crypto.prepareRegistration).toHaveBeenCalledTimes(1)
  })

  it('signs in when the answer was lost but the account was made', async () => {
    const fetch = backend({
      '/auth/register': [new TypeError('connection lost')],
      '/auth/login': [ok({ id: 'u1', token: 'recovered' })],
    })
    const repository = await prepared()

    await repository.createAccount(ACCOUNT)

    expect(JSON.parse(String(fetch.mock.calls[1]![1]!.body))).toEqual({
      email: 'budi@uangku.id',
      auth_key: 'AUTH',
    })
    expect(useSessionStore().accessToken).toBe('recovered')
    expect(keyring.session).toBe(crypto.session)
  })

  it('finds the account on a retry, after the first answer and sign-in both failed', async () => {
    backend({
      '/auth/register': [new TypeError('offline'), refusal(409, SIGN_UP_EXPIRED)],
      '/auth/login': [new TypeError('offline'), ok({ id: 'u1', token: 'recovered' })],
    })
    const repository = await prepared()

    await expect(failureOf(repository.createAccount(ACCOUNT))).resolves.toEqual({
      kind: 'unreachable',
    })
    await repository.createAccount(ACCOUNT)

    expect(useSessionStore().status).toBe('unlocked')
  })

  it('keeps the original failure when there is no such account', async () => {
    backend({
      '/auth/register': [refusal(500, 'Server Error')],
      '/auth/login': [refusal(400, 'Wrong email or credentials!')],
    })
    const repository = await prepared()

    await expect(failureOf(repository.createAccount(ACCOUNT))).resolves.toEqual({
      kind: 'unreachable',
    })
  })

  it('fails without prepared keys', async () => {
    const fetch = backend({})

    await expect(
      failureOf(new RegistrationRepositoryImpl().createAccount(ACCOUNT)),
    ).resolves.toEqual({ kind: 'unexpected' })
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('keys', () => {
  it('wipes keys that are discarded', async () => {
    const repository = await prepared()

    repository.discard()

    expect(crypto.session.destroy).toHaveBeenCalledOnce()
  })

  it('throws away keys that finish after a discard', async () => {
    const repository = new RegistrationRepositoryImpl()

    const preparing = repository.prepareKeys(PASSWORD)
    repository.discard()

    await expect(failureOf(preparing)).resolves.toEqual({ kind: 'unexpected' })
    expect(crypto.session.destroy).toHaveBeenCalledOnce()
  })

  it('reports a browser without WebCrypto', async () => {
    crypto.prepareRegistration.mockRejectedValueOnce(new crypto.UangkuCryptoError('NOT_AVAILABLE'))

    await expect(
      failureOf(new RegistrationRepositoryImpl().prepareKeys(PASSWORD)),
    ).resolves.toEqual({ kind: 'unsupportedBrowser' })
  })
})

describe('trustDevice', () => {
  afterEach(() => localStorage.clear())

  it.each([
    [true, 'ready'],
    [false, 'none'],
  ])('when told %s, leaves the new account %s to unlock offline', async (trusted, state) => {
    localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
    backend({ '/auth/register': [CREATED] })
    const repository = new RegistrationRepositoryImpl()
    await repository.prepareKeys(PASSWORD)
    await repository.createAccount(ACCOUNT)

    repository.trustDevice(trusted)

    expect(new OfflineVault().access().state).toBe(state)
  })
})

describe('the vault of a new account', () => {
  beforeEach(() => localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true'))
  afterEach(() => {
    localStorage.clear()
    vi.useRealTimers()
  })

  async function signUp() {
    backend({ '/auth/register': [CREATED] })
    const repository = new RegistrationRepositoryImpl()
    await repository.prepareKeys(PASSWORD)
    await repository.createAccount(ACCOUNT)
    return repository
  }

  it('counts the days from the sign-up, not from leaving the Emergency Kit', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const repository = await signUp()
    vi.setSystemTime(Date.now() + 31 * 24 * 60 * 60 * 1000)

    repository.trustDevice(true)

    expect(new OfflineVault().access()).toEqual({ state: 'expired' })
  })

  it('keeps the later contact of a sign-in from another tab', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const repository = await signUp()
    const day = 24 * 60 * 60 * 1000
    vi.setSystemTime(Date.now() + 20 * day)
    // The other tab, signed in to the same account.
    const vault = new OfflineVault()
    vault.trust(
      { ...ACCOUNT, id: 'u1', avatar: null, isPinEnabled: false, family: null },
      {
        salt: 'SALT',
        iterations: 600000,
        publicKey: 'PUB',
        wrappedPrivateKey: 'WRAPPED',
        signPublicKey: 'SIGN_PUB',
        wrappedSignPrivateKey: 'SIGN_WRAPPED',
      },
    )

    repository.trustDevice(true)

    vi.setSystemTime(Date.now() + 20 * day)
    expect(vault.access().state).toBe('ready')
  })

  it('ignores the Emergency Kit choice after another account takes over', async () => {
    const repository = await signUp()
    useSessionStore().unlock({
      id: 'u2',
      name: 'Ani',
      email: 'ani@uangku.id',
      avatar: null,
      isPinEnabled: false,
      family: null,
    })

    repository.trustDevice(true)

    expect(new OfflineVault().access()).toEqual({ state: 'none' })
    expect(new OfflineVault().isTrusted(ACCOUNT.email)).toBe(false)
  })

  it("replaces the previous account's at once", async () => {
    const vault = new OfflineVault()
    vault.trust(
      {
        ...ACCOUNT,
        id: 'old',
        email: 'old@uangku.id',
        avatar: null,
        isPinEnabled: false,
        family: null,
      },
      {
        salt: 's',
        iterations: 1,
        publicKey: 'p',
        wrappedPrivateKey: 'w',
        signPublicKey: 'sp',
        wrappedSignPrivateKey: 'sw',
      },
    )

    await signUp()

    expect(vault.access()).toEqual({ state: 'none' })
  })
})
