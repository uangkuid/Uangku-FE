import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, disposePinia, setActivePinia, type Pinia } from 'pinia'
import { ApiError } from '@/core/network/ApiError'
import { reportAnswer, reportDevice } from '@/core/network/connection'
import { useSessionStore } from '@/core/session/sessionStore'
import { user } from '@/features/category/__tests__/fixtures'
import { userTransaction } from '@/features/transaction/__tests__/fixtures'
import {
  fakeOwnEnvelopes,
  type MemoryOutboxStore,
} from '@/features/transaction/__tests__/memoryOutboxStore'
import {
  recordedTransfer,
  type TransactionDraft,
  type Transfer,
  type TransferDraft,
  type UserTransaction,
} from '@/features/transaction/domain/model/UserTransaction'
import { TransactionError } from '@/features/transaction/domain/TransactionError'
import type {
  BeforeSend,
  SavedTransaction,
  SavedTransfer,
} from '@/features/transaction/domain/TransactionRepository'
import { WALLETS } from '@/features/wallet/__tests__/fixtures'
import { useWalletsStore } from '@/features/wallet/presentation/stores/wallets'
import { unsyncedText } from '../../queuedRows'
import { tagOf } from '../../transactionEntry'
import { ANSWER_WAIT_MS, QUIET_MS, RETRY_MS, useOutboxStore } from '../outbox'
import { useTransactionsStore } from '../transactions'

const envelopes = vi.hoisted(() => ({}) as ReturnType<typeof fakeOwnEnvelopes>)
vi.mock('@/core/crypto/ownEnvelopes', () => envelopes)
vi.mock('@uangku/core-crypto', () => ({
  EnvelopeContextInput: class {
    fields: unknown[]
    constructor(...fields: unknown[]) {
      this.fields = fields
    }
  },
}))
vi.mock('@/core/platform/outboxLock', () => ({
  canLockOutbox: () => true,
  withOutboxLock: (_userId: string, task: () => Promise<unknown>) => task(),
}))
vi.mock('@/core/cache/OfflineCache', async () => {
  const { fakeOfflineCache } = await import('@/core/cache/__tests__/fakeOfflineCache')
  return { offlineCache: fakeOfflineCache() }
})
const { keepStorage } = vi.hoisted(() => ({ keepStorage: vi.fn<() => Promise<void>>() }))
vi.mock('@/core/platform/persistentStorage', () => ({ keepStorage }))
const device = vi.hoisted(() => ({}) as { store: MemoryOutboxStore })
vi.mock('@/features/transaction/outboxDi', async () => {
  const { MemoryOutboxStore: Store } =
    await import('@/features/transaction/__tests__/memoryOutboxStore')
  const { OutboxRepositoryImpl } = await import('@/features/transaction/data/OutboxRepositoryImpl')
  device.store = new Store()
  return { outboxRepository: new OutboxRepositoryImpl(device.store) }
})

/** What the backend has: `post` decides what becomes of a request that reaches it. */
const backend = {
  cash: 0,
  stored: new Map<string, UserTransaction>(),
  post: async () => {},
  /** Of the read before the request. */
  readBalance: async () => {},
}
const uc = vi.hoisted(() => ({
  getTransactions: vi.fn<(from: string, to: string) => Promise<UserTransaction[]>>(),
  record: vi.fn<(draft: TransactionDraft, before?: BeforeSend) => Promise<SavedTransaction>>(),
  recordTransfer: vi.fn<(draft: TransferDraft, before?: BeforeSend) => Promise<SavedTransfer>>(),
  remove: vi.fn<(stored: UserTransaction) => Promise<number>>(),
  removeTransfer: vi.fn<(stored: Transfer) => Promise<Record<'out' | 'in', number>>>(),
}))
vi.mock('@/features/transaction/di', () => ({ transactionUseCases: uc }))
vi.mock('@/features/category/di', () => ({ categoryUseCases: {} }))
vi.mock('@/features/wallet/di', () => ({
  walletUseCases: {
    getWallets: async () =>
      WALLETS.filter((wallet) => !wallet.family).map((wallet) =>
        wallet.id === 'w-cash' ? { ...wallet, balance: backend.cash } : { ...wallet },
      ),
    readBalance: async () => backend.cash,
  },
}))
vi.mock('@/features/family/di', () => ({}))

