import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { UnlockedSession } from '@uangku/core-crypto'
import { keyring } from '@/core/crypto/keyring'
import type { User } from '@/core/model'
import { envelope, stubFetch, type FakeResponse } from '@/core/network/__tests__/fakeFetch'
import { type NewPasskey, webauthn } from '@/core/platform/webauthn'
import { useSessionStore } from '@/core/session/sessionStore'
import { ManagePasskeyRepositoryImpl } from '../ManagePasskeyRepositoryImpl'
import { CHALLENGE_FRESH_MS, PASSKEY_USED_STORAGE_KEY } from '../PasskeyRepositoryImpl'

const { crypto } = vi.hoisted(() => ({
  crypto: {
    passkeyPrfInput: new Uint8Array([1]),
    prepareLogin: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    sealPasskeyUnlock: vi.fn<(session: unknown, prf: Uint8Array) => Promise<unknown>>(),
  },
}))
vi.mock('@/core/crypto/uangkuCrypto', () => ({ uangkuCrypto: () => crypto }))

const USER: User = {
  id: 'u1',
  name: 'Budi',
  email: 'budi@uangku.id',
  avatar: null,
  isPinEnabled: false,
  family: null,
}
const ROW = {
  id: 'p1',
  credential_id: 'credential',
  name: 'Windows Hello',
  created_at: '2026-12-02T09:00:00+07:00',
  last_used_at: null,
}
const CREDENTIAL = {
  id: 'credential',
  authenticatorAttachment: 'platform',
  response: { clientDataJSON: 'a', attestationObject: 'b', transports: ['internal'] },
  clientExtensionResults: {},
} as unknown as NewPasskey['credential']
const refused = (status: number, reason: string): FakeResponse => ({
  status,
  body: envelope({ reason }, status, 'Refused'),
})

let requests: { route: string; body: Record<string, unknown> }[]
let answers: Record<string, FakeResponse | Error>
let output: Uint8Array | null
let prfEnabled: boolean
let repository: ManagePasskeyRepositoryImpl
const create = vi.spyOn(webauthn, 'create')
const use = vi.spyOn(webauthn, 'use')
const forgetUnknown = vi.spyOn(webauthn, 'forgetUnknown').mockReturnValue()
const sent = (route: string) => requests.filter((request) => request.route === route)

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().unlock(USER)
  useSessionStore().setAccessToken('t')
  keyring.set(
    { isDestroyed: false, destroy: vi.fn<() => void>() } as unknown as UnlockedSession,
    USER.id,
    'ORATA-KEY',
    { publicKey: 'p', wrappedPrivateKey: 'w', signPublicKey: 's', wrappedSignPrivateKey: 'x' },
  )
  repository = new ManagePasskeyRepositoryImpl()
  requests = []
  let challenges = 0
  answers = {
    'POST /user/passkeys': { body: envelope(ROW) },
    'GET /user/passkeys': { body: envelope({ passkeys: [], max: 10 }) },
    'POST /auth/salt': { body: envelope({ salt: 'salt', iterations: 600_000 }) },
  }
  stubFetch((url, init) => {
    const route = `${init.method ?? 'GET'} ${url.replace('/api', '')}`
    requests.push({ route, body: JSON.parse(String(init.body ?? '{}')) })
    if (answers[route]) return answers[route]
    if (!route.endsWith('/options')) return { body: envelope(null) }
    challenges += 1
    return {
      body: envelope({
        challenge_id: `challenge-${challenges}`,
        grant: 'grant',
        options: { challenge: `c${challenges}`, rp: { id: 'orata.id', name: 'Orata' } },
      }),
    }
  })
  output = new Uint8Array(32).fill(7)
  prfEnabled = true
  create.mockReset().mockImplementation(async () => ({
    credential: CREDENTIAL,
    prfOutput: output,
    prfEnabled,
    aaguid: '08987058-cadc-4b81-b6e1-30de50dcbe96',
  }))
  use.mockReset().mockImplementation(async () => ({
    credential: {} as never,
    prfOutput: new Uint8Array(32).fill(9),
  }))
  forgetUnknown.mockClear()
  crypto.prepareLogin
    .mockReset()
    .mockResolvedValue({ authKey: 'auth', preparation: { destroy: vi.fn<() => void>() } })
  crypto.sealPasskeyUnlock
    .mockReset()
    .mockResolvedValue({ wrappedPrivateKeyBase64: 'k', wrappedSignPrivateKeyBase64: 'sk' })
})

