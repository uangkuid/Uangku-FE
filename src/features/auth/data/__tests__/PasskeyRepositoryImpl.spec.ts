import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { keyring } from '@/core/crypto/keyring'
import type { User } from '@/core/model'
import { envelope, stubFetch, type FakeResponse } from '@/core/network/__tests__/fakeFetch'
import { type PasskeyAssertion, webauthn } from '@/core/platform/webauthn'
import { useSessionStore } from '@/core/session/sessionStore'
import { OfflineVault } from '../local/OfflineVault'
import {
  CHALLENGE_FRESH_MS,
  PASSKEY_USED_STORAGE_KEY,
  PasskeyRepositoryImpl,
} from '../PasskeyRepositoryImpl'

const crypto = vi.hoisted(() => ({
  UangkuCryptoError: class extends Error {
    constructor(readonly code: string) {
      super(code)
    }
  },
  openPasskeyUnlock: vi.fn<(prf: Uint8Array, ...parts: string[]) => Promise<unknown>>(),
}))
vi.mock('@uangku/core-crypto', () => ({
  UangkuCrypto: class {
    passkeyPrfInput = new Uint8Array([1])
    openPasskeyUnlock = crypto.openPasskeyUnlock
  },
  UangkuCryptoError: crypto.UangkuCryptoError,
}))

const USER: User = {
  id: 'u1',
  name: 'Budi',
  email: 'budi@uangku.id',
  avatar: null,
  isPinEnabled: false,
  family: null,
}
const VAULT = {
  salt: 'salt',
  iterations: 600_000,
  public_key: 'pub',
  wrapped_private_key: 'wrapped',
  sign_public_key: 'sign-pub',
  wrapped_sign_private_key: 'sign-wrapped',
  passkey_wrapped_private_key: 'passkey-wrapped',
  passkey_wrapped_sign_private_key: 'passkey-sign-wrapped',
}
const CREDENTIAL = { id: 'credential' } as PasskeyAssertion['credential']
const refused = (status: number, reason: string): FakeResponse => ({
  status,
  body: envelope({ reason }, status, 'Refused'),
})

let requests: { path: string; body: Record<string, unknown> }[]
let challenges: number
let repository: PasskeyRepositoryImpl
let prf: Uint8Array | null
const use = vi.spyOn(webauthn, 'use')
const forgetUnknown = vi.spyOn(webauthn, 'forgetUnknown').mockReturnValue()
vi.spyOn(webauthn, 'isSupported').mockReturnValue(true)

function server(answer?: FakeResponse) {
  requests = []
  challenges = 0
  stubFetch((url, init) => {
    const path = url.replace('/api', '')
    requests.push({ path, body: JSON.parse(String(init.body ?? '{}')) })
    if (path === '/user') {
      return {
        body: envelope({
          ...USER,
          config: { is_pin_enabled: 0, start_date_month: null },
        }),
      }
    }
    if (path.endsWith('/options')) {
      challenges += 1
      return {
        body: envelope({
          challenge_id: `challenge-${challenges}`,
          options: { challenge: 'AA', rpId: 'orata.id' },
        }),
      }
    }
    if (answer) return answer
    return { body: envelope(path.endsWith('/login') ? { ...VAULT, id: 'u1', token: 't' } : VAULT) }
  })
}
const sent = (path: string) => requests.filter((request) => request.path === path)

beforeEach(() => {
  setActivePinia(createPinia())
  repository = new PasskeyRepositoryImpl(new OfflineVault())
  prf = new Uint8Array(32).fill(7)
  use.mockReset().mockImplementation(async () => ({ credential: CREDENTIAL, prfOutput: prf }))
  forgetUnknown.mockClear()
  crypto.openPasskeyUnlock
    .mockReset()
    .mockImplementation(async () => ({ isDestroyed: false, destroy: vi.fn<() => void>() }))
  server()
})

