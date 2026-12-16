import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { User } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { FamilyKeyError } from '@/features/family/domain/model/familyKeys'
import { familySecrets } from '@/features/family/presentation/familySecrets'
import {
  DETAILS,
  KEY_STATE,
  MEMBERS,
  fakeFamilyUseCases,
} from '@/features/family/presentation/__tests__/fakeFamily'
import { useFamilyStore } from '../family'

const family = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => family)

const USER: User = {
  id: 'u1',
  name: 'Orata',
  email: 'orata@uangku.id',
  avatar: null,
  isPinEnabled: false,
  family: { id: 'f1', role: 'Owner' },
}

function setup(user = USER) {
  setActivePinia(createPinia())
  const session = useSessionStore()
  session.unlock(user)
  return { session, store: useFamilyStore() }
}

beforeEach(() => {
  Object.assign(family, fakeFamilyUseCases())
  familySecrets.clear()
})

describe('familyStore', () => {
  it('takes the family and the role from the session', () => {
    const { store, session } = setup()

    expect(store.familyId).toBe('f1')
    expect(store.hasFamily).toBe(true)
    expect(store.isAdmin).toBe(true)

    session.setFamily('u1', { id: 'f1', role: 'Member' })
    expect(store.isAdmin).toBe(false)
  })

  it('opens the key, then reads the family and its members', async () => {
    const { store } = setup()

    const loading = store.load()
    expect(store.status).toBe('loading')
    await loading

    expect(family.familyKeyUseCases.openFamilyKey).toHaveBeenCalledWith('f1')
    expect(store.status).toBe('ready')
    expect(store.keyState).toEqual(KEY_STATE)
    expect(store.details).toEqual(DETAILS)
    expect(store.members).toEqual(MEMBERS)
    expect(store.ownName).toBe('current')
  })

  it('reads once however often screens ask', async () => {
    const { store } = setup()

    await Promise.all([store.load(), store.load()])
    await store.load()

    expect(family.familyKeyUseCases.openFamilyKey).toHaveBeenCalledTimes(1)
  })

  it('does nothing for a user without a family', async () => {
    const { store } = setup({ ...USER, family: null })

    await store.load()

    expect(store.status).toBe('idle')
    expect(family.familyKeyUseCases.openFamilyKey).not.toHaveBeenCalled()
  })

  it('is locked while the member has no key yet, and opens with the Secret Key', async () => {
    family.familyKeyUseCases.openFamilyKey.mockRejectedValue(
      new FamilyKeyError({ reason: 'pending' }),
    )
    const { store } = setup()
    await store.load()

    expect(store.status).toBe('locked')
    expect(store.locked).toBe(true)
    expect(store.details).toBeNull()
    // A locked family is not asked again by every screen.
    await store.load()
    expect(family.familyKeyUseCases.openFamilyKey).toHaveBeenCalledTimes(1)

    await store.unlockWithSecret('UANGKU-KEY')

    expect(family.familyKeyUseCases.openFamilyKeyWithSecret).toHaveBeenCalledWith(
      'f1',
      'UANGKU-KEY',
    )
    expect(store.status).toBe('ready')
    expect(store.members).toEqual(MEMBERS)
  })

  it('rejects a wrong Secret Key and stays locked', async () => {
    family.familyKeyUseCases.openFamilyKey.mockRejectedValue(
      new FamilyKeyError({ reason: 'pending' }),
    )
    const wrong = new FamilyKeyError({ reason: 'wrongSecretKey' })
    family.familyKeyUseCases.openFamilyKeyWithSecret.mockRejectedValue(wrong)
    const { store } = setup()
    await store.load()

    await expect(store.unlockWithSecret('nope')).rejects.toBe(wrong)

    expect(store.status).toBe('locked')
  })

  it('keeps the error and tries again on the next load', async () => {
    const offline = new Error('offline')
    family.familyKeyUseCases.openFamilyKey.mockRejectedValueOnce(offline)
    const { store } = setup()

    await store.load()
    expect(store.status).toBe('error')
    expect(store.failure).toBe(offline)

    await store.load()
    expect(store.status).toBe('ready')
    expect(store.failure).toBeNull()
  })

  it('shows the family even when signing the own name again fails', async () => {
    family.familyMemberUseCases.refreshOwnName.mockRejectedValue(new Error('offline'))
    const { store } = setup()

    await store.load()

    expect(store.status).toBe('ready')
    expect(store.ownName).toBeNull()
  })

  it('starts over when the account or its family changes', async () => {
    const { store, session } = setup()
    await store.load()
    familySecrets.secretKey = 'UANGKU-KIT'

    session.setFamily('u1', null)

    expect(store.status).toBe('idle')
    expect(store.details).toBeNull()
    expect(store.members).toEqual([])
    expect(familySecrets.secretKey).toBe('')

    session.setFamily('u1', { id: 'f2', role: 'Member' })
    await store.load()
    expect(family.familyKeyUseCases.openFamilyKey).toHaveBeenLastCalledWith('f2')
  })

  it('keeps the profile photo change from resetting the family', async () => {
    const { store, session } = setup()
    await store.load()

    session.setAvatar('u1', 'https://files/a.jpg')
    await flushPromises()

    expect(store.status).toBe('ready')
  })

  it('drops an answer for the previous account', async () => {
    let open!: (state: typeof KEY_STATE) => void
    family.familyKeyUseCases.openFamilyKey.mockReturnValueOnce(
      new Promise((resolve) => (open = resolve)),
    )
    const { store, session } = setup()
    const loading = store.load()

    session.unlock({ ...USER, id: 'u2', family: null })
    open(KEY_STATE)
    await loading

    expect(store.status).toBe('idle')
    expect(store.details).toBeNull()
  })
})
