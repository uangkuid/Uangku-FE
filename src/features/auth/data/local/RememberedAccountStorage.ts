import { safeStorage } from '@/core/platform/safeStorage'
import type {
  RememberedAccount,
  RememberedAccountRepository,
} from '../../domain/RememberedAccountRepository'

export const REMEMBERED_ACCOUNT_KEY = 'uangku.last-account'

/**
 * The name and email of the last account, as text in `localStorage`: they open nothing. The email is
 * kept whole, since signing in needs it, and masked only where it is shown.
 */
export class RememberedAccountStorage implements RememberedAccountRepository {
  find(): RememberedAccount | null {
    try {
      const entry = JSON.parse(safeStorage.get(REMEMBERED_ACCOUNT_KEY) ?? 'null') as Record<
        string,
        unknown
      > | null
      const { v, userId, name, email } = entry ?? {}
      const valid =
        v === 1 &&
        typeof userId === 'string' &&
        typeof name === 'string' &&
        typeof email === 'string'
      return valid ? { userId, name, email } : null
    } catch {
      return null
    }
  }

  keep({ userId, name, email }: RememberedAccount): void {
    safeStorage.set(REMEMBERED_ACCOUNT_KEY, JSON.stringify({ v: 1, userId, name, email }))
  }

  drop(): void {
    safeStorage.remove(REMEMBERED_ACCOUNT_KEY)
  }
}
