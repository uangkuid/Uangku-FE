import { describe, expect, it, vi } from 'vitest'
import type { SecretKeyRepository } from '../AuthRepository'
import type { RegistrationRepository } from '../RegistrationRepository'
import {
  createAccountUseCase,
  finishRegistrationUseCase,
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
    await createAccountUseCase(registration)({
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

  it('keeps the Secret Key on this device only when asked', async () => {
    const secretKeys = fakeSecretKeys()
    const finish = finishRegistrationUseCase(secretKeys)

    await finish({ email: 'budi@uangku.id', secretKey: KEY, remember: true })
    expect(secretKeys.remember).toHaveBeenCalledWith('budi@uangku.id', KEY)
    expect(secretKeys.forget).not.toHaveBeenCalled()

    secretKeys.remember.mockClear()
    await finish({ email: 'budi@uangku.id', secretKey: KEY, remember: false })
    expect(secretKeys.forget).toHaveBeenCalledWith('budi@uangku.id')
    expect(secretKeys.remember).not.toHaveBeenCalled()
  })
})
