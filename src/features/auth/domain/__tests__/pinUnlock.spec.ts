import { describe, expect, it, vi } from 'vitest'
import type { AuthRepository } from '../AuthRepository'
import type { PinRepository } from '../PinRepository'
import type { PinUnlockRepository } from '../PinUnlockRepository'
import { disablePinUseCase, enablePinUseCase, shouldOfferPinUnlockUseCase } from '../usecase/pin'
import { signOutUseCase } from '../usecase/session'

const NEW_PIN = { pin: '246810', code: '123456', uuid: 'code-1' }

function fakes({ canEnrol = true, isEnrolled = false, isOfferDeclined = false } = {}) {
  const enrol = vi.fn<PinUnlockRepository['enrol']>(async () => {})
  const pinUnlock = {
    canEnrol: () => canEnrol,
    isEnrolled: () => isEnrolled,
    isOfferDeclined: () => isOfferDeclined,
    enrol,
  } as Partial<PinUnlockRepository> as PinUnlockRepository
  const enable = vi.fn<PinRepository['enable']>(async () => 'enabled')
  return { enrol, enable, pinUnlock, turnOn: enablePinUseCase({ enable } as never, pinUnlock) }
}

describe('enablePinUseCase', () => {
  it('lets a device that may unlock with the new PIN', async () => {
    const { enrol, turnOn } = fakes()

    await expect(turnOn(NEW_PIN)).resolves.toBe('enabled')
    expect(enrol).toHaveBeenCalledExactlyOnceWith('246810')
  })

  it('leaves out a device that may not, and a PIN that was not saved', async () => {
    const untrusted = fakes({ canEnrol: false })
    await untrusted.turnOn(NEW_PIN)
    expect(untrusted.enrol).not.toHaveBeenCalled()

    const other = fakes()
    other.enable.mockResolvedValueOnce('alreadyEnabled')
    await expect(other.turnOn(NEW_PIN)).resolves.toBe('alreadyEnabled')
    expect(other.enrol).not.toHaveBeenCalled()
  })

  it('has turned the PIN on even when the device could not be enrolled', async () => {
    const { enrol, turnOn } = fakes()
    enrol.mockRejectedValueOnce(new Error('offline'))

    await expect(turnOn(NEW_PIN)).resolves.toBe('enabled')
  })
})

describe('disablePinUseCase', () => {
  function turningOff(disable: PinRepository['disable']) {
    const order: string[] = []
    const forget = async () => void order.push('forget')
    const turnOff = disablePinUseCase(
      {
        disable: async (removal) => {
          order.push('disable')
          await disable(removal)
        },
      } as PinRepository,
      {
        prepareForget: () => {
          order.push('prepare')
          return forget
        },
      } as Partial<PinUnlockRepository> as PinUnlockRepository,
    )
    return { order, turnOff }
  }

  it('forgets the device once the PIN is off', async () => {
    const { order, turnOff } = turningOff(async () => {})

    await turnOff(NEW_PIN)

    expect(order).toEqual(['prepare', 'disable', 'forget'])
  })

  it('keeps the device when the PIN stays on', async () => {
    const { order, turnOff } = turningOff(async () => {
      throw new Error('refused')
    })

    await expect(turnOff(NEW_PIN)).rejects.toThrow('refused')
    expect(order).toEqual(['prepare', 'disable'])
  })
})

describe('shouldOfferPinUnlockUseCase', () => {
  it.each([
    [{}, true],
    [{ canEnrol: false }, false],
    [{ isEnrolled: true }, false],
    [{ isOfferDeclined: true }, false],
  ])('with %o: %s', (state, expected) => {
    expect(shouldOfferPinUnlockUseCase(fakes(state).pinUnlock)()).toBe(expected)
  })
})

describe('signOutUseCase', () => {
  it('ends the PIN unlock while the session lives, and forgets it after the sign-out', async () => {
    const order: string[] = []
    const signOut = async () => void order.push('sign out')
    const revoke = async () => {
      order.push('revoke')
      return async () => void order.push('forget')
    }

    await signOutUseCase({ signOut } as AuthRepository, { revoke })()

    expect(order).toEqual(['revoke', 'sign out', 'forget'])
  })

  it('forgets nothing when the sign-out failed', async () => {
    const forget = vi.fn<() => Promise<void>>()
    const signOut = () => Promise.reject(new Error('offline'))

    await expect(
      signOutUseCase({ signOut } as unknown as AuthRepository, { revoke: async () => forget })(),
    ).rejects.toThrow('offline')
    expect(forget).not.toHaveBeenCalled()
  })
})
