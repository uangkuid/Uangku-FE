import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { keyring } from '@/core/crypto/keyring'
import {
  envelope,
  headersOf,
  jsonResponse,
  stubFetch,
  tokenFor,
} from '@/core/network/__tests__/fakeFetch'
import { webauthn } from '@/core/platform/webauthn'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '../../domain/model/AuthError'
import { OFFLINE_PREVIEW_KEY } from '@/core/platform/offlineMode'
import { AuthRepositoryImpl } from '../AuthRepositoryImpl'
import { OFFLINE_VAULT_KEY, OfflineVault } from '../local/OfflineVault'
import { WRONG_CREDENTIALS } from '../remote/mappers'

const crypto = vi.hoisted(() => {
  class UangkuCryptoError extends Error {
    constructor(readonly code: string) {
      super(code)
    }
  }
  const session = { isDestroyed: false, destroy: vi.fn<() => void>() }
  const preparation = { destroy: vi.fn<() => void>() }
  // An "envelope" here is its context and plaintext, so a test sees what was sealed for what.
  const context = (c: {
    table: string
    recordId: string
    field: string
    scope: string
    revision: number
  }) => [c.table, c.recordId, c.field, c.scope, c.revision].join('|')
  return {
    UangkuCryptoError,
    session,
    preparation,
    prepareLogin: vi.fn<
      (...args: unknown[]) => Promise<{ authKey: string; preparation: typeof preparation }>
    >(async () => ({ authKey: 'AUTH', preparation })),
    completeLogin: vi.fn<(...args: unknown[]) => Promise<typeof session>>(async () => session),
    context,
  }
})

vi.mock('@uangku/core-crypto', () => ({
  UangkuCrypto: class {
    prepareLogin = crypto.prepareLogin
    completeLogin = crypto.completeLogin
    async sealEnvelope(_s: unknown, userId: string, _key: string, c: never, plaintext: string) {
      return `${userId}#${crypto.context(c)}#${plaintext}`
    }
    async envelopeSigner(envelope: string) {
      return envelope.split('#')[0]
    }
    async openEnvelope(_s: unknown, envelope: string, c: never) {
      const [, sealedFor, plaintext] = envelope.split('#')
      if (sealedFor !== crypto.context(c)) throw new Error('wrong context')
      return plaintext
    }
  },
  EnvelopeContextInput: class {
    constructor(
      readonly table: string,
      readonly recordId: string,
      readonly field: string,
      readonly scope: string,
      readonly revision: number,
    ) {}
  },
  UangkuCryptoError: crypto.UangkuCryptoError,
}))

const USER_DTO = {
  id: 'u1',
  name: 'Budi',
  email: 'budi@uangku.id',
  avatar: null,
  config: { is_pin_enabled: 1, start_date_month: null },
  family: { id: 'f1', role: 'Owner' },
}
const LOGIN = {
  id: 'u1',
  name: 'Budi',
  avatar: null,
  token: 'access',
  public_key: 'PUB',
  wrapped_private_key: 'WRAPPED',
  sign_public_key: 'SIGN_PUB',
  wrapped_sign_private_key: 'SIGN_WRAPPED',
}
const CREDENTIALS = {
  email: 'budi@uangku.id',
  password: 'pw',
  secretKey: 'UANGKU-ABC123-DEF456-GH789-JK012-MN345',
}

type Answer = { status?: number; body: unknown }

function backend(answers: Record<string, Answer | (() => Answer)>) {
  return stubFetch((path) => {
    const answer = answers[path.replace('/api', '')]
    if (!answer) throw new Error(`unexpected ${path}`)
    return typeof answer === 'function' ? answer() : answer
  })
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  keyring.clear()
})

