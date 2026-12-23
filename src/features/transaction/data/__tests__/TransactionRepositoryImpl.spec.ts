import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { envelope, stubFetch, type FakeResponse } from '@/core/network/__tests__/fakeFetch'
import { useSessionStore } from '@/core/session/sessionStore'
import type { TransactionDraft } from '../../domain/model/UserTransaction'
import { TransactionRepositoryImpl, type Balances } from '../TransactionRepositoryImpl'

const keys = vi.hoisted(() => ({
  session: { publicKeyBase64: 'PUB', signPublicKeyBase64: 'SIGN_PUB' } as object,
  /** Runs while something is being sealed: the account can change in that time. */
  onSeal: undefined as (() => void) | undefined,
  /** Holds an envelope that is being opened until it is done. */
  onOpen: undefined as ((context: string) => Promise<unknown>) | undefined,
}))
vi.mock('@/core/crypto/keyring', () => ({
  keyring: {
    get session() {
      return keys.session
    },
    userId: 'me',
    isUnlocked: true,
  },
}))

vi.mock('@uangku/core-crypto', () => ({
  EnvelopeContextInput: class {
    private readonly parts: unknown[]
    constructor(...parts: unknown[]) {
      this.parts = parts
    }
    toString() {
      return this.parts.join('|')
    }
  },
}))

/** A fake envelope, `<signer>~<context>~<plaintext>`, that opens only for its exact context. */
vi.mock('@/core/crypto/uangkuCrypto', () => ({
  uangkuCrypto: () => ({
    sealEnvelope: async (_: unknown, kid: string, key: string, context: object, text: string) => {
      keys.onSeal?.()
      if (key !== 'PUB') throw new Error('Sealed to another key')
      return `${kid}~${context}~${text}`
    },
    envelopeSigner: async (sealed: string) => sealed.split('~')[0],
    openEnvelope: async (_: unknown, sealed: string, context: object, signKey: string) => {
      await keys.onOpen?.(String(context))
      const [, for_, text] = sealed.split('~')
      if (for_ !== String(context) || signKey !== 'SIGN_PUB') throw new Error('SIGNATURE_INVALID')
      return text
    },
  }),
}))

const STALE = 'Snapshot not found or does not match the last snapshot'
const field = (id: string, name: string, text: string, revision = 1, signer = 'me') =>
  `${signer}~transactions|${id}|${name}|w1|${revision}~${text}`

function dto(id: string, amount: string, note: string | null, fields: object = {}) {
  return {
    id,
    categories: { id: 'c1', name: 'Food' },
    transaction_type: { id: 'type-s', name: 'Spending' },
    amount,
    note,
    transaction_date: '2026-12-23',
    revision: 1,
    sub_categories: null,
    wallet: { id: 'w1' },
    ...fields,
  }
}

const draft: TransactionDraft = {
  id: 't1',
  walletId: 'w1',
  type: 'expense',
  typeId: 'type-s',
  categoryId: 'c1',
  categoryName: 'Food',
  subCategory: { id: 's1', name: 'Coffee' },
  amount: 45_000,
  notes: 'Warteg',
  date: '2026-12-23',
}
const { typeId: _typeId, ...recorded } = draft
const stored = { ...recorded, revision: 1 }

const balances = {
  read: vi.fn<Balances['read']>(),
  stored: vi.fn<Balances['stored']>(),
}
let repository: TransactionRepositoryImpl

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().setAccessToken('token')
  keys.session = { publicKeyBase64: 'PUB', signPublicKeyBase64: 'SIGN_PUB' }
  keys.onSeal = undefined
  keys.onOpen = undefined
  balances.read.mockReset().mockResolvedValue({ amount: 100_000, snapshotId: 'n4', revision: 4 })
  balances.stored.mockReset()
  repository = new TransactionRepositoryImpl(balances)
})
afterEach(() => vi.unstubAllGlobals())

/** Answers the list with `items` and each write with the next of `answers`, then with success. */
function backend(items: object[] = [], ...answers: (FakeResponse | Error)[]) {
  const writes: { method: string; path: string; body: Record<string, unknown> }[] = []
  const reads: string[] = []
  stubFetch((path, init) => {
    if ((init.method ?? 'GET') === 'GET') {
      reads.push(path)
      const page = Number(new URL(path, 'http://x').searchParams.get('page'))
      const meta = { current_page: page, total_data: items.length, total_page: 1 }
      return { body: { ...envelope(items.slice((page - 1) * 100, page * 100)), meta } }
    }
    writes.push({ method: init.method!, path, body: JSON.parse(String(init.body)) })
    return answers.shift() ?? { body: envelope({}) }
  })
  return { writes, reads }
}
const refuse = (status: number, data: unknown, message = 'No') => ({
  status,
  body: envelope(data, status, message),
})

