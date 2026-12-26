import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import type { User } from '@/core/model'
import { useSessionStore } from '@/core/session/sessionStore'
import { FamilyKeyError } from '@/features/family/domain/model/familyKeys'
import { fakeFamilyUseCases, MEMBERS } from '@/features/family/presentation/__tests__/fakeFamily'
import { useFamilyStore } from '@/features/family/presentation/stores/family'
import type { WalletDeletion } from '@/features/wallet/domain/model/WalletDeletion'
import type { UserWallet } from '@/features/wallet/domain/model/UserWallet'
import { useWalletsStore } from '../wallets'

const uc = vi.hoisted(() => ({
  getWallets: vi.fn<() => Promise<UserWallet[]>>(),
  getFamilyWallets: vi.fn<(familyId: string) => Promise<UserWallet[]>>(),
  createWallet: vi.fn<(name: string, familyId?: string) => Promise<UserWallet>>(),
  renameWallet: vi.fn<(id: string, name: string) => Promise<void>>(),
  setWalletSleeping: vi.fn<(id: string, sleeping: boolean) => Promise<void>>(),
  readBalance: vi.fn<(id: string) => Promise<number>>(),
  requestWalletDeletion: vi.fn<(id: string) => Promise<void>>(),
  getWalletDeletion: vi.fn<(id: string, familyId?: string) => Promise<WalletDeletion | null>>(),
}))
const getWallets = uc.getWallets

vi.mock('@/features/wallet/di', () => ({ walletUseCases: uc }))

const familyDi = vi.hoisted(() => ({}) as ReturnType<typeof fakeFamilyUseCases>)
vi.mock('@/features/family/di', () => familyDi)

function wallet(id: string, name: string | null, balance: number | null): UserWallet {
  return {
    id,
    name,
    balance,
    startingBalance: 0,
    family: false,
    sleeping: false,
    canManage: true,
    unverified: false,
    canRequestDelete: false,
    deleteRequested: false,
    createdAt: '2026-11-29',
  }
}

