import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LocalFollowUpRotationStore } from '../local/FollowUpRotationStore'
import { installFakeWebLocks } from './fakeWebLocks'

describe('LocalFollowUpRotationStore', () => {
  let removeLocks: () => void

  beforeEach(() => {
    localStorage.clear()
    removeLocks = installFakeWebLocks()
  })
  afterEach(() => removeLocks())

  it('reports a debt until a newer version is current, then settles it', async () => {
    const store = new LocalFollowUpRotationStore()
    await store.mark('user-1', 'family-1', 2)

    await expect(store.settle('user-1', 'family-1', 2)).resolves.toBe(true)
    await expect(store.settle('user-1', 'family-1', 3)).resolves.toBe(false)
    expect(store.get('user-1', 'family-1')).toBeNull()
  })

  it('never settles a debt another tab recorded after the current version was read', async () => {
    const reader = new LocalFollowUpRotationStore()
    const rotator = new LocalFollowUpRotationStore()
    await rotator.mark('user-1', 'family-1', 2)

    // This tab read version 3 as current; meanwhile the other tab commits 4 and owes a follow-up.
    await Promise.all([
      rotator.mark('user-1', 'family-1', 4),
      reader.settle('user-1', 'family-1', 3),
    ])

    expect(rotator.get('user-1', 'family-1')).toBe(4)
  })

  it('clears only a debt for the version rotated past', async () => {
    const store = new LocalFollowUpRotationStore()
    await store.mark('user-1', 'family-1', 4)

    await store.clear('user-1', 'family-1', 3)
    expect(store.get('user-1', 'family-1')).toBe(4)

    await store.clear('user-1', 'family-1', 4)
    expect(store.get('user-1', 'family-1')).toBeNull()
  })

  it('records nothing without Web Locks, and keeps reporting what was recorded', async () => {
    const store = new LocalFollowUpRotationStore()
    await store.mark('user-1', 'family-1', 2)
    removeLocks()

    await expect(store.mark('user-1', 'family-1', 3)).resolves.toBe(false)
    await expect(store.settle('user-1', 'family-1', 5)).resolves.toBe(true)
    expect(store.get('user-1', 'family-1')).toBe(2)
  })
})