describe('signIn', () => {
  const happy = {
    '/auth/salt': { body: envelope({ salt: 'SALT', iterations: 600000 }) },
    '/auth/login': { body: envelope(LOGIN) },
    '/user': { body: envelope(USER_DTO) },
  }

  it('derives the auth key, logs in as the web client and unlocks the keys', async () => {
    const fetchMock = backend(happy)

    const user = await new AuthRepositoryImpl().signIn(CREDENTIALS)

    expect(crypto.prepareLogin).toHaveBeenCalledWith('pw', CREDENTIALS.secretKey, 'SALT', 600000)
    const login = fetchMock.mock.calls.find(([url]) => url === '/api/auth/login')!
    expect(JSON.parse(login[1]!.body as string)).toEqual({
      email: 'budi@uangku.id',
      auth_key: 'AUTH',
    })
    expect(headersOf(login[1])['X-Client-Type']).toBe('web')
    // Envelope v3: the signing key is unwrapped too, and both public keys are proven against the
    // private ones.
    expect(crypto.completeLogin).toHaveBeenCalledWith(
      crypto.preparation,
      'WRAPPED',
      'PUB',
      'SIGN_WRAPPED',
      'SIGN_PUB',
    )

    expect(user).toEqual({
      id: 'u1',
      name: 'Budi',
      email: 'budi@uangku.id',
      avatar: null,
      isPinEnabled: true,
      family: { id: 'f1', role: 'Owner' },
    })
    const session = useSessionStore()
    expect(session.status).toBe('unlocked')
    expect(session.accessToken).toBe('access')
    // The keyring keeps the user id (the `kid` of what they sign), no longer a public key from the
    // response: the session carries its own, proven ones.
    expect(keyring.userId).toBe('u1')
    expect(keyring.session).toBe(crypto.session)
    expect(keyring.secretKey).toBe(CREDENTIALS.secretKey)
    keyring.clear()
    expect(keyring.secretKey).toBeNull()
  })

  it.each([
    [0, 'AUTH'],
    [2, null],
  ])('with %i passkeys, keeps %s as the proof for the offer', async (count, proof) => {
    vi.spyOn(webauthn, 'isSupported').mockReturnValueOnce(true)
    const config = { ...USER_DTO.config, passkey_count: count }
    backend({ ...happy, '/user': { body: envelope({ ...USER_DTO, config }) } })

    await new AuthRepositoryImpl().signIn(CREDENTIALS)

    expect(keyring.passwordProof).toBe(proof)
  })

  it('refuses public keys that do not match the account', async () => {
    backend(happy)
    crypto.completeLogin.mockRejectedValueOnce(new crypto.UangkuCryptoError('KEY_MISMATCH'))

    await expect(new AuthRepositoryImpl().signIn(CREDENTIALS)).rejects.toEqual(
      new AuthFailure({ kind: 'keysUnreadable' }),
    )
    expect(keyring.session).toBeNull()
  })

  it('maps wrong credentials and destroys the preparation', async () => {
    backend({
      ...happy,
      '/auth/login': { status: 400, body: envelope(null, 400, WRONG_CREDENTIALS) },
    })

    await expect(new AuthRepositoryImpl().signIn(CREDENTIALS)).rejects.toEqual(
      new AuthFailure({ kind: 'invalidCredentials' }),
    )
    expect(crypto.preparation.destroy).toHaveBeenCalled()
    expect(useSessionStore().status).toBe('unknown')
  })

  it('reports a blocked account with its message', async () => {
    const message = 'Akun Anda telah dinonaktifkan. Silakan hubungi dukungan.'
    backend({ ...happy, '/auth/login': { status: 400, body: envelope(null, 400, message) } })

    await expect(new AuthRepositoryImpl().signIn(CREDENTIALS)).rejects.toEqual(
      new AuthFailure({ kind: 'accountDisabled', message }),
    )
  })

  it('reports keys that cannot be opened', async () => {
    backend(happy)
    crypto.completeLogin.mockRejectedValueOnce(
      new crypto.UangkuCryptoError('INTEGRITY_CHECK_FAILURE'),
    )

    await expect(new AuthRepositoryImpl().signIn(CREDENTIALS)).rejects.toEqual(
      new AuthFailure({ kind: 'keysUnreadable' }),
    )
    expect(useSessionStore().accessToken).toBeNull()
  })
})

