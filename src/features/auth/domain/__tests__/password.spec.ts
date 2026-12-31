import { describe, expect, it, vi } from 'vitest'
import type { PasswordRepository } from '../PasswordRepository'
import {
  changePasswordUseCase,
  changeSecretKeyUseCase,
  checkPasswordUseCase,
} from '../usecase/password'

const CHANGE = { currentProof: 'proof', newPassword: 'a new password', code: '1', uuid: 'code-1' }

function setUp() {
  const forget = vi.fn<() => Promise<void>>().mockResolvedValue()
  const passwords = {
    check: vi.fn<PasswordRepository['check']>().mockResolvedValue('proof'),
    requestCode: vi.fn<PasswordRepository['requestCode']>(),
    change: vi.fn<PasswordRepository['change']>().mockResolvedValue(),
    createSecretKey: vi.fn<PasswordRepository['createSecretKey']>(),
    changeSecretKey: vi.fn<PasswordRepository['changeSecretKey']>().mockResolvedValue(),
  }
  return { forget, passwords, pinUnlock: { prepareForget: () => forget } }
}

describe('checkPasswordUseCase', () => {
  it('keeps the PIN enrolment when it only checks the password', async () => {
    const { passwords, pinUnlock, forget } = setUp()

    await expect(checkPasswordUseCase(passwords, pinUnlock)('password')).resolves.toBe('proof')

    expect(forget).not.toHaveBeenCalled()
  })

  it('forgets it when an earlier change turns out to have been made', async () => {
    const { passwords, pinUnlock, forget } = setUp()
    passwords.check.mockResolvedValue(null)

    await expect(checkPasswordUseCase(passwords, pinUnlock)('password')).resolves.toBeNull()

    expect(forget).toHaveBeenCalledOnce()
  })
})

describe('changePasswordUseCase', () => {
  it('forgets the PIN enrolment once the password is changed, and not before', async () => {
    const { passwords, pinUnlock, forget } = setUp()
    passwords.change.mockRejectedValueOnce(new Error('refused'))
    const change = changePasswordUseCase(passwords, pinUnlock)

    await expect(change(CHANGE)).rejects.toThrow('refused')
    expect(forget).not.toHaveBeenCalled()

    await change(CHANGE)
    expect(forget).toHaveBeenCalledOnce()
  })
})

describe('changeSecretKeyUseCase', () => {
  const KEY = 'ORATA-ABC123-DEF456-GH789-JK012-MN345'
  const KEY_CHANGE = {
    currentProof: 'proof',
    password: 'password',
    newSecretKey: KEY,
    code: '1',
    uuid: 'code-1',
  }

  it('forgets the PIN enrolment once the key is changed, and not before', async () => {
    const { passwords, pinUnlock, forget } = setUp()
    passwords.changeSecretKey.mockRejectedValueOnce(new Error('refused'))
    const change = changeSecretKeyUseCase(passwords, pinUnlock)

    await expect(change(KEY_CHANGE)).rejects.toThrow('refused')
    expect(forget).not.toHaveBeenCalled()

    await change(KEY_CHANGE)
    expect(forget).toHaveBeenCalledOnce()
  })

  it('normalizes a current Secret Key that was typed', async () => {
    const { passwords, pinUnlock } = setUp()

    await changeSecretKeyUseCase(
      passwords,
      pinUnlock,
    )({ ...KEY_CHANGE, secretKey: ` ${KEY.toLowerCase()} ` })

    expect(passwords.changeSecretKey).toHaveBeenCalledWith({ ...KEY_CHANGE, secretKey: KEY })
  })
})
