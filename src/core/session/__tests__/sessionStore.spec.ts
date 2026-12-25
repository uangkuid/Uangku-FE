import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { User } from '@/core/model'
import { useSessionStore } from '../sessionStore'

const USER: User = {
  id: 'u1',
  name: 'Budi',
  email: 'budi@uangku.com',
  avatar: null,
  isPinEnabled: false,
  family: null,
}

beforeEach(() => setActivePinia(createPinia()))

describe('sessionStore.setFamily', () => {
  it('records the family the user made or joined, and its removal', () => {
    const session = useSessionStore()
    session.unlock(USER)

    session.setFamily('u1', { id: 'f1', role: 'Owner' })
    expect(session.user?.family).toEqual({ id: 'f1', role: 'Owner' })

    session.setFamily('u1', null)
    expect(session.user?.family).toBeNull()
    expect(session.status).toBe('unlocked')
  })

  it('ignores a family for a user who is no longer signed in', () => {
    const session = useSessionStore()
    session.unlock({ ...USER, id: 'u2' })

    session.setFamily('u1', { id: 'f1', role: 'Member' })

    expect(session.user?.family).toBeNull()
  })
})

describe('sessionStore.setAvatar', () => {
  it('shows the new picture without changing the rest of the session', () => {
    const session = useSessionStore()
    session.unlock(USER)

    session.setAvatar('u1', 'https://files/a.jpg')

    expect(session.user).toEqual({ ...USER, avatar: 'https://files/a.jpg' })
    expect(session.status).toBe('unlocked')
  })

  it('ignores a picture for a user who is no longer signed in', () => {
    const session = useSessionStore()
    session.unlock({ ...USER, id: 'u2' })

    session.setAvatar('u1', 'https://files/a.jpg')

    expect(session.user?.avatar).toBeNull()
  })
})

describe('sessionStore.setName', () => {
  it('shows the new name, unless the user is no longer signed in', () => {
    const session = useSessionStore()
    session.unlock(USER)

    session.setName('u1', 'Budi Santoso')
    session.setName('u2', 'Someone else')

    expect(session.user).toEqual({ ...USER, name: 'Budi Santoso' })
  })
})