describe('reading', () => {
  it('reads every page of the days asked for and opens each one', async () => {
    const many = Array.from({ length: 101 }, (_, index) => {
      const id = `t${index}`
      return dto(id, field(id, 'amount', '5000'), index ? field(id, 'note', 'Tea') : null)
    })
    const { reads } = backend(many)

    const found = await repository.getTransactions('2026-01-01', '2026-12-31')

    expect(reads).toEqual([
      '/api/transaction?start_date=2026-01-01&end_date=2026-12-31&per_page=100&page=1',
      '/api/transaction?start_date=2026-01-01&end_date=2026-12-31&per_page=100&page=2',
    ])
    expect(found).toHaveLength(101)
    expect(found[0]).toMatchObject({ type: 'expense', amount: 5000, notes: '', revision: 1 })
    expect(found[1]!.notes).toBe('Tea')
  })

  it('takes the direction from the type, also for spending sealed as a negative', async () => {
    backend([dto('t1', field('t1', 'amount', '-5000'), null)])
    const [found] = await repository.getTransactions('2026-01-01', '2026-12-31')
    expect(found).toMatchObject({ type: 'expense', amount: 5000 })
  })

  it.each([
    ['signed by someone else', dto('t1', field('t1', 'amount', '1', 1, 'other'), null)],
    ['moved from another transaction', dto('t1', field('t2', 'amount', '1'), null)],
    ['with a note that does not open', dto('t1', field('t1', 'amount', '1'), 'broken')],
    ['with an amount that is no number', dto('t1', field('t1', 'amount', '1.5'), null)],
    [
      'of an unknown type',
      dto('t1', field('t1', 'amount', '1'), null, { transaction_type: { id: 'x', name: 'Loan' } }),
    ],
  ])('shows neither amount nor note of one %s', async (_, item) => {
    backend([item])
    const [found] = await repository.getTransactions('2026-01-01', '2026-12-31')
    expect(found).toMatchObject({ amount: null, notes: null })
  })

  it('does not open an older revision than one it has seen', async () => {
    backend([dto('t1', field('t1', 'amount', '2', 2), null, { revision: 2 })])
    await repository.getTransactions('2026-01-01', '2026-12-31')
    backend([dto('t1', field('t1', 'amount', '1'), null)])
    const [found] = await repository.getTransactions('2026-01-01', '2026-12-31')
    expect(found!.amount).toBeNull()
  })

  it('reads again when a newer revision was seen while an older one was opening', async () => {
    const { reads } = backend([dto('t1', field('t1', 'amount', '1'), null)])
    keys.onOpen = () => {
      keys.onOpen = undefined
      // Another read finds the change first.
      backend([dto('t1', field('t1', 'amount', '2', 2), null, { revision: 2 })])
      return repository.getTransactions('1970-01-01', '9999-12-31')
    }
    const [found] = await repository.getTransactions('2026-01-01', '2026-12-31')
    expect(reads).toHaveLength(1)
    expect(found).toMatchObject({ amount: 2, revision: 2 })
  })

  it('never shows an amount that changed again while the second read was opening', async () => {
    const other = dto('t2', field('t2', 'amount', '7'), null)
    const at = (revision: number) =>
      dto('t1', field('t1', 'amount', String(revision), revision), null, { revision })
    const items = [at(1), other]
    backend(items)
    // Each time t1 is open and t2 is not yet, t1 is changed.
    keys.onOpen = async (context) => {
      if (!context.includes('|t2|')) return
      const revision = items[0]!.revision
      await repository.update({ ...stored, revision }, stored)
      items[0] = at(revision + 1)
    }
    const found = await repository.getTransactions('2026-01-01', '2026-12-31')
    expect(found.map(({ amount }) => amount)).toEqual([null, 7])
  })
})

