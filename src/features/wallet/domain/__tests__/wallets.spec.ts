import { describe, expect, it } from 'vitest'
import type { UserWallet } from '../model/UserWallet'
import { getWalletsUseCase } from '../usecase/wallets'

function wallet(id: string, createdAt: string): UserWallet {
  return {
    id,
    name: id,
    balance: 0,
    startingBalance: 0,
    family: false,
    sleeping: false,
    canManage: true,
    unverified: false,
    canRequestDelete: false,
    deleteRequested: false,
    createdAt,
  }
}

describe('getWalletsUseCase', () => {
  it('lists the wallets oldest first, then by id', async () => {
    const getWallets = getWalletsUseCase({
      getFamilyWallets: async () => [],
      getMembers: async () => [],
      addMember: async () => {},
      requestWalletDeletion: async () => {},
      getWalletDeletion: async () => null,
      removeMember: async () => {},
      getWallets: async () => [
        wallet('b', '2026-11-30T10:00:00+07:00'),
        wallet('c', '2026-11-29T16:30:36.000000Z'),
        wallet('a', '2026-11-30T10:00:00+07:00'),
      ],
      createWallet: async () => wallet('new', '2026-12-01'),
      renameWallet: async () => {},
      setWalletSleeping: async () => {},
      readBalance: async () => ({ amount: 0, familyId: null, snapshotId: null, revision: 0 }),
      balanceStored: () => {},
    })

    expect((await getWallets()).map(({ id }) => id)).toEqual(['c', 'a', 'b'])
  })
})