const draft = (id: string, amount = 10_000): TransactionDraft => ({
  id,
  walletId: 'w-cash',
  type: 'expense',
  typeId: 'type-expense',
  categoryId: 'expense-food',
  categoryName: 'Food',
  subCategory: null,
  amount,
  notes: ' Warteg ',
  date: '2025-01-05',
})
const transferDraft: TransferDraft = {
  id: 'move',
  out: { transactionId: 'move-out', walletId: 'w-cash' },
  in: { transactionId: 'move-in', walletId: 'w-permata' },
  amount: 100_000,
  notes: '',
  date: '2025-01-05',
}
const START = 1_000_000
const unsynced = () => useWalletsStore().unsyncedIn(useWalletsStore().list)
const unsyncedCount = () => unsynced().included
const cash = () => useWalletsStore().find('w-cash')!.balance
const shown = () => useTransactionsStore().entries.map(({ id, unsynced }) => [id, unsynced])
const row = (id = 't1') => device.store.rows.get(`u1/${id}`)

let pinia: Pinia
/** The app opens again on this device: only what was kept is left. */
async function open() {
  if (pinia) disposePinia(pinia)
  pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().unlock({ ...user('orata'), id: 'u1' })
  useSessionStore().setAccessToken('token')
  envelopes.state.userId = useSessionStore().user!.id
  useTransactionsStore()
  await useWalletsStore().load()
  await flushPromises()
}

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout'],
    now: new Date(2025, 0, 5, 12),
  })
  localStorage.clear()
  Object.assign(envelopes, fakeOwnEnvelopes())
  device.store?.rows.clear()
  if (device.store) device.store.full = false
  Object.assign(backend, {
    cash: START,
    stored: new Map(),
    post: async () => {},
    readBalance: async () => {},
  })
  uc.getTransactions.mockReset().mockImplementation(async () => [...backend.stored.values()])
  uc.record.mockReset().mockImplementation(async ({ typeId: _typeId, ...fields }, before) => {
    if (backend.stored.has(fields.id)) throw new TransactionError('alreadySaved')
    await backend.readBalance()
    await before?.()
    const transaction = { ...userTransaction(fields.id), ...fields }
    const save = () => {
      backend.stored.set(fields.id, transaction)
      backend.cash -= fields.amount
    }
    try {
      await backend.post()
    } catch (error) {
      // The answer was lost, not the request.
      if (error instanceof Error && error.message === 'lost') {
        save()
        throw new ApiError(0, 'offline')
      }
      throw error
    }
    save()
    return { transaction, balance: backend.cash }
  })
  uc.recordTransfer.mockReset().mockImplementation(async (moved, before) => {
    await before?.()
    backend.cash -= moved.amount
    const sides = recordedTransfer(moved, { out: false, in: false }, 'u1')
    return {
      out: { transaction: sides.out, balance: backend.cash },
      in: { transaction: sides.in, balance: moved.amount },
    }
  })
  uc.remove.mockReset().mockImplementation(async () => backend.cash)
  reportAnswer()
  await open()
})
afterEach(() => {
  reportAnswer()
  vi.useRealTimers()
})

