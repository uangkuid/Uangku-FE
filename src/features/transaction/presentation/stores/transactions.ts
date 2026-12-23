import { computed, reactive, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { dateParts, today, type IsoDate } from '@/core/common/date'
import { useSessionStore } from '@/core/session/sessionStore'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { transactionUseCases } from '../../di'
import type {
  TransactionChanges,
  TransactionDraft,
  UserTransaction,
} from '../../domain/model/UserTransaction'
import { toTransactionEntry } from '../transactionEntry'

/** What is read at once: a calendar year, or everything. */
export type Scope = number | 'all'
export type ScopeStatus = 'loading' | 'ready' | 'error'

/** Which kinds of transactions a day already has. */
export interface DayActivity {
  income: boolean
  expense: boolean
}

/** A longer range of dates reads everything instead of year by year. */
const MOST_YEARS = 4

/** The scopes that hold every day from `from` to `to`; without a `from`, that is everything. */
export function scopesOf(from?: IsoDate, to?: IsoDate): Scope[] {
  if (!from) return ['all']
  const first = dateParts(from).year
  const count = dateParts(to ?? from).year - first + 1
  return count > MOST_YEARS ? ['all'] : Array.from({ length: count }, (_, index) => first + index)
}

/** The first and last day of a scope. The backend takes no date before 1970. */
function daysOf(scope: Scope): [from: IsoDate, to: IsoDate] {
  return scope === 'all' ? ['1970-01-01', '9999-12-31'] : [`${scope}-01-01`, `${scope}-12-31`]
}

/**
 * What the user recorded, from the backend and opened on this device. It is read a year at a time as
 * the screens ask for it. A change reaches the backend first, and then this list and the wallet's
 * balance, so both stay right without a second read.
 */
export const useTransactionsStore = defineStore('transactions', () => {
  const session = useSessionStore()
  const wallets = useWalletsStore()
  const categories = useCategoriesStore()

  /** Within a day in the backend's order, the last recorded first. */
  const stored = shallowRef<UserTransaction[]>([])
  const statuses = reactive(new Map<Scope, ScopeStatus>())
  const pending = new Map<Scope, Promise<void>>()
  /** What a failed change left in doubt, until it is read again: wallets' balances, and scopes. */
  const staleWallets = reactive(new Map<string, symbol>())
  const staleScopes = reactive(new Set<Scope>())
  /** Those for which such a read failed. A retry on its way does not settle it; its success does. */
  const failedReads = reactive(new Set<string | Scope>())
  /** Counts the changes to each wallet that got an answer, or failed. */
  const answered = new Map<string, number>()
  /** Counts the changes tried here, so that a list read around one is read again. */
  let writes = 0
  /** Counts the accounts seen, so that an answer for the previous one is dropped. */
  let generation = 0

  // They were opened with one user's keys: another account, or none, starts empty.
  watch(
    () => session.user?.id,
    () => {
      generation++
      stored.value = []
      statuses.clear()
      pending.clear()
      staleWallets.clear()
      staleScopes.clear()
      failedReads.clear()
      answered.clear()
    },
    { flush: 'sync' },
  )

  /** The latest first. */
  const entries = computed(() =>
    stored.value
      .map((transaction) =>
        toTransactionEntry(
          transaction,
          wallets.find(transaction.walletId),
          categories.list.find((category) => category.id === transaction.categoryId),
        ),
      )
      .sort((a, b) => b.date.localeCompare(a.date)),
  )

  /** The years to choose from: those around today, and any with a transaction. */
  const years = computed(() => {
    const now = dateParts(today()).year
    const known = stored.value.map((transaction) => dateParts(transaction.date).year)
    const first = Math.min(now - 3, ...known)
    const last = Math.max(now + 1, ...known)
    return Array.from({ length: last - first + 1 }, (_, index) => first + index)
  })

  function find(id: string) {
    return entries.value.find((entry) => entry.id === id)
  }

  /** The transaction behind an entry, for a change to build on. */
  function get(id: string) {
    return stored.value.find((transaction) => transaction.id === id)
  }

  function isReady(scope: Scope) {
    return statuses.get('all') === 'ready' || statuses.get(scope) === 'ready'
  }

  function statusOf(scopes: Scope[]): ScopeStatus {
    if (scopes.every(isReady)) return 'ready'
    return scopes.some((scope) => statuses.get(scope) === 'error') ? 'error' : 'loading'
  }

  /** Null while the day's year has not been read. */
  function activityOn(date: IsoDate): DayActivity | null {
    if (!isReady(dateParts(date).year)) return null
    const types = stored.value
      .filter((transaction) => transaction.date === date)
      .map((transaction) => transaction.type)
    return { income: types.includes('income'), expense: types.includes('expense') }
  }

  async function read(scope: Scope): Promise<void> {
    const asked = generation
    const [from, to] = daysOf(scope)
    let found
    let before
    do {
      before = writes
      found = await transactionUseCases.getTransactions(from, to)
      if (asked !== generation) return
    } while (before !== writes)
    // One found may be known by a date outside this scope, from before another device moved it.
    const ids = new Set(found.map((transaction) => transaction.id))
    const others = stored.value.filter(({ id, date }) => !ids.has(id) && (date < from || date > to))
    stored.value = [...found, ...others]
    statuses.set(scope, 'ready')
    staleScopes.delete(scope)
    failedReads.delete(scope)
  }

  /** Reads the scopes that are not here or on their way. After an error it tries again. */
  async function load(scopes: Scope[]): Promise<void> {
    await Promise.all(
      scopes.map((scope) => {
        const waiting = pending.get(scope)
        if (waiting || isReady(scope)) return waiting
        statuses.set(scope, 'loading')
        const asked = generation
        const request: Promise<void> = read(scope)
          .catch(() => {
            if (asked === generation) statuses.set(scope, 'error')
          })
          .finally(() => {
            if (pending.get(scope) === request) pending.delete(scope)
          })
        pending.set(scope, request)
        return request
      }),
    )
  }

  /**
   * After a failed change nobody knows what the backend holds: another device may have been first, or
   * only the answer was lost. What is shown is read again, and stays when that fails too, as
   * `outOfDate`.
   */
  function resync(walletId: string) {
    staleWallets.set(walletId, Symbol())
    for (const [scope, status] of statuses) if (status === 'ready') staleScopes.add(scope)
    void reconcile()
  }

  /** The list and the balances may not agree: a failed change could not be followed up. */
  const outOfDate = computed(() => failedReads.size > 0)

  /** The wallet's balance here is the backend's again. */
  function settled(walletId: string) {
    staleWallets.delete(walletId)
    failedReads.delete(walletId)
  }

  /** Reads again what a failed change left in doubt. */
  async function reconcile(): Promise<void> {
    const asked = generation
    // Each on its own: one that hangs must not hide that another failed.
    const attempt = async (
      key: string | Scope,
      request: () => Promise<void>,
      isStale: () => boolean,
    ) => {
      try {
        await request()
      } catch {
        // Something else may have settled it meanwhile.
        if (asked === generation && isStale()) failedReads.add(key)
      }
    }
    await Promise.all([
      ...[...staleWallets].map(([id, mark]) =>
        attempt(
          id,
          async () => {
            await wallets.refreshBalance(id)
            // Another change may have failed since, which this read may not know of.
            if (staleWallets.get(id) === mark) settled(id)
          },
          () => staleWallets.has(id),
        ),
      ),
      ...[...staleScopes].map((scope) =>
        attempt(
          scope,
          () => read(scope),
          () => staleScopes.has(scope),
        ),
      ),
    ])
  }

  /** The balance a change that went through left the wallet with. */
  function settle(walletId: string, balance: number, overtaken: boolean) {
    if (overtaken) {
      // The answers need not arrive in the order of the changes, so only the backend knows.
      staleWallets.set(walletId, Symbol())
      void reconcile()
      return
    }
    wallets.setBalance(walletId, balance)
    settled(walletId)
  }

  /**
   * Sends a change, then runs `apply` with its outcome unless the account changed meanwhile. `apply`
   * updates the list and returns the wallet's new balance.
   */
  async function write<Result>(
    walletId: string,
    send: () => Promise<Result>,
    apply: (result: Result) => number,
  ): Promise<Result> {
    const asked = generation
    const before = answered.get(walletId) ?? 0
    /** Tells whether another change to the wallet was answered since this one was sent. */
    const answer = () => {
      const count = answered.get(walletId) ?? 0
      answered.set(walletId, count + 1)
      return count !== before
    }
    try {
      const result = await send()
      writes++
      if (asked === generation) settle(walletId, apply(result), answer())
      return result
    } catch (error) {
      // It may have reached the backend all the same: a read from before it is out of date.
      writes++
      if (asked === generation) {
        answer()
        resync(walletId)
      }
      throw error
    }
  }

  async function record(draft: TransactionDraft): Promise<UserTransaction> {
    const { transaction } = await write(
      draft.walletId,
      () => transactionUseCases.record(draft),
      (saved) => {
        const others = stored.value.filter(({ id }) => id !== saved.transaction.id)
        stored.value = [saved.transaction, ...others]
        return saved.balance
      },
    )
    return transaction
  }

  async function update(original: UserTransaction, changes: TransactionChanges): Promise<void> {
    await write(
      original.walletId,
      () => transactionUseCases.update(original, changes),
      (saved) => {
        stored.value = stored.value.map((transaction) =>
          transaction.id === original.id ? saved.transaction : transaction,
        )
        return saved.balance
      },
    )
  }

  async function remove(original: UserTransaction): Promise<void> {
    await write(
      original.walletId,
      () => transactionUseCases.remove(original),
      (balance) => {
        stored.value = stored.value.filter(({ id }) => id !== original.id)
        return balance
      },
    )
  }

  return {
    entries,
    years,
    outOfDate,
    find,
    get,
    statusOf,
    activityOn,
    load,
    reconcile,
    record,
    update,
    remove,
  }
})
