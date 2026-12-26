import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { FamilyKey } from '@uangku/core-crypto'
import { FamilyEnvelopes, UnverifiedWriterError } from '@/core/crypto/familyEnvelopes'
import { familyKeyring } from '@/core/crypto/familyKeyring'
import type { KeyPinStore } from '@/core/crypto/keyPins'
import { envelope, stubFetch, type FakeResponse } from '@/core/network/__tests__/fakeFetch'
import { useSessionStore } from '@/core/session/sessionStore'
import type { TransactionDraft, TransferDraft } from '../../domain/model/UserTransaction'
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
      // What is sealed to a family's key names it.
      return `${kid}~${context}~${text}${key === 'PUB' ? '' : `~${key}`}`
    },
    envelopeSigner: async (sealed: string) => sealed.split('~')[0],
    openEnvelope: async (_: unknown, sealed: string, context: object, signKey: string) => {
      await keys.onOpen?.(String(context))
      const [, for_, text] = sealed.split('~')
      if (for_ !== String(context) || signKey !== 'SIGN_PUB') throw new Error('SIGNATURE_INVALID')
      return text
    },
    openFamilyEnvelope: async (
      key: { publicKeyBase64: string },
      sealed: string,
      context: object,
      signKey: string,
    ) => {
      const [signer, for_, text, to] = sealed.split('~')
      if (to !== key.publicKeyBase64) throw new Error('DECRYPTION_FAILED')
      if (
        for_ !== String(context) ||
        signKey !== (signer === 'me' ? 'SIGN_PUB' : `SIGN_${signer}`)
      ) {
        throw Object.assign(new Error('Signature'), { code: 'SIGNATURE_INVALID' })
      }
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
    wallet: { id: 'w1', family_id: null, key_version: null },
    recorded_by: 'me',
    created_at: '2026-12-23T10:00:00+07:00',
    transfer: null,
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
const stored = {
  ...recorded,
  transfer: null,
  revision: 1,
  family: false,
  recordedBy: 'me',
  recordedAt: '2026-12-23T10:00:00+07:00',
  unverified: false,
}

const balances = {
  read: vi.fn<Balances['read']>(),
  stored: vi.fn<Balances['stored']>(),
}
let repository: TransactionRepositoryImpl

/** The family's key as the server has it, which `openKey` reads into the keyring. */
let version = 1
const openKey = vi.fn<(familyId: string) => Promise<void>>()
function holdKey(keyVersion: number) {
  const key = {
    familyId: 'f1',
    keyVersion,
    publicKeyBase64: `FAM${keyVersion}`,
    isDestroyed: false,
    destroy: () => void (key.isDestroyed = true),
  }
  familyKeyring.set(key as unknown as FamilyKey)
}
/** Whose signing keys were compared on this device. */
const verified = new Set<string>()
const pins = {
  signKeysOf: (_: string, id: string) => (verified.has(id) ? [`SIGN_${id}`] : []),
} as unknown as KeyPinStore

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().setAccessToken('token')
  keys.session = { publicKeyBase64: 'PUB', signPublicKeyBase64: 'SIGN_PUB' }
  keys.onSeal = undefined
  keys.onOpen = undefined
  balances.read
    .mockReset()
    .mockResolvedValue({ amount: 100_000, familyId: null, snapshotId: 'n4', revision: 4 })
  balances.stored.mockReset()
  version = 1
  familyKeyring.clear()
  openKey.mockReset().mockImplementation(async () => holdKey(version))
  verified.clear()
  repository = new TransactionRepositoryImpl(balances, new FamilyEnvelopes(openKey, pins))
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
  it('opens a long list part by part, in its order, and tells how far it has come', async () => {
    const ids = Array.from({ length: 80 }, (_, index) => `t${index}`)
    backend(ids.map((id, index) => dto(id, field(id, 'amount', String(index + 1)), null)))
    const onOpened = vi.fn<(opened: number, total: number) => void>()
    const found = await repository.getTransactions('2026-01-01', '2026-12-31', onOpened)
    expect(found.map(({ id, amount }) => [id, amount])).toEqual(
      ids.map((id, index) => [id, index + 1]),
    )
    expect(onOpened.mock.calls).toEqual(Array.from({ length: 81 }, (_, index) => [index, 80]))
  })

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
    expect(saved).toEqual({
      transaction: { ...stored, recordedAt: expect.any(String) },
      balance: 55_000,
    })
    expect(balances.stored).toHaveBeenCalledWith('w1', 5)
  })

  it('adds income, and starts the snapshots of a wallet without one', async () => {
    balances.read.mockResolvedValue({ amount: 0, familyId: null, snapshotId: null, revision: 0 })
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
      .mockResolvedValueOnce({ amount: 100_000, familyId: null, snapshotId: 'n4', revision: 4 })
      .mockResolvedValueOnce({ amount: 70_000, familyId: null, snapshotId: 'n5', revision: 5 })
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

describe('a subcategory', () => {
  it('is left out of a change that keeps it: it may be another member’s own', async () => {
    const { writes } = backend()
    await repository.update(stored, { ...stored, amount: 1 })
    expect(writes[0]!.body).not.toHaveProperty('sub_category_id')
  })

  it('goes with its category, also one that is not shown here', async () => {
    const { writes } = backend()
    const hidden = { ...stored, subCategory: null }
    await repository.update(hidden, { ...hidden, categoryId: 'other' })
    expect(writes[0]!.body).toMatchObject({ category: 'other', sub_category_id: null })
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

describe('a family wallet', () => {
  const sealed = (id: string, name: string, text: string, revision = 1, signer = 'me', key = 1) =>
    `${field(id, name, text, revision, signer)}~FAM${key}`
  const shared = (id: string, amount: string, note: string | null, fields: object = {}) =>
    dto(id, amount, note, { wallet: { id: 'w1', family_id: 'f1', key_version: 1 }, ...fields })
  const DAYS = ['2026-01-01', '2026-12-31'] as const

  beforeEach(() => {
    balances.read.mockResolvedValue({
      amount: 100_000,
      familyId: 'f1',
      snapshotId: 'n4',
      revision: 4,
    })
  })

  it('lists what every member recorded there, opened with the family key', async () => {
    verified.add('utami')
    const { reads } = backend([
      shared('t1', sealed('t1', 'amount', '5000'), sealed('t1', 'note', 'Tea')),
      shared('t2', sealed('t2', 'amount', '7000', 1, 'utami'), null, { recorded_by: 'utami' }),
      // Not this family's, whatever the server says.
      dto('t3', field('t3', 'amount', '1'), null),
    ])

    const found = await repository.getFamilyTransactions('f1', ...DAYS)

    expect(reads).toEqual([
      '/api/transaction?start_date=2026-01-01&end_date=2026-12-31&family_id=f1&per_page=100&page=1',
    ])
    expect(found).toMatchObject([
      { id: 't1', amount: 5000, notes: 'Tea', family: true, recordedBy: 'me' },
      { id: 't2', amount: 7000, family: true, recordedBy: 'utami', unverified: false },
    ])
  })

  it('is left out of the personal list', async () => {
    backend([shared('t1', sealed('t1', 'amount', '5000'), null)])
    expect(await repository.getTransactions(...DAYS)).toEqual([])
  })

  it('does not open what someone who is not verified here wrote, and says so', async () => {
    backend([shared('t1', sealed('t1', 'amount', '5000', 1, 'utami'), null)])
    const [found] = await repository.getFamilyTransactions('f1', ...DAYS)
    expect(found).toMatchObject({ amount: null, notes: null, unverified: true })
  })

  it('opens the key again when the list is sealed to a newer one', async () => {
    holdKey(1)
    version = 2
    const wallet = { id: 'w1', family_id: 'f1', key_version: 2 }
    backend([shared('t1', sealed('t1', 'amount', '5', 2, 'me', 2), null, { wallet, revision: 2 })])
    const [found] = await repository.getFamilyTransactions('f1', ...DAYS)
    expect(openKey).toHaveBeenCalledOnce()
    expect(found!.amount).toBe(5)
  })

  it('reads the list again when a rotation came between it and the key', async () => {
    version = 2
    const items = [shared('t1', sealed('t1', 'amount', '5'), null)]
    const { reads } = backend(items)
    openKey.mockImplementation(async () => {
      holdKey(2)
      const wallet = { id: 'w1', family_id: 'f1', key_version: 2 }
      items[0] = shared('t1', sealed('t1', 'amount', '5', 2, 'me', 2), null, {
        wallet,
        revision: 2,
      })
    })
    const [found] = await repository.getFamilyTransactions('f1', ...DAYS)
    expect(reads).toHaveLength(2)
    expect(found).toMatchObject({ amount: 5, revision: 2 })
  })

  it('fails rather than showing a list that no key fits', async () => {
    version = 2
    backend([shared('t1', sealed('t1', 'amount', '5'), null)])
    await expect(repository.getFamilyTransactions('f1', ...DAYS)).rejects.toThrow('key changed')
  })

  it('seals a new one and its balance to the family key, and names its version', async () => {
    const { writes } = backend()
    const saved = await repository.record(draft)
    expect(writes[0]!.body).toMatchObject({
      family_id: 'f1',
      key_version: 1,
      amount: sealed('t1', 'amount', '45000'),
      description: sealed('t1', 'note', 'Warteg'),
      balance: 'me~wallet_snapshots|w1|balance|w1|5~55000~FAM1',
    })
    expect(saved.transaction).toMatchObject({ family: true, recordedBy: 'me' })
  })

  it('seals everything again when the family rotated its key meanwhile', async () => {
    holdKey(1)
    version = 2
    const { writes } = backend([], refuse(409, { key_version: 2 }))
    balances.read.mockResolvedValueOnce({
      amount: 100_000,
      familyId: 'f1',
      snapshotId: 'n4',
      revision: 4,
    })
    balances.read.mockResolvedValueOnce({
      amount: 100_000,
      familyId: 'f1',
      snapshotId: 'n5',
      revision: 5,
    })
    expect((await repository.record(draft)).balance).toBe(55_000)
    expect(writes).toHaveLength(2)
    expect(writes[1]!.body).toMatchObject({
      key_version: 2,
      snapshot_id: 'n5',
      amount: sealed('t1', 'amount', '45000', 1, 'me', 2),
      balance: 'me~wallet_snapshots|w1|balance|w1|6~55000~FAM2',
    })
  })

  it('tells a rotation from a change made elsewhere', async () => {
    const theirs = { ...stored, family: true }
    const { writes } = backend([], refuse(409, { key_version: 1 }), refuse(409, { revision: 3 }))
    await expect(repository.update(theirs, theirs)).rejects.toMatchObject({ reason: 'changed' })
    expect(writes).toHaveLength(2)
    expect(writes[1]!.body).toMatchObject({ key_version: 1, revision: 2 })
  })

  it('checks another member’s transaction in the family’s list before it is deleted', async () => {
    const { writes, reads } = backend([shared('t1', 'x', null, { recorded_by: 'utami' })])
    await repository.remove({ ...stored, family: true, recordedBy: 'utami' })
    expect(reads[0]).toContain('wallet_id=w1&family_id=f1')
    expect(writes[0]!.body).toMatchObject({ key_version: 1 })
  })

  it('builds on no balance that someone who is not verified here wrote', async () => {
    const { writes } = backend()
    balances.read.mockRejectedValue(new UnverifiedWriterError())
    await expect(repository.record(draft)).rejects.toMatchObject({ reason: 'unverified' })
    expect(writes).toEqual([])
  })
})

describe('a transfer', () => {
  /** `field` for any wallet, sealed to the family's key when there is one. */
  const inWallet = (
    id: string,
    name: string,
    text: string,
    wallet: string,
    revision = 1,
    key = '',
  ) => `me~transactions|${id}|${name}|${wallet}|${revision}~${text}${key && `~${key}`}`
  const balanceOf = (wallet: string, revision: number, amount: number, key = '') =>
    `me~wallet_snapshots|${wallet}|balance|${wallet}|${revision}~${amount}${key && `~${key}`}`
  const REJECTED = 'No'

  const transferDraft: TransferDraft = {
    id: 'x1',
    out: { transactionId: 'to', walletId: 'w1' },
    in: { transactionId: 'ti', walletId: 'w2' },
    amount: 30_000,
    notes: 'Savings',
    date: '2026-12-23',
  }
  /** The two wallets as the backend has them; a test changes one. */
  let wallets: Record<string, Awaited<ReturnType<Balances['read']>>>

  beforeEach(() => {
    wallets = {
      w1: { amount: 100_000, familyId: null, snapshotId: 'n4', revision: 4 },
      w2: { amount: 5_000, familyId: null, snapshotId: null, revision: 0 },
    }
    balances.read.mockImplementation(async (id) => wallets[id]!)
  })
  /** One already stored, with revisions that a rotation drove apart. */
  async function recordedTransfer() {
    backend()
    const saved = await repository.recordTransfer(transferDraft)
    balances.stored.mockClear()
    return { out: saved.out.transaction, in: { ...saved.in.transaction, revision: 3 } }
  }

  it('opens both sides, whose direction is the link’s', async () => {
    const link = (direction: string, id: string, wallet: string) => ({
      transaction_type: { id: 'type-t', name: 'Transfer' },
      transfer: {
        id: 'x1',
        direction,
        counterpart: { transaction_id: id, wallet_id: wallet },
      },
    })
    backend([
      dto('to', field('to', 'amount', '30000'), null, link('out', 'ti', 'w2')),
      dto('ti', inWallet('ti', 'amount', '30000', 'w2'), null, {
        ...link('in', 'to', 'w1'),
        wallet: { id: 'w2', family_id: null, key_version: null },
      }),
      dto('alone', field('alone', 'amount', '1'), null, {
        ...link('in', '', ''),
        transfer: { id: 'x2', direction: 'in', counterpart: null },
      }),
    ])
    expect(await repository.getTransactions('2026-01-01', '2026-12-31')).toMatchObject([
      {
        type: null,
        amount: 30_000,
        notes: '',
        transfer: {
          id: 'x1',
          direction: 'out',
          counterpart: { transactionId: 'ti', walletId: 'w2' },
        },
      },
      { type: null, amount: 30_000, transfer: { direction: 'in' } },
      { amount: 1, transfer: { id: 'x2', counterpart: null } },
    ])
  })

  it('seals the same amount for each wallet, and the balance it leaves each with', async () => {
    const { writes } = backend()

    const saved = await repository.recordTransfer(transferDraft)

    expect(writes).toEqual([
      {
        method: 'POST',
        path: '/api/transaction/transfer',
        body: {
          transfer_id: 'x1',
          transaction_date: '2026-12-23',
          out: {
            transaction_id: 'to',
            wallet: 'w1',
            amount: inWallet('to', 'amount', '30000', 'w1'),
            description: inWallet('to', 'note', 'Savings', 'w1'),
            snapshot_id: 'n4',
            balance: balanceOf('w1', 5, 70_000),
          },
          in: {
            transaction_id: 'ti',
            wallet: 'w2',
            amount: inWallet('ti', 'amount', '30000', 'w2'),
            description: inWallet('ti', 'note', 'Savings', 'w2'),
            snapshot_id: null,
            balance: balanceOf('w2', 1, 35_000),
          },
        },
      },
    ])
    expect(saved).toMatchObject({
      out: {
        balance: 70_000,
        transaction: {
          id: 'to',
          type: null,
          transfer: { direction: 'out', counterpart: { transactionId: 'ti', walletId: 'w2' } },
        },
      },
      in: {
        balance: 35_000,
        transaction: {
          id: 'ti',
          transfer: { direction: 'in', counterpart: { transactionId: 'to', walletId: 'w1' } },
        },
      },
    })
    expect(balances.stored.mock.calls).toEqual([
      ['w1', 5],
      ['w2', 1],
    ])
  })

  it('seals only the family’s side to the family key, and names its version once', async () => {
    wallets.w2 = { amount: 5_000, familyId: 'f1', snapshotId: 'f9', revision: 9 }
    const { writes } = backend()
    const saved = await repository.recordTransfer(transferDraft)
    expect(writes[0]!.body).toMatchObject({
      key_version: 1,
      out: {
        amount: inWallet('to', 'amount', '30000', 'w1'),
        balance: balanceOf('w1', 5, 70_000),
      },
      in: {
        amount: inWallet('ti', 'amount', '30000', 'w2', 1, 'FAM1'),
        balance: balanceOf('w2', 10, 35_000, 'FAM1'),
      },
    })
    expect(writes[0]!.body.in).not.toHaveProperty('key_version')
    expect([saved.out, saved.in].map(({ transaction }) => transaction.family)).toEqual([
      false,
      true,
    ])
  })

  it('works out both balances again when a write to one wallet came first', async () => {
    const { writes } = backend([], refuse(400, null, STALE))
    balances.read.mockImplementationOnce(async () => wallets.w1!)
    balances.read.mockImplementationOnce(async () => {
      const before = wallets.w2!
      wallets.w2 = { amount: 6_000, familyId: null, snapshotId: 'm1', revision: 1 }
      return before
    })
    const saved = await repository.recordTransfer(transferDraft)
    expect(writes).toHaveLength(2)
    expect(writes[1]!.body).toMatchObject({
      out: { balance: balanceOf('w1', 5, 70_000) },
      in: { snapshot_id: 'm1', balance: balanceOf('w2', 2, 36_000) },
    })
    expect([saved.out.balance, saved.in.balance]).toEqual([70_000, 36_000])
  })

  it('seals the family’s side again when its key was rotated meanwhile', async () => {
    holdKey(1)
    version = 2
    wallets.w2 = { amount: 5_000, familyId: 'f1', snapshotId: 'f9', revision: 9 }
    const { writes } = backend([], refuse(409, { key_version: 2 }))
    await repository.recordTransfer(transferDraft)
    expect(writes[1]!.body).toMatchObject({
      key_version: 2,
      in: { amount: inWallet('ti', 'amount', '30000', 'w2', 1, 'FAM2') },
    })
  })

  it.each(['transfer_id', 'out.transaction_id', 'in.transaction_id'])(
    'knows by a taken %s that an earlier try got through',
    async (name) => {
      backend([], refuse(400, { [name]: ['Taken'] }))
      await expect(repository.recordTransfer(transferDraft)).rejects.toMatchObject({
        reason: 'alreadySaved',
      })
      expect(balances.stored).not.toHaveBeenCalled()
    },
  )

  it('passes on any other refusal', async () => {
    backend([], refuse(400, { 'in.wallet': ['Same'] }, REJECTED))
    await expect(repository.recordTransfer(transferDraft)).rejects.toThrow(REJECTED)
  })

  it('sends nothing when the account changes while sealing', async () => {
    const { writes } = backend()
    keys.onSeal = () => (keys.session = { publicKeyBase64: 'OTHER' })
    await expect(repository.recordTransfer(transferDraft)).rejects.toThrow('The keys changed')
    expect(writes).toEqual([])
  })

  it('changes each side from its own amount, for its own next revision', async () => {
    const original = await recordedTransfer()
    const { writes } = backend()
    // Another client sealed two amounts that differ: each wallet still ends up right.
    const saved = await repository.updateTransfer(
      { ...original, in: { ...original.in, amount: 20_000 } },
      { amount: 50_000, notes: '', date: '2026-12-24' },
    )
    expect(writes).toMatchObject([
      {
        method: 'PUT',
        path: '/api/transaction/transfer/x1',
        body: {
          transaction_date: '2026-12-24',
          out: {
            wallet: 'w1',
            revision: 2,
            amount: inWallet('to', 'amount', '50000', 'w1', 2),
            description: null,
            balance: balanceOf('w1', 5, 80_000),
          },
          in: {
            wallet: 'w2',
            revision: 4,
            amount: inWallet('ti', 'amount', '50000', 'w2', 4),
            balance: balanceOf('w2', 1, 35_000),
          },
        },
      },
    ])
    expect(saved.out.transaction).toMatchObject({ amount: 50_000, notes: '', revision: 2 })
    expect(saved.in.transaction).toMatchObject({ amount: 50_000, date: '2026-12-24', revision: 4 })
  })

  it('deletes both sides by their stored revisions, and gives both balances back', async () => {
    const original = await recordedTransfer()
    const { writes, reads } = backend()
    expect(await repository.removeTransfer(original)).toEqual({ out: 130_000, in: -25_000 })
    expect(reads).toEqual([])
    expect(writes).toEqual([
      {
        method: 'DELETE',
        path: '/api/transaction/transfer/x1',
        body: {
          out: {
            wallet: 'w1',
            revision: 1,
            snapshot_id: 'n4',
            balance: balanceOf('w1', 5, 130_000),
          },
          in: {
            wallet: 'w2',
            revision: 3,
            snapshot_id: null,
            balance: balanceOf('w2', 1, -25_000),
          },
        },
      },
    ])
  })

  it.each([
    ['changed', refuse(409, { revisions: { out: 2, in: 3 } })],
    ['deleted', refuse(400, null, 'Transfer not found')],
  ])('says so when it was %s elsewhere', async (_, answer) => {
    const original = await recordedTransfer()
    backend([], answer, answer)
    const changed = { reason: 'changed' }
    await expect(repository.updateTransfer(original, original.out as never)).rejects.toMatchObject(
      changed,
    )
    await expect(repository.removeTransfer(original)).rejects.toMatchObject(changed)
    expect(balances.stored).not.toHaveBeenCalled()
  })

  it('is refused as an ordinary transaction, and while a side is not open', async () => {
    const original = await recordedTransfer()
    const { writes } = backend()
    await expect(repository.remove(original.out)).rejects.toThrow('not open')
    await expect(repository.update(original.out, stored)).rejects.toThrow('not open')
    const closed = { ...original, in: { ...original.in, amount: null } }
    await expect(repository.removeTransfer(closed)).rejects.toThrow('not open')
    expect(writes).toEqual([])
  })
})
