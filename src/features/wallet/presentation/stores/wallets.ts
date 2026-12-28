import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { offlineCache } from '@/core/cache/OfflineCache'
import { useSavedCopiesStore } from '@/core/cache/savedCopies'
import { useSessionStore } from '@/core/session/sessionStore'
import { sealedNameText } from '@/features/family/presentation/memberName'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import {
  toWalletAccount,
  walletGlyph,
  walletLookup,
  type UnsyncedCount,
  type WalletAccount,
} from '@/features/wallet/presentation/walletAccount'
import { walletUseCases } from '../../di'

export { WALLET_NAME_LIMIT } from '@/features/wallet/presentation/walletAccount'

export type WalletsStatus = 'idle' | 'loading' | 'ready' | 'error'
/** `idle` also without a family; `locked` while the member holds no family key. */
export type FamilyWalletsStatus = WalletsStatus | 'locked'

/** The personal wallets, as this device keeps them (`offlineCache`). */
const COPY = 'wallets'

/** What something in the outbox, by its `id`, does to one wallet. */
export interface UnsyncedChange {
  id: string
  amount: number
  /** When it was first sent, in milliseconds; null while the backend certainly does not have it. */
  sentAt: number | null
  /** The balance counts it without saying so: the backend is about to have it. */
  quiet?: boolean
}

/**
 * The user's wallets from the backend, opened on this device, for every screen that shows wallets
 * (each calls `load`): the personal ones, and the family's that the user was added to. They are read
 * once per page load; a new wallet, a rename and sleep reach the backend first and then change this
 * list, so it stays right without a second read. Only the family's, which others change too, are read
 * again (`refreshFamily`). Until the personal ones are answered, the device shows its copy.
 */
