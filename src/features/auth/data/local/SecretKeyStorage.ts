import { safeStorage } from '@/core/platform/safeStorage'
import type { SecretKeyRepository } from '../../domain/AuthRepository'
import { normalizeEmail } from '../../domain/secretKey'

/**
 * Remembers one Secret Key on this device, in `localStorage`, when the user asks for it (like
 * 1Password's trusted devices). The key alone opens nothing: the password is still required, and
 * it is never stored.
 */
export const SECRET_KEY_STORAGE_KEY = 'uangku.device-secret-key'

interface Entry {
  email: string
  secretKey: string
}

export class SecretKeyStorage implements SecretKeyRepository {
  find(email: string): string | null {
    const entry = this.read()
    return entry && entry.email === normalizeEmail(email) ? entry.secretKey : null
  }

  remember(email: string, secretKey: string) {
    const entry: Entry = { email: normalizeEmail(email), secretKey }
    safeStorage.set(SECRET_KEY_STORAGE_KEY, JSON.stringify(entry))
  }

  forget(email: string) {
    if (this.read()?.email === normalizeEmail(email)) safeStorage.remove(SECRET_KEY_STORAGE_KEY)
  }

  private read(): Entry | null {
    const raw = safeStorage.get(SECRET_KEY_STORAGE_KEY)
    if (!raw) return null
    try {
      const entry = JSON.parse(raw) as Partial<Entry>
      return typeof entry.email === 'string' && typeof entry.secretKey === 'string'
        ? { email: entry.email, secretKey: entry.secretKey }
        : null
    } catch {
      return null
    }
  }
}
