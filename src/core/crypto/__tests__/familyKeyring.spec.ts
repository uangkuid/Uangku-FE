import { afterEach, describe, expect, it } from 'vitest'
import type { FamilyKey, UnlockedSession } from '@uangku/core-crypto'
import { familyKeyring } from '../familyKeyring'
import { keyring } from '../keyring'

function fakeKey(familyId: string, keyVersion: number) {
  const key = {
    familyId,
    keyVersion,
    publicKeyBase64: `PUB_${keyVersion}`,
    isDestroyed: false,
    destroy() {
      key.isDestroyed = true
    },
  }
  return key
}

function fakeSession() {
  const session = {
    isDestroyed: false,
    destroy() {
      session.isDestroyed = true
    },
  }
  return session
}

afterEach(() => {
  keyring.clear()
  familyKeyring.clear()
})

describe('familyKeyring', () => {
  it('keeps one key per family and destroys the one it replaces', () => {
    const v1 = fakeKey('family-1', 1)
    const v2 = fakeKey('family-1', 2)

    familyKeyring.set(v1 as unknown as FamilyKey)
    familyKeyring.set(v2 as unknown as FamilyKey)

    expect(familyKeyring.get('family-1')).toBe(v2)
    expect(v1.isDestroyed).toBe(true)
  })

  it('is wiped with the user keys', () => {
    const key = fakeKey('family-1', 1)
    keyring.set(fakeSession() as unknown as UnlockedSession, 'user-1')
    familyKeyring.set(key as unknown as FamilyKey)

    keyring.clear()

    expect(familyKeyring.get('family-1')).toBeNull()
    expect(key.isDestroyed).toBe(true)
  })

  it('starts over when another account signs in, and survives the same one', () => {
    const key = fakeKey('family-1', 1)
    keyring.set(fakeSession() as unknown as UnlockedSession, 'user-1')
    familyKeyring.set(key as unknown as FamilyKey)

    keyring.set(fakeSession() as unknown as UnlockedSession, 'user-1')
    expect(familyKeyring.get('family-1')).toBe(key)

    keyring.set(fakeSession() as unknown as UnlockedSession, 'user-2')
    expect(familyKeyring.get('family-1')).toBeNull()
    expect(key.isDestroyed).toBe(true)
  })
})
