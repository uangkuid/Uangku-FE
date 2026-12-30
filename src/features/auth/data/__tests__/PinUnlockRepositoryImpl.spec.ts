import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { UnlockedSession } from '@uangku/core-crypto'
import { keyring } from '@/core/crypto/keyring'
import type { User } from '@/core/model'
import { envelope, stubFetch, type FakeResponse } from '@/core/network/__tests__/fakeFetch'
import { useSessionStore } from '@/core/session/sessionStore'
import type { DeviceKeyStore } from '../local/DeviceKeyStore'
import { PIN_UNLOCK_STORAGE_KEY, PinUnlockStorage } from '../local/PinUnlockStorage'
import { SecretKeyStorage } from '../local/SecretKeyStorage'
import { OFFER_PAUSE_MS, PinUnlockRepositoryImpl } from '../PinUnlockRepositoryImpl'

const crypto = vi.hoisted(() => ({
  UangkuCryptoError: class extends Error {
    constructor(readonly code: string) {
      super(code)
    }
  },
  sealPinUnlock: vi.fn<(session: unknown, pin: string, secret: string) => Promise<string>>(),
  openPinUnlock: vi.fn<(...parts: string[]) => Promise<unknown>>(),
}))
vi.mock('@uangku/core-crypto', () => ({
  UangkuCrypto: class {
    sealPinUnlock = crypto.sealPinUnlock
    openPinUnlock = crypto.openPinUnlock
  },
  UangkuCryptoError: crypto.UangkuCryptoError,
}))

const KEY = 'ORATA-ABC123-DEF456-GH789-JK012-MN345'
const PIN = '246810'
const DAY = 24 * 60 * 60 * 1000
const USER: User = {
  id: 'u1',
  name: 'Budi',
  email: 'budi@uangku.id',
  avatar: null,
  isPinEnabled: true,
  family: null,
}

const fakeSession = () =>
  ({
    isDestroyed: false,
    canSealPin: true,
    destroy: vi.fn<() => void>(),
  }) as unknown as UnlockedSession

const ok: FakeResponse = { body: envelope(null) }
const UNLOCKED: FakeResponse = {
  body: envelope({
    secret: 'server-secret',
    public_key: 'pub',
    wrapped_private_key: 'wrapped',
    sign_public_key: 'sign-pub',
    wrapped_sign_private_key: 'sign-wrapped',
  }),
}
const refused = (status: number, data: unknown): FakeResponse => ({
  status,
  body: envelope(data, status, 'Refused'),
})

let devices = 0
/** The requests made, e.g. `POST /auth/pin/devices`. */
let requests: string[] = []
const lastRequest = () => requests[requests.length - 1]
function server(
  answers: { add?: FakeResponse; unlock?: FakeResponse; remove?: FakeResponse } = {},
) {
  requests = []
  return stubFetch((url, { method = 'GET' }) => {
    const path = url.replace('/api', '')
    requests.push(`${method} ${path}`)
    if (method === 'DELETE') return answers.remove ?? ok
    if (path.endsWith('/unlock')) return answers.unlock ?? UNLOCKED
    devices += 1
    return (
      answers.add ?? {
        body: envelope({
          id: `device-${devices}`,
          secret: 'server-secret',
          expires_at: new Date(Date.now() + 30 * DAY).toISOString(),
        }),
      }
    )
  })
}

let deviceKeys: Map<string, CryptoKey>
let secretKeys: SecretKeyStorage
let repository: PinUnlockRepositoryImpl

beforeEach(async () => {
  setActivePinia(createPinia())
  deviceKeys = new Map()
  devices = 0
  const store: DeviceKeyStore = {
    get: async (kid) => deviceKeys.get(kid) ?? null,
    put: async (kid, key) => void deviceKeys.set(kid, key),
    delete: async (kid) => void deviceKeys.delete(kid),
  }
  secretKeys = new SecretKeyStorage(store)
  repository = new PinUnlockRepositoryImpl(secretKeys, new PinUnlockStorage(store))
  await secretKeys.remember(USER.email, KEY)
  crypto.sealPinUnlock.mockReset().mockResolvedValue('sealed-unlock-key')
  crypto.openPinUnlock.mockReset().mockImplementation(async () => fakeSession())
  signedIn()
  server()
})

