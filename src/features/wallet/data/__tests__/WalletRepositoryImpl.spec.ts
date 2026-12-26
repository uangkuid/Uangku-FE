import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { envelope, stubFetch } from '@/core/network/__tests__/fakeFetch'
import { useSessionStore } from '@/core/session/sessionStore'
import { WalletRepositoryImpl } from '../WalletRepositoryImpl'

const ME = 'user-1'

const keys = vi.hoisted(() => ({
  unlocked: true,
  userId: 'user-1',
  session: { isDestroyed: false, publicKeyBase64: 'PUB', signPublicKeyBase64: 'SIGN_PUB' },
  /** Runs while a name is being sealed: the account can change in that time. */
  onSeal: undefined as (() => void) | undefined,
  /** Awaited while an envelope is being opened: a rename can commit in that time. */
  onOpen: undefined as (() => Promise<void>) | undefined,
}))

vi.mock('@/core/crypto/keyring', () => ({
  keyring: {
    get session() {
      return keys.unlocked ? keys.session : null
    },
    get userId() {
      return keys.unlocked ? keys.userId : null
    },
    get isUnlocked() {
      return keys.unlocked
    },
  },
}))

vi.mock('@uangku/core-crypto', () => ({
  EnvelopeContextInput: class {
    constructor(
      readonly table: string,
      readonly recordId: string,
      readonly field: string,
      readonly scope: string,
      readonly revision: number,
    ) {}
  },
}))

interface Context {
  table: string
  recordId: string
  field: string
  scope: string
  revision: number
}
const canonical = (c: Context) => [c.table, c.recordId, c.field, c.scope, c.revision].join('|')

/**
 * A fake envelope v3: `v3~<kid>~<recipient>~<context>~<plaintext>`. It opens only for the exact
 * context it was sealed for, and only with the signing key `SIGN_PUB`, like the real one.
 */
function sealed(kid: string, context: Context, plaintext: string, recipient = 'PUB') {
  return ['v3', kid, recipient, canonical(context), plaintext].join('~')
}
const walletCtx = (id: string, field: string, revision = 1) => ({
  table: 'wallets',
  recordId: id,
  field,
  scope: id,
  revision,
})
const snapshotCtx = (id: string, revision: number) => ({
  table: 'wallet_snapshots',
  recordId: id,
  field: 'balance',
  scope: id,
  revision,
})

vi.mock('@/core/crypto/uangkuCrypto', () => ({
  uangkuCrypto: () => ({
    sealEnvelope: async (
      _session: unknown,
      kid: string,
      recipient: string,
      context: Context,
      plaintext: string,
    ) => {
      keys.onSeal?.()
      return sealed(kid, context, plaintext, recipient)
    },
    envelopeSigner: async (json: string) => {
      const parts = json.split('~')
      if (parts[0] !== 'v3') throw new Error('INVALID_CIPHERTEXT_FORMAT')
      return parts[1]!
    },
    openEnvelope: async (_session: unknown, json: string, context: Context, signKey: string) => {
      await keys.onOpen?.()
      const [v, , , ctx, plaintext] = json.split('~')
      if (v !== 'v3' || signKey !== 'SIGN_PUB' || ctx !== canonical(context)) {
        throw new Error('SIGNATURE_INVALID')
      }
      return plaintext!
    },
  }),
}))

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().setAccessToken('token')
  keys.unlocked = true
  keys.userId = ME
  keys.onSeal = undefined
  keys.onOpen = undefined
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/** For the personal wallets no family key is ever asked for. */
const newRepository = () => new WalletRepositoryImpl(async () => {})

/** A wallet as `GET /wallet` lists it, sealed by the user for its revision. */
function dto(
  id: string,
  name: string,
  amount: string,
  extra: { revision?: number; status?: string } = {},
) {
  const revision = extra.revision ?? 1
  return {
    id,
    name: sealed(ME, walletCtx(id, 'name', revision), name),
    amount: sealed(ME, walletCtx(id, 'amount', revision), amount),
    revision,
    type: 'personal',
    status: 'active',
    created_at: '2026-11-29T23:30:36+07:00',
    updated_at: '2026-11-29T23:30:36+07:00',
    ...extra,
  }
}