describe('unlocking without the server', () => {
  const online = {
    '/auth/salt': { body: envelope({ salt: 'SALT', iterations: 600000 }) },
    '/auth/login': { body: envelope(LOGIN) },
    '/user': { body: envelope(USER_DTO) },
  }
  const down = () => stubFetch(() => new TypeError('no network'))
  /** A new page load, on which the server did not answer. */
  function reloadOffline() {
    keyring.clear()
    setActivePinia(createPinia())
    const access = new OfflineVault().access()
    if (access.state === 'ready') useSessionStore().lock(access.user)
    crypto.prepareLogin.mockClear()
    crypto.completeLogin.mockClear()
    return down()
  }

  beforeEach(async () => {
    localStorage.setItem(OFFLINE_PREVIEW_KEY, 'true')
    backend(online)
    await new AuthRepositoryImpl().signIn(CREDENTIALS)
  })

  it('opens the keys the device kept, without a request', async () => {
    const fetchMock = reloadOffline()

    const user = await new AuthRepositoryImpl().signIn(CREDENTIALS)

    expect(user).toMatchObject({ id: 'u1', name: 'Budi' })
    expect(crypto.prepareLogin).toHaveBeenCalledWith('pw', CREDENTIALS.secretKey, 'SALT', 600000)
    expect(crypto.completeLogin).toHaveBeenCalledWith(
      crypto.preparation,
      'WRAPPED',
      'PUB',
      'SIGN_WRAPPED',
      'SIGN_PUB',
    )
    expect(fetchMock).not.toHaveBeenCalled()
    expect(keyring.userId).toBe('u1')
    expect(useSessionStore()).toMatchObject({ status: 'unlocked', offline: true })
  })

  it('asks for the Secret Key where the saved one is only for signing in online', async () => {
    const credentials = { ...CREDENTIALS, onlineOnly: true }
    const needed = new AuthFailure({ kind: 'secretKeyNeeded' })
    reloadOffline()
    await expect(new AuthRepositoryImpl().signIn(credentials)).rejects.toEqual(needed)
    expect(crypto.prepareLogin).not.toHaveBeenCalled()

    // Also when the server stops answering during the sign-in.
    useSessionStore().reset()
    await expect(new AuthRepositoryImpl().signIn(credentials)).rejects.toEqual(needed)
    expect(keyring.session).toBeNull()

    backend(online)
    await expect(new AuthRepositoryImpl().signIn(credentials)).resolves.toMatchObject({ id: 'u1' })
  })

  it('keeps no password, Secret Key or token', () => {
    const kept = localStorage.getItem(OFFLINE_VAULT_KEY)!

    expect(kept).not.toContain(CREDENTIALS.secretKey)
    expect(kept).not.toContain('"pw"')
    expect(kept).not.toContain('"access"')
  })

  it('refuses a wrong password', async () => {
    reloadOffline()
    crypto.completeLogin.mockRejectedValueOnce(
      new crypto.UangkuCryptoError('INTEGRITY_CHECK_FAILURE'),
    )

    await expect(new AuthRepositoryImpl().signIn(CREDENTIALS)).rejects.toEqual(
      new AuthFailure({ kind: 'wrongOffline' }),
    )
    expect(keyring.session).toBeNull()
    expect(useSessionStore().status).toBe('locked')
  })

  it('turns to the device when the server stops answering', async () => {
    useSessionStore().lock({ ...USER_DTO, isPinEnabled: true } as never)
    down()

    await new AuthRepositoryImpl().signIn(CREDENTIALS)

    expect(useSessionStore().status).toBe('unlocked')
  })

  it('waits five seconds for the salt before unlocking locally', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
        }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const session = useSessionStore()
    session.reset()

    const signingIn = new AuthRepositoryImpl().signIn(CREDENTIALS)
    await vi.advanceTimersByTimeAsync(4_999)
    expect(session.status).toBe('unknown')

    await vi.advanceTimersByTimeAsync(1)
    await expect(signingIn).resolves.toMatchObject({ id: 'u1' })
    expect(session).toMatchObject({ status: 'unlocked', offline: true })
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/api/auth/salt'])
  })

  it('does not unlock from a vault removed while the online attempt is pending', async () => {
    const session = useSessionStore()
    session.reset()
    stubFetch(() => {
      new OfflineVault().drop()
      return new TypeError('no network')
    })
    crypto.prepareLogin.mockClear()

    await expect(new AuthRepositoryImpl().signIn(CREDENTIALS)).rejects.toEqual(
      new AuthFailure({ kind: 'unreachable' }),
    )
    expect(crypto.prepareLogin).not.toHaveBeenCalled()
    expect(session.user).toBeNull()
  })

  it('does not when the server refuses the credentials', async () => {
    useSessionStore().lock({ ...USER_DTO, isPinEnabled: true } as never)
    backend({
      ...online,
      '/auth/login': { status: 400, body: envelope(null, 400, WRONG_CREDENTIALS) },
    })

    await expect(new AuthRepositoryImpl().signIn(CREDENTIALS)).rejects.toEqual(
      new AuthFailure({ kind: 'invalidCredentials' }),
    )
  })

  it('stays locked when the server ends the session while the keys are opening', async () => {
    reloadOffline()
    crypto.completeLogin.mockImplementationOnce(async () => {
      new OfflineVault().drop()
      return crypto.session
    })

    await expect(new AuthRepositoryImpl().signIn(CREDENTIALS)).rejects.toBeInstanceOf(AuthFailure)
    expect(crypto.session.destroy).toHaveBeenCalled()
    expect(keyring.session).toBeNull()
  })

  it('takes a sign-in with the server after signing out', async () => {
    backend({ '/auth/logout': { body: envelope(null) } })
    await new AuthRepositoryImpl().signOut()

    expect(new OfflineVault().access()).toEqual({ state: 'none' })
    expect(localStorage.getItem(OFFLINE_VAULT_KEY)).toBeNull()
  })

  it('leaves an unlocked session unlocked when a late answer confirms it', async () => {
    reloadOffline()
    await new AuthRepositoryImpl().signIn(CREDENTIALS)
    backend({
      '/auth/refresh-token': { body: envelope({ token: tokenFor('u1') }) },
      '/user': { body: envelope({ ...USER_DTO, name: 'Budi Santoso' }) },
    })

    await new AuthRepositoryImpl().restoreSession()

    expect(useSessionStore()).toMatchObject({ status: 'unlocked', offline: false })
    expect(useSessionStore().user?.name).toBe('Budi Santoso')
    expect(keyring.isUnlocked).toBe(true)
  })

  it('ends the session of a blocked account, however late the answer', async () => {
    reloadOffline()
    await new AuthRepositoryImpl().signIn(CREDENTIALS)
    backend({
      '/auth/refresh-token': { body: envelope({ token: tokenFor('u1') }) },
      '/user': { status: 403, body: envelope(null, 403, 'Akun dinonaktifkan') },
    })

    await expect(new AuthRepositoryImpl().restoreSession()).resolves.toBeNull()

    expect(useSessionStore()).toMatchObject({
      status: 'signedOut',
      notice: 'Akun dinonaktifkan',
      refused: true,
    })
    expect(keyring.isUnlocked).toBe(false)
  })

  it('does not count an offline unlock as a contact', async () => {
    const before = localStorage.getItem(OFFLINE_VAULT_KEY)
    reloadOffline()

    await new AuthRepositoryImpl().signIn(CREDENTIALS)

    expect(localStorage.getItem(OFFLINE_VAULT_KEY)).toBe(before)
  })

  it('takes the access away when the server says the account is blocked', async () => {
    keyring.clear()
    setActivePinia(createPinia())
    backend({
      ...online,
      '/auth/login': { status: 400, body: envelope(null, 400, 'Akun dinonaktifkan') },
    })
    await expect(new AuthRepositoryImpl().signIn(CREDENTIALS)).rejects.toEqual(
      new AuthFailure({ kind: 'accountDisabled', message: 'Akun dinonaktifkan' }),
    )

    down()
    await expect(new AuthRepositoryImpl().signIn(CREDENTIALS)).rejects.toEqual(
      new AuthFailure({ kind: 'unreachable' }),
    )
    expect(new OfflineVault().access()).toEqual({ state: 'none' })
  })

  it('takes the access away when signing out is answered with 403', async () => {
    backend({ '/auth/logout': { status: 403, body: envelope(null, 403, 'Akun dinonaktifkan') } })

    await new AuthRepositoryImpl().signOut()

    expect(new OfflineVault().access()).toEqual({ state: 'none' })
  })
})