describe('what is recorded without a connection', () => {
  it('shows with its label, counts in the balance, survives a reload and is stored once', async () => {
    reportDevice(false)
    const recorded = await useTransactionsStore().record(draft('t1'))
    expect(recorded).toMatchObject({ id: 't1', unsynced: 'pending', notes: 'Warteg' })
    expect(uc.record).not.toHaveBeenCalled()
    expect(shown()).toEqual([['t1', 'pending']])
    expect([cash(), unsyncedCount()]).toEqual([START - 10_000, 1])

    await open()
    expect(shown()).toEqual([['t1', 'pending']])
    expect(cash()).toBe(START - 10_000)

    reportAnswer()
    await flushPromises()
    expect(uc.record).toHaveBeenCalledOnce()
    expect(shown()).toEqual([['t1', undefined]])
    expect([cash(), backend.cash]).toEqual([START - 10_000, START - 10_000])
    expect(unsyncedCount()).toBe(0)
    expect(device.store.rows.size).toBe(0)
  })

  it('goes in the order it was recorded, transfers too', async () => {
    reportDevice(false)
    const store = useTransactionsStore()
    await store.record(draft('t1'))
    vi.setSystemTime(new Date(2025, 0, 5, 13))
    await store.recordTransfer(transferDraft)
    expect(cash()).toBe(START - 110_000)
    expect(store.getTransfer('move-in')?.out).toMatchObject({ id: 'move-out' })
    expect(useOutboxStore().entries).toHaveLength(2)
    // The transfer is in two wallets, and still one.
    expect(unsyncedCount()).toBe(2)

    reportAnswer()
    await flushPromises()
    expect(uc.record.mock.invocationCallOrder[0]).toBeLessThan(
      uc.recordTransfer.mock.invocationCallOrder[0]!,
    )
    expect(cash()).toBe(backend.cash)
    expect(device.store.rows.size).toBe(0)
  })

  it('can be changed, moved to another wallet, or dropped', async () => {
    reportDevice(false)
    const store = useTransactionsStore()
    await store.record(draft('t1'))
    const { amount: _amount, ...same } = draft('t1')
    await store.editQueued('t1', { ...same, amount: 25_000, walletId: 'w-permata' })
    expect(store.get('t1')).toMatchObject({ amount: 25_000, walletId: 'w-permata' })
    expect(cash()).toBe(START)

    await store.remove(store.get('t1')!)
    expect(shown()).toEqual([])
    expect(uc.remove).not.toHaveBeenCalled()
    expect(device.store.rows.size).toBe(0)
  })

  it('is not recorded at all when the device refuses, unless the backend can be asked', async () => {
    device.store.full = true
    reportDevice(false)
    const store = useTransactionsStore()
    await expect(store.record(draft('t1'))).rejects.toMatchObject({ reason: 'notKept' })
    expect(shown()).toEqual([])

    reportAnswer()
    expect((await store.record(draft('t1'))).unsynced).toBeUndefined()
    expect(backend.stored.size).toBe(1)
  })

  it('stays with its own account', async () => {
    reportDevice(false)
    await useTransactionsStore().record(draft('t1'))
    envelopes.state.userId = 'u2'
    useSessionStore().unlock({ ...user('other'), id: 'u2' })
    await flushPromises()
    reportAnswer()
    await flushPromises()
    expect(useOutboxStore().entries).toEqual([])
    expect(uc.record).not.toHaveBeenCalled()
    expect(row()).toBeDefined()
  })
})

