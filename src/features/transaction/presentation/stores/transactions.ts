import { computed, reactive, shallowReactive, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { dateParts, today, type IsoDate } from '@/core/common/date'
import { useSessionStore } from '@/core/session/sessionStore'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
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
/** The user's own entries in personal wallets, and everyone's in the family wallets they are in. */
export type Source = 'personal' | 'family'

const SOURCES: Source[] = ['personal', 'family']
/** One scope of one source: they are read, and fail, apart. */
type Part = `${Source}:${Scope}`
const partOf = (source: Source, scope: Scope): Part => `${source}:${scope}`
/** `absent`: the family is locked, which must not hide the personal entries. */
type PartStatus = ScopeStatus | 'absent'

const sourceOf = ({ family }: UserTransaction): Source => (family ? 'family' : 'personal')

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
 * The transactions in the user's personal and family wallets, from the backend and opened on this
 * device. They are read a year at a time as the screens ask for them. A change reaches the backend
 * first, and then this list and the wallet's balance, so both stay right without a second read; a
 * family's are read again all the same, since other members write there too.
 */
export const useTransactionsStore = defineStore('transactions', () => {
  const session = useSessionStore()
  const family = useFamilyStore()
  const wallets = useWalletsStore()
  const categories = useCategoriesStore()

  const stored = shallowRef<UserTransaction[]>([])
  const statuses = reactive(new Map<Part, PartStatus>())
  const pending = new Map<Part, Promise<void>>()
  /** What a change left in doubt, until it is read again: wallets' balances, and lists. */
  const staleWallets = shallowReactive(new Map<string, { source: Source }>())
  const staleParts = reactive(new Set<Part>())
  /** Those for which such a read failed. A retry on its way does not settle it; its success does. */
  const failedReads = reactive(new Set<string>())
  /** Counts the changes to each wallet that got an answer, or failed. */
  const answered = new Map<string, number>()
  /** Counts the changes tried here, so that a list read around one is read again. */
  let writes = 0
  /** Counts the reads sent, and holds the last one kept per part: an older answer is dropped. */
  let reads = 0
  const kept = new Map<Part, number>()
  /** Counts the accounts, or families, seen, so that an answer for the previous one is dropped. */
  const generations: Record<Source, number> = { personal: 0, family: 0 }

  /** Drops everything of a source. */
  function clear(source: Source) {
    generations[source]++
    stored.value = stored.value.filter((transaction) => sourceOf(transaction) !== source)
    for (const [id, stale] of staleWallets) if (stale.source === source) settled(id)
    for (const part of [...statuses.keys(), ...pending.keys(), ...kept.keys()]) {
      if (!part.startsWith(`${source}:`)) continue
      statuses.delete(part)
      pending.delete(part)
      kept.delete(part)
      staleParts.delete(part)
      failedReads.delete(part)
    }
  }

  // They were opened with one user's keys: another account, or none, starts empty.
  watch(
    () => session.user?.id,
    () => {
      SOURCES.forEach(clear)
      answered.clear()
    },
    { flush: 'sync' },
  )
  // So does another family, or none.
  watch(
    () => session.user?.family?.id,
    () => clear('family'),
    { flush: 'sync' },
  )

  // The family key was entered or granted after the transactions were asked for.
  watch(
    () => family.status,
    (now) => {
      // Also after a failure to open it, which another screen's try may have settled.
      if (now === 'ready') void rereadFamily()
    },
  )
  // A member was verified, say: what they wrote can open now.
  watch(
    () => family.members,
    () => {
      if (stored.value.some((transaction) => transaction.unverified)) void refreshFamily()
    },
  )
  // A rotation seals every transaction again, for its next revision.
  watch(
    () => family.keyState?.keyVersion,
    (now, before) => {
      if (now && before) void refreshFamily()
    },
  )

  /** The latest day first, and within a day the last recorded. */
  const entries = computed(() =>
    [...stored.value]
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) ||
          // 0, which keeps their order, also when a time does not parse.
          Date.parse(b.recordedAt) - Date.parse(a.recordedAt) ||
          0,
      )
      .map((transaction) =>
        toTransactionEntry(
          transaction,
          wallets.find(transaction.walletId),
          categories.list.find((category) => category.id === transaction.categoryId),
        ),
      ),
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

  /** Whether a source has the scope, or has nothing to wait for. */
  function isReady(scope: Scope, source: Source) {
    if (source === 'family' && !session.user?.family) return true
    const now = [statuses.get(partOf(source, 'all')), statuses.get(partOf(source, scope))]
    return now.some((status) => status === 'ready' || status === 'absent')
  }

  /** Of both sources, or of those a screen draws. A locked family counts as `ready`, without any. */
  function statusOf(scopes: Scope[], sources: Source[] = SOURCES): ScopeStatus {
    const parts = sources.flatMap((source) => scopes.map((scope) => ({ source, scope })))
    const open = parts.filter(({ source, scope }) => !isReady(scope, source))
    if (!open.length) return 'ready'
    const failed = open.some(({ source, scope }) => statuses.get(partOf(source, scope)) === 'error')
    return failed ? 'error' : 'loading'
  }

  /** Null while the day's year has not been read. */
  function activityOn(date: IsoDate): DayActivity | null {
    if (statusOf([dateParts(date).year]) !== 'ready') return null
    const types = stored.value
      .filter((transaction) => transaction.date === date)
      .map((transaction) => transaction.type)
    return { income: types.includes('income'), expense: types.includes('expense') }
  }

  async function fetch(source: Source, scope: Scope): Promise<UserTransaction[]> {
    const [from, to] = daysOf(scope)
    if (source === 'personal') return transactionUseCases.getTransactions(from, to)
    const familyId = session.user?.family?.id
    return familyId ? transactionUseCases.getFamilyTransactions(familyId, from, to) : []
  }

  /** The latest read kept of what overlaps the scope: everything does a year, and a year everything. */
  function keptOverlap(source: Source, scope: Scope): number {
    const overlapping = [...kept].filter(
      ([part]) =>
        part.startsWith(`${source}:`) && (scope === 'all') !== (part === partOf(source, 'all')),
    )
    return Math.max(0, ...overlapping.map(([, turn]) => turn))
  }

  async function read(source: Source, scope: Scope): Promise<void> {
    const asked = generations[source]
    const part = partOf(source, scope)
    const [from, to] = daysOf(scope)
    let found: UserTransaction[]
    let before
    let turn
    do {
      before = writes
      turn = ++reads
      found = await fetch(source, scope)
      if (asked !== generations[source]) return
      // One sent later was answered first.
      if ((kept.get(part) ?? 0) > turn) return
      // So was one of an overlapping scope: this answer would bring back what that one replaced.
    } while (before !== writes || keptOverlap(source, scope) > turn)
    kept.set(part, turn)
    // One found may be known by a date outside this scope, from before another device moved it.
    const ids = new Set(found.map((transaction) => transaction.id))
    const others = stored.value.filter(
      (transaction) =>
        sourceOf(transaction) !== source ||
        (!ids.has(transaction.id) && (transaction.date < from || transaction.date > to)),
    )
    stored.value = [...found, ...others]
    statuses.set(part, 'ready')
    staleParts.delete(part)
    failedReads.delete(part)
  }

  /** Reads one part, and settles its status. `quietly` keeps the status until there is an answer. */
  function loadPart(source: Source, scope: Scope, quietly = false): Promise<void> {
    const part = partOf(source, scope)
    const waiting = pending.get(part)
    if (waiting) return waiting
    if (!quietly) statuses.set(part, 'loading')
    const asked = generations[source]
    const request: Promise<void> = (async () => {
      if (source === 'family') {
        await family.load()
        if (asked !== generations.family) return
        // Unlike a locked one, it may open on the next try: `error` lets the next load make it.
        if (family.status === 'error') throw new Error('The family did not open')
        if (family.status !== 'ready') {
          statuses.set(part, 'absent')
          return
        }
      }
      await read(source, scope)
    })()
      .catch(() => {
        if (asked === generations[source]) statuses.set(part, 'error')
      })
      .finally(() => {
        if (pending.get(part) === request) pending.delete(part)
      })
    pending.set(part, request)
    return request
  }

  /** Reads the scopes that are not here or on their way. After an error it tries again. */
  async function load(scopes: Scope[]): Promise<void> {
    await Promise.all(
      SOURCES.flatMap((source) =>
        scopes.map((scope) => {
          const waiting = pending.get(partOf(source, scope))
          return waiting || isReady(scope, source) ? waiting : loadPart(source, scope)
        }),
      ),
    )
  }

  /** The source's scopes with one of these statuses. */
  function scopesWith(source: Source, ...wanted: PartStatus[]): Scope[] {
    return [...statuses]
      .filter(([part, status]) => part.startsWith(`${source}:`) && wanted.includes(status))
      .map(([part]) => part.slice(source.length + 1))
      .map((scope) => (scope === 'all' ? scope : Number(scope)))
  }

  /** What to read to have everything again that is here: with all of it, the years need no own read. */
  function readyScopes(source: Source): Scope[] {
    const ready = scopesWith(source, 'ready')
    return ready.includes('all') ? ['all'] : ready
  }

  async function rereadFamily(): Promise<void> {
    await Promise.all(
      scopesWith('family', 'absent', 'error').map((scope) => loadPart('family', scope, true)),
    )
  }

  /**
   * Reads the family's again, for what other members did meanwhile. What is shown stays until there is
   * an answer, and when there is none.
   */
  async function refreshFamily(): Promise<void> {
    await Promise.all(
      readyScopes('family').map((scope) => read('family', scope).catch(() => undefined)),
    )
  }

  /**
   * After a failed change nobody knows what the backend holds: another device may have been first, or
   * only the answer was lost. What is shown is read again, and stays when that fails too, as
   * `outOfDate`.
   */
  function resync(walletId: string, source: Source) {
    staleWallets.set(walletId, { source })
    doubtLists(source)
    void reconcile()
  }

  function doubtLists(source: Source) {
    for (const scope of readyScopes(source)) staleParts.add(partOf(source, scope))
  }

  /** The list and the balances may not agree: a change could not be followed up. */
  const outOfDate = computed(() => failedReads.size > 0)

  /** The wallet's balance here is the backend's again. */
  function settled(walletId: string) {
    staleWallets.delete(walletId)
    failedReads.delete(walletId)
  }

  /** Reads again what a change left in doubt. */
  async function reconcile(): Promise<void> {
    const asked = { ...generations }
    // Each on its own: one that hangs must not hide that another failed.
    const attempt = async (
      key: string,
      source: Source,
      request: () => Promise<void>,
      isStale: () => boolean,
    ) => {
      try {
        await request()
      } catch {
        // Something else may have settled it meanwhile.
        if (asked[source] === generations[source] && isStale()) failedReads.add(key)
      }
    }
    await Promise.all([
      ...[...staleWallets].map(([id, mark]) =>
        attempt(
          id,
          mark.source,
          async () => {
            await wallets.refreshBalance(id)
            // Another change may have failed since, which this read may not know of.
            if (staleWallets.get(id) === mark) settled(id)
          },
          () => staleWallets.has(id),
        ),
      ),
      ...SOURCES.flatMap((source) =>
        [...staleParts]
          .filter((part) => part.startsWith(`${source}:`))
          .map((part) => {
            const scope = part.slice(source.length + 1)
            return attempt(
              part,
              source,
              () => read(source, scope === 'all' ? scope : Number(scope)),
              () => staleParts.has(part),
            )
          }),
      ),
    ])
  }

  /** The balance a change that went through left the wallet with. */
  function settle(walletId: string, source: Source, balance: number, overtaken: boolean) {
    if (overtaken) {
      // The answers need not arrive in the order of the changes, so only the backend knows.
      staleWallets.set(walletId, { source })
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
    { walletId, source }: { walletId: string; source: Source },
    send: () => Promise<Result>,
    apply: (result: Result) => number,
  ): Promise<Result> {
    const asked = generations[source]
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
      if (asked === generations[source]) {
        settle(walletId, source, apply(result), answer())
        // The balance now has what other members did meanwhile, and so should the list: when it cannot
        // be read, the two do not agree (`outOfDate`).
        if (source === 'family') {
          doubtLists(source)
          void reconcile()
        }
      }
      return result
    } catch (error) {
      // It may have reached the backend all the same: a read from before it is out of date.
      writes++
      if (asked === generations[source]) {
        answer()
        resync(walletId, source)
      }
      throw error
    }
  }

  async function record(draft: TransactionDraft): Promise<UserTransaction> {
    const { transaction } = await write(
      {
        walletId: draft.walletId,
        source: wallets.find(draft.walletId)?.family ? 'family' : 'personal',
      },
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
      { walletId: original.walletId, source: sourceOf(original) },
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
      { walletId: original.walletId, source: sourceOf(original) },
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
    refreshFamily,
    reconcile,
    record,
    update,
    remove,
  }
})
