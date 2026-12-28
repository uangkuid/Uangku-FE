import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { User } from '@/core/model'
import { envelope, stubFetch, type FakeResponse } from '@/core/network/__tests__/fakeFetch'
import { useSessionStore } from '@/core/session/sessionStore'
import { PinRepositoryImpl } from '../PinRepositoryImpl'

const USER: User = {
  id: 'u1',
  name: 'Orata Kashi',
  email: 'orata@uangku.com',
  avatar: null,
  isPinEnabled: false,
  family: null,
}
const NEW_PIN = { pin: '123456', code: '654321', uuid: 'code-1' }

const ok: FakeResponse = { body: envelope(null) }
const refused = (message: string, status = 400): FakeResponse => ({
  status,
  body: envelope(null, status, message),
})
const sent: FakeResponse = { body: envelope({ email: USER.email, uuid: 'code-1' }) }

function server(answers: Partial<Record<'init' | 'send' | 'create' | 'remove', FakeResponse>>) {
  return stubFetch((path, { method }) => {
    if (path === '/api/auth/pin/init') return answers.init ?? ok
    if (path === '/api/otp/send/pin') return answers.send ?? sent
    return (method === 'DELETE' ? answers.remove : answers.create) ?? ok
  })
}

const recordContact = vi.fn<(user: User) => void>()
let pins: PinRepositoryImpl

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().unlock(USER)
  recordContact.mockReset()
  pins = new PinRepositoryImpl({ recordContact })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('PinRepositoryImpl', () => {
  it('opens a PIN session and has the code sent', async () => {
    const fetchMock = server({})

    await expect(pins.requestCode()).resolves.toEqual({ email: USER.email, uuid: 'code-1' })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/auth/pin/init',
      '/api/otp/send/pin',
    ])
  })

  it('has a code sent for the session that still stands', async () => {
    server({ init: refused('PIN session already exist') })

    await expect(pins.requestCode()).resolves.toMatchObject({ uuid: 'code-1' })
  })

  it('sends no code when the session cannot be opened', async () => {
    const fetchMock = server({ init: refused('Failed init PIN', 500) })

    await expect(pins.requestCode()).rejects.toMatchObject({ error: { kind: 'unreachable' } })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sends one code for requests made while one is on its way', async () => {
    const fetchMock = server({})

    const [first, second] = await Promise.all([pins.requestCode(), pins.requestCode()])

    expect(second).toBe(first)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await pins.requestCode()
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('does not hand another account a code on its way to this one', async () => {
    const fetchMock = server({})

    const first = pins.requestCode()
    useSessionStore().unlock({ ...USER, id: 'u2' })
    const second = pins.requestCode()
    await Promise.all([first, second])

    expect(second).not.toBe(first)
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('turns the PIN on and shows it in the session', async () => {
    const fetchMock = server({})

    await expect(pins.enable(NEW_PIN)).resolves.toBe('enabled')

    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))).toEqual({
      pin: '123456',
      pin_confirmation: '123456',
      uuid: 'code-1',
      otp: '654321',
    })
    expect(useSessionStore().user?.isPinEnabled).toBe(true)
    expect(recordContact).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'u1', isPinEnabled: true }),
    )
  })

  it('says that a PIN was on already, and shows it', async () => {
    server({ create: refused('PIN is already enabled') })

    await expect(pins.enable(NEW_PIN)).resolves.toBe('alreadyEnabled')
    expect(useSessionStore().user?.isPinEnabled).toBe(true)
  })

  it.each([
    ['Invalid OTP', 'wrongCode'],
    ['Illegal OTP access!', 'wrongCode'],
    ['PIN session expired please try again!', 'codeExpired'],
    ['Too many invalid OTP attempts, please request a new OTP!', 'codeExpired'],
    ['OTP session expired, please request a new OTP!', 'codeExpired'],
    ['Failed create PIN', 'unexpected'],
  ])('reads "%s" as %s and leaves the PIN off', async (message, kind) => {
    server({ create: refused(message) })

    await expect(pins.enable(NEW_PIN)).rejects.toMatchObject({ error: { kind } })
    expect(useSessionStore().user?.isPinEnabled).toBe(false)
  })

  describe('turning the PIN off', () => {
    const REMOVAL = NEW_PIN

    beforeEach(() => {
      useSessionStore().unlock({ ...USER, isPinEnabled: true })
    })

    it('sends the PIN with the code and shows it off in the session', async () => {
      const fetchMock = server({})

      await pins.disable(REMOVAL)

      const [url, init] = fetchMock.mock.calls[0]!
      expect([url, init!.method]).toEqual(['/api/auth/pin', 'DELETE'])
      expect(JSON.parse(String(init!.body))).toEqual({
        pin: '123456',
        uuid: 'code-1',
        otp: '654321',
      })
      expect(useSessionStore().user?.isPinEnabled).toBe(false)
      expect(recordContact).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: 'u1', isPinEnabled: false }),
      )
    })

    it('takes a PIN that was off already as turned off', async () => {
      server({ remove: refused('PIN is already disabled') })

      await pins.disable(REMOVAL)

      expect(useSessionStore().user?.isPinEnabled).toBe(false)
    })

    it.each([
      [
        { reason: 'invalid_pin', attempts_left: 3 },
        { kind: 'wrongPin', attemptsLeft: 3 },
      ],
      [{ reason: 'pin_blocked', attempts_left: 0 }, { kind: 'pinBlocked' }],
    ])('reads %o and leaves the PIN on', async (data, error) => {
      server({ remove: { status: 400, body: envelope(data, 400, 'Invalid PIN') } })

      await expect(pins.disable(REMOVAL)).rejects.toMatchObject({ error })
      expect(useSessionStore().user?.isPinEnabled).toBe(true)
    })

    it.each([
      ['Invalid PIN', 'wrongPin'],
      ['Invalid OTP', 'wrongCode'],
      ['Too many invalid PIN attempts, please request a new OTP!', 'codeExpired'],
    ])('reads "%s" as %s', async (message, kind) => {
      server({ remove: refused(message) })

      await expect(pins.disable(REMOVAL)).rejects.toMatchObject({ error: { kind } })
      expect(useSessionStore().user?.isPinEnabled).toBe(true)
    })
  })

  it("does not show another account's PIN as this one's", async () => {
    stubFetch(() => {
      useSessionStore().unlock({ ...USER, id: 'u2' })
      return ok
    })

    await pins.enable(NEW_PIN)

    expect(useSessionStore().user?.isPinEnabled).toBe(false)
    expect(recordContact).not.toHaveBeenCalled()
  })
})
