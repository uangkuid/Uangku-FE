import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { User } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { FamilyInviteError } from '@/features/family/domain/model/familyInvites'
import { FamilyKeyError } from '@/features/family/domain/model/familyKeys'
import { familySecrets } from '@/features/family/presentation/familySecrets'
import {
  DETAILS,
  JOINED,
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

describe('familyStore, own name and members', () => {
  it('seals the name, then reads the members again', async () => {
    const { store } = setup()
    await store.load()
    family.familyMemberUseCases.getMembers.mockClear()

    await store.saveOwnName('Orata Baru')

    expect(family.familyMemberUseCases.setDisplayName).toHaveBeenCalledWith('f1', 'Orata Baru')
    expect(store.ownName).toBe('current')
    expect(family.familyMemberUseCases.getMembers).toHaveBeenCalledTimes(1)
  })

  it('keeps asking for the name when it cannot be sealed', async () => {
    family.familyMemberUseCases.refreshOwnName.mockResolvedValue('nameNeeded')
    const { store } = setup()
    await store.load()
    family.familyMemberUseCases.setDisplayName.mockRejectedValue(new Error('offline'))

    await expect(store.saveOwnName('Orata')).rejects.toThrow('offline')

    expect(store.ownName).toBe('nameNeeded')
  })

  it('gives the key to the pending members and reads them again', async () => {
    family.familyKeyUseCases.grantPendingMembers.mockResolvedValue(['u2', 'u3'])
    const { store } = setup()
    await store.load()
    family.familyMemberUseCases.getMembers.mockClear()

    await expect(store.grantPending()).resolves.toBe(2)

    expect(family.familyKeyUseCases.grantPendingMembers).toHaveBeenCalledWith('f1')
    expect(family.familyMemberUseCases.getMembers).toHaveBeenCalledTimes(1)
  })

  it('re-reads the members after a grant that failed partway', async () => {
    family.familyKeyUseCases.grantPendingMembers.mockRejectedValue(new Error('offline'))
    const { store } = setup()
    await store.load()
    family.familyMemberUseCases.getMembers.mockClear()

    await expect(store.grantPending()).rejects.toThrow('offline')

    expect(family.familyMemberUseCases.getMembers).toHaveBeenCalledTimes(1)
  })

  it('keeps the newest read of the members when an older one answers last', async () => {
    const { store } = setup()
    await store.load()
    const later = [{ ...MEMBERS[0]!, userId: 'u9' }]
    let answerOlder!: (list: typeof MEMBERS) => void
    family.familyMemberUseCases.getMembers
      .mockReturnValueOnce(new Promise((resolve) => (answerOlder = resolve)))
      .mockResolvedValueOnce(later)

    const older = store.refreshMembers()
    await store.refreshMembers()
    answerOlder(MEMBERS)
    await older

    expect(store.members).toEqual(later)
  })

  it('does not let a name saved for one family answer the prompt of the next', async () => {
    family.familyMemberUseCases.refreshOwnName.mockResolvedValue('nameNeeded')
    const { store, session } = setup()
    await store.load()
    let sealed!: () => void
    family.familyMemberUseCases.setDisplayName.mockReturnValue(
      new Promise<void>((resolve) => (sealed = resolve)),
    )

    const saving = store.saveOwnName('Orata')
    session.setFamily('u1', { id: 'f2', role: 'Owner' })
    await store.load()
    sealed()
    await saving

    expect(store.ownName).toBe('nameNeeded')
  })

  it('does not read members before the family is open', async () => {
    const { store } = setup()

    await store.refreshMembers()

    expect(family.familyMemberUseCases.getMembers).not.toHaveBeenCalled()
  })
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

    session.setFamily('u1', null)

    expect(store.status).toBe('idle')
    expect(store.details).toBeNull()
    expect(store.members).toEqual([])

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
  describe('create', () => {
    const NO_FAMILY: User = { ...USER, family: null }

    it('makes the family, records it in the session and keeps the key for the kit', async () => {
      const { store, session } = setup(NO_FAMILY)

      const id = await store.create('  Oratakashi Family ')

      expect(family.familyKeyUseCases.createFamily).toHaveBeenCalledWith('  Oratakashi Family ')
      expect(id).toBe('f-new')
      expect(session.user?.family).toEqual({ id: 'f-new', role: 'Owner' })
      expect(store.isAdmin).toBe(true)
      expect(familySecrets.secretKey).toBe('UANGKU-F3WN-P8LC-J6Y-2DA')
      expect(familySecrets.familyName).toBe('Oratakashi Family')
      // The user's own name is sealed for the others.
      expect(family.familyMemberUseCases.setDisplayName).toHaveBeenCalledWith('f-new', 'Orata')
    })

    it('does not wait for the member name, which may stall', async () => {
      family.familyMemberUseCases.setDisplayName.mockReturnValue(new Promise(() => {}))
      const { store } = setup(NO_FAMILY)

      await expect(store.create('Oratakashi Family')).resolves.toBe('f-new')

      expect(familySecrets.secretKey).not.toBe('')
    })

    it('leaves the family made when its member name cannot be sealed', async () => {
      family.familyMemberUseCases.setDisplayName.mockRejectedValue(new Error('storage'))
      const { store, session } = setup(NO_FAMILY)

      await expect(store.create('Oratakashi Family')).resolves.toBe('f-new')

      expect(session.user?.family?.id).toBe('f-new')
      expect(familySecrets.secretKey).not.toBe('')
    })

    it('does not make a second family, nor record one that was refused', async () => {
      const { store } = setup()
      await expect(store.create('Another')).rejects.toBeInstanceOf(FamilyInviteError)
      expect(family.familyKeyUseCases.createFamily).not.toHaveBeenCalled()

      const refused = new Error('refused')
      family.familyKeyUseCases.createFamily.mockRejectedValue(refused)
      const other = setup(NO_FAMILY)
      await expect(other.store.create('Another')).rejects.toBe(refused)
      expect(other.session.user?.family).toBeNull()
      expect(familySecrets.secretKey).toBe('')
    })

    it('forgets the key when the account changes', async () => {
      const { store, session } = setup(NO_FAMILY)
      await store.create('Oratakashi Family')

      session.unlock({ ...NO_FAMILY, id: 'u2' })

      expect(familySecrets.secretKey).toBe('')
    })
  })

  describe('join', () => {
    const NO_FAMILY: User = { ...USER, family: null }

    it('records the family and the role in the session, and seals the account name', async () => {
      const { store, session } = setup(NO_FAMILY)

      const joined = await store.join('K7QP-2MXD')

      expect(family.familyInviteUseCases.joinWithCode).toHaveBeenCalledWith('K7QP-2MXD')
      expect(joined.keyOpened).toBe(true)
      expect(session.user?.family).toEqual({ id: 'f1', role: 'Member' })
      expect(store.hasFamily).toBe(true)
      expect(family.familyMemberUseCases.setDisplayName).toHaveBeenCalledWith('f1', 'Orata')
    })

    it('does not seal a name while the key is not open, but still records the family', async () => {
      family.familyInviteUseCases.joinWithCode.mockResolvedValue({
        ...JOINED,
        keyOpened: false,
        failure: { reason: 'pending' },
      })
      const { store, session } = setup(NO_FAMILY)

      await store.join('K7QP-2MXD')

      expect(session.user?.family).toEqual({ id: 'f1', role: 'Member' })
      expect(family.familyMemberUseCases.setDisplayName).not.toHaveBeenCalled()
    })

    it('leaves the session alone when the server refuses the code', async () => {
      family.familyInviteUseCases.joinWithCode.mockRejectedValue(new FamilyInviteError('gone'))
      const { store, session } = setup(NO_FAMILY)

      await expect(store.join('K7QP-2MXD')).rejects.toBeInstanceOf(FamilyInviteError)

      expect(session.user?.family).toBeNull()
    })

    it('never joins a second family', async () => {
      const { store } = setup()

      await expect(store.join('K7QP-2MXD')).rejects.toMatchObject({ reason: 'alreadyInFamily' })

      expect(family.familyInviteUseCases.joinWithCode).not.toHaveBeenCalled()
    })

    it('does not fail the join when the name cannot be sealed', async () => {
      family.familyMemberUseCases.setDisplayName.mockRejectedValue(new Error('offline'))
      const { store } = setup(NO_FAMILY)

      await expect(store.join('K7QP-2MXD')).resolves.toMatchObject({ familyId: 'f1' })
    })
  })
})
