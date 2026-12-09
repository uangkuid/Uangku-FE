import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalKeyPinStore } from '../keyPins'

const OWNER = 'owner-1'
const keysOf = (n: number) => ({
  userId: 'member-1',
  publicKey: `PUB_${n}`,
  signPublicKey: `SIGN_${n}`,
  safetyNumber: `11111 2222${n}`,
})

describe('LocalKeyPinStore', () => {
  let pins: LocalKeyPinStore

  beforeEach(() => {
    localStorage.clear()
    pins = new LocalKeyPinStore()
  })
  afterEach(() => vi.restoreAllMocks())

  it('pins keys seen for the first time as unverified, trusting none of them', () => {
    expect(pins.observe(OWNER, keysOf(1)).status).toBe('unverified')
    expect(pins.signKeysOf(OWNER, 'member-1')).toEqual([])
  })

  it('trusts the signing key once the safety number is confirmed, digits only', () => {
    pins.observe(OWNER, keysOf(1))

    expect(pins.verify(OWNER, 'member-1', '11111\n22221')).toBe(true)
    expect(pins.get(OWNER, 'member-1')?.status).toBe('verified')
    expect(pins.signKeysOf(OWNER, 'member-1')).toEqual(['SIGN_1'])
  })

  it('reports no verification the browser would not store', () => {
    pins.observe(OWNER, keysOf(1))
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })

    expect(pins.verify(OWNER, 'member-1', keysOf(1).safetyNumber)).toBe(false)
    expect(pins.signKeysOf(OWNER, 'member-1')).toEqual([])
  })

  it('refuses a safety number that is not the pinned one', () => {
    pins.observe(OWNER, keysOf(1))

    expect(pins.verify(OWNER, 'member-1', '11111 22229')).toBe(false)
    expect(pins.get(OWNER, 'member-1')?.status).toBe('unverified')
  })

  it('marks other keys as changed and keeps only the verified signing key trusted', () => {
    pins.observe(OWNER, keysOf(1))
    pins.verify(OWNER, 'member-1', keysOf(1).safetyNumber)

    const pin = pins.observe(OWNER, keysOf(2))

    expect(pin.status).toBe('changed')
    expect(pins.signKeysOf(OWNER, 'member-1')).toEqual(['SIGN_1'])

    pins.verify(OWNER, 'member-1', keysOf(2).safetyNumber)
    expect(pins.signKeysOf(OWNER, 'member-1')).toEqual(['SIGN_2', 'SIGN_1'])
  })

  it('keeps the same status when the same keys are seen again', () => {
    pins.observe(OWNER, keysOf(1))
    pins.verify(OWNER, 'member-1', keysOf(1).safetyNumber)

    expect(pins.observe(OWNER, keysOf(1)).status).toBe('verified')
  })

  it('keeps pins per signed-in account', () => {
    pins.observe(OWNER, keysOf(1))
    pins.verify(OWNER, 'member-1', keysOf(1).safetyNumber)

    expect(pins.get('owner-2', 'member-1')).toBeNull()
    expect(pins.signKeysOf('owner-2', 'member-1')).toEqual([])
  })

  it('ignores stored entries that are not well-formed pins', () => {
    localStorage.setItem(
      `uangku.key-pin.${OWNER}.member-1`,
      JSON.stringify({ userId: 'member-1', status: 'verified' }),
    )
    localStorage.setItem(
      `uangku.key-pin.${OWNER}.member-2`,
      JSON.stringify({ ...keysOf(1), status: 'verified', retainedSignKeys: [] }),
    )

    expect(pins.get(OWNER, 'member-1')).toBeNull()
    // Stored under another member's entry.
    expect(pins.get(OWNER, 'member-2')).toBeNull()
  })

  it('writes only the member it changes, so another tab cannot overwrite the rest', () => {
    pins.observe(OWNER, keysOf(1))
    pins.verify(OWNER, 'member-1', keysOf(1).safetyNumber)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    pins.observe(OWNER, { ...keysOf(2), userId: 'member-2' })

    expect(setItem.mock.calls.map(([key]) => key)).toEqual([`uangku.key-pin.${OWNER}.member-2`])
    expect(pins.get(OWNER, 'member-1')?.status).toBe('verified')
  })
})
