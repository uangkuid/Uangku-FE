import { safeStorage } from '@/core/platform/safeStorage'
import type { SecretKeyRepository } from '../../domain/AuthRepository'
import { normalizeEmail } from '../../domain/secretKey'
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

interface Entry {
  v: 1
  email: string
  kid: string
  enc: 'A256GCM'
  iv: string
  data: string
}

/** What the first version stored: the key as text. Read once, then encrypted. */
interface PlainEntry {
  email: string
  secretKey: string
}

const encoder = new TextEncoder()

export class SecretKeyStorage implements SecretKeyRepository {
  constructor(private readonly keys: DeviceKeyStore = new IndexedDbDeviceKeyStore()) {}

  has(email: string): boolean {
    return this.read()?.email === normalizeEmail(email)
  }

  async find(email: string): Promise<string | null> {
    const entry = this.read()
    if (!entry || entry.email !== normalizeEmail(email)) return null

    if ('secretKey' in entry) {
      await this.remember(entry.email, entry.secretKey)
      return entry.secretKey
    }

    try {
      const key = await this.keys.get(entry.kid)
      if (!key) throw new Error('The device key is gone')
      const plain = await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: fromBase64Url(entry.iv),
          additionalData: encoder.encode(entry.email),
        },
        key,
        fromBase64Url(entry.data),
      )
      return new TextDecoder().decode(plain)
    } catch {
      // Site data was cleared in part, or the entry was tampered with: it can't be read again.
      await this.forget(entry.email)
      return null
    }
  }

  /** Best effort: when this browser can't keep a device key, nothing is stored, never plain text. */
  async remember(email: string, secretKey: string): Promise<void> {
    const address = normalizeEmail(email)
    const previous = this.read()
    try {
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
        'encrypt',
        'decrypt',
      ])
      const kid = crypto.randomUUID()
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const data = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: encoder.encode(address) },
        key,
        encoder.encode(secretKey),
      )
      await this.keys.put(kid, key)
      const entry: Entry = {
        v: 1,
        email: address,
        kid,
        enc: 'A256GCM',
        iv: toBase64Url(iv),
        data: toBase64Url(new Uint8Array(data)),
      }
      safeStorage.set(SECRET_KEY_STORAGE_KEY, JSON.stringify(entry))
      if (this.read()?.email !== address) await this.keys.delete(kid)
    } catch {
      safeStorage.remove(SECRET_KEY_STORAGE_KEY)
    }
    if (previous && 'kid' in previous) await this.dropKey(previous.kid)
  }

  async forget(email: string): Promise<void> {
    const entry = this.read()
    if (entry?.email !== normalizeEmail(email)) return
    safeStorage.remove(SECRET_KEY_STORAGE_KEY)
    if ('kid' in entry) await this.dropKey(entry.kid)
  }

  private async dropKey(kid: string) {
    try {
      await this.keys.delete(kid)
    } catch {
      // Without IndexedDB there was no key to drop.
    }
  }

  private read(): Entry | PlainEntry | null {
    const raw = safeStorage.get(SECRET_KEY_STORAGE_KEY)
    if (!raw) return null
    try {
      const entry = JSON.parse(raw) as Record<string, unknown>
      if (typeof entry.email !== 'string') return null
      if (
        entry.v === 1 &&
        entry.enc === 'A256GCM' &&
        typeof entry.kid === 'string' &&
        typeof entry.iv === 'string' &&
        typeof entry.data === 'string'
      ) {
        return entry as unknown as Entry
      }
      return typeof entry.secretKey === 'string'
        ? { email: entry.email, secretKey: entry.secretKey }
        : null
    } catch {
      return null
    }
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}
