import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { envelope, stubFetch } from '@/core/network/__tests__/fakeFetch'
import { useSessionStore } from '@/core/session/sessionStore'
import { WalletRepositoryImpl } from '../WalletRepositoryImpl'

const keys = vi.hoisted(() => ({
  unlocked: true,
  session: { isDestroyed: false },
  /** Runs while a name is being sealed: the account can change in that time. */
  onSeal: undefined as (() => void) | undefined,
}))

vi.mock('@/core/crypto/keyring', () => ({
  keyring: {
    publicKey: 'PUB',
    get session() {
      return keys.unlocked ? keys.session : null
    },
    get isUnlocked() {
      return keys.unlocked
    },
  },
}))

/** A fake envelope `sealed:<text>` opens to `<text>`; anything else fails to open. */
vi.mock('@/core/crypto/uangkuCrypto', () => ({
  uangkuCrypto: () => ({
    sealEnvelope: async (publicKey: string, plaintext: string) => {
      keys.onSeal?.()
      return `sealed:${publicKey}:${plaintext}`
    },
    openEnvelope: async (_session: unknown, sealed: string) => {
      if (!sealed.startsWith('sealed:')) throw new Error('DECRYPTION_FAILURE')
      return sealed.slice('sealed:'.length)
    },
  }),
}))

beforeEach(() => {
  setActivePinia(createPinia())
  useSessionStore().setAccessToken('token')
  keys.unlocked = true
  keys.onSeal = undefined
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function dto(id: string, name: string, amount: string, extra: object = {}) {
  return {
    id,
    name,
    amount,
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

function snapshot(balance: string) {
  return { id: 'snap', wallet: 'w', wallet_transaction: 't', balance }
}

describe('WalletRepositoryImpl', () => {
  it('takes the balance from the last snapshot, and the starting one when there is none', async () => {
    const fetchMock = stubFetch((path) => {
      if (path.startsWith('/api/wallet?')) {
        return list([
          dto('w1', 'sealed:Cash', 'sealed:0'),
          dto('w2', 'sealed:Bank Jago', 'sealed:500000', { status: 'inactive' }),
        ])
      }
      return { body: envelope(path.includes('/w1/') ? snapshot('sealed:1250000') : null) }
    })

    const wallets = await new WalletRepositoryImpl().getWallets()

    expect(wallets).toEqual([
      {
        id: 'w1',
        name: 'Cash',
        balance: 1_250_000,
        family: false,
        sleeping: false,
        createdAt: '2026-11-29T23:30:36+07:00',
      },
      {
        id: 'w2',
        name: 'Bank Jago',
        balance: 500_000,
        family: false,
        sleeping: true,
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
    const first = Array.from({ length: 10 }, (_, index) =>
      dto(`w${index}`, 'sealed:Wallet', 'sealed:0'),
    )
    const fetchMock = stubFetch((path) => {
      if (path === '/api/wallet?page=1') return list(first, 11)
      if (path === '/api/wallet?page=2') return list([dto('w10', 'sealed:Last', 'sealed:0')], 11)
      return { body: envelope(null) }
    })

    expect(await new WalletRepositoryImpl().getWallets()).toHaveLength(11)
    expect(fetchMock.mock.calls.map(([url]) => url)).toContain('/api/wallet?page=2')
  })

  it('leaves out what does not open, and a balance that is not whole rupiah', async () => {
    stubFetch((path) =>
      path.startsWith('/api/wallet?')
        ? list([dto('w1', 'garbage', 'sealed:0'), dto('w2', 'sealed:Dana', 'sealed:12.5')])
        : { body: envelope(null) },
    )

    const wallets = await new WalletRepositoryImpl().getWallets()

    expect(wallets.map(({ name, balance }) => ({ name, balance }))).toEqual([
      { name: null, balance: 0 },
      { name: 'Dana', balance: null },
    ])
  })

  it('fails when a snapshot cannot be read', async () => {
    stubFetch((path) =>
      path.startsWith('/api/wallet?')
        ? list([dto('w1', 'sealed:Cash', 'sealed:0')])
        : { status: 500, body: envelope(null, 500, 'Failed to get wallet snapshot') },
    )

    await expect(new WalletRepositoryImpl().getWallets()).rejects.toMatchObject({ status: 500 })
  })

  it('fails only once every snapshot request has settled', async () => {
    let answerSlow!: () => void
    const slowAnswered = new Promise<void>((resolve) => (answerSlow = resolve))
    let settled = false
    stubFetch((path) => {
      if (path.startsWith('/api/wallet?')) {
        return list([dto('w1', 'sealed:Cash', 'sealed:0'), dto('w2', 'sealed:Dana', 'sealed:0')])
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

    const reading = new WalletRepositoryImpl().getWallets()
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
      return list([dto('w1', 'sealed:Cash', 'sealed:0')])
    })

    await expect(new WalletRepositoryImpl().getWallets()).rejects.toThrow('The keys changed')
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/wallet?page=1'])
  })

  it('seals a new wallet to the public key and keeps the id the backend gives it', async () => {
    const fetchMock = stubFetch(() => ({
      body: envelope({ id: 'uuid-1', name: 'x', amount: 'y' }),
    }))

    const wallet = await new WalletRepositoryImpl().createWallet('Holiday')

    expect(wallet).toMatchObject({ id: 'uuid-1', name: 'Holiday', balance: 0, family: false })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('/api/wallet')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({
      name: 'sealed:PUB:Holiday',
      amount: 'sealed:PUB:0',
    })
  })

  it('renames with a sealed name, and sleeps by status', async () => {
    const fetchMock = stubFetch(() => ({ body: envelope(null) }))
    const repository = new WalletRepositoryImpl()

    await repository.renameWallet('w1', 'Savings')
    await repository.setWalletSleeping('w1', true)
    await repository.setWalletSleeping('w1', false)

    const calls = fetchMock.mock.calls.map(([url, init]) => [
      url,
      init?.method,
      JSON.parse(String(init?.body)),
    ])
    expect(calls).toEqual([
      ['/api/wallet/w1', 'PUT', { name: 'sealed:PUB:Savings' }],
      ['/api/wallet/w1/status', 'POST', { status: 'inactive' }],
      ['/api/wallet/w1/status', 'POST', { status: 'active' }],
    ])
  })

  it('sends nothing when the account changes while a name is being sealed', async () => {
    keys.onSeal = () => (keys.unlocked = false)
    const fetchMock = stubFetch(() => ({ body: envelope(null) }))
    const repository = new WalletRepositoryImpl()

    await expect(repository.createWallet('Holiday')).rejects.toThrow('The keys changed')
    keys.unlocked = true
    await expect(repository.renameWallet('w1', 'Savings')).rejects.toThrow('The keys changed')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('makes no request while the keys are locked', async () => {
    keys.unlocked = false
    const fetchMock = stubFetch(() => ({ body: envelope(null) }))

    await expect(new WalletRepositoryImpl().createWallet('x')).rejects.toThrow('locked')
    await expect(new WalletRepositoryImpl().renameWallet('w1', 'x')).rejects.toThrow('locked')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('asks nothing while the keys are locked', async () => {
    keys.unlocked = false
    const fetchMock = stubFetch(() => list([]))

    await expect(new WalletRepositoryImpl().getWallets()).rejects.toThrow('The keys are locked')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
