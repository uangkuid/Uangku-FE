import { describe, expect, it, vi } from 'vitest'
import type { User } from '@/core/model'
import type { AuthRepository, SecretKeyRepository } from '../AuthRepository'
import { AuthFailure } from '../model/AuthError'
import { isSecretKey, normalizeSecretKey } from '../secretKey'
import { signInUseCase } from '../usecase/signIn'

const KEY = 'UANGKU-ABC123-DEF456-GH789-JK012-MN345'
const USER: User = {
  id: 'u1',
  name: 'Budi',
  email: 'budi@uangku.id',
  avatar: null,
  isPinEnabled: false,
  family: null,
}

function fakes(remembered: string | null = null, offlineUse: boolean | null = null) {
  const auth: AuthRepository = {
    restoreSession: vi.fn<AuthRepository['restoreSession']>(),
    signIn: vi.fn<AuthRepository['signIn']>(async () => USER),
    secretKey: vi.fn<AuthRepository['secretKey']>(),
    signOut: vi.fn<AuthRepository['signOut']>(),
    updateAvatar: vi.fn<AuthRepository['updateAvatar']>(),
    updateName: vi.fn<AuthRepository['updateName']>(),
    readIncomeDay: vi.fn<AuthRepository['readIncomeDay']>(),
    updateIncomeDay: vi.fn<AuthRepository['updateIncomeDay']>(),
  }
  const secretKeys: SecretKeyRepository = {
    has: vi.fn<SecretKeyRepository['has']>(() => remembered !== null),
    find: vi.fn<SecretKeyRepository['find']>(async () => remembered),
    remember: vi.fn<SecretKeyRepository['remember']>(async () => {}),
    forget: vi.fn<SecretKeyRepository['forget']>(async () => {}),
    offlineUse: vi.fn<SecretKeyRepository['offlineUse']>(() => offlineUse),
    setOfflineUse: vi.fn<SecretKeyRepository['setOfflineUse']>(),
  }
  const dropUntrusted = vi.fn<() => Promise<void>>(async () => {})
  const signIn = signInUseCase(auth, secretKeys, { dropUntrusted })
  return { auth, secretKeys, dropUntrusted, signIn }
}

describe('secret key', () => {
  it('normalizes case and whitespace', () => {
    expect(normalizeSecretKey(' uangku-abc123-def456-gh789-jk012-mn345 \n')).toBe(KEY)
  })

  it('accepts only the 6-6-5-5-5 shape after UANGKU- or ORATA-', () => {
    expect(isSecretKey(KEY)).toBe(true)
    expect(isSecretKey(KEY.replace('UANGKU', 'ORATA'))).toBe(true)
    expect(isSecretKey(KEY.replace('UANGKU', 'OTHER'))).toBe(false)
    expect(isSecretKey('UANGKU-7KQ2-M9XD-R4T-8HV')).toBe(false)
    expect(isSecretKey(KEY.toLowerCase())).toBe(false)
  })
})

describe('signInUseCase', () => {
  it('signs in with the normalized key and remembers it when asked', async () => {
    const { auth, secretKeys, signIn } = fakes()

    await signIn({
      email: ' budi@uangku.id ',
      password: 'pw',
      secretKey: KEY.toLowerCase(),
      remember: true,
    })

    expect(auth.signIn).toHaveBeenCalledWith({
      email: 'budi@uangku.id',
      password: 'pw',
      secretKey: KEY,
      onlineOnly: false,
    })
    expect(secretKeys.remember).toHaveBeenCalledWith('budi@uangku.id', KEY)
  })

  it('checks the PIN unlock once the remembered key has changed', async () => {
    const { secretKeys, dropUntrusted, signIn } = fakes(KEY)

    await signIn({ email: 'budi@uangku.id', password: 'pw', secretKey: KEY, remember: false })

    expect(dropUntrusted).toHaveBeenCalledOnce()
    expect(dropUntrusted.mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(secretKeys.forget).mock.invocationCallOrder[0]!,
    )
  })

  it('forgets a remembered key when the user types one without ticking remember', async () => {
    const { secretKeys, signIn } = fakes(KEY)

    await signIn({ email: 'budi@uangku.id', password: 'pw', secretKey: KEY, remember: false })

    expect(secretKeys.forget).toHaveBeenCalledWith('budi@uangku.id')
  })

  it('uses the remembered key when none is typed, and keeps it', async () => {
    const { auth, secretKeys, signIn } = fakes(KEY)

    await signIn({ email: 'budi@uangku.id', password: 'pw', secretKey: null, remember: false })

    expect(auth.signIn).toHaveBeenCalledWith(expect.objectContaining({ secretKey: KEY }))
    expect(secretKeys.forget).not.toHaveBeenCalled()
  })

  it('asks for the key again when the saved one can no longer be read', async () => {
    const { auth, signIn } = fakes(null)

    await expect(
      signIn({ email: 'budi@uangku.id', password: 'pw', secretKey: null, remember: false }),
    ).rejects.toEqual(new AuthFailure({ kind: 'savedSecretKeyLost' }))
    expect(auth.signIn).not.toHaveBeenCalled()
  })

  it('unlocks without the server with a saved key only where the user allowed it', async () => {
    const input = { email: 'budi@uangku.id', password: 'pw', secretKey: null, remember: false }
    for (const [offlineUse, onlineOnly] of [
      [null, true],
      [false, true],
      [true, false],
    ] as const) {
      const { auth, signIn } = fakes(KEY, offlineUse)
      await signIn(input)
      expect(auth.signIn).toHaveBeenCalledWith(expect.objectContaining({ onlineOnly }))
    }
  })

  it('records the answer about offline use only once the server accepted the sign-in', async () => {
    const { auth, secretKeys, signIn } = fakes(KEY)
    const input = {
      email: 'budi@uangku.id',
      password: 'pw',
      secretKey: null,
      remember: false,
      offlineUse: true,
    }
    vi.mocked(auth.signIn).mockRejectedValueOnce(new AuthFailure({ kind: 'secretKeyNeeded' }))

    await expect(signIn(input)).rejects.toBeInstanceOf(AuthFailure)
    expect(secretKeys.setOfflineUse).not.toHaveBeenCalled()

    await signIn(input)
    expect(secretKeys.setOfflineUse).toHaveBeenCalledWith('budi@uangku.id', true)
  })

  it('leaves the saved key alone when one is typed only for want of a connection', async () => {
    const { secretKeys, signIn } = fakes(KEY, false)

    await signIn({ email: 'budi@uangku.id', password: 'pw', secretKey: KEY, remember: null })

    expect(secretKeys.remember).not.toHaveBeenCalled()
    expect(secretKeys.forget).not.toHaveBeenCalled()
    expect(secretKeys.setOfflineUse).not.toHaveBeenCalled()
  })

  it('rejects a malformed key before any request', async () => {
    const { auth, signIn } = fakes()

    await expect(
      signIn({ email: 'budi@uangku.id', password: 'pw', secretKey: 'nope', remember: false }),
    ).rejects.toEqual(new AuthFailure({ kind: 'invalidSecretKey' }))
    expect(auth.signIn).not.toHaveBeenCalled()
  })

  it('stores nothing when sign-in fails', async () => {
    const { auth, secretKeys, signIn } = fakes()
    vi.mocked(auth.signIn).mockRejectedValue(new AuthFailure({ kind: 'invalidCredentials' }))

    await expect(
      signIn({ email: 'budi@uangku.id', password: 'pw', secretKey: KEY, remember: true }),
    ).rejects.toBeInstanceOf(AuthFailure)
    expect(secretKeys.remember).not.toHaveBeenCalled()
  })
})