afterEach(() => {
  keyring.clear()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('list', () => {
  it('puts the newest first', async () => {
    const newer = { ...ROW, id: 'p2', created_at: '2026-12-20T09:00:00+07:00' }
    answers['GET /user/passkeys'] = { body: envelope({ passkeys: [ROW, newer], max: 10 }) }

    const { passkeys, max } = await repository.list()

    expect(passkeys.map(({ id }) => id)).toEqual(['p2', 'p1'])
    expect(max).toBe(10)
  })
})

it('forgets that this browser has used a passkey once none is left', async () => {
  localStorage.setItem(PASSKEY_USED_STORAGE_KEY, 'u1')
  await repository.list()
  expect(localStorage.getItem(PASSKEY_USED_STORAGE_KEY)).toBeNull()
})

describe('prove', () => {
  it('uses the Secret Key of the tab, or else the typed one', async () => {
    expect(await repository.prove('password', 'TYPED')).toBe('auth')
    expect(crypto.prepareLogin).toHaveBeenLastCalledWith('password', 'ORATA-KEY', 'salt', 600_000)

    keyring.set(keyring.session!, USER.id, null, keyring.wrappedKeys!)
    await repository.prove('password', 'TYPED')
    expect(crypto.prepareLogin).toHaveBeenLastCalledWith('password', 'TYPED', 'salt', 600_000)
  })
})

describe('the code', () => {
  it.each([
    ['code_invalid', 'wrongCode'],
    ['code_expired', 'codeExpired'],
    ['code_burned', 'codeBurned'],
  ])('maps %s', async (reason, kind) => {
    answers['POST /user/passkeys/options'] = refused(400, reason)
    await expect(repository.start('1', 'u')).rejects.toMatchObject({ error: { kind } })
  })

  it('says that the password is wrong', async () => {
    answers['POST /user/passkeys/code'] = refused(400, 'invalid_credentials')
    await expect(repository.requestAddCode('auth')).rejects.toMatchObject({
      error: { kind: 'wrongPassword' },
    })
  })
})

describe('create', () => {
  it('seals the keys for the passkey, saves it, and sends nothing of what it gave', async () => {
    const onUsed = vi.fn<() => void>()
    const grant = await repository.start('123456', 'uuid')

    expect(await repository.create(grant, { onUsed })).toMatchObject({
      kind: 'added',
      passkey: { id: 'p1', name: 'Windows Hello', lastUsedAt: null },
    })

    expect(sent('POST /user/passkeys')[0]!.body).toEqual({
      challenge_id: 'challenge-1',
      credential: CREDENTIAL,
      name: 'Windows Hello',
      wrapped_private_key: 'k',
      wrapped_sign_private_key: 'sk',
    })
    expect(onUsed).toHaveBeenCalledOnce()
    expect(output!.every((byte) => byte === 0)).toBe(true)
    expect(localStorage.getItem(PASSKEY_USED_STORAGE_KEY)).toBe('u1')
  })

  it('takes a new challenge for another try, or once the first is old', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const grant = await repository.start('123456', 'uuid')
    create.mockRejectedValueOnce(new DOMException('Closed', 'NotAllowedError'))
    await expect(repository.create(grant)).rejects.toMatchObject({
      error: { kind: 'passkeyFailed' },
    })

    await repository.prepare(grant)
    vi.setSystemTime(Date.now() + CHALLENGE_FRESH_MS)
    await repository.create(grant)

    expect(create.mock.calls.map(([options]) => options.challenge)).toEqual(['c1', 'c3'])
    expect(sent('POST /user/passkeys/options').pop()!.body).toEqual({ grant: 'grant' })
  })

  it('does not save a passkey that cannot open the data', async () => {
    output = null
    prfEnabled = false

    await expect(repository.create('grant')).rejects.toMatchObject({
      error: { kind: 'passkeyCannotUnlock' },
    })
    expect(sent('POST /user/passkeys')).toHaveLength(0)
    expect(forgetUnknown).toHaveBeenCalledWith('orata.id', 'credential')
  })

  it('uses the new passkey once when it gave nothing yet', async () => {
    output = null
    const made = await repository.create('grant')
    if (made.kind !== 'useNeeded') throw new Error('Should need one use')
    use.mockRejectedValueOnce(new DOMException('Closed', 'NotAllowedError'))
    await expect(made.finish()).rejects.toMatchObject({ error: { kind: 'passkeyFailed' } })
    expect(sent('POST /user/passkeys')).toHaveLength(0)

    expect(await made.finish()).toMatchObject({ id: 'p1' })

    expect(use.mock.calls[0]![0]).toMatchObject({
      rpId: 'orata.id',
      allowCredentials: [{ id: 'credential' }],
    })
    expect(sent('POST /user/passkeys')[0]!.body.challenge_id).toBe('challenge-1')
  })

  it('says that the device has one already', async () => {
    create.mockRejectedValueOnce(new DOMException('Known', 'InvalidStateError'))
    await expect(repository.create('grant')).rejects.toMatchObject({
      error: { kind: 'passkeyExists' },
    })
  })

  it('finds a passkey whose save got no answer', async () => {
    answers['POST /user/passkeys'] = new TypeError('offline')
    answers['GET /user/passkeys'] = { body: envelope({ passkeys: [ROW], max: 10 }) }

    expect(await repository.create('grant')).toMatchObject({ kind: 'added', passkey: { id: 'p1' } })
  })

  it('keeps the passkey at the device while its save may still arrive', async () => {
    answers['POST /user/passkeys'] = new TypeError('offline')
    await expect(repository.create('grant')).rejects.toMatchObject({
      error: { kind: 'passkeyNotSaved', unsure: false },
    })

    answers['GET /user/passkeys'] = new TypeError('offline')
    await expect(repository.create('grant')).rejects.toMatchObject({
      error: { kind: 'passkeyNotSaved', unsure: true },
    })
    expect(forgetUnknown).not.toHaveBeenCalled()
  })

  it.each([
    [400, 'code_expired', 'codeExpired'],
    [409, 'passkey_limit', 'passkeyLimit'],
    [400, 'passkey_invalid', 'passkeyNotSaved'],
  ])('drops the passkey when the save is refused with %i %s', async (status, reason, kind) => {
    answers['POST /user/passkeys'] = refused(status, reason)

    await expect(repository.create('grant')).rejects.toMatchObject({ error: { kind } })
    expect(forgetUnknown).toHaveBeenCalledOnce()
    expect(output!.every((byte) => byte === 0)).toBe(true)
    expect(localStorage.getItem(PASSKEY_USED_STORAGE_KEY)).toBeNull()
  })

  it('saves nothing once another account is signed in', async () => {
    crypto.sealPasskeyUnlock.mockImplementationOnce(async () => {
      keyring.clear()
      return {}
    })
    await expect(repository.create('grant')).rejects.toBeDefined()
    expect(sent('POST /user/passkeys')).toHaveLength(0)
  })
})

it('removes a passkey with the code', async () => {
  await repository.remove('p1', '123456', 'uuid')
  expect(sent('DELETE /user/passkeys/p1')[0]!.body).toEqual({ otp: '123456', uuid: 'uuid' })
})
