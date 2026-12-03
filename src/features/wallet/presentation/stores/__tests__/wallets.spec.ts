import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/core/session/sessionStore'
import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'
import { useWalletsStore } from '../wallets'

const getWallets = vi.hoisted(() => vi.fn<() => Promise<UserWallet[]>>())

vi.mock('@/features/wallet/di', () => ({ walletUseCases: { getWallets } }))

function wallet(id: string, name: string | null, balance: number | null): UserWallet {
  return { id, name, balance, family: false, sleeping: false, createdAt: '2026-11-29' }
}

function signInAs(id: string) {
  useSessionStore().unlock({
    id,
    name: 'Orata',
    email: 'orata@email.com',
    avatar: null,
    isPinEnabled: false,
    family: null,
  })
}

beforeEach(() => {
  setActivePinia(createPinia())
  getWallets.mockReset()
})

describe('wallets store', () => {
  it('reads the wallets once and draws them', async () => {
    // Half a wallet shows as locked: neither the balance that opened nor the name that did.
    getWallets.mockResolvedValue([
      wallet('w1', 'Bank Jago', 500_000),
      wallet('w2', null, 750_000),
      wallet('w3', 'Dana', null),
    ])
    const store = useWalletsStore()

    await Promise.all([store.load(), store.load()])
    await store.load()

    expect(getWallets).toHaveBeenCalledTimes(1)
    expect(store.status).toBe('ready')
    expect(store.list).toEqual([
      {
        id: 'w1',
        name: 'Bank Jago',
        glyph: 'BJ',
        kind: 'Wallet',
        balance: 500_000,
        family: false,
        sleeping: false,
      },
      {
        id: 'w2',
        name: 'Locked wallet',
        glyph: '··',
        kind: 'Wallet',
        balance: 0,
        family: false,
        sleeping: false,
        unreadable: true,
      },
      {
        id: 'w3',
        name: 'Locked wallet',
        glyph: '··',
        kind: 'Wallet',
        balance: 0,
        family: false,
        sleeping: false,
        unreadable: true,
      },
    ])
  })

  it('turns to error, and tries again on the next load', async () => {
    getWallets.mockRejectedValueOnce(new Error('offline'))
    const store = useWalletsStore()

    await store.load()
    expect(store.status).toBe('error')

    getWallets.mockResolvedValueOnce([wallet('w1', 'Cash', 0)])
    await store.load()
    expect(store.status).toBe('ready')
    expect(store.list.map(({ name }) => name)).toEqual(['Cash'])
  })

  it('keeps a wallet made in memory, which a locked wallet does not keep from its name', async () => {
    getWallets.mockResolvedValue([wallet('w1', 'Cash', 0), wallet('w2', null, null)])
    const store = useWalletsStore()
    await store.load()

    expect(store.nameError('cash')).toBe('You already have a wallet with this name.')
    expect(store.nameError('Locked wallet')).toBe('')
    const created = store.create('Holiday savings', false)
    await store.load()

    expect(store.find(created.id)?.name).toBe('Holiday savings')
  })

  it('forgets the wallets of the previous user, and drops an answer that comes too late', async () => {
    signInAs('user-a')
    let answer!: (wallets: UserWallet[]) => void
    getWallets.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const store = useWalletsStore()
    const first = store.load()

    signInAs('user-b')
    answer([wallet('w1', 'Cash of A', 0)])
    await first

    expect(store.status).toBe('idle')
    expect(store.list).toEqual([])
  })
})