export const useWalletsStore = defineStore('wallets', () => {
  const session = useSessionStore()
  const family = useFamilyStore()
  const copies = useSavedCopiesStore()

  const list = ref<WalletAccount[]>([])
  /** Of the personal wallets. */
  const status = ref<WalletsStatus>('idle')
  const familyStatus = ref<FamilyWalletsStatus>('idle')
  const local = walletLookup(list)
  /** What this device recorded and the backend's balances do not have yet, by wallet. */
  const unsynced = shallowRef<ReadonlyMap<string, UnsyncedChange[]>>(new Map())
  /** The wallets as the screens show them: with what is not synced yet. */
  const shown = computed({
    get: () =>
      unsynced.value.size
        ? list.value.map((wallet) => {
            const { included, unsure } = changesTo(wallet)
            if (!(included.length || unsure.length) || wallet.unreadable) return wallet
            const balance = included.reduce((sum, { amount }) => sum + amount, wallet.balance)
            const count = {
              included: included.filter(({ quiet }) => !quiet).length,
              unsure: unsure.length,
            }
            return { ...wallet, balance, unsynced: count }
          })
        : list.value,
    set: (wallets) => (list.value = wallets),
  })
  /**
   * What is to be added to the wallet's balance, and what may be in it already. The backend may have what
   * was sent, and a balance it gave after that may count it: only an older one certainly does not. The
   * screens say so until the outbox knows.
   */
  function changesTo(wallet: WalletAccount) {
    const included: UnsyncedChange[] = []
    const unsure: UnsyncedChange[] = []
    for (const change of unsynced.value.get(wallet.id) ?? []) {
      const { sentAt } = change
      const lacking = sentAt === null || (wallet.balanceAt ?? Infinity) < sentAt
      ;(lacking ? included : unsure).push(change)
    }
    return { included, unsure }
  }
  /** A wallet as the backend just gave it. */
  const received = (wallet: Parameters<typeof toWalletAccount>[0]): WalletAccount => ({
    ...toWalletAccount(wallet),
    balanceAt: Date.now(),
  })
  let familyPending: Promise<void> | null = null
  /** Like `generation`, for the user's family. */
  let familyGeneration = 0
  let pending: Promise<void> | null = null
  /** Counts the changes made here, so that a list read around one is read again. */
  let writes = 0
  /** Counts the accounts seen, so that an answer for the previous one is dropped. */
  let generation = 0
  /** When the backend last answered with the personal wallets. */
  let readAt = 0
  /** Per wallet, the sleeps and wakes made here: a deletion request answered after one is stale. */
  const turns = new Map<string, number>()
  /** Per wallet, the deletion lookups asked for: only the latest one is applied. */
  const lookups = new Map<string, number>()

  // The wallets were opened with one user's keys: another account, or none, starts empty.
  watch(
    () => session.user?.id,
    () => {
      generation++
      pending = null
      list.value = []
      status.value = 'idle'
    },
    { flush: 'sync' },
  )

  // Another account, or a family joined or left: what was read of the family's starts over.
  watch(
    () => `${session.user?.id ?? ''}:${session.user?.family?.id ?? ''}`,
    () => {
      familyGeneration++
      familyPending = null
      list.value = list.value.filter((wallet) => !wallet.family)
      familyStatus.value = 'idle'
    },
    { flush: 'sync' },
  )

  // The family key was entered or granted after the wallets were asked for.
  watch(
    () => family.status,
    (now) => {
      // Also after a failure: a member verified since, say, lets the key open now.
      if (now === 'ready' && ['locked', 'error'].includes(familyStatus.value)) void loadFamily()
    },
  )

  // A member was verified, say: what they wrote can open now.
  watch(
    () => family.members,
    () => {
      if (familyStatus.value !== 'ready') return
      if (list.value.some((wallet) => wallet.unverified)) void loadFamily(true)
    },
  )

  // Whatever changed them, a change made here included.
  watch(
    list,
    (all) => {
      if (!offlineCache.available || status.value !== 'ready' || copies.has(COPY)) return
      void offlineCache.write(
        COPY,
        all.filter((wallet) => !wallet.family),
        readAt,
      )
    },
    { deep: true },
  )

  copies.onRefresh(() => {
    if (copies.has(COPY) || [status.value, familyStatus.value].includes('error')) void load()
  })

  /** Whether every wallet there is to show has been asked for and answered. */
  const complete = computed(
    () =>
      status.value === 'ready' &&
      !copies.has(COPY) &&
      (!session.user?.family || ['ready', 'locked'].includes(familyStatus.value)),
  )

  const shareWith = computed(() => {
    if (familyStatus.value !== 'ready' || family.status !== 'ready' || !family.isAdmin) return null
    const name = family.details?.name
    return name ? sealedNameText(name, 'your family') : 'your family'
  })

  /** Opens the family, then reads its wallets. `again` reads them once more, without a spinner. */
  function loadFamily(again = false): Promise<void> {
    const id = session.user?.family?.id
    if (!id) return Promise.resolve()
    if (familyPending) return familyPending
    if (familyStatus.value === 'ready' && !again) return Promise.resolve()
    if (!again) familyStatus.value = 'loading'
    const asked = familyGeneration
    const read = async () => {
      await family.load()
      if (asked !== familyGeneration) return
      if (family.status !== 'ready') {
        familyStatus.value = family.status === 'locked' ? 'locked' : 'error'
        return
      }
      let wallets
      let before
      do {
        before = writes
        wallets = await walletUseCases.getFamilyWallets(id)
        if (asked !== familyGeneration) return
      } while (before !== writes)
      list.value = [...list.value.filter((wallet) => !wallet.family), ...wallets.map(received)]
      familyStatus.value = 'ready'
    }
    const request: Promise<void> = read()
      .catch(() => {
        // A failed second read leaves what is shown.
        if (asked === familyGeneration && !again) familyStatus.value = 'error'
      })
      .finally(() => {
        if (familyPending === request) familyPending = null
      })
    familyPending = request
    return request
  }

  /** Reads the family's wallets again, if they were read, for what other members did meanwhile. */
  function refreshFamily(): Promise<void> {
    return familyStatus.value === 'ready' ? loadFamily(true) : Promise.resolve()
  }

  /** Shows this device's copy, unless there is an answer or a change by the time it is open. */
  async function showCopy(): Promise<void> {
    if (!offlineCache.available) return
    const asked = generation
    const before = writes
    const saved = await offlineCache.read<WalletAccount[]>(COPY)
    if (!saved || asked !== generation || before !== writes || status.value !== 'loading') return
    list.value = [...saved.value, ...list.value.filter((wallet) => wallet.family)]
    copies.show(COPY, saved.savedAt)
    status.value = 'ready'
  }

  /**
   * Reads the wallets unless they are here or on their way. After an error it tries again. The promise
   * is the personal ones'; the family's follow on their own (`familyStatus`).
   */
  function load(): Promise<void> {
    void loadFamily()
    if (pending) return pending
    const copied = copies.has(COPY)
    if (status.value === 'ready' && !copied) return Promise.resolve()
    if (!copied) status.value = 'loading'
    const asked = generation
    const copy = copied ? null : showCopy()
    const read = async () => {
      let wallets
      let before
      do {
        before = writes
        wallets = await walletUseCases.getWallets()
        if (asked !== generation) return
      } while (before !== writes)
      list.value = [...wallets.map(received), ...list.value.filter((wallet) => wallet.family)]
      readAt = Date.now()
      status.value = 'ready'
      copies.settle(COPY)
    }
    const request: Promise<void> = read()
      .catch(async () => {
        await copy
        if (asked !== generation) return
        if (copies.has(COPY)) copies.fail(COPY)
        else status.value = 'error'
      })
      .finally(() => {
        if (pending === request) pending = null
      })
    pending = request
    return request
  }

  /**
   * Makes a wallet on the backend, then adds it to the list; with `shared` it is the family's. The
   * list is left alone when the backend refuses.
   */
  async function create(name: string, shared = false): Promise<WalletAccount> {
    const asked = generation
    const askedFamily = familyGeneration
    const familyId = shared ? session.user?.family?.id : undefined
    if (shared && !familyId) throw new Error('The user has no family.')
    const wallet = received(await walletUseCases.createWallet(name, familyId))
    writes++
    if (asked === generation && (!shared || askedFamily === familyGeneration)) {
      // A read answered while the wallet was being made may hold it already.
      const at = list.value.findIndex((other) => other.id === wallet.id)
      if (at < 0) list.value.push(wallet)
      else list.value[at] = wallet
    }
    return wallet
  }

  async function rename(id: string, name: string): Promise<void> {
    const asked = generation
    await walletUseCases.renameWallet(id, name)
    writes++
    const wallet = asked === generation ? local.find(id) : undefined
    if (wallet) {
      wallet.name = name.trim()
      // The initials stand in for a logo and follow the name.
      wallet.glyph = walletGlyph(wallet.name)
    }
  }

  async function setSleeping(id: string, sleeping: boolean): Promise<void> {
    const asked = generation
    await walletUseCases.setWalletSleeping(id, sleeping)
    writes++
    turns.set(id, (turns.get(id) ?? 0) + 1)
    const wallet = asked === generation ? local.find(id) : undefined
    if (!wallet) return
    wallet.sleeping = sleeping
    // Waking takes a request back; whether a sleeping wallet can be deleted is the backend's call.
    wallet.canRequestDelete = false
    wallet.deleteRequested = false
    if (sleeping) void refreshDeletion(id)
  }

  async function requestDeletion(id: string): Promise<void> {
    const asked = generation
    const turn = turns.get(id)
    try {
      await walletUseCases.requestWalletDeletion(id)
    } catch (error) {
      // Refused, say because it was asked elsewhere or has a transaction now: show what holds.
      void refreshDeletion(id)
      throw error
    }
    writes++
    // Put to sleep or woken up since: the backend says whether the request still stands.
    if (turns.get(id) !== turn) return void refreshDeletion(id)
    const wallet = asked === generation ? local.find(id) : undefined
    if (wallet) {
      wallet.canRequestDelete = false
      wallet.deleteRequested = true
    }
  }

  /** A read that fails leaves what is shown. */
  async function refreshDeletion(id: string): Promise<void> {
    const asked = generation
    const lookup = (lookups.get(id) ?? 0) + 1
    lookups.set(id, lookup)
    let deletion
    let before
    // Read again when a change made meanwhile may have outdated the answer.
    do {
      const wallet = local.find(id)
      if (!wallet?.sleeping || !wallet.canManage) return
      before = writes
      try {
        deletion = await walletUseCases.getWalletDeletion(
          id,
          wallet.family ? session.user?.family?.id : undefined,
        )
      } catch {
        return
      }
      if (asked !== generation || lookups.get(id) !== lookup) return
    } while (before !== writes)
    // So that a list asked for before this answer is read again.
    writes++
    if (deletion === null) {
      list.value = list.value.filter((other) => other.id !== id)
      return
    }
    const current = local.find(id)
    if (current) Object.assign(current, deletion)
  }

  /** What waits on this device to be sent. */
  function setUnsynced(changes: ReadonlyMap<string, UnsyncedChange[]>) {
    unsynced.value = changes
  }

  /** The same for the total of these wallets; a transfer is one, in two. */
  function unsyncedIn(counted: WalletAccount[]): UnsyncedCount {
    const changes = counted.filter((wallet) => wallet.unsynced).map(changesTo)
    const unsure = new Set(changes.flatMap((each) => each.unsure.map(({ id }) => id)))
    const included = new Set(
      changes.flatMap((each) => each.included.filter(({ quiet }) => !quiet).map(({ id }) => id)),
    )
    // One that is unsure in either wallet is unsure in the total.
    for (const id of unsure) included.delete(id)
    return { included: included.size, unsure: unsure.size }
  }

  /** A transaction left the wallet with this balance. */
  function setBalance(id: string, balance: number) {
    writes++
    const wallet = local.find(id)
    if (wallet && !wallet.unreadable) Object.assign(wallet, { balance, balanceAt: Date.now() })
  }

  /** Reads the balance again, after something else changed it. */
  async function refreshBalance(id: string): Promise<void> {
    const asked = generation
    let balance
    let before
    do {
      before = writes
      balance = await walletUseCases.readBalance(id)
      if (asked !== generation) return
    } while (before !== writes)
    setBalance(id, balance)
  }

  return {
    list: shown,
    unsyncedIn,
    setUnsynced,
    status,
    familyStatus,
    complete,
    shareWith,
    load,
    refreshFamily,
    create,
    rename,
    setSleeping,
    requestDeletion,
    refreshDeletion,
    setBalance,
    refreshBalance,
    ...walletLookup(shown),
  }
})
