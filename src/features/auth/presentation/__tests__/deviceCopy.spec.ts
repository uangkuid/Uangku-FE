import { describe, expect, it } from 'vitest'
import type { DeviceSession } from '../../domain/model/DeviceSession'
import { deviceActivity } from '../deviceCopy'

// Local times, so that the calendar day is the same wherever the tests run.
const NOW = new Date(2026, 11, 29, 12, 0).getTime()

function device(overrides: Partial<DeviceSession>): DeviceSession {
  return {
    id: 'a',
    name: 'Safari on iPhone',
    type: 'phone',
    current: false,
    signedInAt: new Date(2026, 11, 2, 9, 0).getTime(),
    lastActiveAt: NOW,
    ...overrides,
  }
}

describe('deviceActivity', () => {
  it.each([
    [new Date(2026, 11, 29, 11, 57), 'Last active just now'],
    // A server clock that is ahead of this one.
    [new Date(2026, 11, 29, 12, 3), 'Last active just now'],
    [new Date(2026, 11, 29, 11, 18), 'Last active 42 minutes ago'],
    [new Date(2026, 11, 29, 11, 0), 'Last active 1 hour ago'],
    [new Date(2026, 11, 29, 9, 30), 'Last active 2 hours ago'],
    [new Date(2026, 11, 28, 8, 0), 'Last active yesterday'],
    [new Date(2026, 11, 27, 23, 0), 'Last active 27 Dec 2026'],
  ])('says when another device was last active, at %s', (at, expected) => {
    expect(deviceActivity(device({ lastActiveAt: at.getTime() }), NOW)).toBe(expected)
  })

  it('says when this device signed in', () => {
    expect(deviceActivity(device({ current: true }), NOW)).toBe('Active now · Signed in 2 Dec 2026')
    expect(deviceActivity(device({ current: true, signedInAt: null }), NOW)).toBe('Active now')
  })

  it('falls back to the sign-in when the last activity is not known', () => {
    expect(deviceActivity(device({ lastActiveAt: null }), NOW)).toBe('Signed in 2 Dec 2026')
    expect(deviceActivity(device({ lastActiveAt: null, signedInAt: null }), NOW)).toBe('')
  })
})