describe('restoreSession', () => {
  it('refreshes, loads the profile and leaves the data locked', async () => {
    backend({
      '/auth/refresh-token': { body: envelope({ token: 'access' }) },
      '/user': { body: envelope(USER_DTO) },
    })

    const user = await new AuthRepositoryImpl().restoreSession()

    expect(user?.id).toBe('u1')
    expect(useSessionStore().status).toBe('locked')
  })

  it('returns null when there is no session', async () => {
    backend({ '/auth/refresh-token': { status: 401, body: envelope(null, 401, 'Invalid') } })

    await expect(new AuthRepositoryImpl().restoreSession()).resolves.toBeNull()
    expect(useSessionStore().status).toBe('signedOut')
  })

  it.each([
    ['sign-out', { status: 'signedOut', user: null }],
    ['account switch', { status: 'unlocked', user: { id: 'u2' } }],
  ] as const)('ignores a successful profile response after %s', async (change, left) => {
    const session = useSessionStore()
    let answerProfile: (response: Response) => void = () => {}
    const profile = new Promise<Response>((resolve) => {
      answerProfile = resolve
    })
    let profileRequested = () => {}
    const requested = new Promise<void>((resolve) => {
      profileRequested = resolve
    })
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input) => {
        if (input === '/api/auth/refresh-token') {
          return Promise.resolve(jsonResponse({ body: envelope({ token: tokenFor('u1') }) }))
        }
        if (input === '/api/user') {
          profileRequested()
          return profile
        }
        throw new Error(`unexpected ${input}`)
      }),
    )

    const restoring = new AuthRepositoryImpl().restoreSession()
    await requested
    session.clear()
    if (change === 'account switch') {
      session.setAccessToken(tokenFor('u2'))
      session.unlock({
        id: 'u2',
        name: 'Ani',
        email: 'ani@uangku.id',
        avatar: null,
        isPinEnabled: false,
        family: null,
      })
    }
    answerProfile(jsonResponse({ body: envelope(USER_DTO) }))

    await expect(restoring).resolves.toBeNull()
    expect(session).toMatchObject(left)
  })

  it('fails as unreachable without signing out when the server is down', async () => {
    backend({ '/auth/refresh-token': { status: 503, body: null } })

    await expect(new AuthRepositoryImpl().restoreSession()).rejects.toEqual(
      new AuthFailure({ kind: 'unreachable' }),
    )
  })
})