describe('recording', () => {
  it('sends sealed fields and the next balance, built on the last snapshot', async () => {
    const { writes } = backend()

    const saved = await repository.record(draft)

    expect(writes).toEqual([
      {
        method: 'POST',
        path: '/api/transaction',
        body: {
          transaction_id: 't1',
          wallet: 'w1',
          category: 'c1',
          transaction_type: 'type-s',
          transaction_date: '2026-12-23',
          sub_category_id: 's1',
          amount: field('t1', 'amount', '45000'),
          description: field('t1', 'note', 'Warteg'),
          snapshot_id: 'n4',
          balance: 'me~wallet_snapshots|w1|balance|w1|5~55000',
        },
      },
    ])
    expect(saved).toEqual({ transaction: stored, balance: 55_000 })
    expect(balances.stored).toHaveBeenCalledWith('w1', 5)
  })

  it('adds income, and starts the snapshots of a wallet without one', async () => {
    balances.read.mockResolvedValue({ amount: 0, snapshotId: null, revision: 0 })
    const { writes } = backend()
    await repository.record({ ...draft, type: 'income', notes: '' })
    expect(writes[0]!.body).toMatchObject({
      snapshot_id: null,
      description: null,
      balance: 'me~wallet_snapshots|w1|balance|w1|1~45000',
    })
  })

  it('works the balance out again when another write came first', async () => {
    balances.read
      .mockResolvedValueOnce({ amount: 100_000, snapshotId: 'n4', revision: 4 })
      .mockResolvedValueOnce({ amount: 70_000, snapshotId: 'n5', revision: 5 })
    const { writes } = backend([], refuse(400, null, STALE))

    expect((await repository.record(draft)).balance).toBe(25_000)
    expect(writes[1]!.body).toMatchObject({
      snapshot_id: 'n5',
      balance: 'me~wallet_snapshots|w1|balance|w1|6~25000',
    })
  })

  it('gives up after three tries, and stores no balance', async () => {
    const stale = refuse(400, null, STALE)
    const { writes } = backend([], stale, stale, stale)
    await expect(repository.record(draft)).rejects.toMatchObject({ reason: 'busy' })
    expect(writes).toHaveLength(3)
    expect(balances.stored).not.toHaveBeenCalled()
  })

  it('knows that an earlier try got through', async () => {
    backend([], refuse(400, { transaction_id: ['The transaction id has already been taken.'] }))
    await expect(repository.record(draft)).rejects.toMatchObject({ reason: 'alreadySaved' })
  })

  it('sends nothing when the account changes while sealing', async () => {
    const { writes } = backend()
    keys.onSeal = () => (keys.session = { publicKeyBase64: 'OTHER' })
    await expect(repository.record(draft)).rejects.toThrow('The keys changed')
    expect(writes).toEqual([])
  })

  it('sends nothing when the balance does not open', async () => {
    const { writes } = backend()
    balances.read.mockRejectedValue(new Error('The balance is not open'))
    await expect(repository.record(draft)).rejects.toThrow('not open')
    expect(writes).toEqual([])
  })
})

describe('changing', () => {
  it('seals again for the next revision and moves the balance by the difference', async () => {
    const { writes } = backend()
    const saved = await repository.update(stored, {
      ...stored,
      amount: 60_000,
      notes: '',
      subCategory: null,
    })
    expect(writes[0]).toMatchObject({
      method: 'PUT',
      path: '/api/transaction/t1',
      body: {
        revision: 2,
        amount: field('t1', 'amount', '60000', 2),
        description: null,
        sub_category_id: null,
        balance: 'me~wallet_snapshots|w1|balance|w1|5~85000',
      },
    })
    expect(saved.transaction).toMatchObject({ amount: 60_000, revision: 2 })
  })

  it.each([
    ['changed', refuse(409, { revision: 3 })],
    ['deleted', refuse(400, null, 'Wallet transaction not found')],
  ])('says so when it was %s elsewhere', async (_, answer) => {
    backend([], answer)
    await expect(repository.update(stored, stored)).rejects.toMatchObject({ reason: 'changed' })
    expect(balances.stored).not.toHaveBeenCalled()
  })
})

describe('deleting', () => {
  it('gives the balance back', async () => {
    const { writes, reads } = backend([dto('t1', 'x', null)])
    expect(await repository.remove(stored)).toBe(145_000)
    expect(reads[0]).toContain('start_date=2026-12-23&end_date=2026-12-23&wallet_id=w1')
    expect(writes[0]).toMatchObject({
      method: 'DELETE',
      body: {
        wallet: 'w1',
        snapshot_id: 'n4',
        balance: 'me~wallet_snapshots|w1|balance|w1|5~145000',
      },
    })
  })

  it.each([
    ['changed', [dto('t1', 'x', null, { revision: 2 })]],
    ['deleted', []],
  ])(
    'deletes nothing when it was %s elsewhere: the amount is not the one known',
    async (_, now) => {
      const { writes } = backend(now)
      await expect(repository.remove(stored)).rejects.toMatchObject({ reason: 'changed' })
      expect(writes).toEqual([])
    },
  )

  it('refuses one that did not open', async () => {
    const { writes } = backend()
    await expect(repository.remove({ ...stored, amount: null })).rejects.toThrow('not open')
    expect(writes).toEqual([])
  })
})
