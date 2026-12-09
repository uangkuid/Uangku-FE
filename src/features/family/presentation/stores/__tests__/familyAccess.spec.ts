import { describe, it, expect } from 'vitest'

import { createPinia, setActivePinia } from 'pinia'
import { useFamilyAccessStore } from '../familyAccess'
import { useSessionStore } from '@/core/session/sessionStore'

const user = (id: string) => ({
  id,
  name: 'Orata',
  email: 'orata@uangku.id',
  avatar: null,
  isPinEnabled: false,
  family: null,
})

describe('familyAccess', () => {
  it('opens with any key that is not blank', () => {
    setActivePinia(createPinia())
    const access = useFamilyAccessStore()
    access.lock()

    expect(access.unlock('  ')).toBe(false)
    expect(access.locked).toBe(true)
    expect(access.unlock('FAM-1234')).toBe(true)
    expect(access.locked).toBe(false)
  })

  it('drops the lock when the account changes', () => {
    setActivePinia(createPinia())
    const session = useSessionStore()
    session.unlock(user('u1'))
    const access = useFamilyAccessStore()
    access.lock()

    session.unlock(user('u2'))

    expect(access.locked).toBe(false)
  })
})
