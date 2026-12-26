import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeOwnEnvelopes, MemoryOutboxStore } from '../../__tests__/memoryOutboxStore'
import type { QueuedDraft } from '../../domain/model/QueuedTransaction'
import { DISCARDED_KEY, OUTBOX_MARK, OutboxRepositoryImpl } from '../OutboxRepositoryImpl'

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

const draft = (id: string, amount = 10_000): QueuedDraft => ({
  kind: 'transaction',
  draft: {
    id,
    walletId: 'w-cash',
    type: 'expense',
    typeId: 'type-expense',
    categoryId: 'c1',
    categoryName: 'Food',
    subCategory: null,
    amount,
    notes: 'Warteg',
    date: '2025-01-05',
  },
})

let store: MemoryOutboxStore
let repository: OutboxRepositoryImpl
beforeEach(() => {
  localStorage.clear()
  Object.assign(envelopes, fakeOwnEnvelopes())
  store = new MemoryOutboxStore()
  repository = new OutboxRepositoryImpl(store)
})

describe('OutboxRepositoryImpl', () => {
  it('keeps what was recorded sealed, for its user alone', async () => {
    await repository.add(draft('t1'))
    const [row] = store.rows.values()
    expect(Object.keys(row!).sort()).toEqual([
      'attempted',
      'createdAt',
      'id',
      'reason',
      'sealed',
      'state',
      'userId',
    ])
    // Another table than any of the backend's.
    expect(JSON.parse(row!.sealed).context.fields).toEqual(['outbox', 't1', 'draft', 'u1', 1])
    expect(await new OutboxRepositoryImpl(store).list()).toMatchObject([
      { id: 't1', state: 'pending', attempted: false, content: draft('t1') },
    ])

    envelopes.state.userId = 'u2'
    expect(await repository.list()).toEqual([])
  })

  it('does not open the database before anything was ever kept', async () => {
    const list = vi.spyOn(store, 'list')
    expect(await repository.list()).toEqual([])
    expect(list).not.toHaveBeenCalled()

    await repository.add(draft('t1'))
    expect(localStorage.getItem(OUTBOX_MARK)).toBe('1')
    expect(await repository.list()).toHaveLength(1)
  })

  it('keeps one that does not open, without its content', async () => {
    await repository.add(draft('t1'))
    envelopes.state.keys = 'k2'
    expect(await new OutboxRepositoryImpl(store).list()).toMatchObject([
      { id: 't1', content: null },
    ])
  })

  it('claims a version once it is about to be sent, and no other', async () => {
    await repository.add(draft('t1'))
    const [before] = await repository.list()
    expect(await repository.edit('t1', draft('t1', 20_000))).toBe(true)
    expect(await repository.claim(before!)).toBe(false)

    const [edited] = await repository.list()
    expect(edited!.content).toEqual(draft('t1', 20_000))
    expect(await repository.claim(edited!)).toBe(true)
    // From here on the backend may have it.
    expect(await repository.edit('t1', draft('t1', 30_000))).toBe(false)
    expect(await repository.remove('t1')).toBe(false)
    expect(await repository.claim(edited!)).toBe(true)
  })

  it('lets one that was refused be changed, sent again or dropped', async () => {
    await repository.add(draft('t1'))
    const [entry] = await repository.list()
    await repository.claim(entry!)
    await repository.release('t1', 'tooLarge')
    expect(await repository.list()).toMatchObject([
      { state: 'failed', reason: 'tooLarge', attempted: false },
    ])
    // It waits for the user.
    expect(await repository.claim(entry!)).toBe(false)

    await repository.retry('t1')
    expect(await repository.list()).toMatchObject([{ state: 'pending', reason: null }])
    await repository.release('t1', 'refused')
    await repository.edit('t1', draft('t1', 5_000))
    expect(await repository.list()).toMatchObject([{ state: 'pending', reason: null }])
    expect(await repository.remove('t1')).toBe(true)
    expect(await repository.remove('t1')).toBe(false)
  })

  it('drops the ones it is told to, whose user may be gone', async () => {
    await repository.add(draft('t1'))
    await repository.add(draft('t2'))
    envelopes.state.userId = null
    localStorage.removeItem(OUTBOX_MARK)
    await repository.clear('u1', ['t1'])
    expect([...store.rows.keys()]).toEqual(['u1/t2'])
  })

  it('does not bring back what the device refused to delete, and deletes it later', async () => {
    await repository.add(draft('t1'))
    await repository.add(draft('t2'))
    store.full = true
    expect(await repository.clear('u1', ['t1'])).toBe('hidden')
    expect((await repository.list()).map(({ id }) => id)).toEqual(['t2'])
    expect(store.rows.size).toBe(2)

    store.full = false
    expect(await repository.list()).toHaveLength(1)
    expect(store.rows.size).toBe(1)
    expect(localStorage.getItem(DISCARDED_KEY)).toBeNull()
  })

  it('says so when it can neither delete nor note it, and hides it until the app is loaded again', async () => {
    await repository.add(draft('t1'))
    store.full = true
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(await repository.clear('u1', ['t1'])).toBe('kept')
    set.mockRestore()
    expect(await repository.list()).toEqual([])
    expect(store.rows.size).toBe(1)

    store.full = false
    expect(await repository.list()).toEqual([])
    expect(store.rows.size).toBe(0)
  })

  it('keeps nothing that would not be found again', async () => {
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    await expect(repository.add(draft('t1'))).rejects.toThrow('keeps nothing')
    set.mockRestore()
    expect(store.rows.size).toBe(0)
  })
})