describe('signOut', () => {
  beforeEach(() => {
    const session = useSessionStore()
    session.setAccessToken('expired')
    session.lock({ ...USER_DTO, isPinEnabled: false, family: null })
  })

  it('logs out and clears the session', async () => {
    const fetchMock = backend({ '/auth/logout': { body: envelope(null) } })

    await new AuthRepositoryImpl().signOut()

    expect(headersOf(fetchMock.mock.calls[0]![1]).Authorization).toBe('Bearer expired')
    expect(useSessionStore().status).toBe('signedOut')
  })

  it('refreshes once and retries after a 401', async () => {
    let logouts = 0
    const fetchMock = backend({
      '/auth/logout': () =>
        ++logouts === 1
          ? { status: 401, body: envelope(null, 401, 'Unauthenticated.') }
          : { body: envelope(null) },
      '/auth/refresh-token': { body: envelope({ token: 'fresh' }) },
    })

    await new AuthRepositoryImpl().signOut()

    expect(logouts).toBe(2)
    expect(headersOf(fetchMock.mock.calls[2]![1]).Authorization).toBe('Bearer fresh')
    expect(useSessionStore().status).toBe('signedOut')
  })

  it('treats a refused refresh as already signed out', async () => {
    backend({
      '/auth/logout': { status: 401, body: envelope(null, 401, 'Unauthenticated.') },
      '/auth/refresh-token': { status: 401, body: envelope(null, 401, 'Invalid') },
    })

    await new AuthRepositoryImpl().signOut()

    expect(useSessionStore().status).toBe('signedOut')
  })

  it("clears only this tab on 403, the cookie being another account's", async () => {
    backend({
      '/auth/logout': {
        status: 403,
        body: envelope(null, 403, 'Refresh token does not belong to this user'),
      },
    })

    await new AuthRepositoryImpl().signOut()

    expect(useSessionStore().status).toBe('signedOut')
  })

  it('leaves another account signed in when the refresh finds its cookie', async () => {
    const fetchMock = backend({
      '/auth/logout': { status: 401, body: envelope(null, 401, 'Unauthenticated.') },
      '/auth/refresh-token': { body: envelope({ token: tokenFor('someone-else') }) },
    })

    await new AuthRepositoryImpl().signOut()

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(useSessionStore()).toMatchObject({ user: null, accessToken: null })
  })

  it('keeps the session when the server cannot be reached', async () => {
    backend({ '/auth/logout': { status: 502, body: null } })

    await expect(new AuthRepositoryImpl().signOut()).rejects.toEqual(
      new AuthFailure({ kind: 'unreachable' }),
    )
    expect(useSessionStore().status).toBe('locked')
  })
})

