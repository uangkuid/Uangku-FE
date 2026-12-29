import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { envelope, headersOf, stubFetch } from '@/core/network/__tests__/fakeFetch'
import { useSessionStore } from '@/core/session/sessionStore'
import { AuthFailure } from '../../domain/model/AuthError'
import { DeviceSessionRepositoryImpl } from '../DeviceSessionRepositoryImpl'

const repository = new DeviceSessionRepositoryImpl()

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().setAccessToken('access-token')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('DeviceSessionRepositoryImpl', () => {
  it('reads the devices, with their times as numbers', async () => {
    const fetchMock = stubFetch(() => ({
      body: envelope([
        {
          id: 'a',
          device_name: 'Chrome on Windows',
          device_type: 'computer',
          is_current: true,
          signed_in_at: '2026-12-02T09:00:00+07:00',
          last_active_at: '2026-12-29T10:15:00+07:00',
        },
        {
          id: 'b',
          device_name: null,
          device_type: null,
          is_current: false,
          signed_in_at: null,
          last_active_at: null,
        },
      ]),
    }))

    await expect(repository.list()).resolves.toEqual([
      {
        id: 'a',
        name: 'Chrome on Windows',
        type: 'computer',
        current: true,
        signedInAt: Date.parse('2026-12-02T02:00:00Z'),
        lastActiveAt: Date.parse('2026-12-29T03:15:00Z'),
      },
      {
        id: 'b',
        name: null,
        type: null,
        current: false,
        signedInAt: null,
        lastActiveAt: null,
      },
    ])
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/user/sessions')
    expect(headersOf(fetchMock.mock.calls[0]![1]).Authorization).toBe('Bearer access-token')
  })

  it('signs out one device, or all the others', async () => {
    const fetchMock = stubFetch(() => ({ body: envelope({ revoked: 2 }) }))

    await repository.signOut('b')
    await repository.signOutOthers()

    expect(fetchMock.mock.calls.map(([path, init]) => [init?.method, path])).toEqual([
      ['DELETE', '/api/user/sessions/b'],
      ['DELETE', '/api/user/sessions'],
    ])
  })

  it.each([
    // Not the wrong-credentials meaning a 400 has at sign-in.
    [400, 'unexpected'],
    [500, 'unreachable'],
    [429, 'rateLimited'],
  ])('maps a %i answer to %s', async (status, kind) => {
    stubFetch(() => ({ status, body: envelope(null, status, 'Refused') }))

    const failure = await repository.signOut('b').catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(AuthFailure)
    expect((failure as AuthFailure).error.kind).toBe(kind)
  })
})