afterEach(() => {
  keyring.clear()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('signIn', () => {
  it('opens the session with the keys the passkey unwraps', async () => {
    const onUsed = vi.fn<() => void>()

    expect(await repository.signIn({ onUsed })).toEqual({ kind: 'signedIn', user: USER })

    expect(sent('/auth/passkey/login')[0]!.body).toEqual({
      challenge_id: 'challenge-1',
      credential: CREDENTIAL,
      can_unlock: true,
    })
    expect(crypto.openPasskeyUnlock).toHaveBeenCalledWith(
      prf,
      'passkey-wrapped',
      'pub',
      'passkey-sign-wrapped',
      'sign-pub',
    )
    expect(onUsed).toHaveBeenCalledOnce()
    expect(useSessionStore()).toMatchObject({ status: 'unlocked', accessToken: 't' })
    expect(keyring.isUnlocked).toBe(true)
    expect(keyring.secretKey).toBeNull()
    expect(keyring.wrappedKeys?.wrappedPrivateKey).toBe('wrapped')
    expect(localStorage.getItem(PASSKEY_USED_STORAGE_KEY)).toBe('u1')
    // The secret of the passkey does not outlive the call.
    expect(prf!.every((byte) => byte === 0)).toBe(true)
  })

  it('starts no session when the passkey gives nothing to open the data with', async () => {
    prf = null
    server({ body: envelope({ email: USER.email }) })

    expect(await repository.signIn()).toEqual({ kind: 'passwordNeeded', email: USER.email })

    expect(sent('/auth/passkey/login')[0]!.body.can_unlock).toBe(false)
    expect(useSessionStore().status).toBe('unknown')
    expect(localStorage.getItem(PASSKEY_USED_STORAGE_KEY)).toBeNull()
  })

  it('uses the challenge that was ready once, and none that is old', async () => {
    vi.useFakeTimers()
    await repository.prepare('signIn')
    await repository.signIn()
    expect(sent('/auth/passkey/login/options')).toHaveLength(1)

    await repository.prepare('signIn')
    vi.advanceTimersByTime(CHALLENGE_FRESH_MS)
    await repository.signIn()
    await repository.signIn()
    expect(sent('/auth/passkey/login').map(({ body }) => body.challenge_id)).toEqual([
      'challenge-1',
      'challenge-3',
      'challenge-4',
    ])
  })

  it.each([
    [refused(410, 'passkey_unknown'), { kind: 'passkeyUnknown' }],
    [refused(400, 'passkey_invalid'), { kind: 'passkeyFailed' }],
    [refused(503, 'passkey_unavailable'), { kind: 'passkeyUnavailable' }],
    [
      { status: 400, body: envelope(null, 400, 'Dinonaktifkan') },
      { kind: 'accountDisabled', message: 'Dinonaktifkan' },
    ],
    [
      { status: 429, body: { message: 'Too Many Attempts.' }, headers: { 'Retry-After': '30' } },
      { kind: 'rateLimited', retryAfter: 30 },
    ],
  ] as [FakeResponse, object][])('maps a refusal %#', async (answer, error) => {
    server(answer)

    await expect(repository.signIn()).rejects.toMatchObject({ error })

    expect(useSessionStore().status).toBe('unknown')
    expect(prf!.every((byte) => byte === 0)).toBe(true)
  })

  it('lets the password manager drop a passkey the server does not know', async () => {
    server(refused(410, 'passkey_unknown'))
    await repository.signIn().catch(() => undefined)
    expect(forgetUnknown).toHaveBeenCalledExactlyOnceWith('orata.id', 'credential')
  })

  it('sends nothing when the dialog is closed', async () => {
    use.mockRejectedValue(new DOMException('Closed', 'NotAllowedError'))

    await expect(repository.signIn()).rejects.toMatchObject({ error: { kind: 'passkeyFailed' } })

    expect(sent('/auth/passkey/login')).toEqual([])
  })

  it('never opens keys that do not match', async () => {
    crypto.openPasskeyUnlock.mockRejectedValue(new crypto.UangkuCryptoError('KEY_MISMATCH'))

    await expect(repository.signIn()).rejects.toMatchObject({ error: { kind: 'keysUnreadable' } })

    expect(keyring.isUnlocked).toBe(false)
  })
})

describe('unlock', () => {
  beforeEach(() => {
    const session = useSessionStore()
    session.setAccessToken('access')
    session.lock(USER)
    localStorage.setItem(PASSKEY_USED_STORAGE_KEY, USER.id)
  })

  it('is offered to the user who used a passkey here, with a connection', () => {
    expect(repository.canUnlock()).toBe(true)

    localStorage.setItem(PASSKEY_USED_STORAGE_KEY, 'someone-else')
    expect(repository.canUnlock()).toBe(false)

    localStorage.setItem(PASSKEY_USED_STORAGE_KEY, USER.id)
    useSessionStore().reset()
    useSessionStore().lock(USER)
    expect(useSessionStore().offline).toBe(true)
    expect(repository.canUnlock()).toBe(false)
  })

  it('unlocks the session it already has', async () => {
    expect(await repository.unlock()).toEqual(USER)

    expect(useSessionStore()).toMatchObject({ status: 'unlocked', accessToken: 'access' })
    expect(keyring.userId).toBe(USER.id)
    expect(sent('/auth/passkey/unlock')[0]!.body).toEqual({
      challenge_id: 'challenge-1',
      credential: CREDENTIAL,
    })
  })

  it('stops offering a passkey that gives nothing to open the data with', async () => {
    prf = null

    await expect(repository.unlock()).rejects.toMatchObject({
      error: { kind: 'passkeyCannotUnlock' },
    })

    expect(repository.canUnlock()).toBe(false)
    expect(sent('/auth/passkey/unlock')).toEqual([])
  })

  it('stops offering one the account no longer has, but leaves it in the password manager', async () => {
    server(refused(410, 'passkey_unknown'))

    await expect(repository.unlock()).rejects.toMatchObject({ error: { kind: 'passkeyUnknown' } })

    expect(repository.canUnlock()).toBe(false)
    // It may be the passkey of another account.
    expect(forgetUnknown).not.toHaveBeenCalled()
  })

  it('keeps offering it after a failure that may pass', async () => {
    server(refused(400, 'passkey_invalid'))
    await expect(repository.unlock()).rejects.toMatchObject({ error: { kind: 'passkeyFailed' } })
    expect(repository.canUnlock()).toBe(true)
  })

  it('leaves a session that ended meanwhile alone', async () => {
    const destroy = vi.fn<() => void>()
    crypto.openPasskeyUnlock.mockImplementation(async () => {
      useSessionStore().clear()
      return { isDestroyed: false, destroy }
    })

    await expect(repository.unlock()).rejects.toMatchObject({ error: { kind: 'unexpected' } })

    expect(destroy).toHaveBeenCalledOnce()
    expect(keyring.isUnlocked).toBe(false)
  })
})
