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

function fakes(remembered: string | null = null, trusted = false) {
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
  }
  const dropUntrusted = vi.fn<() => Promise<void>>(async () => {})
  const signIn = signInUseCase(auth, secretKeys, { isTrusted: () => trusted }, { dropUntrusted })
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
      trusted: true,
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

  it.each([
    [false, false, false],
    [true, false, true],
    [false, true, true],
  ])(
    'with a remembered key, trusts the device only if it is (%s) or the user says so (%s)',
    async (already, remember, trusted) => {
      const { auth, signIn } = fakes(KEY, already)

      await signIn({ email: 'budi@uangku.id', password: 'pw', secretKey: null, remember })

      expect(auth.signIn).toHaveBeenCalledWith(expect.objectContaining({ trusted }))
    },
  )

  it('stops trusting the device when a key is typed without the tick', async () => {
    const { auth, signIn } = fakes(KEY, true)

    await signIn({ email: 'budi@uangku.id', password: 'pw', secretKey: KEY, remember: false })

    expect(auth.signIn).toHaveBeenCalledWith(expect.objectContaining({ trusted: false }))
  })

  it('asks for the key again when the saved one can no longer be read', async () => {
    const { auth, signIn } = fakes(null)

    await expect(
      signIn({ email: 'budi@uangku.id', password: 'pw', secretKey: null, remember: false }),
    ).rejects.toEqual(new AuthFailure({ kind: 'savedSecretKeyLost' }))
    expect(auth.signIn).not.toHaveBeenCalled()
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