function list(data: unknown[], totalData = data.length) {
  return {
    body: { ...envelope(data), meta: { current_page: 1, total_data: totalData, total_page: 1 } },
  }
}

function snapshot(walletId: string, balance: string, revision = 1) {
  return {
    id: 'snap',
    wallet: walletId,
    wallet_transaction: 't',
    balance: sealed(ME, snapshotCtx(walletId, revision), balance),
    revision,
  }
}

describe('WalletRepositoryImpl', () => {
  it('takes the balance from the last snapshot, and the starting one when there is none', async () => {
    const fetchMock = stubFetch((path) => {
      if (path.startsWith('/api/wallet?')) {
        return list([
          dto('w1', 'Cash', '0'),
          dto('w2', 'Bank Jago', '500000', { status: 'inactive' }),
        ])
      }
      return { body: envelope(path.includes('/w1/') ? snapshot('w1', '1250000', 3) : null) }
    })

    const wallets = await newRepository().getWallets()

    expect(wallets).toEqual([
      {
        id: 'w1',
        name: 'Cash',
        balance: 1_250_000,
        startingBalance: 0,
        family: false,
        sleeping: false,
        canRequestDelete: false,
        deleteRequested: false,
        canManage: true,
        unverified: false,
        createdAt: '2026-11-29T23:30:36+07:00',
      },
      {
        id: 'w2',
        name: 'Bank Jago',
        balance: 500_000,
        startingBalance: 500_000,
        family: false,
        sleeping: true,
        canRequestDelete: false,
        deleteRequested: false,
        canManage: true,
        unverified: false,
        createdAt: '2026-11-29T23:30:36+07:00',
      },
    ])
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/wallet?page=1',
      '/api/wallet/w1/snapshot',
      '/api/wallet/w2/snapshot',
    ])
  })

  it('reads every page of the personal wallets', async () => {
    const first = Array.from({ length: 10 }, (_, index) => dto(`w${index}`, 'Wallet', '0'))
    const fetchMock = stubFetch((path) => {
      if (path === '/api/wallet?page=1') return list(first, 11)
      if (path === '/api/wallet?page=2') return list([dto('w10', 'Last', '0')], 11)
      return { body: envelope(null) }
    })

    expect(await newRepository().getWallets()).toHaveLength(11)
    expect(fetchMock.mock.calls.map(([url]) => url)).toContain('/api/wallet?page=2')
  })

  it('leaves out what does not open, and a balance that is not whole rupiah', async () => {
    stubFetch((path) =>
      path.startsWith('/api/wallet?')
        ? list([{ ...dto('w1', 'Cash', '0'), name: 'garbage' }, dto('w2', 'Dana', '12.5')])
        : { body: envelope(null) },
    )

    const wallets = await newRepository().getWallets()

    expect(wallets.map(({ name, balance }) => ({ name, balance }))).toEqual([
      { name: null, balance: 0 },
      { name: 'Dana', balance: null },
    ])
  })

  it('does not open what was signed by someone else or sealed for another place', async () => {
    const other = dto('w2', 'Moved', '0')
    stubFetch((path) =>
      path.startsWith('/api/wallet?')
        ? list([
            // Signed by another user: a server could make that with only the public key.
            {
              ...dto('w1', 'Cash', '0'),
              name: sealed('someone-else', walletCtx('w1', 'name'), 'Forged'),
            },
            // w3 carries w2's envelopes: valid signatures, wrong record.
            { ...dto('w3', 'Mine', '0'), name: other.name, amount: other.amount },
            // A revision the envelopes were not sealed for.
            { ...dto('w4', 'Old', '0'), revision: 2 },
          ])
        : { body: envelope(null) },
    )

    const wallets = await newRepository().getWallets()

    expect(wallets.map(({ name, balance }) => ({ name, balance }))).toEqual([
      { name: null, balance: 0 },
      { name: null, balance: null },
      { name: null, balance: null },
    ])
  })

  it('refuses a wallet or snapshot older than one already seen (rollback)', async () => {
    let revision = 2
    let snapshotRevision = 5
    stubFetch((path) =>
      path.startsWith('/api/wallet?')
        ? list([dto('w1', `Name ${revision}`, '0', { revision })])
        : { body: envelope(snapshot('w1', `${snapshotRevision}00`, snapshotRevision)) },
    )
    const repository = newRepository()
    expect((await repository.getWallets())[0]).toMatchObject({ name: 'Name 2', balance: 500 })

    revision = 1
    snapshotRevision = 4
    expect((await repository.getWallets())[0]).toMatchObject({ name: null, balance: null })
  })

  it('shows no balance when a snapshot seen before is held back', async () => {
    let withSnapshot = true
    stubFetch((path) =>
      path.startsWith('/api/wallet?')
        ? list([dto('w1', 'Cash', '0')])
        : { body: envelope(withSnapshot ? snapshot('w1', '500', 5) : null) },
    )
    const repository = newRepository()
    expect((await repository.getWallets())[0]).toMatchObject({ name: 'Cash', balance: 500 })

    withSnapshot = false
    expect((await repository.getWallets())[0]).toMatchObject({ name: 'Cash', balance: null })
  })

  it('neither keeps nor shows a read that a rename overtook while it was opening', async () => {
    const puts: number[] = []
    stubFetch((path, init) => {
      if (path.startsWith('/api/wallet?')) return list([dto('w1', 'Cash', '0')])
      if (path.endsWith('/snapshot')) return { body: envelope(null) }
      const { revision } = JSON.parse(String(init?.body))
      puts.push(revision)
      return { body: envelope({ id: 'w1', revision }) }
    })
    const repository = newRepository()
    await repository.getWallets()

    // The next read stops while opening revision 1, and the rename commits revision 2 meanwhile.
    let resume: () => void = () => {}
    const paused = new Promise<void>((resolve) => {
      resume = resolve
    })
    let opening: () => void = () => {}
    const started = new Promise<void>((resolve) => {
      opening = resolve
    })
    keys.onOpen = () => {
      opening()
      return paused
    }
    const read = repository.getWallets()
    await started
    keys.onOpen = undefined
    await repository.renameWallet('w1', 'Renamed')
    resume()

    expect((await read)[0]).toMatchObject({ name: null, balance: null })
    // The rename's revision is still what the next one builds on.
    await repository.renameWallet('w1', 'Again')
    expect(puts).toEqual([2, 3])
  })

  it('fails when a snapshot cannot be read', async () => {
    stubFetch((path) =>
      path.startsWith('/api/wallet?')
        ? list([dto('w1', 'Cash', '0')])
        : { status: 500, body: envelope(null, 500, 'Failed to get wallet snapshot') },
    )

    await expect(newRepository().getWallets()).rejects.toMatchObject({ status: 500 })
  })

  it('fails only once every snapshot request has settled', async () => {
    let answerSlow!: () => void
    const slowAnswered = new Promise<void>((resolve) => (answerSlow = resolve))
    let settled = false
    stubFetch((path) => {
      if (path.startsWith('/api/wallet?')) {
        return list([dto('w1', 'Cash', '0'), dto('w2', 'Dana', '0')])
      }
      if (path.includes('/w1/')) return { status: 500, body: envelope(null, 500, 'Failed') }
      return { body: envelope(null) }
    })
    const realFetch = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo, init?: RequestInit) => {
      if (String(input).includes('/w2/')) {
        await slowAnswered
        settled = true
      }
      return realFetch(input, init)
    })

    const reading = newRepository().getWallets()
    let failed = false
    reading.catch(() => (failed = true))
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(failed).toBe(false)

    answerSlow()
    await expect(reading).rejects.toMatchObject({ status: 500 })
    expect(settled).toBe(true)
  })

  it('asks for no snapshot once the keys have changed', async () => {
    const fetchMock = stubFetch(() => {
      keys.unlocked = false // signed out while the list was on its way
      return list([dto('w1', 'Cash', '0')])
    })

    await expect(newRepository().getWallets()).rejects.toThrow('The keys changed')
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/wallet?page=1'])
  })

  // Contract change (envelope v3): the id is made on the device, since it is part of the context
  // the envelopes are sealed and signed for.
  it('makes the id, then seals and signs a new wallet for revision 1', async () => {
    const fetchMock = stubFetch((_path, init) => {
      const body = JSON.parse(String(init?.body))
      return { body: envelope({ id: body.id, name: body.name, amount: body.amount, revision: 1 }) }
    })

    const wallet = await newRepository().createWallet('Holiday')

    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/api/wallet')
    expect(init?.method).toBe('POST')
    const body = JSON.parse(String(init?.body))
    expect(body.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(body).toEqual({
      id: body.id,
      name: sealed(ME, walletCtx(body.id, 'name'), 'Holiday'),
      amount: sealed(ME, walletCtx(body.id, 'amount'), '0'),
    })
    expect(wallet).toMatchObject({ id: body.id, name: 'Holiday', balance: 0, family: false })
  })

  // Contract change (envelope v3): a rename sends the next revision, and seals the starting amount
  // again for it, since both envelopes are bound to the wallet's revision.
  it('renames for the next revision, sealing the amount again, and sleeps by status', async () => {
    const fetchMock = stubFetch((path, init) => {
      if (path.startsWith('/api/wallet?')) return list([dto('w1', 'Cash', '250', { revision: 2 })])
      if (path.endsWith('/snapshot')) return { body: envelope(null) }
      return { body: envelope(init?.method === 'PUT' ? { id: 'w1', revision: 3 } : null) }
    })
    const repository = newRepository()
    await repository.getWallets()

    await repository.renameWallet('w1', 'Savings')
    await repository.renameWallet('w1', 'Savings 2')
    await repository.setWalletSleeping('w1', true)
    await repository.setWalletSleeping('w1', false)

    const calls = fetchMock.mock.calls
      .filter(([, init]) => init?.method === 'PUT' || init?.method === 'POST')
      .map(([url, init]) => [url, init?.method, JSON.parse(String(init?.body))])
    expect(calls).toEqual([
      [
        '/api/wallet/w1',
        'PUT',
        {
          name: sealed(ME, walletCtx('w1', 'name', 3), 'Savings'),
          amount: sealed(ME, walletCtx('w1', 'amount', 3), '250'),
          revision: 3,
        },
      ],
      [
        '/api/wallet/w1',
        'PUT',
        {
          name: sealed(ME, walletCtx('w1', 'name', 4), 'Savings 2'),
          amount: sealed(ME, walletCtx('w1', 'amount', 4), '250'),
          revision: 4,
        },
      ],
      ['/api/wallet/w1/status', 'POST', { status: 'inactive' }],
      ['/api/wallet/w1/status', 'POST', { status: 'active' }],
    ])
  })

  it('reads the wallet again and retries once when another device renamed it first (409)', async () => {
    let stored = 1
    const puts: number[] = []
    stubFetch((path, init) => {
      if (path.startsWith('/api/wallet?'))
        return list([dto('w1', 'Cash', '0', { revision: stored })])
      if (path.endsWith('/snapshot')) return { body: envelope(null) }
      const { revision } = JSON.parse(String(init?.body))
      puts.push(revision)
      if (revision !== stored + 1) {
        return { status: 409, body: envelope({ revision: stored }, 409, 'Revision conflict') }
      }
      stored = revision
      return { body: envelope({ id: 'w1', revision }) }
    })
    const repository = newRepository()
    await repository.getWallets()
    stored = 4 // renamed elsewhere since

    await repository.renameWallet('w1', 'Savings')

    expect(puts).toEqual([2, 5])
    expect(stored).toBe(5)
  })

  it('does not rename a wallet whose starting amount did not open', async () => {
    const fetchMock = stubFetch((path) =>
      path.startsWith('/api/wallet?')
        ? list([{ ...dto('w1', 'Cash', '0'), amount: 'garbage' }])
        : { body: envelope(null) },
    )
    const repository = newRepository()
    await repository.getWallets()
    fetchMock.mockClear()

    await expect(repository.renameWallet('w1', 'Savings')).rejects.toThrow('not open')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends nothing when the account changes while a name is being sealed', async () => {
    const fetchMock = stubFetch((path) =>
      path.startsWith('/api/wallet?') ? list([dto('w1', 'Cash', '0')]) : { body: envelope(null) },
    )
    const repository = newRepository()
    await repository.getWallets()
    fetchMock.mockClear()
    keys.onSeal = () => (keys.unlocked = false)

    await expect(repository.createWallet('Holiday')).rejects.toThrow('The keys changed')
    keys.unlocked = true
    await expect(repository.renameWallet('w1', 'Savings')).rejects.toThrow('The keys changed')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reads one balance with the snapshot the next one builds on', async () => {
    stubFetch(() => ({ body: envelope(snapshot('w1', '1250000', 3)) }))
    expect(await newRepository().readBalance('w1')).toEqual({
      amount: 1_250_000,
      familyId: null,
      snapshotId: 'snap',
      revision: 3,
    })
  })

  it('reads the starting balance of a wallet without a snapshot', async () => {
    stubFetch((path) =>
      path.startsWith('/api/wallet?') ? list([dto('w1', 'Cash', '500')]) : { body: envelope(null) },
    )
    expect(await newRepository().readBalance('w1')).toEqual({
      amount: 500,
      familyId: null,
      snapshotId: null,
      revision: 0,
    })
  })

  it('reads no balance from a snapshot older than the one a transaction stored', async () => {
    const repository = newRepository()
    let answer: unknown = snapshot('w1', '100', 3)
    stubFetch(() => ({ body: envelope(answer) }))
    await repository.readBalance('w1')
    repository.balanceStored('w1', 4)

    await expect(repository.readBalance('w1')).rejects.toThrow('not open')
    answer = null
    await expect(repository.readBalance('w1')).rejects.toThrow('not open')
    answer = snapshot('w1', '80', 4)
    expect((await repository.readBalance('w1')).amount).toBe(80)
  })

  it('reads the balance again when a transaction stored one meanwhile', async () => {
    const repository = newRepository()
    let reads = 0
    stubFetch(() => {
      if (++reads > 1) return { body: envelope(snapshot('w1', '80', 4)) }
      repository.balanceStored('w1', 4)
      return { body: envelope(snapshot('w1', '100', 3)) }
    })
    expect(await repository.readBalance('w1')).toMatchObject({ amount: 80, revision: 4 })
  })

  it('makes no request while the keys are locked', async () => {
    keys.unlocked = false
    const fetchMock = stubFetch(() => ({ body: envelope(null) }))

    await expect(newRepository().createWallet('x')).rejects.toThrow('locked')
    await expect(newRepository().renameWallet('w1', 'x')).rejects.toThrow('locked')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('asks nothing while the keys are locked', async () => {
    keys.unlocked = false
    const fetchMock = stubFetch(() => list([]))

    await expect(newRepository().getWallets()).rejects.toThrow('The keys are locked')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('forgets what it knew about one account when another signs in', async () => {
    stubFetch((path) =>
      path.startsWith('/api/wallet?')
        ? list([dto('w1', 'Cash', '0', { revision: 3 })])
        : { body: envelope(null) },
    )
    const repository = newRepository()
    await repository.getWallets()

    keys.userId = 'user-2'
    await expect(repository.renameWallet('w1', 'Savings')).rejects.toThrow('not open')
  })
})
