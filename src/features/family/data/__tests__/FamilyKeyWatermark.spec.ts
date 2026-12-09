import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalFamilyKeyWatermark } from '../local/FamilyKeyWatermark'

describe('LocalFamilyKeyWatermark', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('only ever goes up, per account and family', async () => {
    const watermark = new LocalFamilyKeyWatermark()

    await watermark.raise('user-1', 'family-1', 3)
    await watermark.raise('user-1', 'family-1', 2)

    expect(watermark.get('user-1', 'family-1')).toBe(3)
    expect(watermark.get('user-1', 'family-2')).toBe(0)
    expect(watermark.get('user-2', 'family-1')).toBe(0)
  })

  it('keeps every family when raises overlap', async () => {
    const watermark = new LocalFamilyKeyWatermark()

    await Promise.all([
      watermark.raise('user-1', 'family-1', 3),
      watermark.raise('user-1', 'family-2', 2),
    ])

    expect(watermark.get('user-1', 'family-1')).toBe(3)
    expect(watermark.get('user-1', 'family-2')).toBe(2)
  })

  it('survives a reload', async () => {
    await new LocalFamilyKeyWatermark().raise('user-1', 'family-1', 4)

    expect(new LocalFamilyKeyWatermark().get('user-1', 'family-1')).toBe(4)
  })

  it('reports a mark the browser would not store', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })

    await expect(new LocalFamilyKeyWatermark().raise('user-1', 'family-1', 2)).resolves.toBe(false)
  })

  it('ignores a stored value that is not a version', () => {
    localStorage.setItem('uangku.family-key-version.user-1.family-1', 'x')
    localStorage.setItem('uangku.family-key-version.user-1.family-2', '-1')

    const watermark = new LocalFamilyKeyWatermark()
    expect(watermark.get('user-1', 'family-1')).toBe(0)
    expect(watermark.get('user-1', 'family-2')).toBe(0)
  })
})
