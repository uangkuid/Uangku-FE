import { safeStorage } from '@/core/platform/safeStorage'
import {
  type DeviceSealed,
  dropDeviceKey,
  isDeviceSealed,
  openOnDevice,
  sealOnDevice,
} from './deviceCipher'
import { IndexedDbDeviceKeyStore, type DeviceKeyStore } from './DeviceKeyStore'

export const PIN_UNLOCK_STORAGE_KEY = 'uangku.pin-unlock'
export const PIN_OFFER_STORAGE_KEY = 'uangku.pin-unlock-later'

export interface Enrolment {
  userId: string
  email: string
  /** The server's id of this device. */
  deviceId: string
  /** Epoch milliseconds. */
  expiresAt: number
}

interface Entry extends Enrolment, DeviceSealed {
  v: 1
}

/**
 * What lets this device unlock with the PIN, for one account per browser: the unlockKey, sealed by
 * `@uangku/core-crypto` under the PIN and a secret that only the server has, and once more under a
 * non-extractable device key. Neither the PIN nor that secret is ever stored.
 */
export class PinUnlockStorage {
  constructor(private readonly keys: DeviceKeyStore = new IndexedDbDeviceKeyStore()) {}

  find(): Enrolment | null {
    return this.read()
  }

  /** The sealed unlockKey, or null when it cannot be read anymore. */
  async open(deviceId: string): Promise<string | null> {
    const entry = this.read()
    if (entry?.deviceId !== deviceId) return null
    return openOnDevice(this.keys, entry, boundTo(entry)).catch(() => null)
  }

  /** Replaces what was kept. Rejects, keeping nothing new, when the device cannot store it. */
  async keep(enrolment: Enrolment, sealedUnlockKey: string): Promise<void> {
    const previous = this.read()
    const sealed = await sealOnDevice(this.keys, sealedUnlockKey, boundTo(enrolment))
    const entry: Entry = { v: 1, ...enrolment, ...sealed }
    safeStorage.set(PIN_UNLOCK_STORAGE_KEY, JSON.stringify(entry))
    if (this.read()?.deviceId !== enrolment.deviceId) {
      await dropDeviceKey(this.keys, sealed.kid)
      throw new Error('The device cannot keep the enrolment')
    }
    if (previous) await dropDeviceKey(this.keys, previous.kid)
  }

  /** Leaves an enrolment that has replaced this one, e.g. from another tab. */
  async drop(deviceId: string): Promise<void> {
    const entry = this.read()
    if (entry?.deviceId !== deviceId) return
    safeStorage.remove(PIN_UNLOCK_STORAGE_KEY)
    await dropDeviceKey(this.keys, entry.kid)
  }

  private read(): Entry | null {
    try {
      const entry = JSON.parse(safeStorage.get(PIN_UNLOCK_STORAGE_KEY) ?? 'null') as Record<
        string,
        unknown
      > | null
      const valid =
        entry?.v === 1 &&
        typeof entry.userId === 'string' &&
        typeof entry.email === 'string' &&
        typeof entry.deviceId === 'string' &&
        typeof entry.expiresAt === 'number' &&
        isDeviceSealed(entry)
      return valid ? (entry as unknown as Entry) : null
    } catch {
      return null
    }
  }
}

/** Keeps the sealed key from being moved to another account or device id. */
function boundTo({ userId, deviceId }: Enrolment): string {
  return `${userId}|${deviceId}`
}
