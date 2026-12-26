import { describe, expect, it, vi } from 'vitest'
import type { SecretKeyRepository } from '../AuthRepository'
import type { RegistrationRepository } from '../RegistrationRepository'
import {
  createAccountUseCase,
  finishRegistrationUseCase,
  FIRST_WALLET_WAIT_MS,
  reserveEmailUseCase,
  sendCodeUseCase,
} from '../usecase/registration'

const KEY = 'UANGKU-ABC123-DEF456-GH789-JK012-MN345'

function fakeRegistration() {
  return {
    reserveEmail: vi.fn<RegistrationRepository['reserveEmail']>(async () => null),
    sendCode: vi.fn<RegistrationRepository['sendCode']>(),
    prepareKeys: vi.fn<RegistrationRepository['prepareKeys']>(),
    createAccount: vi.fn<RegistrationRepository['createAccount']>(),
    discard: vi.fn<RegistrationRepository['discard']>(),
    trustDevice: vi.fn<RegistrationRepository['trustDevice']>(),
  }
}

function fakeSecretKeys() {
  return {
    has: vi.fn<SecretKeyRepository['has']>(),
    find: vi.fn<SecretKeyRepository['find']>(),
    remember: vi.fn<SecretKeyRepository['remember']>(async () => {}),
    forget: vi.fn<SecretKeyRepository['forget']>(async () => {}),
  }
}

describe('registration use cases', () => {
  it('sends the same normalized email to every step', async () => {
    const registration = fakeRegistration()

    await reserveEmailUseCase(registration)(' Budi@Uangku.ID ')
    await sendCodeUseCase(registration)(' Budi@Uangku.ID ')
    await createAccountUseCase(registration, async () => {})({
      name: '  Budi ',
      email: ' Budi@Uangku.ID ',
      code: '123456',
      uuid: 'u',
    })

    expect(registration.reserveEmail).toHaveBeenCalledWith('budi@uangku.id')
    expect(registration.sendCode).toHaveBeenCalledWith('budi@uangku.id')
    expect(registration.createAccount).toHaveBeenCalledWith({
      name: 'Budi',
      email: 'budi@uangku.id',
      code: '123456',
      uuid: 'u',
    })
  })

  it('makes the first wallet once the account exists', async () => {
    const registration = fakeRegistration()
    const user = { id: 'u1' } as Awaited<ReturnType<RegistrationRepository['createAccount']>>
    registration.createAccount.mockResolvedValue(user)
    const createWallet = vi.fn<(name: string) => Promise<unknown>>(async () => {
      expect(registration.createAccount).toHaveBeenCalled()
    })

    await expect(
      createAccountUseCase(
        registration,
        createWallet,
      )({ name: 'Budi', email: 'b@u.id', code: '1', uuid: 'u' }),
    ).resolves.toBe(user)
    expect(createWallet).toHaveBeenCalledWith('Cash')
  })

  it('finishes the sign-up even when the first wallet cannot be made', async () => {
    const registration = fakeRegistration()
    const user = { id: 'u1' } as Awaited<ReturnType<RegistrationRepository['createAccount']>>
    registration.createAccount.mockResolvedValue(user)

    await expect(
      createAccountUseCase(registration, async () => {
        throw new Error('offline')
      })({ name: 'Budi', email: 'b@u.id', code: '1', uuid: 'u' }),
    ).resolves.toBe(user)
  })

  it('stops waiting for a first wallet that does not answer', async () => {
    vi.useFakeTimers()
    try {
      const registration = fakeRegistration()
      const user = { id: 'u1' } as Awaited<ReturnType<RegistrationRepository['createAccount']>>
      registration.createAccount.mockResolvedValue(user)
      let fail: (error: Error) => void = () => {}
      const pending = new Promise<unknown>((_, reject) => {
        fail = reject
      })

      const created = createAccountUseCase(
        registration,
        () => pending,
      )({ name: 'Budi', email: 'b@u.id', code: '1', uuid: 'u' })
      await vi.advanceTimersByTimeAsync(FIRST_WALLET_WAIT_MS)

      await expect(created).resolves.toBe(user)
      // Failing later on is still not an unhandled rejection.
      fail(new Error('timeout'))
      await vi.runAllTimersAsync()
    } finally {
      vi.useRealTimers()
    }
  })

  it('makes no wallet when the account could not be created', async () => {
    const registration = fakeRegistration()
    registration.createAccount.mockRejectedValue(new Error('wrong code'))
    const createWallet = vi.fn<(name: string) => Promise<unknown>>()

    await expect(
      createAccountUseCase(
        registration,
        createWallet,
      )({ name: 'Budi', email: 'b@u.id', code: '1', uuid: 'u' }),
    ).rejects.toThrow('wrong code')
    expect(createWallet).not.toHaveBeenCalled()
  })

  it('keeps the Secret Key on this device only when asked', async () => {
    const secretKeys = fakeSecretKeys()
    const registration = fakeRegistration()
    const finish = finishRegistrationUseCase(secretKeys, registration)

    await finish({ email: 'budi@uangku.id', secretKey: KEY, remember: true })
    expect(secretKeys.remember).toHaveBeenCalledWith('budi@uangku.id', KEY)
    expect(secretKeys.forget).not.toHaveBeenCalled()
    expect(registration.trustDevice).toHaveBeenLastCalledWith(true)

    secretKeys.remember.mockClear()
    await finish({ email: 'budi@uangku.id', secretKey: KEY, remember: false })
    expect(secretKeys.forget).toHaveBeenCalledWith('budi@uangku.id')
    expect(registration.trustDevice).toHaveBeenLastCalledWith(false)
    expect(secretKeys.remember).not.toHaveBeenCalled()
  })
})
