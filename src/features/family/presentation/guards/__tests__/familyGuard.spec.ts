import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { RouteLocationNormalized } from 'vue-router'
import type { User } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { familySecrets } from '../../familySecrets'
import { scannedInvite } from '../../scannedInvite'
import { familyGuard } from '../familyGuard'

const USER: User = {
  id: 'u1',
  name: 'Orata',
  email: 'orata@uangku.id',
  avatar: null,
  isPinEnabled: false,
  family: null,
}

const to = (name: string) => ({ name }) as RouteLocationNormalized

beforeEach(() => {
  setActivePinia(createPinia())
  familySecrets.clear()
  scannedInvite.clear()
})

describe('familyGuard', () => {
  it('sends a user without a family from /family to the start screen', () => {
    useSessionStore().unlock(USER)

    expect(familyGuard(to('family'))).toEqual({ name: 'family-start' })
  })

  it('lets a user without a family make or join one', () => {
    useSessionStore().unlock(USER)

    for (const name of ['family-start', 'family-create', 'family-join']) {
      expect(familyGuard(to(name))).toBe(true)
    }
  })

  it('opens an invitation only after it was scanned', () => {
    useSessionStore().unlock(USER)

    expect(familyGuard(to('family-invitation'))).toEqual({ name: 'family-join' })

    scannedInvite.preview = {} as never
    expect(familyGuard(to('family-invitation'))).toBe(true)
  })

  it('sends a user with a family from the start screens back to /family', () => {
    useSessionStore().unlock({ ...USER, family: { id: 'f1', role: 'Member' } })

    for (const name of ['family-start', 'family-create', 'family-join', 'family-invitation']) {
      expect(familyGuard(to(name))).toEqual({ name: 'family' })
    }
    expect(familyGuard(to('family'))).toBe(true)
  })

  it('opens the kit of a new family only while its Secret Key waits to be saved', () => {
    useSessionStore().unlock({ ...USER, family: { id: 'f1', role: 'Owner' } })

    expect(familyGuard(to('family-kit'))).toEqual({ name: 'family' })

    familySecrets.secretKey = 'UANGKU-KEY'
    expect(familyGuard(to('family-kit'))).toBe(true)
  })

  it('opens the join kit only while a Secret Key waits to be saved', () => {
    useSessionStore().unlock({ ...USER, family: { id: 'f1', role: 'Member' } })

    expect(familyGuard(to('family-join-kit'))).toEqual({ name: 'family' })

    familySecrets.secretKey = 'UANGKU-KEY'
    expect(familyGuard(to('family-join-kit'))).toBe(true)
  })

  it('leaves every other route alone', () => {
    useSessionStore().unlock({ ...USER, family: { id: 'f1', role: 'Owner' } })

    expect(familyGuard(to('wallets'))).toBe(true)
  })
})
