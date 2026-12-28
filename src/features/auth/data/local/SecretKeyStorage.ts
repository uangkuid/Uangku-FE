import { offlineModeEnabled } from '@/core/platform/offlineMode'
import { safeStorage } from '@/core/platform/safeStorage'
import type { SecretKeyRepository } from '../../domain/AuthRepository'
import { normalizeEmail } from '../../domain/secretKey'
import {
  type DeviceSealed,
  dropDeviceKey,
  isDeviceSealed,
  openOnDevice,
  sealOnDevice,
} from './deviceCipher'
import { IndexedDbDeviceKeyStore, type DeviceKeyStore } from './DeviceKeyStore'

/**
 * Remembers one Secret Key on this device when the user asks for it (like 1Password's trusted
 * devices). `localStorage` holds only the email and the key encrypted with AES-256-GCM, bound to
 * that email; the AES key is a non-extractable `CryptoKey` in IndexedDB (`DeviceKeyStore`). So the
 * Secret Key never sits in storage, devtools or a profile backup as text. The password is still
 * required and never stored. Code running in the page could still decrypt it: this hides the key
 * at rest, it does not replace a Content-Security-Policy.
 */
export const SECRET_KEY_STORAGE_KEY = 'uangku.device-secret-key'

interface Entry extends DeviceSealed {
  v: 1
  email: string
  /** `SecretKeyRepository.offlineUse`; missing when it was never asked. */
  offline?: boolean
}

/** What the first version stored: the key as text. Read once, then encrypted. */
interface PlainEntry {
  email: string
  secretKey: string
}

export class SecretKeyStorage implements SecretKeyRepository {
  constructor(private readonly keys: DeviceKeyStore = new IndexedDbDeviceKeyStore()) {}

  has(email: string): boolean {
    return this.read()?.email === normalizeEmail(email)
  }

  async find(email: string): Promise<string | null> {
    const entry = this.read()
    if (!entry || entry.email !== normalizeEmail(email)) return null

    if ('secretKey' in entry) {
      await this.keep(entry.email, entry.secretKey)
      return entry.secretKey
    }

    try {
      return await openOnDevice(this.keys, entry, entry.email)
    } catch {
      // Site data was cleared in part, or the entry was tampered with: it can't be read again.
      await this.forget(entry.email)
      return null
    }
  }

  /** Best effort: when this browser can't keep a device key, nothing is stored, never plain text. */
  remember(email: string, secretKey: string): Promise<void> {
    // In offline mode the checkbox says what a remembered key does, so ticking it is the answer.
    return this.keep(email, secretKey, offlineModeEnabled() ? true : undefined)
  }

  offlineUse(email: string): boolean | null {
    const entry = this.read()
    if (!entry || entry.email !== normalizeEmail(email) || !('kid' in entry)) return null
    return typeof entry.offline === 'boolean' ? entry.offline : null
  }

  setOfflineUse(email: string, allowed: boolean): void {
    const entry = this.read()
    if (!entry || entry.email !== normalizeEmail(email) || !('kid' in entry)) return
    safeStorage.set(SECRET_KEY_STORAGE_KEY, JSON.stringify({ ...entry, offline: allowed }))
  }

  private async keep(email: string, secretKey: string, offline?: boolean): Promise<void> {
    const address = normalizeEmail(email)
    const previous = this.read()
    try {
      const sealed = await sealOnDevice(this.keys, secretKey, address)
      const entry: Entry = { v: 1, email: address, ...sealed, offline }
      safeStorage.set(SECRET_KEY_STORAGE_KEY, JSON.stringify(entry))
      if (this.read()?.email !== address) await this.keys.delete(sealed.kid)
    } catch {
      safeStorage.remove(SECRET_KEY_STORAGE_KEY)
    }
    if (previous && 'kid' in previous) await dropDeviceKey(this.keys, previous.kid)
  }

  async forget(email: string): Promise<void> {
    const entry = this.read()
    if (entry?.email !== normalizeEmail(email)) return
    safeStorage.remove(SECRET_KEY_STORAGE_KEY)
    if ('kid' in entry) await dropDeviceKey(this.keys, entry.kid)
  }

  private read(): Entry | PlainEntry | null {
    const raw = safeStorage.get(SECRET_KEY_STORAGE_KEY)
    if (!raw) return null
    try {
      const entry = JSON.parse(raw) as Record<string, unknown>
      if (typeof entry.email !== 'string') return null
      if (entry.v === 1 && isDeviceSealed(entry)) return entry as unknown as Entry
      return typeof entry.secretKey === 'string'
        ? { email: entry.email, secretKey: entry.secretKey }
        : null
    } catch {
      return null
    }
  }
}
