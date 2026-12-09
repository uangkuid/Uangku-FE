import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalFamilyKeyWatermark } from '../local/FamilyKeyWatermark'
import { installFakeWebLocks } from './fakeWebLocks'

describe('LocalFamilyKeyWatermark', () => {
  let removeLocks: () => void

  beforeEach(() => {
    localStorage.clear()
    removeLocks = installFakeWebLocks()
  })
  afterEach(() => {
    removeLocks()
    vi.restoreAllMocks()
  })

  it('only ever goes up, per account and family', async () => {
    const watermark = new LocalFamilyKeyWatermark()

    await watermark.raise('user-1', 'family-1', 3)
    await watermark.raise('user-1', 'family-1', 2)

    expect(watermark.get('user-1', 'family-1')).toBe(3)
    expect(watermark.get('user-1', 'family-2')).toBe(0)
    expect(watermark.get('user-2', 'family-1')).toBe(0)
  })

  it('never lowers a family when two tabs raise it at once', async () => {
    const tabA = new LocalFamilyKeyWatermark()
    const tabB = new LocalFamilyKeyWatermark()

    await Promise.all([
      tabA.raise('user-1', 'family-1', 3),
      tabB.raise('user-1', 'family-1', 2),
      tabB.raise('user-1', 'family-2', 2),
    ])

    expect(tabA.get('user-1', 'family-1')).toBe(3)
    expect(tabA.get('user-1', 'family-2')).toBe(2)
  })

  it('reports no mark stored without Web Locks, as tabs could then lower it', async () => {
    removeLocks()

    await expect(new LocalFamilyKeyWatermark().raise('user-1', 'family-1', 2)).resolves.toBe(false)
    expect(new LocalFamilyKeyWatermark().get('user-1', 'family-1')).toBe(0)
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
