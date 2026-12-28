import { computed, onScopeDispose, reactive, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { offlineCache } from '@/core/cache/OfflineCache'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import { ApiError } from '@/core/network/ApiError'
import { canLockOutbox, withOutboxLock } from '@/core/platform/outboxLock'
import { keepStorage } from '@/core/platform/persistentStorage'
import { useSessionStore } from '@/core/session/sessionStore'
import type {
  QueuedDraft,
  QueuedTransaction,
  QueueFailure,
} from '../../domain/model/QueuedTransaction'
import type { ClearOutcome } from '@/features/transaction/domain/OutboxRepository'
import { TransactionError } from '../../domain/TransactionError'
import type { BeforeSend } from '../../domain/TransactionRepository'
import { outboxRepository } from '../../outboxDi'

/** How long a new one goes without a word: most are the backend's by then, and a label would only flash. */
export const QUIET_MS = 3_000
/** How long dropping one waits for the answer to what was sent. */
export const ANSWER_WAIT_MS = 5_000
/** The wait after a try that got nowhere; it doubles up to the longest one. */
export const RETRY_MS = 5_000
const LONGEST_RETRY_MS = 5 * 60_000

/** What sends the queue: the `transactions` store, whose lists and balances follow what was sent. */
export interface OutboxSender {
  /** Stores one, and shows it as stored. `beforeSend` as in `TransactionRepository`. */
  send(content: QueuedDraft, beforeSend: BeforeSend): Promise<void>
  /** Asks the backend whether it has one. */
  isStored(content: QueuedDraft): Promise<boolean>
  /**
   * Reads again what changed in these wallets without an answer here; what fails is tried again later.
   * Returns whether all of it was read. Never rejects.
   */
  reread(walletIds: string[]): Promise<boolean>
}

type Outcome =
  | { state: 'sent' | 'failed' | 'changed' }
  /** Nothing is decided; `stop` when the others need not be tried now either. */
  | { state: 'later'; stop: boolean; wait?: number }

/** It is not what was about to be sent any more: another version, or gone. */
class VersionChanged extends Error {}

/**
 * What the user recorded on this device and the backend has not confirmed, and the one place that sends
 * it (`docs/offline-mode-plan.md` §5.4). It is kept first and sent then, one after the other and by one
 * tab at a time: when the user is unlocked and the backend can be reached. Only while this tab is open:
 * the keys are nowhere else.
 */
export const useOutboxStore = defineStore('outbox', () => {
  const session = useSessionStore()
  const copies = useSavedCopiesStore()

  /** All of them, the oldest first. */
  const rows = shallowRef<QueuedTransaction[]>([])
  const entries = computed(() => rows.value)
  /** Those recorded here a moment ago, which are expected to get through any time now. */
  const quiet = reactive(new Map<string, ReturnType<typeof setTimeout>>())
  /** `entries` is what the device has: until the first read, and after a failed one, nobody knows. */
  const loaded = ref(false)
  const syncing = ref(false)
  let sender: OutboxSender | null = null
  let running: Promise<void> | null = null
  let again = false
  let reads = 0
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let retryWait = RETRY_MS

  const userId = computed(() => (session.status === 'unlocked' ? session.user?.id : undefined))
  const failed = computed(() => entries.value.filter(({ state }) => state === 'failed'))
  const isPending = ({ state, content }: QueuedTransaction) => state === 'pending' && !!content
  const pending = computed(() => entries.value.filter(isPending))
  /** Those that no longer open: the keys they were sealed with are gone. */
  const unreadable = computed(() => entries.value.filter(({ content }) => !content))

  // They were opened with one user's keys: another account, or none, starts empty.
  watch(
    userId,
    (now) => {
      reads++
      rows.value = []
      loaded.value = false
      clearTimeout(retryTimer)
      retryWait = RETRY_MS
      for (const id of quiet.keys()) speakUp(id)
      if (now) void refresh().then(sync)
      else outboxRepository.forget()
    },
    { immediate: true, flush: 'sync' },
  )
  watch(
    () => copies.reachable,
    (now) => {
      retryWait = RETRY_MS
      if (now) void sync()
    },
  )
  onScopeDispose(outboxRepository.onChange(() => void followOtherTab()))

  function connect(next: OutboxSender) {
    sender = next
  }

  /** Whether this device may keep what the current user records: it keeps their data, and tabs can take turns. */
  function canKeep(): boolean {
    return session.status === 'unlocked' && offlineCache.available && canLockOutbox()
  }

  function find(id: string) {
    return rows.value.find((entry) => entry.id === id)
  }

  function keepQuiet(id: string) {
    speakUp(id)
    quiet.set(
      id,
      setTimeout(() => quiet.delete(id), QUIET_MS),
    )
  }

  function speakUp(id: string) {
    clearTimeout(quiet.get(id))
    quiet.delete(id)
  }

  /** Whether the screens need not say yet that the backend lacks it: it is on its way there. */
  function isQuiet({ id, state }: QueuedTransaction): boolean {
    return state === 'pending' && copies.reachable && quiet.has(id)
  }

  /** Reads the queue again. What is shown stays when that fails. Returns whether it is known now. */
  async function refresh(): Promise<boolean> {
    if (!userId.value) return false
    const turn = ++reads
    try {
      const found = await outboxRepository.list()
      if (turn === reads) {
        rows.value = found
        loaded.value = true
      }
    } catch {
      // The device refuses, or the keys went.
      if (turn === reads) {
        loaded.value = false
        // A run that is on its way sees to it itself.
        if (!running) retryLater(0)
      }
    }
    return loaded.value
  }

  /** Another tab may have sent some: those are the backend's now, and not yet in this tab's lists. */
  async function followOtherTab(): Promise<void> {
    const before = rows.value
    await refresh()
    const gone = before.filter(({ id }) => !find(id))
    const wallets = [...new Set(gone.flatMap(({ content }) => walletsOf(content)))]
    // Also without a connection: it is then known to be out of date, and read once there is one.
    if (wallets.length) await sender?.reread(wallets)
  }

  /**
   * Keeps what the user recorded, and has it once this is done: it is sent meanwhile, or as soon as it
   * can be, and what the backend says of it shows on the entry. Rejects (`notKept`) when this device
   * could not keep it, and nothing was recorded.
   */
  async function add(content: QueuedDraft): Promise<void> {
    await outboxRepository.add(content).catch(() => {
      throw new TransactionError('notKept')
    })
    keepQuiet(content.draft.id)
    await refresh()
    void sync().then(() => {
      // It is nowhere else for now.
      if (find(content.draft.id)) void keepStorage()
    })
  }

  /** Changes one that has not been sent. */
  async function edit(id: string, content: QueuedDraft): Promise<void> {
    const changed = await outboxRepository.edit(id, content)
    await refresh()
    if (!changed) throw new TransactionError('syncing')
    void sync()
  }

  /**
   * Drops one that has not been sent. One that is being sent is waited for, a while: when the backend
   * takes it, it is `sent`, and to be deleted there.
   */
  async function remove(id: string): Promise<'removed' | 'sent'> {
    for (;;) {
      const removed = await outboxRepository.remove(id)
      const known = await refresh()
      if (removed) return 'removed'
      if (known && !find(id)) return 'sent'
      // Without a read there is no telling when to try again.
      if (!known || !(await answered(id))) throw new TransactionError('syncing')
    }
  }

  /** Waits until it is known what became of one that was sent; false when that takes too long. */
  function answered(id: string): Promise<boolean> {
    return new Promise((resolve) => {
      const done = (known: boolean) => {
        clearTimeout(timer)
        stop()
        resolve(known)
      }
      const timer = setTimeout(() => done(false), ANSWER_WAIT_MS)
      const isKnown = () => !find(id)?.attempted
      // After the run that sends it, nothing is on its way that could answer.
      const stop = watch([rows, syncing], () => {
        if (isKnown()) done(true)
        else if (!syncing.value) done(false)
      })
      if (isKnown() || !syncing.value) done(isKnown())
    })
  }

  /** Sends failed ones as they are: the one named, or all of them. */
  async function retry(id?: string): Promise<void> {
    const wanted = id
      ? [id]
      : failed.value.filter(({ content }) => content).map((entry) => entry.id)
    await Promise.all(wanted.map((each) => outboxRepository.retry(each).catch(() => undefined)))
    await refresh()
    retryWait = RETRY_MS
    await sync()
  }

  /** Drops the ones the user chose to lose, sent or not; `of` may have signed out. */
  async function clear(of: string, ids: string[]): Promise<ClearOutcome> {
    const outcome = await outboxRepository.clear(of, ids)
    if (userId.value === of) await refresh()
    return outcome
  }

  /** Sends what there is to send. One run at a time; what comes in meanwhile gets another. */
  function sync(): Promise<void> {
    if (running) {
      again = true
      return running
    }
    const idle = !copies.reachable || !rows.value.some(isPending)
    // An unread queue is no empty one.
    if (!userId.value || !sender || !canLockOutbox() || (loaded.value && idle)) {
      return Promise.resolve()
    }
    clearTimeout(retryTimer)
    syncing.value = true
    running = (async () => {
      let wait: number | null
      do {
        again = false
        if (!loaded.value && !(await refresh())) wait = 0
        else if (!copies.reachable) wait = null
        else wait = await run(userId.value).catch(() => 0)
      } while (again && wait === null && userId.value)
      if (wait !== null) retryLater(wait)
    })().finally(() => {
      running = null
      syncing.value = false
    })
    return running
  }

  function retryLater(seconds: number) {
    if (!userId.value) return
    clearTimeout(retryTimer)
    retryTimer = setTimeout(() => void sync(), Math.max(seconds * 1000, retryWait))
    retryWait = Math.min(retryWait * 2, LONGEST_RETRY_MS)
  }

  /** Returns null when all of them are decided, or else how many seconds the backend asked to wait. */
  async function run(user: string | undefined): Promise<number | null> {
    if (!user) return null
    return withOutboxLock(user, async () => {
      if (!(await refresh())) return 0
      let wait: number | null = null
      for (const { id } of rows.value.filter(isPending)) {
        if (userId.value !== user) return null
        const entry = find(id)
        if (entry?.state !== 'pending' || !entry.content) continue
        const outcome = await attempt(entry, entry.content, user)
        await refresh()
        if (outcome.state === 'sent') {
          retryWait = RETRY_MS
        } else if (outcome.state === 'changed') {
          again = true
        } else if (outcome.state === 'later') {
          speakUp(id)
          wait = Math.max(wait ?? 0, outcome.wait ?? 0)
          if (outcome.stop) break
        }
      }
      // The last read failed: what is shown may be sent already.
      return loaded.value ? wait : (wait ?? 0)
    })
  }

  async function attempt(
    entry: QueuedTransaction,
    content: QueuedDraft,
    user: string,
  ): Promise<Outcome> {
    let sent = false
    try {
      await sender!.send(content, async () => {
        if (!(await outboxRepository.claim(entry))) throw new VersionChanged()
        sent = true
      })
    } catch (error) {
      if (error instanceof VersionChanged) return { state: 'changed' }
      // The session ended, or the keys changed: whatever failed, it is no answer to this.
      if (userId.value !== user) return { state: 'later', stop: true }
      if (error instanceof TransactionError && error.reason === 'alreadySaved') {
        return confirmed(entry.id, content)
      }
      const later = laterOf(error)
      if (later) {
        // The backend said no to the balance it was built on, so it certainly has nothing of it.
        const refused = error instanceof TransactionError
        if (sent && refused && !entry.attempted) await outboxRepository.release(entry.id)
        return later
      }
      // Not an answer of the backend, which may well have it: the next try finds out.
      if (sent && !(error instanceof ApiError || error instanceof TransactionError)) {
        return { state: 'later', stop: false }
      }
      // An earlier try may have got through all the same, and then it is no failure.
      if (entry.attempted) {
        try {
          if (await sender!.isStored(content)) return await confirmed(entry.id, content)
        } catch (unanswered) {
          return laterOf(unanswered) ?? { state: 'later', stop: false }
        }
      }
      await outboxRepository.release(entry.id, failureOf(error))
      return { state: 'failed' }
    }
    // Outside the `try`: the backend has it, so failing here is no refusal. The next try finds it there.
    await outboxRepository.settle(entry.id)
    return { state: 'sent' }
  }

  /**
   * The backend has it, although this device missed the answer. Without a connection to read it back, it
   * stays in the queue: it would be missing from the lists and the balance meanwhile.
   */
  async function confirmed(id: string, content: QueuedDraft): Promise<Outcome> {
    const read = await sender!.reread(walletsOf(content))
    if (!read && !copies.reachable) return { state: 'later', stop: true }
    await outboxRepository.settle(id)
    return { state: 'sent' }
  }

  return {
    entries,
    loaded,
    failed,
    pending,
    unreadable,
    syncing,
    connect,
    canKeep,
    find,
    isQuiet,
    refresh,
    add,
    edit,
    remove,
    retry,
    clear,
    sync,
  }
})

/** The wallets that something in the queue changes. */
export function walletsOf(content: QueuedDraft | null): string[] {
  if (!content) return []
  const { draft } = content
  return 'walletId' in draft ? [draft.walletId] : [draft.out.walletId, draft.in.walletId]
}

/** Null for an answer that trying again will not change. */
function laterOf(error: unknown): Extract<Outcome, { state: 'later' }> | null {
  if (error instanceof TransactionError) {
    return error.reason === 'busy' ? { state: 'later', stop: false } : null
  }
  if (!(error instanceof ApiError)) return null
  const { status, retryAfter } = error
  // No connection, no session, or too many requests: the others would fare no better.
  if ([0, 401, 429].includes(status)) {
    return { state: 'later', stop: true, wait: retryAfter ?? undefined }
  }
  return status >= 500 || status === 408 ? { state: 'later', stop: false } : null
}

function failureOf(error: unknown): QueueFailure {
  if (error instanceof TransactionError && error.reason === 'tooLarge') return 'tooLarge'
  return error instanceof ApiError ? 'refused' : 'unknown'
}
