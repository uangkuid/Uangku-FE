import { describe, expect, it } from 'vitest'
import { safetyNumberGroups, sealedNameText } from '../memberName'

describe('sealedNameText', () => {
  it('shows only a name that opened and whose writer is trusted', () => {
    expect(sealedNameText({ state: 'shown', text: 'Orata' }, 'Member')).toBe('Orata')
    expect(sealedNameText({ state: 'shown', text: '  ' }, 'Member')).toBe('Member')
    expect(sealedNameText({ state: 'none' }, 'Member')).toBe('Member')
    expect(sealedNameText({ state: 'unverified', writerId: 'u9' }, 'Member')).toBe('Member')
  })
})

describe('safetyNumberGroups', () => {
  it('splits the number into its groups', () => {
    expect(safetyNumberGroups('11111  22222\n33333')).toEqual(['11111', '22222', '33333'])
    expect(safetyNumberGroups('')).toEqual([])
  })
})