function signInAs(id: string, family: User['family'] = null) {
  useSessionStore().unlock({
    id,
    name: 'Orata',
    email: 'orata@email.com',
    avatar: null,
    isPinEnabled: false,
    family,
  })
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(uc).forEach((fn) => fn.mockReset())
  Object.assign(familyDi, fakeFamilyUseCases())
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
        canManage: true,
        canRequestDelete: false,
        deleteRequested: false,
        startingBalance: 0,
        createdAt: '2026-11-29',
        balanceAt: expect.any(Number),
      },
      {
        id: 'w2',
        name: 'Locked wallet',
        glyph: '··',
        kind: 'Wallet',
        balance: 0,
        family: false,
        sleeping: false,
        canManage: true,
        canRequestDelete: false,
        deleteRequested: false,
        startingBalance: 0,
        createdAt: '2026-11-29',
        unreadable: true,
        balanceAt: expect.any(Number),
      },
      {
        id: 'w3',
        name: 'Locked wallet',
        glyph: '··',
        kind: 'Wallet',
        balance: 0,
        family: false,
        sleeping: false,
        canManage: true,
        canRequestDelete: false,
        deleteRequested: false,
        startingBalance: 0,
        createdAt: '2026-11-29',
        unreadable: true,
        balanceAt: expect.any(Number),
      },
    ])
  })

  it('reads the wallets again when a balance changed while they were on their way', async () => {
    let answer: (list: UserWallet[]) => void = () => {}
    getWallets
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockResolvedValueOnce([wallet('w1', 'Cash', 80)])
    const store = useWalletsStore()
    const loading = store.load()
    store.setBalance('w1', 80)
    answer([wallet('w1', 'Cash', 100)])
    await loading

    expect(store.find('w1')?.balance).toBe(80)
  })

  it('does not put an older balance over the one a transaction left', async () => {
    getWallets.mockResolvedValue([wallet('w1', 'Cash', 100)])
    let answer: (balance: number) => void = () => {}
    uc.readBalance
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockResolvedValueOnce(80)
    const store = useWalletsStore()
    await store.load()
    const refreshing = store.refreshBalance('w1')
    store.setBalance('w1', 80)
    answer(100)
    await refreshing

    expect(store.find('w1')?.balance).toBe(80)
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

  it('does not take a name of another wallet, but a locked wallet does not keep its name', async () => {
    getWallets.mockResolvedValue([wallet('w1', 'Cash', 0), wallet('w2', null, null)])
    const store = useWalletsStore()
    await store.load()

    expect(store.nameError('cash')).toBe('You already have a wallet with this name.')
    expect(store.nameError('Locked wallet')).toBe('')
  })

  it('adds a new wallet under the id the backend gave it', async () => {
    const uuid = '0b8f6b52-5d1c-4f43-a8f4-6f1d2f8f4d11'
    getWallets.mockResolvedValue([wallet('w1', 'Cash', 0)])
    uc.createWallet.mockResolvedValue(wallet(uuid, 'Holiday savings', 0))
    const store = useWalletsStore()
    await store.load()

    const created = await store.create('Holiday savings')
    await store.load()

    expect(created.id).toBe(uuid)
    expect(store.find(uuid)?.name).toBe('Holiday savings')
    expect(getWallets).toHaveBeenCalledTimes(1)
  })

  it('leaves the list alone when the backend refuses a change', async () => {
    getWallets.mockResolvedValue([wallet('w1', 'Cash', 0)])
    uc.createWallet.mockRejectedValue(new Error('offline'))
    uc.renameWallet.mockRejectedValue(new Error('offline'))
    uc.setWalletSleeping.mockRejectedValue(new Error('offline'))
    const store = useWalletsStore()
    await store.load()

    await expect(store.create('Holiday')).rejects.toThrow('offline')
    await expect(store.rename('w1', 'Savings')).rejects.toThrow('offline')
    await expect(store.setSleeping('w1', true)).rejects.toThrow('offline')

    expect(store.list.map(({ id, name, sleeping }) => ({ id, name, sleeping }))).toEqual([
      { id: 'w1', name: 'Cash', sleeping: false },
    ])
  })

  it('renames and puts a wallet to sleep once the backend accepts it', async () => {
    getWallets.mockResolvedValue([wallet('w1', 'Cash', 0)])
    uc.renameWallet.mockResolvedValue()
    uc.setWalletSleeping.mockResolvedValue()
    const store = useWalletsStore()
    await store.load()

    await store.rename('w1', '  Savings ')
    await store.setSleeping('w1', true)

    expect(uc.renameWallet).toHaveBeenCalledWith('w1', '  Savings ')
    expect(uc.setWalletSleeping).toHaveBeenCalledWith('w1', true)
    // The initials follow the name.
    expect(store.find('w1')).toMatchObject({ name: 'Savings', glyph: 'SA', sleeping: true })
  })

  it('asks the backend whether a wallet put to sleep can be deleted', async () => {
    getWallets.mockResolvedValue([wallet('w1', 'Cash', 0)])
    uc.setWalletSleeping.mockResolvedValue()
    uc.getWalletDeletion.mockResolvedValue({ canRequestDelete: true, deleteRequested: false })
    const store = useWalletsStore()
    await store.load()

    await store.setSleeping('w1', true)
    await flushPromises()
    expect(store.find('w1')).toMatchObject({ canRequestDelete: true, deleteRequested: false })

    await store.setSleeping('w1', false)
    expect(store.find('w1')).toMatchObject({ canRequestDelete: false, deleteRequested: false })
  })

  it('drops a sleeping wallet that the backend no longer lists', async () => {
    getWallets.mockResolvedValue([{ ...wallet('w1', 'Cash', 0), sleeping: true }])
    uc.getWalletDeletion.mockResolvedValue(null)
    const store = useWalletsStore()
    await store.load()

    await store.refreshDeletion('w1')

    expect(store.list).toEqual([])
  })

  it('shows what holds after the backend refuses a deletion request', async () => {
    getWallets.mockResolvedValue([
      { ...wallet('w1', 'Cash', 0), sleeping: true, canRequestDelete: true },
    ])
    uc.requestWalletDeletion.mockRejectedValue(new Error('refused'))
    uc.getWalletDeletion.mockResolvedValue({ canRequestDelete: false, deleteRequested: true })
    const store = useWalletsStore()
    await store.load()

    await expect(store.requestDeletion('w1')).rejects.toThrow('refused')
    await flushPromises()

    expect(store.find('w1')).toMatchObject({ canRequestDelete: false, deleteRequested: true })
  })

  const asleep = (): UserWallet => ({ ...wallet('w1', 'Cash', 0), sleeping: true })

  function later<T>() {
    let answer!: (value: T) => void
    const promise = new Promise<T>((resolve) => (answer = resolve))
    return { promise, answer }
  }

  it('does not restore a deletion request that a later wake cancelled', async () => {
    getWallets.mockResolvedValue([{ ...asleep(), canRequestDelete: true }])
    uc.setWalletSleeping.mockResolvedValue()
    const request = later<void>()
    uc.requestWalletDeletion.mockReturnValue(request.promise)
    const store = useWalletsStore()
    await store.load()

    const asked = store.requestDeletion('w1')
    await store.setSleeping('w1', false)
    request.answer()
    await asked

    expect(store.find('w1')).toMatchObject({ sleeping: false, deleteRequested: false })
  })

  it('asks again about deletion when another change was made meanwhile', async () => {
    getWallets.mockResolvedValue([asleep()])
    uc.renameWallet.mockResolvedValue()
    const stale = later<WalletDeletion>()
    uc.getWalletDeletion
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValue({ canRequestDelete: true, deleteRequested: false })
    const store = useWalletsStore()
    await store.load()

    const read = store.refreshDeletion('w1')
    await store.rename('w1', 'Savings')
    stale.answer({ canRequestDelete: false, deleteRequested: false })
    await read

    expect(store.find('w1')).toMatchObject({ canRequestDelete: true })
  })

  it('applies only the latest deletion lookup', async () => {
    getWallets.mockResolvedValue([asleep()])
    const older = later<WalletDeletion>()
    uc.getWalletDeletion
      .mockReturnValueOnce(older.promise)
      .mockResolvedValue({ canRequestDelete: true, deleteRequested: false })
    const store = useWalletsStore()
    await store.load()

    const first = store.refreshDeletion('w1')
    await store.refreshDeletion('w1')
    older.answer({ canRequestDelete: false, deleteRequested: true })
    await first

    expect(store.find('w1')).toMatchObject({ canRequestDelete: true, deleteRequested: false })
  })

  it('does not bring back a removed wallet from a list asked for before', async () => {
    signInAs('user-a', { id: 'f1' } as User['family'])
    const shared = { ...asleep(), id: 'w2', family: true }
    getWallets.mockResolvedValue([])
    const stale = later<UserWallet[]>()
    uc.getFamilyWallets
      .mockResolvedValueOnce([shared])
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValue([])
    uc.getWalletDeletion.mockResolvedValue(null)
    const store = useWalletsStore()
    await store.load()
    await flushPromises()

    const reread = store.refreshFamily()
    await flushPromises()
    await store.refreshDeletion('w2')
    stale.answer([shared])
    await reread

    expect(store.list).toEqual([])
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

describe('wallets store with a family', () => {
  const OWNER: User['family'] = { id: 'f1', role: 'Owner' }
  const shared = (id: string, name: string | null): UserWallet => ({
    ...wallet(id, name, name === null ? null : 0),
    family: true,
  })

  beforeEach(() => {
    getWallets.mockResolvedValue([wallet('w1', 'Cash', 100)])
    uc.getFamilyWallets.mockResolvedValue([shared('f-1', 'House')])
  })

  async function loaded(family: User['family'] = OWNER) {
    signInAs('u1', family)
    const store = useWalletsStore()
    await store.load()
    await flushPromises()
    return store
  }

  it('lists the family wallets after the personal ones, and offers to make one', async () => {
    const store = await loaded()

    expect(uc.getFamilyWallets).toHaveBeenCalledWith('f1')
    expect(store.list.map((item) => item.name)).toEqual(['Cash', 'House'])
    expect(store.familyStatus).toBe('ready')
    expect(store.complete).toBe(true)
    expect(store.shareWith).toBe('Oratakashi Family')
  })

  it('does not offer a family wallet to someone who is not a family admin', async () => {
    const store = await loaded({ id: 'f1', role: 'Member' })

    expect(store.familyStatus).toBe('ready')
    expect(store.shareWith).toBeNull()
  })

  it('reads them once the family key is entered', async () => {
    familyDi.familyKeyUseCases.openFamilyKey.mockRejectedValue(
      new FamilyKeyError({ reason: 'pending' }),
    )
    const store = await loaded()
    expect(store.familyStatus).toBe('locked')
    expect(store.complete).toBe(true)
    expect(uc.getFamilyWallets).not.toHaveBeenCalled()

    await useFamilyStore().unlockWithSecret('UANGKU-SECRET')
    await flushPromises()

    expect(store.familyStatus).toBe('ready')
    expect(store.list.map((item) => item.name)).toEqual(['Cash', 'House'])
  })

  it('keeps the personal wallets when the family ones cannot be read, and tries again', async () => {
    uc.getFamilyWallets.mockRejectedValueOnce(new Error('offline'))
    const store = await loaded()
    expect(store.status).toBe('ready')
    expect(store.familyStatus).toBe('error')
    expect(store.complete).toBe(false)

    await store.load()
    await flushPromises()

    expect(store.familyStatus).toBe('ready')
    expect(store.list).toHaveLength(2)
  })

  it('reads an unverified wallet again when the members change', async () => {
    uc.getFamilyWallets.mockResolvedValueOnce([{ ...shared('f-1', null), unverified: true }])
    const store = await loaded()
    expect(store.list[1]!.name).toBe('Unverified wallet')

    // The server answers a new list, as it does after a member was verified.
    familyDi.familyMemberUseCases.getMembers.mockResolvedValueOnce([...MEMBERS])
    await useFamilyStore().refreshMembers()
    await flushPromises()

    expect(store.list[1]!.name).toBe('House')
  })

  it('makes a family wallet for the family, and names apart from personal ones', async () => {
    uc.createWallet.mockResolvedValue(shared('f-2', 'Cash'))
    const store = await loaded()

    expect(store.nameError('Cash')).not.toBe('')
    expect(store.nameError('Cash', undefined, true)).toBe('')
    await store.create('Cash', true)

    expect(uc.createWallet).toHaveBeenCalledWith('Cash', 'f1')
    expect(store.list).toHaveLength(3)
  })

  it('reads them again once the family opens after a failure', async () => {
    familyDi.familyKeyUseCases.openFamilyKey.mockRejectedValueOnce(new Error('offline'))
    const store = await loaded()
    expect(store.familyStatus).toBe('error')

    await useFamilyStore().reload()
    await flushPromises()

    expect(store.familyStatus).toBe('ready')
    expect(store.list).toHaveLength(2)
  })

  it('keeps a wallet made while the family wallets were being read again', async () => {
    uc.getFamilyWallets.mockResolvedValueOnce([{ ...shared('f-1', null), unverified: true }])
    uc.createWallet.mockResolvedValue(shared('f-2', 'Trip'))
    const store = await loaded()

    let answer: (list: UserWallet[]) => void = () => {}
    uc.getFamilyWallets.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    familyDi.familyMemberUseCases.getMembers.mockResolvedValueOnce([...MEMBERS])
    await useFamilyStore().refreshMembers()
    await flushPromises()
    await store.create('Trip', true)
    // The list was read before the wallet existed; the one read after it holds it.
    uc.getFamilyWallets.mockResolvedValue([shared('f-1', 'House'), shared('f-2', 'Trip')])
    answer([shared('f-1', 'House')])
    await flushPromises()

    expect(store.list.map((item) => item.name)).toEqual(['Cash', 'House', 'Trip'])
  })

  it('reads the balances again that other members changed, and keeps them when that fails', async () => {
    const store = useWalletsStore()
    await store.refreshFamily()
    expect(uc.getFamilyWallets).not.toHaveBeenCalled()

    await loaded()
    uc.getFamilyWallets.mockResolvedValueOnce([{ ...shared('f-1', 'House'), balance: 7 }])
    const refreshing = store.refreshFamily()
    expect(store.familyStatus).toBe('ready')
    await refreshing
    expect(store.find('f-1')?.balance).toBe(7)

    uc.getFamilyWallets.mockRejectedValueOnce(new Error('offline'))
    await store.refreshFamily()
    expect(store.familyStatus).toBe('ready')
    expect(store.find('f-1')?.balance).toBe(7)
  })

  it('forgets the family wallets when the family is left', async () => {
    const store = await loaded()

    useSessionStore().setFamily('u1', null)

    expect(store.list.map((item) => item.name)).toEqual(['Cash'])
    expect(store.familyStatus).toBe('idle')
  })
})
