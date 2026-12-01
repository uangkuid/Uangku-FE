import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { RouteLocationNormalized } from 'vue-router'
import { useSessionStore } from '@/core/session/sessionStore'
import { registrationSecrets } from '../../registrationSecrets'
import { useRegistrationStore } from '../../stores/registration'
import { dropAbandonedRegistration, registrationGuard } from '../registrationGuard'

const discard = vi.hoisted(() => vi.fn<() => void>())
vi.mock('@/features/auth/di', () => ({ registrationUseCases: { discard } }))

const to = (name: string) => ({ name }) as RouteLocationNormalized
const details = { name: 'Budi', email: 'budi@uangku.id', password: 'a-password' }
const user = {
  id: 'u1',
  name: 'Budi',
  email: 'budi@uangku.id',
  avatar: null,
  isPinEnabled: false,
  family: null,
}

beforeEach(() => {
  setActivePinia(createPinia())
  registrationSecrets.clear()
  vi.clearAllMocks()
})

describe('registrationGuard', () => {
  it('sends a step opened too early, e.g. after a reload, to the first one', () => {
    expect(registrationGuard(to('register'))).toBe(true)
    expect(registrationGuard(to('secret-key'))).toEqual({ name: 'register' })
    expect(registrationGuard(to('verify-email'))).toEqual({ name: 'register' })
    expect(registrationGuard(to('emergency-kit'))).toEqual({ name: 'home' })
  })

  it('opens the steps in order', () => {
    const registration = useRegistrationStore()
    registration.start(details)
    expect(registrationGuard(to('secret-key'))).toBe(true)
    expect(registrationGuard(to('verify-email'))).toEqual({ name: 'register' })

    registration.keysReady('KEY')
    expect(registrationGuard(to('verify-email'))).toBe(true)
    expect(registrationSecrets.password).toBe('')
  })

  it('leaves only the Emergency Kit once the account exists', () => {
    useRegistrationStore().created()

    expect(registrationGuard(to('emergency-kit'))).toBe(true)
    expect(registrationGuard(to('register'))).toEqual({ name: 'emergency-kit' })
    expect(registrationGuard(to('verify-email'))).toEqual({ name: 'emergency-kit' })
  })

  it('skips sign-up for a signed-in user', () => {
    useSessionStore().unlock(user)

    expect(registrationGuard(to('register'))).toEqual({ name: 'home' })
  })

  it('drops an unfinished sign-up when the user leaves it', () => {
    const registration = useRegistrationStore()
    registration.start(details)
    discard.mockClear()

    dropAbandonedRegistration(to('secret-key'))
    expect(registration.stage).toBe('key')

    dropAbandonedRegistration(to('login'))
    expect(registration.stage).toBe('form')
    expect(registration.email).toBe('')
    expect(registrationSecrets.password).toBe('')
    expect(discard).toHaveBeenCalledOnce()
  })
})