afterEach(() => {
  keyring.clear()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function signedIn(user = USER) {
  const session = useSessionStore()
  session.setAccessToken('access')
  session.unlock(user)
  keyring.set(fakeSession(), user.id, KEY)
}

/** After a reload: the session is alive, the keys are gone. */
function reload(user = USER) {
  keyring.clear()
  useSessionStore().lock(user)
}

const stored = () => localStorage.getItem(PIN_UNLOCK_STORAGE_KEY)

describe('enrol', () => {
  it('keeps neither the PIN, the secret nor the sealed key as text', async () => {
    await repository.enrol(PIN)

    expect(crypto.sealPinUnlock).toHaveBeenCalledExactlyOnceWith(
      keyring.session,
      PIN,
      'server-secret',
    )
    for (const text of [PIN, 'server-secret', 'sealed-unlock-key', KEY]) {
      expect(JSON.stringify(localStorage)).not.toContain(text)
    }
    expect([...deviceKeys.values()].every((key) => !key.extractable)).toBe(true)
    expect(repository.isEnrolled()).toBe(true)
  })

  it('replaces an earlier enrolment, on the server too', async () => {
    await repository.enrol(PIN)
    await repository.enrol(PIN)

    expect(JSON.parse(stored()!).deviceId).toBe('device-2')
    expect(lastRequest()).toBe('DELETE /auth/pin/devices/device-1')
    // The Secret Key's and this one's.
    expect(deviceKeys.size).toBe(2)
  })

  it('says how many tries a wrong PIN leaves, and keeps nothing', async () => {
    server({ add: refused(400, { reason: 'invalid_pin', attempts_left: 4 }) })

    await expect(repository.enrol(PIN)).rejects.toMatchObject({
      error: { kind: 'wrongPin', attemptsLeft: 4 },
    })
    expect(stored()).toBeNull()
  })

  it('says when the PIN is blocked', async () => {
    server({ add: refused(400, { reason: 'pin_blocked', attempts_left: 0 }) })

    await expect(repository.enrol(PIN)).rejects.toMatchObject({ error: { kind: 'pinBlocked' } })
  })

  it('keeps nothing when the session ends meanwhile', async () => {
    crypto.sealPinUnlock.mockImplementationOnce(async () => {
      useSessionStore().clear()
      return 'sealed-unlock-key'
    })

    await expect(repository.enrol(PIN)).rejects.toBeInstanceOf(Error)
    expect(stored()).toBeNull()
  })

  it('takes the device back from the server when it cannot be kept here', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })

    await expect(repository.enrol(PIN)).rejects.toBeInstanceOf(Error)
    vi.restoreAllMocks()

    expect(lastRequest()).toBe('DELETE /auth/pin/devices/device-1')
    expect(deviceKeys.size).toBe(1)
  })

  it('is only for an unlocked user with a PIN, on a device that remembers their key', async () => {
    expect(repository.canEnrol()).toBe(true)

    signedIn({ ...USER, isPinEnabled: false })
    expect(repository.canEnrol()).toBe(false)

    signedIn()
    await secretKeys.forget(USER.email)
    expect(repository.canEnrol()).toBe(false)
  })
})

describe('unlock', () => {
  beforeEach(async () => {
    await repository.enrol(PIN)
    reload()
  })

  it('opens the session with the keys of the answer', async () => {
    expect(repository.canUnlock()).toBe(true)

    await expect(repository.unlock(PIN)).resolves.toEqual(USER)

    expect(crypto.openPinUnlock).toHaveBeenCalledExactlyOnceWith(
      'sealed-unlock-key',
      PIN,
      'server-secret',
      'wrapped',
      'pub',
      'sign-wrapped',
      'sign-pub',
    )
    expect(useSessionStore().status).toBe('unlocked')
    expect(keyring).toMatchObject({ isUnlocked: true, userId: 'u1', secretKey: KEY })
    // It never renews the 30 days.
    expect(JSON.parse(stored()!).deviceId).toBe('device-1')
    expect(devices).toBe(1)
  })

  it('stays enrolled after a wrong PIN', async () => {
    server({ unlock: refused(400, { reason: 'invalid_pin', attempts_left: 2 }) })

    await expect(repository.unlock('000000')).rejects.toMatchObject({
      error: { kind: 'wrongPin', attemptsLeft: 2 },
    })
    expect(useSessionStore().status).toBe('locked')
    expect(repository.canUnlock()).toBe(true)
  })

  it.each([
    ['pin_blocked', 'pinBlocked'],
    ['device_gone', 'pinUnlockGone'],
  ])('leaves only the password after a 410 %s', async (reason, kind) => {
    server({ unlock: refused(410, { reason }) })

    await expect(repository.unlock(PIN)).rejects.toMatchObject({ error: { kind } })
    await flushPromises()

    expect(repository.canUnlock()).toBe(false)
    expect(stored()).toBeNull()
    expect(deviceKeys.size).toBe(1)
  })

  it('drops a sealed key that no longer opens', async () => {
    crypto.openPinUnlock.mockRejectedValueOnce(
      new crypto.UangkuCryptoError('INTEGRITY_CHECK_FAILURE'),
    )

    await expect(repository.unlock(PIN)).rejects.toMatchObject({ error: { kind: 'pinUnlockGone' } })
    expect(repository.canUnlock()).toBe(false)
  })

  it.each([
    ['no answer', { status: 503, body: envelope(null, 503) }, 'unreachable'],
    ['too many requests', { status: 429, body: envelope(null, 429) }, 'rateLimited'],
  ])('stays enrolled after %s', async (_, answer, kind) => {
    server({ unlock: answer })

    await expect(repository.unlock(PIN)).rejects.toMatchObject({ error: { kind } })
    expect(repository.canUnlock()).toBe(true)
  })

  it('costs no guess when the device key is gone', async () => {
    deviceKeys.clear()
    server()

    await expect(repository.unlock(PIN)).rejects.toMatchObject({ error: { kind: 'pinUnlockGone' } })
    expect(requests.filter((request) => request.startsWith('POST'))).toEqual([])
  })

  it('destroys the keys when the session ended while they were opening', async () => {
    const opened = fakeSession()
    crypto.openPinUnlock.mockImplementationOnce(async () => {
      useSessionStore().clear()
      return opened
    })

    await expect(repository.unlock(PIN)).rejects.toBeInstanceOf(Error)
    expect(opened.destroy).toHaveBeenCalled()
    expect(keyring.session).toBeNull()
    expect(useSessionStore().status).toBe('signedOut')
  })

  it('is not for another account, after 30 days, without the PIN, the key or a connection', async () => {
    reload({ ...USER, id: 'u2' })
    expect(repository.canUnlock()).toBe(false)
    reload({ ...USER, isPinEnabled: false })
    expect(repository.canUnlock()).toBe(false)

    reload()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 30 * DAY)
    expect(repository.canUnlock()).toBe(false)
    vi.useRealTimers()
    expect(repository.canUnlock()).toBe(true)

    useSessionStore().accessToken = null
    expect(repository.canUnlock()).toBe(false)
    useSessionStore().setAccessToken('access')

    await secretKeys.forget(USER.email)
    expect(repository.canUnlock()).toBe(false)
  })
})