describe('what is recorded with a connection', () => {
  /** Holds every request until `answer` is called; what it throws is the backend's answer. */
  function hold() {
    let answer!: (error?: Error) => void
    backend.post = () =>
      new Promise<void>((resolve, reject) => {
        answer = (error) => (error ? reject(error) : resolve())
      })
    return async (error?: Error) => {
      answer(error)
      await flushPromises()
    }
  }

  it('is recorded as soon as this device has it, and says nothing while it is sent', async () => {
    const answer = hold()
    const recorded = await useTransactionsStore().record(draft('t1'))
    expect(recorded.unsynced).toBe('sending')
    expect(backend.stored.size).toBe(0)
    expect(row()).toBeDefined()
    expect(shown()).toEqual([['t1', 'sending']])
    expect(tagOf(useTransactionsStore().find('t1')!)).toBeUndefined()
    expect([cash(), unsyncedCount()]).toEqual([START - 10_000, 0])

    await flushPromises()
    expect(row()).toMatchObject({ attempted: true })
    await answer()
    expect(shown()).toEqual([['t1', undefined]])
    expect([cash(), backend.cash]).toEqual([START - 10_000, START - 10_000])
    expect(device.store.rows.size).toBe(0)
  })

  it('gets its label when the answer takes long, when a try fails, or offline', async () => {
    const answer = hold()
    const store = useTransactionsStore()
    await store.record(draft('t1'))
    await flushPromises()
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    expect(shown()).toEqual([['t1', 'pending']])
    expect(unsyncedText(unsynced())).toBe('Includes 1 not synced')
    await answer()

    backend.post = async () => {
      throw new ApiError(503, 'Down')
    }
    await store.record(draft('t2'))
    await flushPromises()
    expect(store.get('t2')!.unsynced).toBe('pending')

    hold()
    await store.record(draft('t3'))
    expect(store.get('t3')!.unsynced).toBe('sending')
    reportDevice(false)
    expect(store.get('t3')!.unsynced).toBe('pending')
  })

  it('asks the browser to keep what is still only here after a try', async () => {
    keepStorage.mockClear()
    const answer = hold()
    const store = useTransactionsStore()
    await store.record(draft('t1'))
    await flushPromises()
    await answer()
    expect(keepStorage).not.toHaveBeenCalled()

    reportDevice(false)
    await store.record(draft('t2'))
    await flushPromises()
    expect(keepStorage).toHaveBeenCalledOnce()
  })

  it('keeps what the backend refuses for the user', async () => {
    backend.post = async () => {
      throw new ApiError(422, 'No such category')
    }
    await useTransactionsStore().record(draft('t1'))
    await flushPromises()
    expect(shown()).toEqual([['t1', 'failed']])
    expect(row()).toMatchObject({ state: 'failed', reason: 'refused', attempted: false })
    expect(useOutboxStore().find('t1')!.content!.draft).toMatchObject({ amount: 10_000 })
    expect(useTransactionsStore().outOfDate).toBe(false)
  })

  it('sends one after the other, each on the balance the last one left', async () => {
    const store = useTransactionsStore()
    const answer = hold()
    // The balance is from before the first is sent.
    await vi.advanceTimersByTimeAsync(1_000)
    await store.record(draft('t1'))
    await flushPromises()
    vi.setSystemTime(new Date(2025, 0, 5, 12, 1))
    await store.record(draft('t2', 5_000))
    await flushPromises()
    expect(uc.record).toHaveBeenCalledOnce()
    expect(cash()).toBe(START - 15_000)

    await answer()
    expect(uc.record).toHaveBeenCalledTimes(2)
    await answer()
    expect([...backend.stored.keys()]).toEqual(['t1', 't2'])
    expect([cash(), backend.cash]).toEqual([START - 15_000, START - 15_000])
    expect(device.store.rows.size).toBe(0)
  })

  describe('and taken back', () => {
    beforeEach(() => {
      uc.remove.mockImplementation(async (gone) => {
        const { id, amount, revision } = gone
        if (backend.stored.get(id)?.revision !== revision) throw new TransactionError('changed')
        backend.stored.delete(id)
        return (backend.cash += amount!)
      })
    })
    const left = () => [backend.stored.size, device.store.rows.size, shown(), cash(), backend.cash]
    const NOTHING = [0, 0, [], START, START]

    it('before it is sent, never reaches the backend', async () => {
      let read = () => {}
      backend.readBalance = () => new Promise<void>((resolve) => (read = resolve))
      const recorded = await useTransactionsStore().record(draft('t1'))
      await flushPromises()
      await useTransactionsStore().remove(recorded)
      read()
      await flushPromises()
      expect(uc.remove).not.toHaveBeenCalled()
      expect(left()).toEqual(NOTHING)
    })

    it('while it is sent, waits for the answer and deletes it there', async () => {
      const answer = hold()
      const recorded = await useTransactionsStore().record(draft('t1'))
      await flushPromises()
      const removing = useTransactionsStore().remove(recorded)
      await flushPromises()
      expect(uc.remove).not.toHaveBeenCalled()
      await answer()
      await removing
      expect(uc.remove).toHaveBeenCalledOnce()
      expect(left()).toEqual(NOTHING)
    })

    it('after it was sent, deletes it there', async () => {
      const recorded = await useTransactionsStore().record(draft('t1'))
      await flushPromises()
      expect(backend.stored.size).toBe(1)
      await useTransactionsStore().remove(recorded)
      expect(left()).toEqual(NOTHING)
    })

    it('deletes a transfer there too, once that has it', async () => {
      uc.removeTransfer.mockImplementation(async ({ out }) => {
        backend.cash += out.amount!
        return { out: backend.cash, in: 0 }
      })
      const store = useTransactionsStore()
      const recorded = await store.recordTransfer(transferDraft)
      expect(recorded.out.unsynced).toBe('sending')
      await store.removeTransfer(recorded)
      expect(uc.recordTransfer).toHaveBeenCalledOnce()
      expect(uc.removeTransfer).toHaveBeenCalledOnce()
      expect(uc.removeTransfer.mock.calls[0]![0].out.unsynced).toBeUndefined()
      expect(left()).toEqual(NOTHING)
    })

    it('waits for what was stored when another tab changed and sent it', async () => {
      uc.removeTransfer.mockClear()
      reportDevice(false)
      const store = useTransactionsStore()
      const recorded = await store.record(draft('t1'))
      const moved = await store.recordTransfer(transferDraft)
      device.store.rows.clear()
      backend.stored.set('t1', { ...userTransaction('t1'), amount: 25_000 })

      await expect(store.remove(recorded)).rejects.toMatchObject({ reason: 'syncing' })
      await expect(store.removeTransfer(moved)).rejects.toMatchObject({ reason: 'syncing' })
      expect(uc.remove).not.toHaveBeenCalled()
      expect(uc.removeTransfer).not.toHaveBeenCalled()
    })

    it('while it is refused, is dropped here', async () => {
      const answer = hold()
      const recorded = await useTransactionsStore().record(draft('t1'))
      await flushPromises()
      const removing = useTransactionsStore().remove(recorded)
      await flushPromises()
      await answer(new ApiError(422, 'No such category'))
      await removing
      expect(uc.remove).not.toHaveBeenCalled()
      expect(left()).toEqual(NOTHING)
    })

    it('gives up when the device cannot tell what became of it', async () => {
      hold()
      const recorded = await useTransactionsStore().record(draft('t1'))
      await flushPromises()
      const list = vi.spyOn(device.store, 'list').mockRejectedValue(new Error('refused'))
      const removing = useTransactionsStore().remove(recorded)
      await expect(removing).rejects.toMatchObject({ reason: 'syncing' })
      list.mockRestore()
      expect(row()).toBeDefined()
    })

    it('says so when the answer does not come', async () => {
      hold()
      const recorded = await useTransactionsStore().record(draft('t1'))
      await flushPromises()
      const failure = useTransactionsStore()
        .remove(recorded)
        .catch((error: unknown) => error)
      await flushPromises()
      await vi.advanceTimersByTimeAsync(ANSWER_WAIT_MS)
      expect(await failure).toMatchObject({ reason: 'syncing' })
      expect(row()).toBeDefined()
    })
  })
})

