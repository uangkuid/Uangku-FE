import { computed, reactive, shallowReactive, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { offlineCache, type SavedCopy } from '@/core/cache/OfflineCache'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import { dateParts, today, type IsoDate } from '@/core/common/date'
import { useSessionStore } from '@/core/session/sessionStore'
import { useCategoriesStore } from '@/features/category/presentation/stores/categories'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import { useWalletsStore, type UnsyncedChange } from '@/features/wallet/presentation/stores/wallets'
import { transactionUseCases } from '../../di'
import {
  recordedTransfer,
  type TransactionChanges,
  type TransactionDraft,
  type Transfer,
  type TransferChanges,
  type TransferDirection,
  type TransferDraft,
  type UserTransaction,
} from '../../domain/model/UserTransaction'
import { TransactionError } from '../../domain/TransactionError'
import type { BeforeSend, OnOpened, SavedTransfer } from '../../domain/TransactionRepository'
import type { QueuedDraft, QueuedTransaction } from '../../domain/model/QueuedTransaction'
import { rowsOf } from '../queuedRows'
import { toTransactionEntry } from '../transactionEntry'
import { useOutboxStore } from './outbox'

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

/** One wallet that a change touches, and what the change does there once it went through. */
interface Side<Result> {
  walletId: string
  source: Source
  /** Updates the list and returns the wallet's new balance. */
  apply: (result: Result) => number
}

/** How far opening what was read has come. */
export interface OpeningProgress {
  opened: number
  total: number
}

/** Which kinds of transactions a day already has. */
export interface DayActivity {
  income: boolean
  expense: boolean
  transfer: boolean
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

/** The years this device keeps a copy of (`offlineCache`), of personal transactions alone. */
function copiedYears(): [now: number, before: number] {
  const { year } = dateParts(today())
  return [year, year - 1]
}
const COPY_PREFIX = 'transactions:'
const copyName = (year: number) => `${COPY_PREFIX}${year}`

/**
 * The transactions in the user's personal and family wallets, from the backend and opened on this
 * device. They are read a year at a time as the screens ask for them. A change reaches the backend
 * first, and then this list and the wallet's balance, so both stay right without a second read; a
 * family's are read again all the same, since other members write there too. Until a year is
 * answered, the device shows its copy. There, what goes into personal wallets is kept by the
 * `outbox` before it is sent: the lists and the wallets' balances count it from then on.
 */
export const useTransactionsStore = defineStore('transactions', () => {
  const session = useSessionStore()
  const family = useFamilyStore()
  const wallets = useWalletsStore()
  const categories = useCategoriesStore()
  const copies = useSavedCopiesStore()
  const outbox = useOutboxStore()

  const stored = shallowRef<UserTransaction[]>([])
  const statuses = reactive(new Map<Part, PartStatus>())
  const pending = new Map<Part, Promise<void>>()
  const opening = reactive(new Map<Part, OpeningProgress>())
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
  /** When those of the personal parts were answered. */
  const readAt = new Map<Scope, number>()
  /** Counts the accounts, or families, seen, so that an answer for the previous one is dropped. */
  const generations: Record<Source, number> = { personal: 0, family: 0 }

  // A transaction is listed with its subcategory's name. A read on its way is done again.
  categories.onSubCategoryRenamed((renamed) => {
    writes++
    stored.value = stored.value.map((transaction) => withName(transaction, renamed))
    // In the copies only the name changes: another tab may have kept newer lists than are here.
    for (const year of copiedYears()) {
      void offlineCache.update<UserTransaction[]>(copyName(year), (saved) =>
        saved?.value.some(({ subCategory }) => subCategory?.id === renamed.id)
          ? { ...saved, value: saved.value.map((row) => withName(row, renamed)) }
          : null,
      )
    }
  })

  /** With the name its subcategory has now: a draft, or a write's answer, can be from before a rename. */
  function named(transaction: UserTransaction): UserTransaction {
    const { categoryId, subCategory } = transaction
    if (!categoryId || !subCategory) return transaction
    const known = categories.subCategoriesOf(categoryId).items
    const now = known.find(({ id }) => id === subCategory.id)
    return now ? withName(transaction, now) : transaction
  }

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
      copies.settle(part)
    }
    if (source === 'personal') readAt.clear()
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

  /** What only this device has. One that just arrived in the list is the backend's already. */
  const queue = computed(() => {
    const ids = new Set(stored.value.map(({ id }) => id))
    return outbox.entries.filter((entry) => {
      const { content } = entry
      return content && !ids.has(rowId(content))
    })
  })
  const queued = computed(() =>
    queue.value
      .flatMap((entry) => rowsOf(entry, session.user?.id ?? '', outbox.isQuiet(entry)))
      .map(named),
  )
  const all = computed(() => [...queued.value, ...stored.value])
  watch(
    () => {
      const changes = new Map<string, UnsyncedChange[]>()
      for (const entry of queue.value) {
        const sentAt = entry.attempted ? (entry.attemptedAt ?? 0) : null
        const quiet = outbox.isQuiet(entry)
        for (const { walletId, type, transfer, amount } of rowsOf(entry, '')) {
          const incoming = transfer ? transfer.direction === 'in' : type === 'income'
          const change = { id: entry.id, amount: incoming ? amount! : -amount!, sentAt, quiet }
          changes.set(walletId, [...(changes.get(walletId) ?? []), change])
        }
      }
      return changes
    },
    (changes) => wallets.setUnsynced(changes),
    { immediate: true, flush: 'sync' },
  )

  /** The latest day first, and within a day the last recorded. */
  const entries = computed(() =>
    [...all.value]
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
          transaction.transfer?.counterpart
            ? wallets.find(transaction.transfer.counterpart.walletId)
            : undefined,
        ),
      ),
  )

  /** The years to choose from: those around today, and any with a transaction. */
  const years = computed(() => {
    const now = dateParts(today()).year
    const known = all.value.map((transaction) => dateParts(transaction.date).year)
    const first = Math.min(now - 3, ...known)
    const last = Math.max(now + 1, ...known)
    return Array.from({ length: last - first + 1 }, (_, index) => first + index)
  })

  function find(id: string) {
    return entries.value.find((entry) => entry.id === id)
  }

  /** The transaction behind an entry, for a change to build on. */
  function get(id: string) {
    return all.value.find((transaction) => transaction.id === id)
  }

  /** What the outbox holds of a transaction, or of the transfer it is a side of. */
  function queuedOf(id: string): QueuedTransaction | undefined {
    return queue.value.find(({ content }) => content && rowIds(content).includes(id))
  }

  /**
   * Both sides of the transfer that a transaction is part of, for a change to build on. Null when it
   * cannot be changed here: the other wallet is out of reach or not read yet, or a side did not open.
   */
  function getTransfer(id: string): Transfer | null {
    const side = get(id)
    const link = side?.transfer
    if (!side || !link?.counterpart) return null
    const other = get(link.counterpart.transactionId)
    if (other?.transfer?.id !== link.id) return null
    if (side.amount === null || other.amount === null) return null
    return link.direction === 'out' ? { out: side, in: other } : { out: other, in: side }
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

  /** The sum over what is on its way; null before anything of it arrived. */
  function progressOf(scopes: Scope[], sources: Source[] = SOURCES): OpeningProgress | null {
    const parts = sources
      .flatMap((source) => scopes.map((scope) => opening.get(partOf(source, scope))))
      .filter((part) => part !== undefined)
    if (!parts.length) return null
    return {
      opened: parts.reduce((sum, { opened }) => sum + opened, 0),
      total: parts.reduce((sum, { total }) => sum + total, 0),
    }
  }

  /** Whether the family was locked when the scope was asked for, so that `statusOf` has it `ready`. */
  function lacksFamily(scope: Scope): boolean {
    return statuses.get(partOf('family', scope)) === 'absent'
  }

  /** Null while the day's year has not been read. */
  function activityOn(date: IsoDate): DayActivity | null {
    if (statusOf([dateParts(date).year]) !== 'ready') return null
    const found = all.value.filter((transaction) => transaction.date === date)
    return {
      income: found.some(({ type }) => type === 'income'),
      expense: found.some(({ type }) => type === 'expense'),
      transfer: found.some(({ transfer }) => transfer),
    }
  }

  async function fetch(
    source: Source,
    scope: Scope,
    onOpened: OnOpened,
  ): Promise<UserTransaction[]> {
    const [from, to] = daysOf(scope)
    if (source === 'personal') return transactionUseCases.getTransactions(from, to, onOpened)
    const familyId = session.user?.family?.id
    return familyId ? transactionUseCases.getFamilyTransactions(familyId, from, to, onOpened) : []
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
      found = await fetch(source, scope, (opened, total) => {
        // A hundred steps are enough for a progress bar.
        const step = Math.ceil(total / 100)
        if (asked !== generations[source] || (opened < total && opened % step)) return
        opening.set(part, { opened, total })
      }).finally(() => opening.delete(part))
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
    if (source !== 'personal') return
    readAt.set(scope, Date.now())
    // Everything has every year.
    if (scope === 'all') for (const year of copiedYears()) copies.settle(partOf(source, year))
    copies.settle(part)
    saveCopies()
  }

  /** Keeps the personal transactions of the latest years on this device, where they are certain. */
  function saveCopies() {
    if (!offlineCache.available) return
    if ([...staleParts].some((part) => part.startsWith('personal:'))) return
    for (const year of copiedYears()) {
      const answered = Math.max(readAt.get('all') ?? 0, readAt.get(year) ?? 0)
      const rows = stored.value.filter(
        (transaction) =>
          sourceOf(transaction) === 'personal' && dateParts(transaction.date).year === year,
      )
      if (answered) {
        void offlineCache.write(copyName(year), rows, answered)
      } else if (rows.length) {
        // A change moved these into a year that was not read: its copy has them too, but is no newer.
        const ids = new Set(rows.map(({ id }) => id))
        void offlineCache.update<UserTransaction[]>(
          copyName(year),
          (saved) =>
            saved && {
              ...saved,
              value: [...rows, ...saved.value.filter(({ id }) => !ids.has(id))],
            },
        )
      }
    }
  }

  /** The years before those that are kept do not stay behind. */
  function dropOldCopies() {
    const names = copiedYears().map(copyName)
    void offlineCache.remove((name) => name.startsWith(COPY_PREFIX) && !names.includes(name))
  }

  async function readCopy(year: number): Promise<SavedCopy<UserTransaction[]> | null> {
    const saved = await offlineCache.read<UserTransaction[]>(copyName(year))
    const [now, before] = copiedYears()
    if (saved || year !== now) return saved
    // The year has begun since the last answer: nothing of it is known, as of then.
    const last = await offlineCache.read<UserTransaction[]>(copyName(before))
    return last && new Date(last.savedAt).getFullYear() < now
      ? { value: [], savedAt: last.savedAt }
      : null
  }

  /** Shows this device's copy, unless there is an answer or a change by the time it is open. */
  async function showCopy(scope: Scope): Promise<void> {
    if (scope === 'all' || !copiedYears().includes(scope) || !offlineCache.available) return
    const part = partOf('personal', scope)
    const asked = generations.personal
    const before = writes
    const saved = await readCopy(scope)
    if (!saved || asked !== generations.personal || before !== writes) return
    // Reading everything answers the year as well.
    if (statuses.get(part) !== 'loading' || isReady(scope, 'personal')) return
    // The year was not read, so whatever is here of it, or by another date, is newer: the backend
    // answered with it, or took a change to it.
    const known = new Set(stored.value.map(({ id }) => id))
    stored.value = [...saved.value.filter(({ id }) => !known.has(id)), ...stored.value]
    copies.show(part, saved.savedAt)
    statuses.set(part, 'ready')
  }

  /** Reads one part, and settles its status. `quietly` keeps the status until there is an answer. */
  function loadPart(source: Source, scope: Scope, quietly = false): Promise<void> {
    const part = partOf(source, scope)
    const waiting = pending.get(part)
    if (waiting) return waiting
    const copied = copies.has(part)
    if (!quietly && !copied) statuses.set(part, 'loading')
    const asked = generations[source]
    const copy = source === 'personal' && !copied ? showCopy(scope) : null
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
      .catch(async () => {
        await copy
        if (asked !== generations[source]) return
        if (copies.has(part)) copies.fail(part)
        else statuses.set(part, 'error')
      })
      .finally(() => {
        if (pending.get(part) === request) pending.delete(part)
      })
    pending.set(part, request)
    return request
  }

  /** Reads the scopes that are not here or on their way. After an error it tries again. */
  async function load(scopes: Scope[]): Promise<void> {
    if (offlineCache.available) dropOldCopies()
    await Promise.all(
      SOURCES.flatMap((source) =>
        scopes.map((scope) => {
          const part = partOf(source, scope)
          const waiting = pending.get(part)
          const settled = isReady(scope, source) && !copies.has(part)
          return waiting || settled ? waiting : loadPart(source, scope)
        }),
      ),
    )
  }

  copies.onRefresh(() => {
    for (const source of SOURCES) {
      const again = scopesWith(source, 'ready', 'error').filter((scope) => {
        const part = partOf(source, scope)
        return copies.has(part) || statuses.get(part) === 'error'
      })
      for (const scope of again) void loadPart(source, scope, true)
    }
    if (outOfDate.value) void reconcile()
  })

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

  /**
   * Sends one change to all the wallets of `sides`, then applies its outcome to each, except to those
   * of an account or a family that is no longer the one here: a transfer can outlive the family that
   * one of its wallets belongs to, and still counts in the other. A failure of what is `queued` leaves
   * nothing in doubt here: the outbox keeps it, and settles it.
   */
  async function write<Result>(
    sides: Side<Result>[],
    send: () => Promise<Result>,
    queued = false,
  ): Promise<Result> {
    const asked = { ...generations }
    const before = new Map(sides.map(({ walletId }) => [walletId, answered.get(walletId) ?? 0]))
    const stillHere = () => sides.filter(({ source }) => asked[source] === generations[source])
    /** Tells whether another change to the wallet was answered since this one was sent. */
    const answer = (walletId: string) => {
      const count = answered.get(walletId) ?? 0
      answered.set(walletId, count + 1)
      return count !== before.get(walletId)
    }
    let result: Result
    try {
      result = await send()
    } catch (error) {
      // It may have reached the backend all the same: a read from before it is out of date.
      writes++
      // Nobody knows what the backend holds: another device may have been first, or only the answer
      // was lost. What is shown is read again, and stays when that fails too, as `outOfDate`.
      const doubted = stillHere()
      for (const { walletId, source } of doubted) {
        answer(walletId)
        if (queued) continue
        staleWallets.set(walletId, { source })
        doubtLists(source)
      }
      if (doubted.length && !queued) void reconcile()
      throw error
    }
    writes++
    let doubtful = false
    for (const { walletId, source, apply } of stillHere()) {
      const balance = apply(result)
      if (answer(walletId)) {
        // The answers need not arrive in the order of the changes, so only the backend knows.
        staleWallets.set(walletId, { source })
        doubtful = true
      } else {
        wallets.setBalance(walletId, balance)
        settled(walletId)
      }
      // The balance now has what other members did meanwhile, and so should the list: when it cannot
      // be read, the two do not agree (`outOfDate`).
      if (source === 'family') {
        doubtLists(source)
        doubtful = true
      }
    }
    if (doubtful) void reconcile()
    saveCopies()
    return result
  }

  const sourceOfWallet = (id: string): Source => (wallets.find(id)?.family ? 'family' : 'personal')

  function put(saved: UserTransaction) {
    stored.value = [named(saved), ...stored.value.filter(({ id }) => id !== saved.id)]
  }

  /** Its new version; one that has left the list meanwhile stays off it. */
  function replace(saved: UserTransaction) {
    stored.value = stored.value.map((transaction) =>
      transaction.id === saved.id ? named(saved) : transaction,
    )
  }

  function drop(id: string) {
    stored.value = stored.value.filter((transaction) => transaction.id !== id)
  }

  /** Whether it goes through the outbox: this device keeps it, and no family key is needed. */
  const isQueued = (...walletIds: string[]) =>
    outbox.canKeep() && walletIds.every((id) => sourceOfWallet(id) === 'personal')

  /** Keeps it on this device and sends it. False when the device cannot, but the backend can be asked. */
  async function enqueue(content: QueuedDraft): Promise<boolean> {
    try {
      await outbox.add(content)
      return true
    } catch (error) {
      const notKept = error instanceof TransactionError && error.reason === 'notKept'
      if (notKept && copies.reachable) return false
      throw error
    }
  }

  outbox.connect({
    async send(content, beforeSend) {
      if (content.kind === 'transfer') await sendTransfer(content.draft, beforeSend)
      else await sendTransaction(content.draft, beforeSend)
    },
    async isStored(content) {
      const { date } = content.draft
      const found = await transactionUseCases.getTransactions(date, date)
      return found.some(({ id }) => id === rowId(content))
    },
    async reread(walletIds) {
      for (const id of walletIds) staleWallets.set(id, { source: 'personal' })
      doubtLists('personal')
      await reconcile()
      const unread = [...staleParts].some((part) => part.startsWith('personal:'))
      return !unread && !walletIds.some((id) => staleWallets.has(id))
    },
  })

  /** Its `unsynced` tells whether the backend has it yet. */
  async function record(draft: TransactionDraft): Promise<UserTransaction> {
    if (isQueued(draft.walletId)) {
      const clean = { ...draft, notes: draft.notes.trim() }
      if (await enqueue({ kind: 'transaction', draft: clean })) {
        const now = { id: draft.id, createdAt: new Date().toISOString(), state: 'pending' as const }
        return (
          get(draft.id) ??
          rowsOf(
            {
              ...now,
              reason: null,
              attempted: true,
              content: { kind: 'transaction', draft: clean },
              version: '',
            },
            session.user?.id ?? '',
          )[0]!
        )
      }
    }
    return sendTransaction(draft)
  }

  async function sendTransaction(
    draft: TransactionDraft,
    beforeSend?: BeforeSend,
  ): Promise<UserTransaction> {
    const { walletId } = draft
    const { transaction } = await write(
      [
        {
          walletId,
          source: sourceOfWallet(walletId),
          apply: (saved) => {
            put(saved.transaction)
            return saved.balance
          },
        },
      ],
      () =>
        beforeSend
          ? transactionUseCases.record(draft, beforeSend)
          : transactionUseCases.record(draft),
      !!beforeSend,
    )
    return transaction
  }

  async function update(original: UserTransaction, changes: TransactionChanges): Promise<void> {
    await write(
      [
        {
          walletId: original.walletId,
          source: sourceOf(original),
          apply: (saved) => {
            replace(saved.transaction)
            return saved.balance
          },
        },
      ],
      () => transactionUseCases.update(original, changes),
    )
  }

  async function remove(original: UserTransaction): Promise<void> {
    const waiting = queuedOf(original.id)
    if (waiting && (await outbox.remove(waiting.id)) === 'removed') return
    // One that was only here when the user saw it is the backend's by now, maybe with another amount
    // (changed in another tab): the balance takes what was stored, so without that nothing is deleted.
    const target = original.unsynced ? get(original.id) : original
    if (!target || target.unsynced) throw new TransactionError('syncing')
    await write(
      [
        {
          walletId: target.walletId,
          source: sourceOf(target),
          apply: (balance) => {
            drop(target.id)
            return balance
          },
        },
      ],
      () => transactionUseCases.remove(target),
    )
  }

  async function recordTransfer(draft: TransferDraft): Promise<Transfer> {
    if (isQueued(draft.out.walletId, draft.in.walletId)) {
      const clean = { ...draft, notes: draft.notes.trim() }
      if (await enqueue({ kind: 'transfer', draft: clean })) {
        const both = getTransfer(draft.out.transactionId)
        if (both) return both
        const sides = recordedTransfer(clean, { out: false, in: false }, session.user?.id ?? '')
        return {
          out: { ...sides.out, unsynced: 'pending' },
          in: { ...sides.in, unsynced: 'pending' },
        }
      }
    }
    return sendTransfer(draft)
  }

  async function sendTransfer(draft: TransferDraft, beforeSend?: BeforeSend): Promise<Transfer> {
    const side = (direction: TransferDirection): Side<SavedTransfer> => {
      const { walletId } = draft[direction]
      return {
        walletId,
        source: sourceOfWallet(walletId),
        apply: (saved) => {
          put(saved[direction].transaction)
          return saved[direction].balance
        },
      }
    }
    const saved = await write(
      [side('out'), side('in')],
      () =>
        beforeSend
          ? transactionUseCases.recordTransfer(draft, beforeSend)
          : transactionUseCases.recordTransfer(draft),
      !!beforeSend,
    )
    return { out: saved.out.transaction, in: saved.in.transaction }
  }

  /** `original` is from `getTransfer`. */
  async function updateTransfer(original: Transfer, changes: TransferChanges): Promise<void> {
    const side = (direction: TransferDirection): Side<SavedTransfer> => ({
      walletId: original[direction].walletId,
      source: sourceOf(original[direction]),
      apply: (saved) => {
        replace(saved[direction].transaction)
        return saved[direction].balance
      },
    })
    await write([side('out'), side('in')], () =>
      transactionUseCases.updateTransfer(original, changes),
    )
  }

  async function removeTransfer(original: Transfer): Promise<void> {
    const waiting = queuedOf(original.out.id)
    if (waiting && (await outbox.remove(waiting.id)) === 'removed') return
    const target = original.out.unsynced ? getTransfer(original.out.id) : original
    if (!target || target.out.unsynced) throw new TransactionError('syncing')
    const side = (direction: TransferDirection): Side<Record<TransferDirection, number>> => ({
      walletId: target[direction].walletId,
      source: sourceOf(target[direction]),
      apply: (balances) => {
        drop(target[direction].id)
        return balances[direction]
      },
    })
    await write([side('out'), side('in')], () => transactionUseCases.removeTransfer(target))
  }

  /** Changes one that only this device has: unlike a stored one, also its wallets. */
  async function editQueued(id: string, changes: QueuedChanges): Promise<void> {
    const content = queuedOf(id)?.content
    if (!content) throw new TransactionError('syncing')
    const { walletId, toWalletId, ...fields } = changes
    const { draft } = content
    const notes = changes.notes.trim()
    if (content.kind === 'transaction') {
      await outbox.edit(draft.id, {
        kind: 'transaction',
        draft: { ...content.draft, ...fields, notes, walletId },
      })
    } else {
      const { amount, date } = fields
      const sides = {
        out: { ...content.draft.out, walletId },
        in: { ...content.draft.in, walletId: toWalletId ?? content.draft.in.walletId },
      }
      await outbox.edit(draft.id, {
        kind: 'transfer',
        draft: { ...content.draft, ...sides, amount, date, notes },
      })
    }
  }

  return {
    all,
    entries,
    years,
    outOfDate,
    find,
    get,
    getTransfer,
    queuedOf,
    statusOf,
    progressOf,
    lacksFamily,
    activityOn,
    load,
    refreshFamily,
    reconcile,
    record,
    update,
    remove,
    recordTransfer,
    updateTransfer,
    removeTransfer,
    editQueued,
  }
})

/** What the form can change of one that only this device has. */
export interface QueuedChanges
  extends
    Pick<TransactionDraft, 'amount' | 'notes' | 'date'>,
    Partial<Pick<TransactionDraft, 'categoryId' | 'categoryName' | 'subCategory' | 'typeId'>> {
  /** Of a transfer, the one it leaves. */
  walletId: string
  /** The one a transfer reaches. */
  toWalletId?: string
}

/** The transaction with the new name, where it has that subcategory. */
function withName(
  transaction: UserTransaction,
  { id, name }: { id: string; name: string },
): UserTransaction {
  const { subCategory } = transaction
  return subCategory?.id === id && subCategory.name !== name
    ? { ...transaction, subCategory: { id, name } }
    : transaction
}

/** The transactions that one in the outbox becomes. */
function rowIds({ kind, draft }: QueuedDraft): string[] {
  return kind === 'transfer' ? [draft.out.transactionId, draft.in.transactionId] : [draft.id]
}
const rowId = (content: QueuedDraft) => rowIds(content)[0]!
