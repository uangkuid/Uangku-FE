import type { User } from '@/core/model'
import { offlineModeEnabled } from '@/core/platform/offlineMode'
import { safeStorage } from '@/core/platform/safeStorage'
import {
  OFFLINE_DAYS,
  type OfflineAccess,
  type OfflineAccessRepository,
} from '../../domain/OfflineAccessRepository'
import { normalizeEmail } from '../../domain/secretKey'

export const OFFLINE_VAULT_KEY = 'uangku.offline-vault'

const DAY_MS = 24 * 60 * 60 * 1000

/** What the server answers at sign-in, which the password and Secret Key open on the device. */
export interface VaultKeys {
  salt: string
  iterations: number
  publicKey: string
  wrappedPrivateKey: string
  signPublicKey: string
  wrappedSignPrivateKey: string
}

export interface Vault extends VaultKeys {
  user: User
  /** When the server last confirmed the session (epoch milliseconds). */
  contactedAt: number
}

interface Entry {
  v: 1
  /** Who trusts this device. */
  email: string
  /** Null after a sign-out, until the next sign-in with the server. */
  vault: Vault | null
}

/**
 * What a trusted device needs to unlock without a connection (`docs/offline-mode-plan.md` §5.2), for
 * one account per browser, like the Secret Key. Nothing here opens anything by itself: the private
 * keys are wrapped under the password and the Secret Key, and neither those nor a token is kept. The
 * public keys are proven against the private ones at every unlock, so they need no trust.
 *
 * Without the server nobody counts the guesses at the password, which is why the user has to ask for
 * it. Turning offline mode off hides the vault, but it can still be emptied then. The limit in days is a rule of the app, no protection from someone who owns the storage.
 */
export class OfflineVault implements OfflineAccessRepository {
  isTrusted(email: string): boolean {
    return this.readEnabled()?.email === normalizeEmail(email)
  }

  access(): OfflineAccess {
    const vault = this.readEnabled()?.vault
    if (!vault) return { state: 'none' }
    if (Date.now() - vault.contactedAt > OFFLINE_DAYS * DAY_MS) return { state: 'expired' }
    return { state: 'ready', user: vault.user }
  }

  /** The vault to unlock `email` with, or null when this device may not do so without the server. */
  find(email: string): Vault | null {
    return this.isTrusted(email) && this.access().state === 'ready'
      ? this.readEnabled()!.vault
      : null
  }

  recordContact(user: User): void {
    const entry = this.readEnabled()
    if (entry?.vault?.user.id !== user.id) return
    this.write({ ...entry, vault: { ...entry.vault, user: kept(user), contactedAt: Date.now() } })
  }

  drop(userId?: string): void {
    const entry = this.read()
    if (!entry?.vault || (userId && entry.vault.user.id !== userId)) return
    this.write({ ...entry, vault: null })
  }

  /** After a sign-in with the server, at `contactedAt`, on a device the user trusts. */
  trust(user: User, keys: VaultKeys, contactedAt = Date.now()): void {
    // What an earlier sign-in left is out of date, or another account's.
    if (!offlineModeEnabled()) return this.drop()
    const vault = { ...keys, user: kept(user), contactedAt }
    this.write({ v: 1, email: normalizeEmail(user.email), vault })
  }

  /** After one on a device they do not: another account's vault does not stay behind either. */
  distrust(user: User): void {
    if (this.read()?.email === normalizeEmail(user.email)) safeStorage.remove(OFFLINE_VAULT_KEY)
    else this.drop()
  }

  private write(entry: Entry) {
    safeStorage.set(OFFLINE_VAULT_KEY, JSON.stringify(entry))
  }

  private readEnabled(): Entry | null {
    return offlineModeEnabled() ? this.read() : null
  }

  private read(): Entry | null {
    try {
      const entry = JSON.parse(safeStorage.get(OFFLINE_VAULT_KEY) ?? 'null') as Entry | null
      if (entry?.v !== 1 || typeof entry.email !== 'string') return null
      return { ...entry, vault: isVault(entry.vault) ? entry.vault : null }
    } catch {
      return null
    }
  }
}

/** The photo's URL works for a day, and only with a connection. */
function kept(user: User): User {
  return { ...user, avatar: null }
}

function isVault(value: unknown): value is Vault {
  const vault = value as Partial<Record<keyof Vault, unknown>> | null
  return (
    typeof vault === 'object' &&
    vault !== null &&
    typeof (vault.user as User | undefined)?.id === 'string' &&
    typeof vault.contactedAt === 'number' &&
    typeof vault.iterations === 'number' &&
    [
      vault.salt,
      vault.publicKey,
      vault.wrappedPrivateKey,
      vault.signPublicKey,
      vault.wrappedSignPrivateKey,
    ].every((part) => typeof part === 'string')
  )
}
