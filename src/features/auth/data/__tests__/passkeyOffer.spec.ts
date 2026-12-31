import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { UnlockedSession } from '@uangku/core-crypto'
import { keyring } from '@/core/crypto/keyring'
import type { User } from '@/core/model'
import { envelope, stubFetch } from '@/core/network/__tests__/fakeFetch'
import { webauthn } from '@/core/platform/webauthn'
import { useSessionStore } from '@/core/session/sessionStore'
import { ManagePasskeyRepositoryImpl } from '../ManagePasskeyRepositoryImpl'
import { keepProofForOffer, PASSKEY_OFFERED_STORAGE_KEY } from '../passkeyOffer'

const userOf = (id: string): User => ({
  id,
  name: 'Budi',
  email: 'budi@uangku.id',
  avatar: null,
  isPinEnabled: false,
  family: null,
})
const isSupported = vi.spyOn(webauthn, 'isSupported')
const repository = new ManagePasskeyRepositoryImpl()

/** The end of a sign-in with the password. */
function open(id = 'u1', passkeyCount: number | undefined = 0) {
  keyring.set(
    { isDestroyed: false, destroy: vi.fn<() => void>() } as unknown as UnlockedSession,
    id,
    'ORATA-KEY',
  )
  useSessionStore().setAccessToken('t')
  useSessionStore().unlock(userOf(id))
  keepProofForOffer(id, 'PROOF', passkeyCount)
}

beforeEach(() => {
  setActivePinia(createPinia())
  isSupported.mockReturnValue(true)
  localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  keyring.clear()
})

describe('the offer of a passkey', () => {
  it('is due after a sign-in to an account without one', () => {
    expect(repository.isOfferDue()).toBe(false)
    open()
    expect(repository.isOfferDue()).toBe(true)
    // Only in memory.
    expect(JSON.stringify(localStorage)).not.toContain('PROOF')
  })

  it.each([
    ['the account has one', () => open('u1', 1)],
    ['the server does not say', () => keepProofForOffer('u1', 'PROOF', undefined)],
    [
      'the browser has no passkeys',
      () => {
        isSupported.mockReturnValue(false)
        open()
      },
    ],
  ])('keeps no proof when %s', (_, signIn) => {
    signIn()
    expect(keyring.passwordProof).toBeNull()
    expect(repository.isOfferDue()).toBe(false)
  })

  it('is made once per account in a browser', () => {
    open()
    repository.finishOffer()
    expect(keyring.passwordProof).toBeNull()
    expect(localStorage.getItem(PASSKEY_OFFERED_STORAGE_KEY)).toBe('["u1"]')

    open()
    expect(keyring.passwordProof).toBeNull()
    open('u2')
    expect(repository.isOfferDue()).toBe(true)
    repository.finishOffer()
    open()
    expect(repository.isOfferDue()).toBe(false)
  })

  it('comes back when it was only dropped', () => {
    open()
    repository.dropOffer()
    expect(repository.isOfferDue()).toBe(false)
    open()
    expect(repository.isOfferDue()).toBe(true)
  })

  it('ends with the session', () => {
    open()
    useSessionStore().clear()
    expect(keyring.passwordProof).toBeNull()
    expect(repository.isOfferDue()).toBe(false)
  })

  it('sends the proof of the sign-in for the code, and nothing without one', async () => {
    const fetchMock = stubFetch(() => ({ body: envelope({ email: 'b@u.id', uuid: 'code' }) }))
    await expect(repository.requestOfferedCode()).rejects.toMatchObject({
      error: { kind: 'unexpected' },
    })
    expect(fetchMock).not.toHaveBeenCalled()

    open()
    await expect(repository.requestOfferedCode()).resolves.toMatchObject({ uuid: 'code' })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/api/user/passkeys/code')
    expect(JSON.parse(init!.body as string)).toEqual({ auth_key: 'PROOF' })
  })
})