describe('a device that is slow or refuses', () => {
  it('reads the queue again when it could not after sending', async () => {
    const list = device.store.list.bind(device.store)
    let refused = false
    const spy = vi.spyOn(device.store, 'list').mockImplementation(async (of) => {
      if (backend.stored.size && !refused) {
        refused = true
        throw new Error('refused')
      }
      return list(of)
    })
    await useOutboxStore().add({ kind: 'transaction', draft: draft('t1') })
    await flushPromises()
    const outbox = useOutboxStore()
    expect([outbox.loaded, outbox.entries.length]).toEqual([false, 1])
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect([outbox.loaded, outbox.entries.length]).toEqual([true, 0])
    expect(uc.record).toHaveBeenCalledOnce()
    spy.mockRestore()
  })

  it('reads the queue again after it could not', async () => {
    reportDevice(false)
    await useTransactionsStore().record(draft('t1'))
    reportAnswer()
    const list = vi.spyOn(device.store, 'list').mockRejectedValue(new Error('refused'))
    await open()
    const outbox = useOutboxStore()
    expect([outbox.loaded, outbox.entries]).toEqual([false, []])
    expect(uc.record).not.toHaveBeenCalled()

    list.mockRestore()
    await vi.advanceTimersByTimeAsync(RETRY_MS * 2)
    expect(outbox.loaded).toBe(true)
    expect(backend.stored.size).toBe(1)
  })
})