describe('updateAvatar', () => {
  const photo = new Blob(['x'], { type: 'image/jpeg' })

  function signedIn() {
    const session = useSessionStore()
    session.setAccessToken('access')
    session.unlock({
      id: 'u1',
      name: 'Budi',
      email: 'budi@uangku.id',
      avatar: null,
      isPinEnabled: false,
      family: null,
    })
  }

  it('posts the photo as the avatar field and shows the URL it gets back', async () => {
    signedIn()
    const fetchMock = backend({
      '/user/avatar': { body: envelope({ avatar: 'https://files/a.jpg' }) },
    })

    const url = await new AuthRepositoryImpl().updateAvatar(photo)

    expect(url).toBe('https://files/a.jpg')
    const [path, init = {}] = fetchMock.mock.calls[0]!
    expect(path).toBe('/api/user/avatar')
    expect(init.method).toBe('POST')
    expect((init.body as FormData).get('avatar')).toBeInstanceOf(Blob)
    expect(headersOf(init)['Authorization']).toBe('Bearer access')
    expect(headersOf(init)).not.toHaveProperty('Content-Type')
    expect(useSessionStore().user?.avatar).toBe('https://files/a.jpg')
  })

  it.each([400, 413])('reads a %i as a photo the server refused', async (status) => {
    signedIn()
    backend({
      '/user/avatar': { status, body: envelope({ avatar: ['too big'] }, status, 'Failed') },
    })

    await expect(new AuthRepositoryImpl().updateAvatar(photo)).rejects.toEqual(
      new AuthFailure({ kind: 'invalidPhoto' }),
    )
    expect(useSessionStore().user?.avatar).toBeNull()
  })

  it('reads a server that cannot be reached as unreachable', async () => {
    signedIn()
    backend({ '/user/avatar': { status: 502, body: null } })

    await expect(new AuthRepositoryImpl().updateAvatar(photo)).rejects.toEqual(
      new AuthFailure({ kind: 'unreachable' }),
    )
  })
})

describe('updateName', () => {
  function signedIn() {
    const session = useSessionStore()
    session.setAccessToken('access')
    session.unlock({
      id: 'u1',
      name: 'Budi',
      email: 'budi@uangku.id',
      avatar: null,
      isPinEnabled: false,
      family: null,
    })
  }

  it('puts the name and shows it once the server accepts it', async () => {
    signedIn()
    const fetchMock = backend({ '/user': { body: envelope({ name: 'Budi Santoso' }) } })

    await new AuthRepositoryImpl().updateName('Budi Santoso')

    const [path, init = {}] = fetchMock.mock.calls[0]!
    expect(path).toBe('/api/user')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body as string)).toEqual({ name: 'Budi Santoso' })
    expect(useSessionStore().user?.name).toBe('Budi Santoso')
  })

  it.each([
    [400, 'unexpected'],
    [500, 'unreachable'],
  ] as const)('keeps the old name on a %i, read as %s', async (status, kind) => {
    signedIn()
    backend({ '/user': { status, body: envelope({ name: ['bad'] }, status, 'Failed') } })

    await expect(new AuthRepositoryImpl().updateName('Budi Santoso')).rejects.toEqual(
      new AuthFailure({ kind }),
    )
    expect(useSessionStore().user?.name).toBe('Budi')
  })
})

describe('income day', () => {
  const SEALED = 'u1#user_configs|u1|start_date_month|u1|1#2000-01-25'
  const profile = (start_date_month: string | null) => ({
    '/user': { body: envelope({ ...USER_DTO, config: { is_pin_enabled: 0, start_date_month } }) },
  })

  beforeEach(() => {
    keyring.set(crypto.session as never, 'u1')
    useSessionStore().setAccessToken(tokenFor('u1'))
  })

  it('seals the day as an ISO date for the user config, and sends the envelope', async () => {
    const fetchMock = backend({ '/user/date': { body: envelope(null) } })

    await new AuthRepositoryImpl().updateIncomeDay(25)

    const [, init] = fetchMock.mock.calls[0]!
    expect(init!.method).toBe('PUT')
    expect(JSON.parse(init!.body as string)).toEqual({ date: SEALED })
  })

  it.each([
    [null, { state: 'unset' }],
    [SEALED, { state: 'set', day: 25 }],
    // Another field's envelope, another signer, and something that is no date.
    ['u1#wallets|u1|name|u1|1#2000-01-25', { state: 'unreadable' }],
    ['u2#user_configs|u1|start_date_month|u1|1#2000-01-25', { state: 'unreadable' }],
    ['u1#user_configs|u1|start_date_month|u1|1#25', { state: 'unreadable' }],
  ])('reads %s', async (stored, expected) => {
    backend(profile(stored))

    expect(await new AuthRepositoryImpl().readIncomeDay()).toEqual(expected)
  })
})
