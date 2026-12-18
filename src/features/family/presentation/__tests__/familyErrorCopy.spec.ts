import { describe, expect, it } from 'vitest'
import { ApiError } from '@/core/network/ApiError'
import { FamilyInviteError } from '../../domain/model/familyInvites'
import { FamilyKeyError } from '../../domain/model/familyKeys'
import { familyErrorCopy } from '../familyErrorCopy'

describe('familyErrorCopy', () => {
  it('words each failure the user can act on', () => {
    expect(familyErrorCopy(new FamilyKeyError({ reason: 'wrongSecretKey' }), 'x')).toContain(
      'isn’t this family’s Secret Key',
    )
    expect(familyErrorCopy(new FamilyKeyError({ reason: 'pending' }), 'x')).toContain(
      'Family Secret Key',
    )
    expect(familyErrorCopy(new FamilyInviteError('gone'), 'x')).toBe(
      'This invitation has ended. Ask the admin for a new one.',
    )
  })

  it('says when a rotation lets writes through again', () => {
    const until = new FamilyKeyError({
      reason: 'rotationInProgress',
      startedBy: null,
      expiresAt: '2026-12-16T10:15:00Z',
    })
    const unknown = new FamilyKeyError({
      reason: 'rotationInProgress',
      startedBy: null,
      expiresAt: null,
    })

    expect(familyErrorCopy(until, 'x')).toMatch(/Try again after \d{1,2}[:.]\d{2}/)
    expect(familyErrorCopy(unknown, 'x')).toContain('in a few minutes')
    // A 423 that was not mapped yet reads the same.
    const locked = new ApiError(423, 'locked', { expires_at: '2026-12-16T10:15:00Z' })
    expect(familyErrorCopy(locked, 'x')).toMatch(/Try again after/)
  })

  it('never shows the server message, and names what failed otherwise', () => {
    expect(familyErrorCopy(new ApiError(0, 'Failed to fetch'), 'open your family')).toBe(
      'Couldn’t open your family. Check your connection and try again.',
    )
    expect(familyErrorCopy(new ApiError(403, 'You not authorized'), 'open your family')).toBe(
      'You can’t open your family.',
    )
    expect(familyErrorCopy(new ApiError(500, 'SQLSTATE[HY000]'), 'open your family')).toBe(
      'Couldn’t open your family. Try again.',
    )
    expect(familyErrorCopy(new Error('boom'), 'open your family')).toBe(
      'Couldn’t open your family. Try again.',
    )
  })
})