describe('sending the queue', () => {
  /** Records `ids` offline, then connects. */
  async function reconnectWith(...ids: string[]) {
    reportDevice(false)
    for (const [index, id] of ids.entries()) {
      vi.setSystemTime(new Date(2025, 0, 5, 12, index))
      await useTransactionsStore().record(draft(id))
    }
    reportAnswer()
    await flushPromises()
  }

  it('does not store twice what only lost its answer', async () => {
    backend.post = async () => {
      throw new Error('lost')
    }
    await reconnectWith('t1')
    expect(row()).toMatchObject({ state: 'pending', attempted: true })
    // Nobody knows whether it is stored, so it stays as it is.
    const store = useTransactionsStore()
    await expect(store.remove(store.get('t1')!)).rejects.toMatchObject({ reason: 'syncing' })

    backend.post = async () => {}
    await open()
    expect([backend.stored.size, backend.cash]).toEqual([1, START - 10_000])
    expect([cash(), device.store.rows.size]).toEqual([START - 10_000, 0])
  })

  it('does not count one twice that the balance may have already', async () => {
    backend.post = async () => {
      throw new Error('lost')
    }
    await reconnectWith('t1')
    reportDevice(false)
    // The balance is the backend's by now, and the list of the year is not read.
    await open()
    expect(backend.cash).toBe(START - 10_000)
    expect(cash()).toBe(START - 10_000)
    expect(shown()).toEqual([['t1', 'pending']])
  })

  it('does not count it twice either next to an old copy of the list', async () => {
    await useTransactionsStore().load([2025])
    backend.post = async () => {
      throw new Error('lost')
    }
    await vi.advanceTimersByTimeAsync(1_000)
    await reconnectWith('t1')
    await vi.advanceTimersByTimeAsync(1_000)
    // The list takes its time, and so does the next try.
    uc.getTransactions.mockImplementation(() => new Promise(() => {}))
    backend.readBalance = () => new Promise(() => {})
    uc.record.mockImplementation(() => new Promise(() => {}))
    await open()
    void useTransactionsStore().load([2025])
    await flushPromises()
    expect(useTransactionsStore().statusOf([2025], ['personal'])).toBe('ready')
    expect(shown()).toEqual([['t1', 'pending']])
    expect([cash(), backend.cash]).toEqual([START - 10_000, START - 10_000])
  })

  it('says that a newer balance may lack one that never arrived', async () => {
    backend.post = async () => {
      throw new ApiError(0, 'offline')
    }
    await reconnectWith('t1')
    reportDevice(false)
    await vi.advanceTimersByTimeAsync(1_000)
    await open()
    expect([cash(), backend.cash]).toEqual([START, START])
    expect(useWalletsStore().find('w-cash')!.unsynced).toEqual({ included: 0, unsure: 1 })
    expect(unsyncedText(unsynced())).toBe('1 not synced may be missing')
    // One recorded since is certain to be missing, and added.
    await useTransactionsStore().record(draft('t2'))
    expect(cash()).toBe(START - 10_000)
    expect(unsyncedText(unsynced())).toBe('Includes 1 not synced, 1 more may be missing')

    backend.post = async () => {}
    reportAnswer()
    await flushPromises()
    expect([cash(), unsyncedText(unsynced())]).toEqual([START - 20_000, ''])
  })

  it('counts one on its way in a balance from before it', async () => {
    await vi.advanceTimersByTimeAsync(1_000)
    backend.post = () => new Promise(() => {})
    await useTransactionsStore().record(draft('t1'))
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    expect([cash(), unsyncedCount()]).toEqual([START - 10_000, 1])
  })

  it('stays in the lists until it can be read back', async () => {
    backend.post = async () => {
      throw new Error('lost')
    }
    await useTransactionsStore().load([2025])
    await reconnectWith('t1')
    uc.getTransactions.mockImplementation(async () => {
      reportDevice(false)
      throw new ApiError(0, 'offline')
    })
    await useOutboxStore().sync()
    expect(shown()).toEqual([['t1', 'pending']])
    expect(row()).toBeDefined()

    uc.getTransactions.mockImplementation(async () => [...backend.stored.values()])
    reportAnswer()
    await flushPromises()
    expect(shown()).toEqual([['t1', undefined]])
    expect([cash(), device.store.rows.size]).toEqual([START - 10_000, 0])
  })

  it('leaves one that was never sent open to changes', async () => {
    backend.readBalance = async () => {
      throw new ApiError(0, 'offline')
    }
    await reconnectWith('t1')
    expect(row()).toMatchObject({ state: 'pending', attempted: false })
  })

  it('keeps a refused one for the user, and sends the others', async () => {
    let posts = 0
    backend.post = async () => {
      if (++posts === 1) throw new ApiError(422, 'No such category')
    }
    await reconnectWith('t1', 't2')
    expect(row()).toMatchObject({ state: 'failed', reason: 'refused', attempted: false })
    expect(new Map(shown() as [string, unknown][])).toEqual(
      new Map([
        ['t1', 'failed'],
        ['t2', undefined],
      ]),
    )
    expect(cash()).toBe(START - 20_000)
    expect(backend.stored.size).toBe(1)

    await useOutboxStore().retry('t1')
    expect([backend.stored.size, device.store.rows.size]).toEqual([2, 0])
  })

  it('asks for one that may be stored before it calls it refused', async () => {
    backend.post = async () => {
      throw new Error('lost')
    }
    await useTransactionsStore().load([2025])
    await reconnectWith('t1')
    uc.record.mockRejectedValueOnce(new ApiError(404, 'The wallet is gone'))
    await useOutboxStore().sync()
    expect(device.store.rows.size).toBe(0)
    expect(shown()).toEqual([['t1', undefined]])
  })

  it('tries again by itself, less and less often', async () => {
    backend.post = async () => {
      throw new ApiError(503, 'Down')
    }
    await reconnectWith('t1')
    expect(uc.record).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(uc.record).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(uc.record).toHaveBeenCalledTimes(2)
    backend.post = async () => {}
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    expect(backend.stored.size).toBe(1)
  })

  it('waits as long as the backend asks, and spares it the others', async () => {
    backend.post = async () => {
      throw new ApiError(429, 'Too many', null, 60)
    }
    await reconnectWith('t1', 't2')
    expect(uc.record).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(59_000)
    expect(uc.record).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(uc.record).toHaveBeenCalledTimes(2)
  })

  it('stops when the session ends, and goes on after the next sign-in', async () => {
    backend.post = async () => {
      useSessionStore().clear()
      throw new ApiError(401, 'Unauthenticated')
    }
    await reconnectWith('t1', 't2')
    expect(uc.record).toHaveBeenCalledTimes(1)
    expect(device.store.rows.size).toBe(2)

    backend.post = async () => {}
    await open()
    expect([backend.stored.size, device.store.rows.size]).toEqual([2, 0])
    expect(cash()).toBe(backend.cash)
  })

  it('sends the version that was edited while the balance was read', async () => {
    let edited = false
    backend.readBalance = async () => {
      if (edited) return
      edited = true
      const { amount: _amount, ...same } = draft('t1')
      await useTransactionsStore().editQueued('t1', { ...same, amount: 25_000 })
    }
    await reconnectWith('t1')
    expect([...backend.stored.values()].map(({ amount }) => amount)).toEqual([25_000])
    expect(cash()).toBe(START - 25_000)
  })
})