describe('revoke', () => {
  it('ends the enrolment on the server, then on the device', async () => {
    await repository.enrol(PIN)

    await repository.revoke()

    expect(lastRequest()).toBe('DELETE /auth/pin/devices/device-1')
    expect(stored()).toBeNull()
  })

  it('keeps it until the sign-out worked when the server does not answer', async () => {
    await repository.enrol(PIN)
    server({ remove: { status: 503, body: envelope(null, 503) } })

    const forget = await repository.revoke()
    expect(repository.isEnrolled()).toBe(true)

    useSessionStore().clear()
    await forget()
    expect(stored()).toBeNull()
  })

  it("asks the server nothing without one, and leaves another account's", async () => {
    await repository.enrol(PIN)
    signedIn({ ...USER, id: 'u2' })
    server()

    await (
      await repository.revoke()
    )()

    expect(requests).toEqual([])
    expect(stored()).not.toBeNull()
  })
})

describe('prepareForget', () => {
  it('forgets the device only when told to, without asking the server', async () => {
    await repository.enrol(PIN)
    repository.declineOffer()
    requests = []

    const forget = repository.prepareForget()
    expect(stored()).not.toBeNull()
    await forget()

    expect(stored()).toBeNull()
    expect(repository.isOfferDeclined()).toBe(false)
    expect(requests).toEqual([])
  })

  it("leaves another account's enrolment, also one signed in meanwhile", async () => {
    await repository.enrol(PIN)

    signedIn({ ...USER, id: 'u2' })
    await repository.prepareForget()()

    expect(stored()).not.toBeNull()
  })
})

describe('dropUntrusted', () => {
  it('ends an enrolment only once its Secret Key is no longer remembered', async () => {
    await repository.enrol(PIN)
    await repository.dropUntrusted()
    expect(stored()).not.toBeNull()

    await secretKeys.remember('ani@uangku.id', KEY)
    await repository.dropUntrusted()
    expect(stored()).toBeNull()
    expect(lastRequest()).toBe('DELETE /auth/pin/devices/device-1')
  })
})

describe('the offer', () => {
  it('pauses for this user after "Not now", until it is over or they sign out', async () => {
    repository.declineOffer()
    expect(repository.isOfferDeclined()).toBe(true)
    signedIn({ ...USER, id: 'u2' })
    expect(repository.isOfferDeclined()).toBe(false)

    signedIn()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + OFFER_PAUSE_MS)
    expect(repository.isOfferDeclined()).toBe(false)
    vi.useRealTimers()

    await (
      await repository.revoke()
    )()
    expect(repository.isOfferDeclined()).toBe(false)
  })
})

it('does not enrol a session opened with a passkey, which cannot seal a PIN', () => {
  const opened = { isDestroyed: false, canSealPin: false, destroy: vi.fn<() => void>() }
  keyring.set(opened as unknown as UnlockedSession, USER.id)

  expect(repository.canEnrol()).toBe(false)
})
