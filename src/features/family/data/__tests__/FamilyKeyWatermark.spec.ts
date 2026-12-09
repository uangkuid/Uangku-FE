import { beforeEach, describe, expect, it } from 'vitest'
import { LocalFamilyKeyWatermark } from '../local/FamilyKeyWatermark'

describe('LocalFamilyKeyWatermark', () => {
  beforeEach(() => localStorage.clear())

  it('only ever goes up, per account and family', () => {
    const watermark = new LocalFamilyKeyWatermark()

    watermark.raise('user-1', 'family-1', 3)
    watermark.raise('user-1', 'family-1', 2)

    expect(watermark.get('user-1', 'family-1')).toBe(3)
    expect(watermark.get('user-1', 'family-2')).toBe(0)
    expect(watermark.get('user-2', 'family-1')).toBe(0)
  })

  it('survives a reload', () => {
    new LocalFamilyKeyWatermark().raise('user-1', 'family-1', 4)

    expect(new LocalFamilyKeyWatermark().get('user-1', 'family-1')).toBe(4)
  })

  it('ignores stored values that are not versions', () => {
    localStorage.setItem(
      'uangku.family-key-version.user-1',
      JSON.stringify({ 'family-1': 'x', 'family-2': -1, 'family-3': 2 }),
    )

    const watermark = new LocalFamilyKeyWatermark()
    expect(watermark.get('user-1', 'family-1')).toBe(0)
    expect(watermark.get('user-1', 'family-2')).toBe(0)
    expect(watermark.get('user-1', 'family-3')).toBe(2)
  })
})
